/**
 * Read-only access to a Calibre library stored in Google Drive. Drive is
 * id-addressed, so a Calibre path (`Author/Title (id)`) is resolved one folder
 * at a time and the ids are cached for the life of the client.
 */
import {
  FILES_ENDPOINT,
  FOLDER_MIME,
  childrenQuery,
  listQuery,
  listUrl,
  mediaDownloadUrl,
} from '@/services/sync/providers/gdrive/driveRest';

type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

export interface DriveFileInfo {
  id: string;
  name: string;
  mimeType?: string;
  size?: string;
  modifiedTime?: string;
}

export interface CalibreLibraryFolder {
  folderId: string;
  name: string;
  dbFileId: string;
}

export interface CalibreDriveClient {
  /** Folders of the signed-in Drive that contain a `metadata.db`. */
  findLibraries(): Promise<CalibreLibraryFolder[]>;
  fileInfo(fileId: string): Promise<DriveFileInfo>;
  /** Files in a book's folder; empty when the folder is not found. */
  listBookFiles(libraryFolderId: string, bookPath: string): Promise<DriveFileInfo[]>;
  /** URL that serves a file's bytes; send {@link authHeaders} with it. */
  mediaUrl(fileId: string): string;
  authHeaders(): Promise<Record<string, string>>;
}

export const createCalibreDriveClient = (deps: {
  fetchFn: FetchFn;
  getAccessToken: () => Promise<string>;
}): CalibreDriveClient => {
  const authHeaders = async () => ({ Authorization: `Bearer ${await deps.getAccessToken()}` });

  // A bookshelf page asks for dozens of covers at once; keep the request rate
  // below Drive's per-user limit instead of tripping 429s.
  const MAX_IN_FLIGHT = 4;
  let inFlight = 0;
  const waiting: (() => void)[] = [];
  const acquire = async () => {
    if (inFlight >= MAX_IN_FLIGHT) await new Promise<void>((resolve) => waiting.push(resolve));
    inFlight++;
  };
  const release = () => {
    inFlight--;
    waiting.shift()?.();
  };

  const getJson = async <T>(url: string): Promise<T> => {
    await acquire();
    try {
      const res = await deps.fetchFn(url, { method: 'GET', headers: await authHeaders() });
      if (!res.ok) throw new Error(`Google Drive request failed (${res.status})`);
      return (await res.json()) as T;
    } finally {
      release();
    }
  };

  const list = async (query: string): Promise<DriveFileInfo[]> => {
    const files: DriveFileInfo[] = [];
    let pageToken: string | undefined;
    do {
      const page = await getJson<{ files?: DriveFileInfo[]; nextPageToken?: string }>(
        listUrl(query, pageToken),
      );
      files.push(...(page.files ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return files;
  };

  // `${parentId}/${name}` -> folder id, so siblings share their parents' lookups.
  const folderIds = new Map<string, string>();

  // parent id -> its folders by NFC name, listed once the first time a name is missing.
  const foldersByNfcName = new Map<string, Promise<Map<string, string>>>();

  const childFolderByNfcName = async (parentId: string, name: string) => {
    let folders = foldersByNfcName.get(parentId);
    if (!folders) {
      folders = list(childrenQuery(parentId)).then(
        (files) =>
          new Map(
            files
              .filter((f) => f.mimeType === FOLDER_MIME)
              .map((f) => [f.name.normalize('NFC'), f.id]),
          ),
      );
      foldersByNfcName.set(parentId, folders);
      folders.catch(() => foldersByNfcName.delete(parentId));
    }
    return (await folders).get(name.normalize('NFC'));
  };

  const childFolderId = async (parentId: string, name: string): Promise<string | undefined> => {
    const key = `${parentId}/${name}`;
    const cached = folderIds.get(key);
    if (cached) return cached;
    const found =
      (await list(listQuery(name, parentId))).find((f) => f.mimeType === FOLDER_MIME)?.id ??
      // Drive keeps the name as uploaded; macOS clients upload decomposed
      // (NFD) names while Calibre's database holds composed (NFC) ones.
      (await childFolderByNfcName(parentId, name));
    if (found) folderIds.set(key, found);
    return found;
  };

  return {
    authHeaders,
    mediaUrl: mediaDownloadUrl,

    async findLibraries() {
      type Page = { files?: { id: string; parents?: string[] }[]; nextPageToken?: string };
      const files: NonNullable<Page['files']> = [];
      let pageToken: string | undefined;
      do {
        const url = new URL(FILES_ENDPOINT);
        url.searchParams.set('q', "name = 'metadata.db' and trashed = false");
        url.searchParams.set('fields', 'nextPageToken,files(id,parents)');
        url.searchParams.set('pageSize', '100');
        if (pageToken) url.searchParams.set('pageToken', pageToken);
        const page = await getJson<Page>(url.toString());
        files.push(...(page.files ?? []));
        pageToken = page.nextPageToken;
      } while (pageToken);
      const libraries: CalibreLibraryFolder[] = [];
      for (const { id, parents } of files) {
        const folderId = parents?.[0];
        if (!folderId) continue;
        const folder = await getJson<{ name: string }>(
          `${FILES_ENDPOINT}/${folderId}?fields=id,name`,
        );
        libraries.push({ folderId, name: folder.name, dbFileId: id });
      }
      return libraries;
    },

    fileInfo: (fileId) =>
      getJson<DriveFileInfo>(
        `${FILES_ENDPOINT}/${fileId}?fields=id,name,mimeType,size,modifiedTime`,
      ),

    async listBookFiles(libraryFolderId, bookPath) {
      let folderId: string | undefined = libraryFolderId;
      for (const segment of bookPath.split('/')) {
        folderId = await childFolderId(folderId, segment);
        if (!folderId) return [];
      }
      return list(childrenQuery(folderId));
    },
  };
};
