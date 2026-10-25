import type { Book } from '@/types/book';
import type { AppService } from '@/types/system';
import type { ProgressHandler } from '@/utils/transfer';
import { applyOPDSMetadata, type OPDSBookMetadata } from '@/services/opds/metadata';
import { getFileExtFromMimeType } from '@/libs/document';
import { getCoverFilename } from '@/utils/book';
import { uniqueId } from '@/utils/misc';
import type { CalibreSource } from './calibreSource';

interface ImportParams {
  appService: AppService;
  source: Pick<CalibreSource, 'downloadFile'>;
  /** The Calibre book's library row (or a freshly built one when browsing). */
  stub: Book;
  /** The source's handle for the file to download. */
  ref: string;
  mimeType?: string;
  /** The library to import into; the imported book is added to it. */
  library: Book[];
  /**
   * The library as it is once the download is done. The sync can replace the
   * library while a file downloads, so the result is merged into this, not into
   * `library`, which may be an old snapshot by then.
   */
  getLibrary?: () => Book[];
  /** Receives the library to keep once the book is imported. */
  onLibraryChange?: (library: Book[]) => void;
  onProgress?: ProgressHandler;
}

/**
 * Download one file of a Calibre book and import it. Calibre's record (title,
 * authors, series, tags, cover) wins over what the file embeds, the book keeps
 * the group its stub was filed under, and the stub row is retired.
 */
export const importCalibreBook = async ({
  appService,
  source,
  stub,
  ref,
  mimeType,
  library,
  getLibrary,
  onLibraryChange,
  onProgress,
}: ImportParams): Promise<Book> => {
  const ext = getFileExtFromMimeType(mimeType) || stub.calibre?.format.toLowerCase() || '';
  const dst = await appService.resolveFilePath(`${uniqueId()}${ext ? `.${ext}` : ''}`, 'Cache');
  try {
    await source.downloadFile(ref, dst, onProgress);
    return await importDownloaded({
      appService,
      stub,
      path: dst,
      library,
      getLibrary,
      onLibraryChange,
    });
  } finally {
    // The import copies the file into the book's own folder.
    await appService.deleteFile(dst, 'None').catch(() => undefined);
  }
};

const importDownloaded = async ({
  appService,
  stub,
  path,
  library,
  getLibrary,
  onLibraryChange,
}: Pick<ImportParams, 'appService' | 'stub' | 'library' | 'getLibrary' | 'onLibraryChange'> & {
  path: string;
}): Promise<Book> => {
  const book = await appService.importBook(path, library);
  if (!book) throw new Error('The downloaded file could not be imported');

  book.calibre = stub.calibre;
  if (!book.groupId && stub.groupId) {
    book.groupId = stub.groupId;
    book.groupName = stub.groupName;
    book.groupUpdatedAt = Date.now();
  }
  book.tags = [...new Set([...(book.tags ?? []), ...(stub.tags ?? [])])];
  if (stub.metadata) applyOPDSMetadata(book, stub.metadata as OPDSBookMetadata);

  let retired: Book | undefined;
  if (book.hash !== stub.hash) {
    const stubCover = getCoverFilename(stub);
    if (await appService.exists(stubCover, 'Books')) {
      const bytes = (await appService.readFile(stubCover, 'Books', 'binary')) as ArrayBuffer;
      if (bytes?.byteLength) {
        await appService.writeFile(getCoverFilename(book), 'Books', bytes);
        book.coverHash = await appService.computeCoverHash(book);
        book.coverImageUrl = await appService.generateCoverImageUrl(book);
      }
    }
    retired = library.find((b) => b.hash === stub.hash);
    if (retired) {
      retired.deletedAt = Date.now();
      retired.updatedAt = retired.deletedAt;
      await appService.deleteDir(stub.hash, 'Books', true).catch(() => undefined);
    }
  }

  const latest = getLibrary?.() ?? library;
  const next = latest === library ? library : mergeByHash(latest, [book, retired]);
  await appService.saveLibraryBooks(next);
  onLibraryChange?.(next === library ? [...library] : next);
  return book;
};

/** `books` with each of `changes` put in place by hash (added when missing). */
const mergeByHash = (books: Book[], changes: (Book | undefined)[]): Book[] => {
  const next = [...books];
  for (const change of changes) {
    if (!change) continue;
    const at = next.findIndex((b) => b.hash === change.hash);
    if (at >= 0) next[at] = change;
    else next.push(change);
  }
  return next;
};
