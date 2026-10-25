import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '@/types/book';
import type { AppService } from '@/types/system';
import type { CalibreBook } from '@/services/calibre/calibreLibrary';
import { buildCalibreStub } from '@/services/calibre/calibreLibrarySync';
import { importCalibreBook } from '@/services/calibre/importCalibreBook';

const dune: CalibreBook = {
  id: 1,
  title: 'Dune',
  authors: ['Frank Herbert'],
  tags: ['Science Fiction'],
  languages: ['eng'],
  path: 'Frank Herbert/Dune (1)',
  hasCover: true,
  lastModified: 'T1',
  description: '<p>Arrakis</p>',
  identifiers: {},
  formats: [{ format: 'EPUB', name: 'Dune' }],
  series: 'Dune Chronicles',
  seriesIndex: 1,
};

const imported = (over: Partial<Book> = {}): Book =>
  ({
    hash: 'filehash',
    format: 'EPUB',
    title: 'Dune (file)',
    author: 'Embedded Author',
    createdAt: 1,
    updatedAt: 1,
    downloadedAt: 5,
    ...over,
  }) as Book;

const makeApp = (
  book: Book | null,
  coverBytes: ArrayBuffer | null = new Uint8Array([1, 2]).buffer,
) => {
  const written: Record<string, unknown> = {};
  const app = {
    resolveFilePath: vi.fn(async (name: string) => `/cache/${name}`),
    importBook: vi.fn(async (_path: string, library: Book[]) => {
      if (book && !library.includes(book)) library.push(book);
      return book;
    }),
    exists: vi.fn(async (path: string) => path.endsWith('cover.png') && !!coverBytes),
    readFile: vi.fn(async () => coverBytes),
    writeFile: vi.fn(async (path: string, _base: string, body: unknown) => {
      written[path] = body;
    }),
    deleteDir: vi.fn(async () => {}),
    deleteFile: vi.fn(async () => {}),
    computeCoverHash: vi.fn(async () => 'coverhash'),
    generateCoverImageUrl: vi.fn(async () => 'blob:cover'),
    saveLibraryBooks: vi.fn(async () => {}),
  } as unknown as AppService;
  return { app, written };
};

const source = () => ({ downloadFile: vi.fn(async () => {}) });

beforeEach(() => vi.clearAllMocks());

describe('importCalibreBook', () => {
  it("downloads the file, makes Calibre's record the book's, and retires the stub", async () => {
    const stub = { ...buildCalibreStub(dune, 'k', 100)!, groupId: 'g1', groupName: 'Sci-fi' };
    const book = imported();
    const { app, written } = makeApp(book);
    const library: Book[] = [stub];
    const src = source();

    const result = await importCalibreBook({
      appService: app,
      source: src,
      stub,
      ref: 'ref-1',
      library,
    });

    expect(src.downloadFile).toHaveBeenCalledWith(
      'ref-1',
      expect.stringMatching(/\/cache\/.*\.epub$/),
      undefined,
    );
    expect(result).toBe(book);
    expect(result.calibre).toEqual(stub.calibre);
    expect(result).toMatchObject({ title: 'Dune', groupId: 'g1', groupName: 'Sci-fi' });
    expect(result.metadata).toMatchObject({ series: 'Dune Chronicles' });
    // The stub is tombstoned and its folder removed; the downloaded row replaces it.
    expect(stub.deletedAt).toBeTruthy();
    expect(app.deleteDir).toHaveBeenCalledWith(stub.hash, 'Books', true);
    // Calibre's cover wins over the one inside the file.
    expect(written[`${book.hash}/cover.png`]).toBeDefined();
    expect(result.coverHash).toBe('coverhash');
    expect(app.saveLibraryBooks).toHaveBeenCalledWith(library);
  });

  it('keeps the group of a book the user already had when the file was imported before', async () => {
    const stub = { ...buildCalibreStub(dune, 'k', 100)!, groupId: 'g1', groupName: 'Sci-fi' };
    const existing = imported({ groupId: 'mine', groupName: 'Mine' });
    const { app } = makeApp(existing);
    const result = await importCalibreBook({
      appService: app,
      source: source(),
      stub,
      ref: 'r',
      library: [stub, existing],
    });
    expect(result).toMatchObject({ groupId: 'mine', groupName: 'Mine' });
  });

  it('imports straight from the browser without a stub in the library', async () => {
    const stub = buildCalibreStub(dune, 'k', 100)!;
    const { app } = makeApp(imported());
    const library: Book[] = [];
    await importCalibreBook({ appService: app, source: source(), stub, ref: 'r', library });
    expect(stub.deletedAt).toBeFalsy();
    expect(app.deleteDir).not.toHaveBeenCalled();
    expect(library).toHaveLength(1);
  });

  it('fails when the file cannot be imported', async () => {
    const stub = buildCalibreStub(dune, 'k', 100)!;
    const { app } = makeApp(null);
    await expect(
      importCalibreBook({ appService: app, source: source(), stub, ref: 'r', library: [stub] }),
    ).rejects.toThrow();
    expect(stub.deletedAt).toBeFalsy();
  });

  it('deletes the downloaded copy from Cache once the book is imported, or when it fails', async () => {
    const stub = buildCalibreStub(dune, 'k', 100)!;
    const ok = makeApp(imported());
    await importCalibreBook({ appService: ok.app, source: source(), stub, ref: 'r', library: [] });
    expect(ok.app.deleteFile).toHaveBeenCalledWith(
      expect.stringMatching(/^\/cache\/.*\.epub$/),
      'None',
    );

    const bad = makeApp(null);
    await expect(
      importCalibreBook({ appService: bad.app, source: source(), stub, ref: 'r', library: [] }),
    ).rejects.toThrow();
    expect(bad.app.deleteFile).toHaveBeenCalledTimes(1);
  });

  it('adds the book to the library as it is now, not as it was when the download began', async () => {
    const stub = buildCalibreStub(dune, 'k', 100)!;
    const snapshot: Book[] = [stub];
    // While the download ran, the background sync added another stub.
    const added = buildCalibreStub({ ...dune, id: 2, path: 'a/b (2)' }, 'k', 200)!;
    const latest: Book[] = [stub, added];
    const book = imported();
    const { app } = makeApp(book);
    const onLibraryChange = vi.fn();

    await importCalibreBook({
      appService: app,
      source: source(),
      stub,
      ref: 'r',
      library: snapshot,
      getLibrary: () => latest,
      onLibraryChange,
    });

    const next = onLibraryChange.mock.calls.at(-1)![0] as Book[];
    expect(next.map((b) => b.hash).sort()).toEqual([stub.hash, added.hash, book.hash].sort());
    expect(next.find((b) => b.hash === stub.hash)!.deletedAt).toBeTruthy();
    expect(next.find((b) => b.hash === added.hash)!.deletedAt).toBeFalsy();
    expect(app.saveLibraryBooks).toHaveBeenLastCalledWith(next);
  });
});
