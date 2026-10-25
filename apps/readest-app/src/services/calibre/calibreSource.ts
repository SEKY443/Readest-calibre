/**
 * Where a Calibre library lives, behind one interface: Google Drive (its own
 * read-only client) or any path-based file provider such as WebDAV. The
 * browser only needs the database, a book's folder listing and file downloads.
 */
import type { AppService } from '@/types/system';
import type { FileEntry, FileSyncProvider } from '@/services/sync/file/provider';
import { tauriDownload, type ProgressHandler } from '@/utils/transfer';
import type { CalibreDriveClient } from './calibreDriveClient';

export interface CalibreSourceFile {
  name: string;
  /** Source-specific handle to pass to {@link CalibreSource.downloadFile}. */
  ref: string;
}

export interface CalibreSource {
  /** Changes whenever the library's metadata.db does. */
  dbStamp(): Promise<string>;
  downloadDb(dst: string): Promise<void>;
  /** Files in a book's folder (`Author/Title (id)`); empty when it is missing. */
  listBookFiles(bookPath: string): Promise<CalibreSourceFile[]>;
  downloadFile(ref: string, dst: string, onProgress?: ProgressHandler): Promise<void>;
}

type DriveClient = Pick<
  CalibreDriveClient,
  'fileInfo' | 'listBookFiles' | 'mediaUrl' | 'authHeaders'
>;

export const createDriveSource = ({
  client,
  libraryFolderId,
  dbFileId,
}: {
  client: DriveClient;
  libraryFolderId: string;
  dbFileId: string;
}): CalibreSource => {
  const download = async (fileId: string, dst: string, onProgress?: ProgressHandler) => {
    await tauriDownload(
      client.mediaUrl(fileId),
      dst,
      onProgress,
      await client.authHeaders(),
      undefined,
      true,
    );
  };
  return {
    async dbStamp() {
      return (await client.fileInfo(dbFileId)).modifiedTime ?? '';
    },
    downloadDb: (dst) => download(dbFileId, dst),
    async listBookFiles(bookPath) {
      const files = await client.listBookFiles(libraryFolderId, bookPath);
      return files.map((f) => ({ name: f.name, ref: f.id }));
    },
    downloadFile: download,
  };
};

const joinPath = (...parts: string[]) => `/${parts.join('/').split('/').filter(Boolean).join('/')}`;

const isNotFound = (e: unknown) => (e as { code?: string })?.code === 'NOT_FOUND';

export const createProviderSource = ({
  provider,
  libraryPath,
  appService,
}: {
  provider: FileSyncProvider;
  libraryPath: string;
  appService: AppService;
}): CalibreSource => {
  const dbPath = joinPath(libraryPath, 'metadata.db');

  const listOrNull = async (path: string): Promise<FileEntry[] | null> => {
    try {
      return await provider.list(path);
    } catch (e) {
      if (isNotFound(e)) return null;
      throw e;
    }
  };

  // The path Calibre stores is NFC; a server that kept the uploader's NFD
  // names only matches after normalising, so walk the folders when the exact
  // path misses.
  // The folders above a book (library root, author) are the same for every book of
  // an author, so their listings are kept for the life of this source.
  const walked = new Map<string, Promise<FileEntry[] | null>>();
  const listWalked = (path: string) => {
    let listing = walked.get(path);
    if (!listing) {
      listing = listOrNull(path);
      walked.set(path, listing);
      listing.catch(() => walked.delete(path));
    }
    return listing;
  };

  const walkToBookFolder = async (bookPath: string): Promise<FileEntry[]> => {
    const segments = bookPath.split('/');
    let entries: FileEntry[] | null = await listWalked(libraryPath);
    for (const [i, segment] of segments.entries()) {
      const target = segment.normalize('NFC');
      const next = entries?.find((e) => e.isDirectory && e.name.normalize('NFC') === target);
      if (!next) return [];
      // The book's own folder is listed fresh: its files are what the caller wants.
      entries =
        i === segments.length - 1 ? await listOrNull(next.path) : await listWalked(next.path);
    }
    return entries ?? [];
  };

  return {
    async dbStamp() {
      const head = await provider.head(dbPath);
      if (!head) throw new Error(`No metadata.db found in ${libraryPath}`);
      return `${head.etag ?? ''}:${head.size ?? ''}`;
    },
    downloadDb(dst) {
      return this.downloadFile(dbPath, dst);
    },
    async listBookFiles(bookPath) {
      const exact = await listOrNull(joinPath(libraryPath, bookPath));
      const entries = exact ?? (await walkToBookFolder(bookPath));
      return entries.filter((e) => !e.isDirectory).map((e) => ({ name: e.name, ref: e.path }));
    },
    async downloadFile(ref, dst, onProgress) {
      if (provider.downloadStream) {
        if (!(await provider.downloadStream(ref, dst, onProgress))) {
          throw new Error(`Failed to download ${ref}`);
        }
        return;
      }
      const bytes = await provider.readBinary(ref);
      if (!bytes) throw new Error(`File not found: ${ref}`);
      await appService.writeFile(dst, 'None', bytes);
    },
  };
};
