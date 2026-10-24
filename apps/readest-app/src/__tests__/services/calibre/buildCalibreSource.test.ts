import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppService } from '@/types/system';

const getSecureItem = vi.hoisted(() => vi.fn());
const createWebDAVProvider = vi.hoisted(() => vi.fn(() => ({ head: vi.fn(), list: vi.fn() })));
const buildCalibreDriveClient = vi.hoisted(() => vi.fn());

vi.mock('@/utils/bridge', () => ({ getSecureItem }));
vi.mock('@/services/sync/providers/webdav/WebDAVProvider', () => ({ createWebDAVProvider }));
vi.mock('@/services/calibre/calibreDriveConnect', () => ({ buildCalibreDriveClient }));

const { buildCalibreSource } = await import('@/services/calibre/buildCalibreSource');

const appService = {} as AppService;
const webdav = {
  kind: 'webdav' as const,
  webdavUrl: 'https://dav.test',
  webdavUsername: 'me',
  libraryPath: '/Calibre',
};

beforeEach(() => vi.clearAllMocks());

describe('buildCalibreSource', () => {
  it('has no source until a library is configured', async () => {
    expect(await buildCalibreSource(undefined, appService)).toBeNull();
    expect(await buildCalibreSource({}, appService)).toBeNull();
  });

  it('builds a WebDAV source with the password from the keychain', async () => {
    getSecureItem.mockResolvedValue({ value: 'pw' });
    const source = await buildCalibreSource(webdav, appService);
    expect(source).not.toBeNull();
    expect(getSecureItem).toHaveBeenCalledWith({ key: 'calibre_webdav_password' });
    expect(createWebDAVProvider).toHaveBeenCalledWith(
      expect.objectContaining({ serverUrl: 'https://dav.test', username: 'me', password: 'pw' }),
    );
  });

  it('has no WebDAV source when the password is gone from the keychain', async () => {
    getSecureItem.mockResolvedValue({ error: 'not found' });
    expect(await buildCalibreSource(webdav, appService)).toBeNull();
    expect(createWebDAVProvider).not.toHaveBeenCalled();
  });

  it('builds a Google Drive source from the signed-in client', async () => {
    buildCalibreDriveClient.mockResolvedValue({
      fileInfo: vi.fn(),
      listBookFiles: vi.fn(),
      mediaUrl: vi.fn(),
      authHeaders: vi.fn(),
    });
    const source = await buildCalibreSource({ libraryFolderId: 'f', dbFileId: 'd' }, appService);
    expect(source).not.toBeNull();
  });

  it('has no Google Drive source when signed out', async () => {
    buildCalibreDriveClient.mockResolvedValue(null);
    expect(
      await buildCalibreSource({ libraryFolderId: 'f', dbFileId: 'd' }, appService),
    ).toBeNull();
  });
});
