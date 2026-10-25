/**
 * Calibre books as library rows. Every book in a Calibre library becomes a
 * fileless "stub" row with Calibre's record and a download-on-open reference;
 * a stub turns into an ordinary downloaded book when its file is fetched.
 */
import type { Book, BookFormat, CalibreBookRef } from '@/types/book';
import { md5 } from '@/utils/md5';
import { applyOPDSMetadata, getOPDSBookMetadata } from '@/services/opds/metadata';
import { calibreBookToPublication, type CalibreBook, type CalibreFormat } from './calibreLibrary';

/** Calibre format tags the reader opens, best first. */
const FORMAT_PRIORITY = ['EPUB', 'AZW3', 'MOBI', 'AZW', 'FB2', 'FBZ', 'CBZ', 'PDF', 'TXT'];

export const pickBookFormat = (book: CalibreBook): CalibreFormat | undefined => {
  for (const tag of FORMAT_PRIORITY) {
    const found = book.formats.find((f) => f.format === tag);
    if (found) return found;
  }
  return undefined;
};

/** A stable id for a Calibre book's stub; the real content hash is unknown until download. */
export const calibreStubHash = (libraryKey: string, id: number): string =>
  md5(`calibre|${libraryKey}|${id}`);

export const isCalibreStub = (book: Book): boolean => !!book.calibre && !book.downloadedAt;

const toRef = (book: CalibreBook, libraryKey: string, format: CalibreFormat): CalibreBookRef => ({
  libraryKey,
  id: book.id,
  path: book.path,
  format: format.format,
  fileName: format.name,
  lastModified: book.lastModified,
  hasCover: book.hasCover,
});

/** The metadata Calibre's record contributes to a library row (and to the book once downloaded). */
export const calibreBookMetadata = (book: CalibreBook) => ({
  ...getOPDSBookMetadata(calibreBookToPublication(book, { acquisitions: [] })),
  ...(book.series ? { series: book.series, seriesIndex: book.seriesIndex } : {}),
});

export const buildCalibreStub = (
  book: CalibreBook,
  libraryKey: string,
  now: number,
): Book | null => {
  const format = pickBookFormat(book);
  if (!format) return null;
  const stub: Book = {
    hash: calibreStubHash(libraryKey, book.id),
    format: format.format as BookFormat,
    title: book.title,
    sourceTitle: book.title,
    author: book.authors.join(', '),
    tags: [...book.tags],
    createdAt: now,
    updatedAt: now,
    downloadedAt: null,
    uploadedAt: null,
    calibre: toRef(book, libraryKey, format),
  };
  applyOPDSMetadata(stub, calibreBookMetadata(book));
  return stub;
};

export interface CalibreReconcileResult {
  books: Book[];
  added: Book[];
  changed: Book[];
  removed: Book[];
}

/**
 * Bring the library's stubs in line with the Calibre database: add stubs for
 * new books, refresh stubs whose Calibre record changed, and drop stubs for
 * books that left Calibre. Downloaded books are the user's and are never
 * touched, and a book the user deleted is not brought back.
 */
export const reconcileCalibreBooks = (
  library: Book[],
  calibreBooks: CalibreBook[],
  libraryKey: string,
  now: number,
): CalibreReconcileResult => {
  const rowsById = new Map<number, Book[]>();
  for (const row of library) {
    if (row.calibre?.libraryKey !== libraryKey) continue;
    rowsById.set(row.calibre.id, [...(rowsById.get(row.calibre.id) ?? []), row]);
  }

  const result = [...library];
  const added: Book[] = [];
  const changed: Book[] = [];
  const removed: Book[] = [];
  // Replacing is by position; looking it up with indexOf would scan the library each time.
  const position = new Map(result.map((row, i) => [row, i]));
  const replace = (old: Book, next: Book) => {
    const at = position.get(old)!;
    result[at] = next;
    position.set(next, at);
  };

  const seen = new Set<number>();
  for (const calibreBook of calibreBooks) {
    seen.add(calibreBook.id);
    const rows = rowsById.get(calibreBook.id);
    if (!rows) {
      const stub = buildCalibreStub(calibreBook, libraryKey, now);
      if (stub) {
        result.push(stub);
        added.push(stub);
      }
      continue;
    }
    const live = rows.find((r) => !r.deletedAt);
    if (!live) {
      // A stub the sync removed comes back with the book; one the user deleted stays deleted.
      if (!rows.every((r) => r.calibre?.removedBySync && !r.downloadedAt)) continue;
      const fresh = buildCalibreStub(calibreBook, libraryKey, now);
      if (!fresh) continue;
      const old = rows.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
      const revived: Book = { ...old, ...fresh, createdAt: old.createdAt, deletedAt: null };
      replace(old, revived);
      added.push(revived);
      continue;
    }
    if (live.downloadedAt) continue;
    if (live.calibre!.lastModified === calibreBook.lastModified) continue;
    const fresh = buildCalibreStub(calibreBook, libraryKey, now);
    if (!fresh) continue;
    const next: Book = {
      ...live,
      title: fresh.title,
      sourceTitle: fresh.sourceTitle,
      author: fresh.author,
      tags: fresh.tags,
      format: fresh.format,
      primaryLanguage: fresh.primaryLanguage,
      metadata: fresh.metadata,
      calibre: fresh.calibre,
      updatedAt: now,
      metadataUpdatedAt: now,
    };
    replace(live, next);
    changed.push(next);
  }

  for (const [id, rows] of rowsById) {
    if (seen.has(id)) continue;
    for (const row of rows) {
      if (row.deletedAt || row.downloadedAt) continue;
      const gone: Book = {
        ...row,
        deletedAt: now,
        updatedAt: now,
        calibre: { ...row.calibre!, removedBySync: true },
      };
      replace(row, gone);
      removed.push(gone);
    }
  }

  return { books: result, added, changed, removed };
};

/** Tombstone every undownloaded Calibre stub except those of `keepLibraryKey`. */
export const dropCalibreStubs = (
  library: Book[],
  keepLibraryKey: string | null,
  now: number,
): Book[] =>
  library.map((book) =>
    isCalibreStub(book) && !book.deletedAt && book.calibre!.libraryKey !== keepLibraryKey
      ? {
          ...book,
          deletedAt: now,
          updatedAt: now,
          calibre: { ...book.calibre!, removedBySync: true },
        }
      : book,
  );
