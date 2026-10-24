import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '@/types/book';
import type { AppService } from '@/types/system';
import type { CalibreSettings } from '@/types/settings';
import type { CalibreSource } from '@/services/calibre/calibreSource';

const importCalibreBook = vi.hoisted(() => vi.fn());
vi.mock('@/services/calibre/importCalibreBook', () => ({ importCalibreBook }));

const { downloadCalibreStub } = await import('@/services/calibre/downloadCalibreStub');

const stub = {
  hash: 'stub',
  calibre: { libraryKey: 'k', id: 1, path: 'A/B (1)', format: 'EPUB', fileName: 'B - A' },
} as unknown as Book;
const settings: CalibreSettings = { libraryFolderId: 'f', dbFileId: 'd' };
const appService = {} as AppService;

const sourceWith = (names: string[]): CalibreSource => ({
  dbStamp: vi.fn(),
  downloadDb: vi.fn(),
  listBookFiles: vi.fn(async () => names.map((name) => ({ name, ref: `ref:${name}` }))),
  downloadFile: vi.fn(),
});

beforeEach(() => vi.clearAllMocks());

describe('downloadCalibreStub', () => {
  it('finds the file named in the stub and imports it', async () => {
    const source = sourceWith(['cover.jpg', 'B - A.EPUB']);
    importCalibreBook.mockResolvedValue({ hash: 'real' });
    const result = await downloadCalibreStub({
      appService,
      calibre: settings,
      stub,
      library: [],
      buildSource: async () => source,
    });
    expect(source.listBookFiles).toHaveBeenCalledWith('A/B (1)');
    expect(importCalibreBook).toHaveBeenCalledWith(
      expect.objectContaining({ stub, ref: 'ref:B - A.EPUB' }),
    );
    expect(result).toEqual({ hash: 'real' });
  });

  it('says so when the library cannot be reached', async () => {
    await expect(
      downloadCalibreStub({
        appService,
        calibre: settings,
        stub,
        library: [],
        buildSource: async () => null,
      }),
    ).rejects.toThrow(/Calibre/);
  });

  it("says so when the book's file is no longer in Calibre", async () => {
    await expect(
      downloadCalibreStub({
        appService,
        calibre: settings,
        stub,
        library: [],
        buildSource: async () => sourceWith(['cover.jpg']),
      }),
    ).rejects.toThrow(/not found/i);
    expect(importCalibreBook).not.toHaveBeenCalled();
  });
});
