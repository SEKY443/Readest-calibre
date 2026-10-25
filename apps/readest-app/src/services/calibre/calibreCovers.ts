import type { Book } from '@/types/book';
import type { AppService } from '@/types/system';
import { getCoverFilename } from '@/utils/book';
import { uniqueId } from '@/utils/misc';
import { runWithConcurrency } from '@/utils/concurrency';
import type { CalibreSource } from './calibreSource';

/**
 * Fetch a stub's cover.jpg into its Books folder, where the library looks for
 * covers. Returns the image URL, or null when the book has no cover or it
 * cannot be fetched (the card keeps its placeholder).
 */
export const fetchCalibreCover = async (
  appService: AppService,
  source: Pick<CalibreSource, 'listBookFiles' | 'downloadFile'>,
  book: Book,
): Promise<string | null> => {
  const coverPath = getCoverFilename(book);
  if (await appService.exists(coverPath, 'Books')) return appService.generateCoverImageUrl(book);

  const files = await source.listBookFiles(book.calibre!.path);
  const cover = files.find((f) => f.name.toLowerCase() === 'cover.jpg');
  if (!cover) return null;

  const tmp = await appService.resolveFilePath(`cover_${uniqueId()}`, 'Cache');
  try {
    await source.downloadFile(cover.ref, tmp);
    const bytes = (await appService.readFile(tmp, 'None', 'binary')) as ArrayBuffer;
    if (!bytes?.byteLength) return null;
    await appService.writeFile(coverPath, 'Books', bytes);
  } finally {
    await appService.deleteFile(tmp, 'None').catch(() => undefined);
  }
  return appService.generateCoverImageUrl(book);
};

/** Download the book folder's cover.jpg to `dst`; a failed download leaves no partial file behind. */
export const downloadCalibreCover = async (
  appService: AppService,
  source: Pick<CalibreSource, 'listBookFiles' | 'downloadFile'>,
  bookPath: string,
  dst: string,
): Promise<void> => {
  const files = await source.listBookFiles(bookPath);
  const cover = files.find((f) => f.name.toLowerCase() === 'cover.jpg');
  if (!cover) throw new Error(`No cover.jpg for ${bookPath}`);
  try {
    await source.downloadFile(cover.ref, dst);
  } catch (error) {
    await appService.deleteFile(dst, 'None').catch(() => undefined);
    throw error;
  }
};

const CONCURRENCY = 4;

/** Fetch the covers of `books` in the background, reporting each as it lands. */
export const prefetchCalibreCovers = async (
  appService: AppService,
  source: Pick<CalibreSource, 'listBookFiles' | 'downloadFile'>,
  books: Book[],
  onCover: (book: Book, url: string) => void,
): Promise<void> => {
  await runWithConcurrency(books, CONCURRENCY, async (book) => {
    try {
      const url = await fetchCalibreCover(appService, source, book);
      if (url) onCover(book, url);
    } catch (error) {
      console.warn('[calibre] cover fetch failed for', book.title, error);
    }
  });
};
