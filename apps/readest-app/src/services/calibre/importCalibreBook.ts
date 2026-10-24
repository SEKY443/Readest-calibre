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
  /** The live library array; the imported book is added to it and it is saved. */
  library: Book[];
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
  onProgress,
}: ImportParams): Promise<Book> => {
  const ext = getFileExtFromMimeType(mimeType) || stub.calibre?.format.toLowerCase() || '';
  const dst = await appService.resolveFilePath(`${uniqueId()}${ext ? `.${ext}` : ''}`, 'Cache');
  await source.downloadFile(ref, dst, onProgress);

  const book = await appService.importBook(dst, library);
  if (!book) throw new Error('The downloaded file could not be imported');

  book.calibre = stub.calibre;
  if (!book.groupId && stub.groupId) {
    book.groupId = stub.groupId;
    book.groupName = stub.groupName;
    book.groupUpdatedAt = Date.now();
  }
  book.tags = [...new Set([...(book.tags ?? []), ...(stub.tags ?? [])])];
  if (stub.metadata) applyOPDSMetadata(book, stub.metadata as OPDSBookMetadata);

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
    const row = library.find((b) => b.hash === stub.hash);
    if (row) {
      row.deletedAt = Date.now();
      row.updatedAt = row.deletedAt;
      await appService.deleteDir(stub.hash, 'Books', true).catch(() => undefined);
    }
  }

  await appService.saveLibraryBooks(library);
  return book;
};
