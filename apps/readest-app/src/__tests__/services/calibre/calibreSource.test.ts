import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileEntry, FileSyncProvider } from '@/services/sync/file/provider';
import type { AppService } from '@/types/system';

const tauriDownload = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('@/utils/transfer', async (orig) => ({
  ...(await orig<typeof import('@/utils/transfer')>()),
  tauriDownload,
}));

const { createDriveSource, createProviderSource } = await import(
  '@/services/calibre/calibreSource'
);

const dir = (path: string): FileEntry => ({
  name: path.split('/').pop()!,
  path,
  isDirectory: true,
});
const file = (path: string, size = 1): FileEntry => ({
  name: path.split('/').pop()!,
  path,
  isDirectory: false,
  size,
});

/** A provider over an in-memory tree: `{ '/dir': [entries] }`. */
const fakeProvider = (
  tree: Record<string, FileEntry[]>,
  files: Record<string, ArrayBuffer> = {},
) => {
  const list = vi.fn(async (path: string) => {
    const entries = tree[path];
    if (!entries) throw Object.assign(new Error('missing'), { code: 'NOT_FOUND' });
    return entries;
  });
  const provider: FileSyncProvider = {
    rootPath: '/',
    readText: async () => null,
    readBinary: vi.fn(async (path: string) => files[path] ?? null),
    head: vi.fn(async (path: string) =>
      path === '/Lib/metadata.db' ? { size: 10, etag: '"abc"' } : null,
    ),
    list,
    writeText: async () => {},
    writeBinary: async () => {},
    ensureDir: async () => {},
    deleteDir: async () => {},
  };
  return { provider, list };
};

const appService = { writeFile: vi.fn(async () => {}) } as unknown as AppService;

beforeEach(() => vi.clearAllMocks());

describe('createProviderSource (WebDAV-style providers)', () => {
  const tree = {
    '/Lib/Frank Herbert/Dune (1)': [
      file('/Lib/Frank Herbert/Dune (1)/cover.jpg'),
      file('/Lib/Frank Herbert/Dune (1)/Dune - Frank Herbert.epub'),
    ],
    '/Lib/Frank Herbert': [dir('/Lib/Frank Herbert/Dune (1)')],
    '/Lib': [dir('/Lib/Frank Herbert')],
  };

  it('stamps the database with its etag and size', async () => {
    const { provider } = fakeProvider(tree);
    const source = createProviderSource({ provider, libraryPath: '/Lib', appService });
    expect(await source.dbStamp()).toBe('"abc":10');
  });

  it('fails clearly when the library has no metadata.db', async () => {
    const { provider } = fakeProvider(tree);
    const source = createProviderSource({ provider, libraryPath: '/Other', appService });
    await expect(source.dbStamp()).rejects.toThrow(/metadata\.db/);
  });

  it('lists a book folder by its Calibre path', async () => {
    const { provider } = fakeProvider(tree);
    const source = createProviderSource({ provider, libraryPath: '/Lib', appService });
    const files = await source.listBookFiles('Frank Herbert/Dune (1)');
    expect(files).toEqual([
      { name: 'cover.jpg', ref: '/Lib/Frank Herbert/Dune (1)/cover.jpg' },
      {
        name: 'Dune - Frank Herbert.epub',
        ref: '/Lib/Frank Herbert/Dune (1)/Dune - Frank Herbert.epub',
      },
    ]);
  });

  it('matches folders whose names differ only in Unicode normalisation', async () => {
    const nfd = 'Renée Author';
    const nfc = 'Renée Author';
    const { provider } = fakeProvider({
      '/Lib': [dir(`/Lib/${nfd}`)],
      [`/Lib/${nfd}`]: [dir(`/Lib/${nfd}/Book (3)`)],
      [`/Lib/${nfd}/Book (3)`]: [file(`/Lib/${nfd}/Book (3)/x.epub`)],
    });
    const source = createProviderSource({ provider, libraryPath: '/Lib', appService });
    const files = await source.listBookFiles(`${nfc}/Book (3)`);
    expect(files.map((f) => f.name)).toEqual(['x.epub']);
  });

  it('lists the library folder once while matching several decomposed author names', async () => {
    const a = 'Renée Author'.normalize('NFD');
    const b = 'Zoë Writer'.normalize('NFD');
    const { provider, list } = fakeProvider({
      '/Lib': [dir(`/Lib/${a}`), dir(`/Lib/${b}`)],
      [`/Lib/${a}`]: [dir(`/Lib/${a}/Book (3)`)],
      [`/Lib/${a}/Book (3)`]: [file(`/Lib/${a}/Book (3)/x.epub`)],
      [`/Lib/${b}`]: [dir(`/Lib/${b}/Other (4)`)],
      [`/Lib/${b}/Other (4)`]: [file(`/Lib/${b}/Other (4)/y.epub`)],
    });
    const source = createProviderSource({ provider, libraryPath: '/Lib', appService });

    await source.listBookFiles('Renée Author/Book (3)');
    await source.listBookFiles('Zoë Writer/Other (4)');
    await source.listBookFiles('Renée Author/Book (3)');

    expect(list.mock.calls.filter(([path]) => path === '/Lib')).toHaveLength(1);
    expect(list.mock.calls.filter(([path]) => path === `/Lib/${a}`)).toHaveLength(1);
  });

  it('returns no files for a missing book folder', async () => {
    const { provider } = fakeProvider(tree);
    const source = createProviderSource({ provider, libraryPath: '/Lib', appService });
    expect(await source.listBookFiles('Nobody/Nothing (9)')).toEqual([]);
  });

  it('streams a download to disk when the provider can', async () => {
    const { provider } = fakeProvider(tree);
    const downloadStream = vi.fn(async () => true);
    const source = createProviderSource({
      provider: { ...provider, downloadStream },
      libraryPath: '/Lib',
      appService,
    });
    await source.downloadFile('/Lib/a.epub', '/cache/a.epub');
    expect(downloadStream).toHaveBeenCalledWith('/Lib/a.epub', '/cache/a.epub', undefined);
  });

  it('falls back to a buffered read when the provider cannot stream', async () => {
    const bytes = new Uint8Array([1, 2, 3]).buffer;
    const { provider } = fakeProvider(tree, { '/Lib/a.epub': bytes });
    const source = createProviderSource({ provider, libraryPath: '/Lib', appService });
    await source.downloadFile('/Lib/a.epub', '/cache/a.epub');
    expect(appService.writeFile).toHaveBeenCalledWith('/cache/a.epub', 'None', bytes);
  });

  it('throws when the file is gone', async () => {
    const { provider } = fakeProvider(tree);
    const source = createProviderSource({ provider, libraryPath: '/Lib', appService });
    await expect(source.downloadFile('/Lib/nope.epub', '/cache/n.epub')).rejects.toThrow();
  });
});

