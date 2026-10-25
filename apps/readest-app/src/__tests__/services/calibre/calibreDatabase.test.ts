import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppService } from '@/types/system';
import type { DatabaseService } from '@/types/database';
import type { CalibreSource } from '@/services/calibre/calibreSource';
import { loadCalibreLibrary } from '@/services/calibre/calibreDatabase';

const makeApp = (cached: { exists: boolean; stamp: string }) => {
  const files = new Map<string, string>();
  if (cached.stamp) files.set('calibre_k.stamp', cached.stamp);
  const app = {
    resolveFilePath: vi.fn(async (name: string) => `/cache/${name}`),
    exists: vi.fn(async () => cached.exists),
    readFile: vi.fn(async (name: string) => {
      if (!files.has(name)) throw new Error('missing');
      return files.get(name)!;
    }),
    writeFile: vi.fn(async (name: string, _base: string, body: string) => {
      files.set(name, body);
    }),
  } as unknown as AppService;
  return { app, files };
};

const makeSource = (stamp: string): CalibreSource => ({
  dbStamp: vi.fn(async () => stamp),
  downloadDb: vi.fn(async () => {}),
  listBookFiles: vi.fn(),
  downloadFile: vi.fn(),
});

const db = { close: vi.fn(async () => {}) } as unknown as DatabaseService;
const open = vi.fn(async () => db);
const load = vi.fn(async () => [{ id: 1 }] as never);

beforeEach(() => vi.clearAllMocks());

describe('loadCalibreLibrary', () => {
  it('downloads the database the first time and remembers its stamp', async () => {
    const { app, files } = makeApp({ exists: false, stamp: '' });
    const source = makeSource('S1');
    const books = await loadCalibreLibrary({
      appService: app,
      source,
      libraryKey: 'k',
      openDb: open,
      loadBooks: load,
    });
    expect(source.downloadDb).toHaveBeenCalledWith('/cache/calibre_k.db');
    expect(files.get('calibre_k.stamp')).toBe('S1');
    expect(open).toHaveBeenCalledWith('sqlite:/cache/calibre_k.db');
    expect(books).toEqual([{ id: 1 }]);
  });

  it('reuses the cached database while its stamp is unchanged', async () => {
    const { app } = makeApp({ exists: true, stamp: 'S1' });
    const source = makeSource('S1');
    await loadCalibreLibrary({
      appService: app,
      source,
      libraryKey: 'k',
      openDb: open,
      loadBooks: load,
    });
    expect(source.downloadDb).not.toHaveBeenCalled();
  });

  it('downloads again when the library changed', async () => {
    const { app, files } = makeApp({ exists: true, stamp: 'S1' });
    const source = makeSource('S2');
    await loadCalibreLibrary({
      appService: app,
      source,
      libraryKey: 'k',
      openDb: open,
      loadBooks: load,
    });
    expect(source.downloadDb).toHaveBeenCalledTimes(1);
    expect(files.get('calibre_k.stamp')).toBe('S2');
  });

  it('closes the database even when reading it fails', async () => {
    const { app } = makeApp({ exists: true, stamp: 'S1' });
    await expect(
      loadCalibreLibrary({
        appService: app,
        source: makeSource('S1'),
        libraryKey: 'k',
        openDb: open,
        loadBooks: vi.fn(async () => {
          throw new Error('bad db');
        }),
      }),
    ).rejects.toThrow('bad db');
    expect(db.close).toHaveBeenCalledTimes(1);
  });

  it('lets two loads of the same library share one download instead of writing the file twice', async () => {
    const { app } = makeApp({ exists: false, stamp: '' });
    let finish: () => void = () => {};
    const source = makeSource('S1');
    vi.mocked(source.downloadDb).mockImplementation(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const params = { appService: app, source, libraryKey: 'k', openDb: open, loadBooks: load };

    const first = loadCalibreLibrary(params);
    const second = loadCalibreLibrary(params);
    await vi.waitFor(() => expect(source.downloadDb).toHaveBeenCalled());
    finish();

    expect(await first).toEqual(await second);
    expect(source.downloadDb).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('loads again after a load has finished', async () => {
    const { app } = makeApp({ exists: true, stamp: 'S1' });
    const params = {
      appService: app,
      source: makeSource('S1'),
      libraryKey: 'k',
      openDb: open,
      loadBooks: load,
    };
    await loadCalibreLibrary(params);
    await loadCalibreLibrary(params);
    expect(open).toHaveBeenCalledTimes(2);
  });
});
