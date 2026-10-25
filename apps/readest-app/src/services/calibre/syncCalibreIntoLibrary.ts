import type { Book } from '@/types/book';
import type { AppService } from '@/types/system';
import type { CalibreSettings } from '@/types/settings';
import { buildCalibreSource } from './buildCalibreSource';
import { loadCalibreLibrary } from './calibreDatabase';
import { prefetchCalibreCovers } from './calibreCovers';
import { dropCalibreStubs, isCalibreStub, reconcileCalibreBooks } from './calibreLibrarySync';
import type { CalibreBook } from './calibreLibrary';
import type { CalibreSource } from './calibreSource';
import { calibreLibraryKey, isCalibreConfigured } from './calibreSettings';

/** Covers reported to the library at a time. */
const COVER_BATCH = 25;

interface SyncDeps {
  appService: AppService;
  calibre: CalibreSettings | undefined;
  /** Read at the moment of reconciling, so edits made while Calibre was read are kept. */
  getLibrary: () => Book[];
  setLibrary: (books: Book[]) => void;
  /** Receives covers in batches. */
  setCoverThumbnails: (entries: { hash: string; url: string }[]) => void;
  /** Overridable for tests. */
  buildSource?: (calibre: CalibreSettings, appService: AppService) => Promise<CalibreSource | null>;
  loadBooks?: (source: CalibreSource, libraryKey: string) => Promise<CalibreBook[]>;
  now?: () => number;
}

export interface CalibreSyncSummary {
  added: number;
  changed: number;
  removed: number;
}

/**
 * Mirror the Calibre library into the app's library as download-on-open stubs.
 * Resolves null when the library cannot be reached (not set up, signed out), in
 * which case the library is left exactly as it is.
 */
export const syncCalibreIntoLibrary = async ({
  appService,
  calibre,
  getLibrary,
  setLibrary,
  setCoverThumbnails,
  buildSource = buildCalibreSource,
  loadBooks,
  now = Date.now,
}: SyncDeps): Promise<CalibreSyncSummary | null> => {
  const commit = async (next: Book[]) => {
    setLibrary(next);
    await appService.saveLibraryBooks(next);
  };

  if (!calibre || !isCalibreConfigured(calibre)) {
    const library = getLibrary();
    const next = dropCalibreStubs(library, null, now());
    if (next.some((book, i) => book !== library[i])) await commit(next);
    return null;
  }

  const libraryKey = calibreLibraryKey(calibre);
  const source = await buildSource(calibre, appService);
  if (!source) return null;

  const books = loadBooks
    ? await loadBooks(source, libraryKey)
    : await loadCalibreLibrary({ appService, source, libraryKey });

  const library = getLibrary();
  const dropped = dropCalibreStubs(library, libraryKey, now());
  const {
    books: next,
    added,
    changed,
    removed,
  } = reconcileCalibreBooks(dropped, books, libraryKey, now());
  if (next.some((book, i) => book !== library[i]) || next.length !== library.length) {
    await commit(next);
  }

  const needCovers = next.filter(
    (book) =>
      isCalibreStub(book) &&
      !book.deletedAt &&
      book.calibre!.libraryKey === libraryKey &&
      book.calibre!.hasCover !== false,
  );
  // Each update re-renders the shelf, so covers are reported in batches.
  let pending: { hash: string; url: string }[] = [];
  const flush = () => {
    if (pending.length) setCoverThumbnails(pending);
    pending = [];
  };
  await prefetchCalibreCovers(appService, source, needCovers, (book, url) => {
    pending.push({ hash: book.hash, url });
    if (pending.length >= COVER_BATCH) flush();
  });
  flush();

  return { added: added.length, changed: changed.length, removed: removed.length };
};
