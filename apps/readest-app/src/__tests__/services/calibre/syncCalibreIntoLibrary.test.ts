import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '@/types/book';
import type { AppService } from '@/types/system';
import type { CalibreSettings } from '@/types/settings';
import type { CalibreBook } from '@/services/calibre/calibreLibrary';
import type { CalibreSource } from '@/services/calibre/calibreSource';
import { calibreLibraryKey } from '@/services/calibre/calibreSettings';
import { buildCalibreStub } from '@/services/calibre/calibreLibrarySync';
import { syncCalibreIntoLibrary } from '@/services/calibre/syncCalibreIntoLibrary';

const settings: CalibreSettings = {
  kind: 'webdav',
  webdavUrl: 'https://dav.test',
  webdavUsername: 'me',
  libraryPath: '/Calibre',
};
const KEY = calibreLibraryKey(settings);

const book = (id: number, over: Partial<CalibreBook> = {}): CalibreBook => ({
  id,
  title: `Book ${id}`,
  authors: ['A'],
  tags: [],
  languages: ['eng'],
  path: `A/Book ${id} (${id})`,
  hasCover: true,
  lastModified: 'T1',
  identifiers: {},
  formats: [{ format: 'EPUB', name: `Book ${id}` }],
  ...over,
});

const source: CalibreSource = {
  dbStamp: vi.fn(),
  downloadDb: vi.fn(),
  listBookFiles: vi.fn(async () => [{ name: 'cover.jpg', ref: 'c' }]),
  downloadFile: vi.fn(async () => {}),
};

const makeEnv = (library: Book[]) => {
  let current = library;
  const appService = {
    exists: vi.fn(async () => false),
    resolveFilePath: vi.fn(async (n: string) => `/cache/${n}`),
    readFile: vi.fn(async () => new Uint8Array([1]).buffer),
    writeFile: vi.fn(async () => {}),
    deleteFile: vi.fn(async () => {}),
    generateCoverImageUrl: vi.fn(async (b: Book) => `cover://${b.hash}`),
    saveLibraryBooks: vi.fn(async () => {}),
  } as unknown as AppService;
  const setLibrary = vi.fn((next: Book[]) => {
    current = next;
  });
  const setCoverThumbnail = vi.fn();
  return {
    appService,
    setLibrary,
    setCoverThumbnail,
    get library() {
      return current;
    },
  };
};

beforeEach(() => vi.clearAllMocks());

const run = (
  env: ReturnType<typeof makeEnv>,
  calibre: CalibreSettings | undefined,
  books: CalibreBook[],
  src: CalibreSource | null = source,
) =>
  syncCalibreIntoLibrary({
    appService: env.appService,
    calibre,
    getLibrary: () => env.library,
    setLibrary: env.setLibrary,
    setCoverThumbnail: env.setCoverThumbnail,
    buildSource: async () => src,
    loadBooks: async () => books,
    now: () => 5000,
  });

describe('syncCalibreIntoLibrary', () => {
  it('adds a stub per Calibre book, saves the library and fetches their covers', async () => {
    const env = makeEnv([]);
    const summary = await run(env, settings, [book(1), book(2)]);
    expect(summary).toMatchObject({ added: 2, changed: 0, removed: 0 });
    expect(env.library).toHaveLength(2);
    expect(env.appService.saveLibraryBooks).toHaveBeenCalledTimes(1);
    expect(env.setCoverThumbnail).toHaveBeenCalledTimes(2);
  });

  it('does not save when nothing changed', async () => {
    const stub = buildCalibreStub(book(1), KEY, 1)!;
    const env = makeEnv([stub]);
    await run(env, settings, [book(1)]);
    expect(env.setLibrary).not.toHaveBeenCalled();
    expect(env.appService.saveLibraryBooks).not.toHaveBeenCalled();
  });

  it('removes the stubs of a library that is no longer set up', async () => {
    const stub = buildCalibreStub(book(1), 'old-key', 1)!;
    const env = makeEnv([stub]);
    await run(env, undefined, []);
    expect(env.library[0]!.deletedAt).toBe(5000);
    expect(env.appService.saveLibraryBooks).toHaveBeenCalledTimes(1);
  });

  it('keeps the library as it is when the source is unavailable (signed out or offline)', async () => {
    const stub = buildCalibreStub(book(1), KEY, 1)!;
    const env = makeEnv([stub]);
    const summary = await run(env, settings, [], null);
    expect(summary).toBeNull();
    expect(env.library[0]!.deletedAt).toBeFalsy();
  });

  it('keeps the library when reading Calibre fails', async () => {
    const stub = buildCalibreStub(book(1), KEY, 1)!;
    const env = makeEnv([stub]);
    await expect(
      syncCalibreIntoLibrary({
        appService: env.appService,
        calibre: settings,
        getLibrary: () => env.library,
        setLibrary: env.setLibrary,
        setCoverThumbnail: env.setCoverThumbnail,
        buildSource: async () => source,
        loadBooks: async () => {
          throw new Error('offline');
        },
        now: () => 5000,
      }),
    ).rejects.toThrow('offline');
    expect(env.library[0]!.deletedAt).toBeFalsy();
  });
});
