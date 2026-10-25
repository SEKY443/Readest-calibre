import { describe, expect, it, vi } from 'vitest';
import { createCalibreDriveClient } from '@/services/calibre/calibreDriveClient';

type Row = { id: string; name: string; mimeType?: string; parents?: string[] };

const FOLDER = 'application/vnd.google-apps.folder';

/** A fake Drive: answers `files.list` queries from an in-memory tree. */
const fakeDrive = (rows: Row[]) => {
  const fetchFn = vi.fn(async (input: string, _init: RequestInit) => {
    const url = new URL(input);
    const byId = /\/files\/([^/?]+)$/.exec(url.pathname)?.[1];
    if (byId) return new Response(JSON.stringify(rows.find((r) => r.id === byId)), { status: 200 });
    const q = url.searchParams.get('q') ?? '';
    const named = /name = '((?:[^'\\]|\\.)*)'/.exec(q)?.[1]?.replace(/\\(.)/g, '$1');
    const parent = /'([^']+)' in parents/.exec(q)?.[1];
    const files = rows.filter(
      (r) => (named === undefined || r.name === named) && (!parent || r.parents?.includes(parent)),
    );
    return new Response(JSON.stringify({ files }), { status: 200 });
  });
  return fetchFn;
};

const tree: Row[] = [
  { id: 'lib', name: 'Calibre Library', mimeType: FOLDER },
  { id: 'db', name: 'metadata.db', parents: ['lib'] },
  { id: 'a1', name: 'Frank Herbert', mimeType: FOLDER, parents: ['lib'] },
  { id: 'b1', name: 'Dune (1)', mimeType: FOLDER, parents: ['a1'] },
  { id: 'c1', name: 'cover.jpg', parents: ['b1'] },
  { id: 'f1', name: 'Dune - Frank Herbert.epub', parents: ['b1'] },
];

describe('createCalibreDriveClient', () => {
  it('finds libraries by locating metadata.db and naming its parent folder', async () => {
    const fetchFn = fakeDrive(tree);
    const client = createCalibreDriveClient({ fetchFn, getAccessToken: async () => 'tok' });
    expect(await client.findLibraries()).toEqual([
      { folderId: 'lib', name: 'Calibre Library', dbFileId: 'db' },
    ]);
    // Every request is authorised with the bearer token.
    expect(
      fetchFn.mock.calls.every(
        ([, init]) => (init.headers as Record<string, string>)['Authorization'] === 'Bearer tok',
      ),
    ).toBe(true);
  });

  it('keeps asking for libraries until Drive has no more pages', async () => {
    const folderNames: Record<string, string> = { f1: 'Library One', f2: 'Library Two' };
    const fetchFn = vi.fn(async (input: string) => {
      const url = new URL(input);
      const byId = /\/files\/([^/?]+)$/.exec(url.pathname)?.[1];
      if (byId) return new Response(JSON.stringify({ name: folderNames[byId] }), { status: 200 });
      const second = url.searchParams.get('pageToken') === 'next';
      const body = second
        ? { files: [{ id: 'db2', parents: ['f2'] }] }
        : { files: [{ id: 'db1', parents: ['f1'] }], nextPageToken: 'next' };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const client = createCalibreDriveClient({ fetchFn, getAccessToken: async () => 't' });
    expect((await client.findLibraries()).map((l) => l.name)).toEqual([
      'Library One',
      'Library Two',
    ]);
  });

  it('resolves a book folder from its Calibre path and lists its files', async () => {
    const client = createCalibreDriveClient({
      fetchFn: fakeDrive(tree),
      getAccessToken: async () => 't',
    });
    const files = await client.listBookFiles('lib', 'Frank Herbert/Dune (1)');
    expect(files.map((f) => f.name)).toEqual(['cover.jpg', 'Dune - Frank Herbert.epub']);
  });

  it('caches folder lookups so a second book by the same author skips the author query', async () => {
    const fetchFn = fakeDrive([
      ...tree,
      { id: 'b2', name: 'Dune Messiah (2)', mimeType: FOLDER, parents: ['a1'] },
    ]);
    const client = createCalibreDriveClient({ fetchFn, getAccessToken: async () => 't' });
    await client.listBookFiles('lib', 'Frank Herbert/Dune (1)');
    const callsAfterFirst = fetchFn.mock.calls.length;
    await client.listBookFiles('lib', 'Frank Herbert/Dune Messiah (2)');
    // book-folder lookup + children listing only; the author folder is cached.
    expect(fetchFn.mock.calls.length - callsAfterFirst).toBe(2);
  });

  it('matches a folder whose name differs only in Unicode normalisation', async () => {
    const nfd = 'Renée Author';
    const nfc = 'Renée Author';
    const client = createCalibreDriveClient({
      fetchFn: fakeDrive([
        { id: 'a', name: nfd, mimeType: FOLDER, parents: ['lib'] },
        { id: 'b', name: 'Book (3)', mimeType: FOLDER, parents: ['a'] },
        { id: 'f', name: 'x.epub', parents: ['b'] },
      ]),
      getAccessToken: async () => 't',
    });
    const files = await client.listBookFiles('lib', `${nfc}/Book (3)`);
    expect(files.map((f) => f.name)).toEqual(['x.epub']);
  });

  it('lists a parent once for its decomposed-name folders instead of once per author', async () => {
    const nfd = (name: string) => name.normalize('NFD');
    const fetchFn = fakeDrive([
      { id: 'a', name: nfd('Renée Author'), mimeType: FOLDER, parents: ['lib'] },
      { id: 'b', name: 'Book (3)', mimeType: FOLDER, parents: ['a'] },
      { id: 'f', name: 'x.epub', parents: ['b'] },
      { id: 'a2', name: nfd('Zoë Writer'), mimeType: FOLDER, parents: ['lib'] },
      { id: 'b2', name: 'Other (4)', mimeType: FOLDER, parents: ['a2'] },
      { id: 'f2', name: 'y.epub', parents: ['b2'] },
    ]);
    const client = createCalibreDriveClient({ fetchFn, getAccessToken: async () => 't' });

    await client.listBookFiles('lib', 'Renée Author/Book (3)');
    await client.listBookFiles('lib', 'Zoë Writer/Other (4)');
    await client.listBookFiles('lib', 'Renée Author/Book (3)');

    const listingsOfLib = fetchFn.mock.calls.filter(([url]) => {
      const q = new URL(url).searchParams.get('q') ?? '';
      return q.includes("'lib' in parents") && !q.includes('name =');
    });
    expect(listingsOfLib).toHaveLength(1);
  });

  it('returns no files when the book folder is missing', async () => {
    const client = createCalibreDriveClient({
      fetchFn: fakeDrive(tree),
      getAccessToken: async () => 't',
    });
    expect(await client.listBookFiles('lib', 'Nobody/Nothing (9)')).toEqual([]);
  });
});
