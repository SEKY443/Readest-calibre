import { describe, expect, it } from 'vitest';
import type { Book } from '@/types/book';
import type { CalibreBook } from '@/services/calibre/calibreLibrary';
import {
  buildCalibreStub,
  calibreStubHash,
  dropCalibreStubs,
  pickBookFormat,
  reconcileCalibreBooks,
} from '@/services/calibre/calibreLibrarySync';

const KEY = 'lib-key';

const dune: CalibreBook = {
  id: 1,
  title: 'Dune',
  authors: ['Frank Herbert'],
  series: 'Dune Chronicles',
  seriesIndex: 1,
  tags: ['Science Fiction'],
  publisher: 'Chilton',
  languages: ['eng'],
  path: 'Frank Herbert/Dune (1)',
  hasCover: true,
  pubdate: '1965-08-01',
  lastModified: 'T1',
  description: '<p>Arrakis</p>',
  identifiers: { isbn: '9780441172719' },
  formats: [
    { format: 'PDF', name: 'Dune' },
    { format: 'EPUB', name: 'Dune - Frank Herbert' },
  ],
};
const notes: CalibreBook = {
  ...dune,
  id: 2,
  title: 'Notes',
  path: 'X/Notes (2)',
  formats: [{ format: 'DJVU', name: 'n' }],
};

describe('pickBookFormat', () => {
  it('prefers EPUB over PDF and ignores formats the reader cannot open', () => {
    expect(pickBookFormat(dune)).toEqual({ format: 'EPUB', name: 'Dune - Frank Herbert' });
    expect(pickBookFormat(notes)).toBeUndefined();
  });
});

describe('buildCalibreStub', () => {
  it("builds a fileless library row carrying Calibre's record", () => {
    const stub = buildCalibreStub(dune, KEY, 1000)!;
    expect(stub.hash).toBe(calibreStubHash(KEY, 1));
    expect(stub.hash).toMatch(/^[a-f0-9]{32}$/);
    expect(stub).toMatchObject({
      format: 'EPUB',
      title: 'Dune',
      author: 'Frank Herbert',
      primaryLanguage: 'en',
      tags: ['Science Fiction'],
      createdAt: 1000,
      calibre: {
        libraryKey: KEY,
        id: 1,
        path: 'Frank Herbert/Dune (1)',
        format: 'EPUB',
        fileName: 'Dune - Frank Herbert',
        lastModified: 'T1',
      },
    });
    expect(stub.downloadedAt).toBeFalsy();
    expect(stub.metadata).toMatchObject({
      series: 'Dune Chronicles',
      seriesIndex: 1,
      publisher: 'Chilton',
    });
  });

  it('skips a book with no format the reader supports', () => {
    expect(buildCalibreStub(notes, KEY, 1000)).toBeNull();
  });
});