describe('createDriveSource', () => {
  const client = {
    fileInfo: vi.fn(async () => ({ id: 'db', name: 'metadata.db', modifiedTime: 'T1' })),
    listBookFiles: vi.fn(async () => [{ id: 'c1', name: 'cover.jpg' }]),
    mediaUrl: (id: string) => `https://drive.test/${id}`,
    authHeaders: vi.fn(async () => ({ Authorization: 'Bearer t' })),
    findLibraries: vi.fn(),
  };

  it("stamps the database with Drive's modified time", async () => {
    const source = createDriveSource({ client, libraryFolderId: 'lib', dbFileId: 'db' });
    expect(await source.dbStamp()).toBe('T1');
  });

  it('exposes Drive files as name + id refs', async () => {
    const source = createDriveSource({ client, libraryFolderId: 'lib', dbFileId: 'db' });
    expect(await source.listBookFiles('A/B (1)')).toEqual([{ name: 'cover.jpg', ref: 'c1' }]);
    expect(client.listBookFiles).toHaveBeenCalledWith('lib', 'A/B (1)');
  });

  it('downloads with the bearer token', async () => {
    const source = createDriveSource({ client, libraryFolderId: 'lib', dbFileId: 'db' });
    await source.downloadFile('c1', '/cache/c.jpg');
    expect(tauriDownload).toHaveBeenCalledWith(
      'https://drive.test/c1',
      '/cache/c.jpg',
      undefined,
      { Authorization: 'Bearer t' },
      undefined,
      true,
    );
  });

  it('downloads the database from its file id', async () => {
    const source = createDriveSource({ client, libraryFolderId: 'lib', dbFileId: 'db' });
    await source.downloadDb('/cache/db');
    expect(tauriDownload).toHaveBeenCalledWith(
      'https://drive.test/db',
      '/cache/db',
      undefined,
      { Authorization: 'Bearer t' },
      undefined,
      true,
    );
  });
});
