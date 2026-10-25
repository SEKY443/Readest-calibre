import { describe, expect, it, vi } from 'vitest';
import type { AppService } from '@/types/system';
import type { CalibreSource } from '@/services/calibre/calibreSource';
import { downloadCalibreCover } from '@/services/calibre/calibreCovers';

const makeApp = () =>
  ({ deleteFile: vi.fn(async () => {}) }) as unknown as AppService & {
    deleteFile: ReturnType<typeof vi.fn>;
  };

const makeSource = (over: Partial<CalibreSource> = {}): CalibreSource => ({
  dbStamp: vi.fn(),
  downloadDb: vi.fn(),
  listBookFiles: vi.fn(async () => [
    { name: 'Dune.epub', ref: 'e' },
    { name: 'cover.jpg', ref: 'c' },
  ]),
  downloadFile: vi.fn(async () => {}),
  ...over,
});

describe('downloadCalibreCover', () => {
  it("downloads the book folder's cover.jpg to the given path", async () => {
    const source = makeSource();
    await downloadCalibreCover(makeApp(), source, 'A/Dune (1)', '/cache/c.jpg');
    expect(source.listBookFiles).toHaveBeenCalledWith('A/Dune (1)');
    expect(source.downloadFile).toHaveBeenCalledWith('c', '/cache/c.jpg');
  });

  it('removes the partial file when the download fails, so it is not mistaken for a cover', async () => {
    const app = makeApp();
    const source = makeSource({
      downloadFile: vi.fn(async () => {
        throw new Error('connection lost');
      }),
    });
    await expect(downloadCalibreCover(app, source, 'A/Dune (1)', '/cache/c.jpg')).rejects.toThrow(
      'connection lost',
    );
    expect(app.deleteFile).toHaveBeenCalledWith('/cache/c.jpg', 'None');
  });

  it('fails clearly when the folder has no cover', async () => {
    const source = makeSource({ listBookFiles: vi.fn(async () => []) });
    await expect(downloadCalibreCover(makeApp(), source, 'A/B (2)', '/x')).rejects.toThrow(
      /No cover\.jpg for A\/B \(2\)/,
    );
  });
});