describe('reconcileCalibreBooks', () => {
  it('adds a stub for every new Calibre book and is idempotent', () => {
    const first = reconcileCalibreBooks([], [dune, notes], KEY, 1000);
    expect(first.added).toHaveLength(1);
    expect(first.books).toHaveLength(1);
    const second = reconcileCalibreBooks(first.books, [dune, notes], KEY, 2000);
    expect(second.added).toHaveLength(0);
    expect(second.changed).toHaveLength(0);
    expect(second.removed).toHaveLength(0);
  });

  it("updates a stub when Calibre's record changed", () => {
    const { books } = reconcileCalibreBooks([], [dune], KEY, 1000);
    const next = reconcileCalibreBooks(
      books,
      [{ ...dune, title: 'Dune (2nd ed)', lastModified: 'T2' }],
      KEY,
      2000,
    );
    expect(next.changed).toHaveLength(1);
    expect(next.books[0]!.title).toBe('Dune (2nd ed)');
    expect(next.books[0]!.calibre!.lastModified).toBe('T2');
  });

  it('keeps a downloaded book as the user has it', () => {
    const { books } = reconcileCalibreBooks([], [dune], KEY, 1000);
    const downloaded: Book = { ...books[0]!, title: 'My title', downloadedAt: 1500 };
    const next = reconcileCalibreBooks(
      [downloaded],
      [{ ...dune, title: 'Changed', lastModified: 'T2' }],
      KEY,
      2000,
    );
    expect(next.changed).toHaveLength(0);
    expect(next.books[0]!.title).toBe('My title');
  });

  it('keeps the group a stub was filed under', () => {
    const { books } = reconcileCalibreBooks([], [dune], KEY, 1000);
    const grouped: Book = { ...books[0]!, groupId: 'g1', groupName: 'Sci-fi' };
    const next = reconcileCalibreBooks([grouped], [{ ...dune, lastModified: 'T2' }], KEY, 2000);
    expect(next.books[0]).toMatchObject({ groupId: 'g1', groupName: 'Sci-fi' });
  });

  it('drops a stub that left Calibre but never a downloaded book', () => {
    const { books } = reconcileCalibreBooks(
      [],
      [dune, { ...dune, id: 3, path: 'a/b (3)' }],
      KEY,
      1000,
    );
    const downloaded: Book = { ...books[0]!, downloadedAt: 1500 };
    const next = reconcileCalibreBooks([downloaded, books[1]!], [], KEY, 2000);
    expect(next.removed).toHaveLength(1);
    expect(next.books.find((b) => b.hash === books[1]!.hash)!.deletedAt).toBe(2000);
    expect(next.books.find((b) => b.hash === books[0]!.hash)!.deletedAt).toBeFalsy();
  });

  it('does not bring back a book the user deleted', () => {
    const { books } = reconcileCalibreBooks([], [dune], KEY, 1000);
    const deleted: Book = { ...books[0]!, deletedAt: 1500 };
    const next = reconcileCalibreBooks([deleted], [dune], KEY, 2000);
    expect(next.added).toHaveLength(0);
    expect(next.books).toHaveLength(1);
  });

  it('brings the books back when the same library is disconnected and connected again', () => {
    const { books } = reconcileCalibreBooks(
      [],
      [dune, { ...dune, id: 3, path: 'a/b (3)' }],
      KEY,
      1000,
    );
    const disconnected = dropCalibreStubs(books, null, 1500);
    const next = reconcileCalibreBooks(
      disconnected,
      [dune, { ...dune, id: 3, path: 'a/b (3)' }],
      KEY,
      2000,
    );

    const live = next.books.filter((b) => !b.deletedAt);
    expect(live.map((b) => b.hash).sort()).toEqual(books.map((b) => b.hash).sort());
    expect(next.added).toHaveLength(2);
    // The same row comes back; the library does not fill up with copies.
    expect(next.books).toHaveLength(2);
  });

  it('brings a book back when it returns to Calibre after leaving it', () => {
    const { books } = reconcileCalibreBooks([], [dune], KEY, 1000);
    const gone = reconcileCalibreBooks(books, [], KEY, 2000);
    expect(gone.books[0]!.deletedAt).toBe(2000);

    const back = reconcileCalibreBooks(gone.books, [dune], KEY, 3000);
    expect(back.books).toHaveLength(1);
    expect(back.books[0]!.deletedAt).toBeFalsy();
    expect(back.added).toHaveLength(1);
  });

  it('still keeps a stub the user deleted deleted after a disconnect and reconnect', () => {
    const { books } = reconcileCalibreBooks([], [dune], KEY, 1000);
    const deleted: Book = { ...books[0]!, deletedAt: 1200 };
    const disconnected = dropCalibreStubs([deleted], null, 1500);
    const next = reconcileCalibreBooks(disconnected, [dune], KEY, 2000);
    expect(next.added).toHaveLength(0);
    expect(next.books[0]!.deletedAt).toBeTruthy();
  });

  it("leaves local books and other libraries' books alone", () => {
    const local = {
      hash: 'x',
      title: 'Local',
      author: 'A',
      format: 'EPUB',
      createdAt: 1,
      updatedAt: 1,
    } as Book;
    const other = { ...buildCalibreStub(dune, 'other-lib', 1)! };
    const next = reconcileCalibreBooks([local, other], [], KEY, 2000);
    expect(next.books.find((b) => b.hash === 'x')!.deletedAt).toBeFalsy();
    expect(next.books.find((b) => b.hash === other.hash)!.deletedAt).toBeFalsy();
  });
});

describe('dropCalibreStubs', () => {
  it('removes every undownloaded stub except those of the active library', () => {
    const a = buildCalibreStub(dune, 'lib-a', 1)!;
    const b = buildCalibreStub({ ...dune, id: 2 }, 'lib-b', 1)!;
    const downloaded = { ...buildCalibreStub({ ...dune, id: 3 }, 'lib-a', 1)!, downloadedAt: 5 };
    const kept = dropCalibreStubs([a, b, downloaded], 'lib-a', 2000);
    expect(kept.find((x) => x.hash === a.hash)!.deletedAt).toBeFalsy();
    expect(kept.find((x) => x.hash === b.hash)!.deletedAt).toBe(2000);
    expect(kept.find((x) => x.hash === downloaded.hash)!.deletedAt).toBeFalsy();
    const none = dropCalibreStubs([a], null, 3000);
    expect(none[0]!.deletedAt).toBe(3000);
  });
});
