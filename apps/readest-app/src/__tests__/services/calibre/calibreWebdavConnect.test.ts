import { describe, expect, it, vi } from 'vitest';
import type { FileSyncProvider } from '@/services/sync/file/provider';
import type { AppService } from '@/types/system';
import { connectCalibreWebDAV } from '@/services/calibre/calibreWebdavConnect';

const providerWithDb = (hasDb: boolean): FileSyncProvider =>
  ({
    rootPath: '/',
    head: vi.fn(async () => (hasDb ? { size: 5, etag: 'e' } : null)),
  }) as unknown as FileSyncProvider;

const values = {
  serverUrl: ' https://dav.example.com/remote.php/dav/files/me/ ',
  username: ' me ',
  password: 'secret',
  libraryPath: 'Books/Calibre Library/',
};

const appService = {} as AppService;

describe('connectCalibreWebDAV', () => {
  it('verifies metadata.db, keeps the password in the keychain and returns tidy settings', async () => {
    const createProvider = vi.fn(() => providerWithDb(true));
    const setPassword = vi.fn(async () => {});
    const settings = await connectCalibreWebDAV(values, {
      createProvider,
      setPassword,
      appService,
    });

    expect(createProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        serverUrl: 'https://dav.example.com/remote.php/dav/files/me',
        username: 'me',
        password: 'secret',
      }),
    );
    expect(setPassword).toHaveBeenCalledWith('secret');
    expect(settings).toEqual({
      kind: 'webdav',
      webdavUrl: 'https://dav.example.com/remote.php/dav/files/me',
      webdavUsername: 'me',
      libraryPath: '/Books/Calibre Library',
      libraryName: 'Calibre Library',
    });
    // The password never travels in the settings object.
    expect(JSON.stringify(settings)).not.toContain('secret');
  });

  it('does not store the password when the library cannot be found', async () => {
    const setPassword = vi.fn(async () => {});
    await expect(
      connectCalibreWebDAV(values, {
        createProvider: () => providerWithDb(false),
        setPassword,
        appService,
      }),
    ).rejects.toThrow(/metadata\.db/);
    expect(setPassword).not.toHaveBeenCalled();
  });

  it.each([
    ['server URL', { serverUrl: '' }],
    ['username', { username: '  ' }],
    ['password', { password: '' }],
    ['library path', { libraryPath: '' }],
  ])('rejects a missing %s before touching the network', async (_name, patch) => {
    const createProvider = vi.fn(() => providerWithDb(true));
    await expect(
      connectCalibreWebDAV(
        { ...values, ...patch },
        { createProvider, setPassword: vi.fn(), appService },
      ),
    ).rejects.toThrow();
    expect(createProvider).not.toHaveBeenCalled();
  });

  it('accepts the server root as the library folder', async () => {
    const settings = await connectCalibreWebDAV(
      { ...values, libraryPath: ' / ' },
      { createProvider: () => providerWithDb(true), setPassword: vi.fn(), appService },
    );
    expect(settings.libraryPath).toBe('/');
    expect(settings.libraryName).toBe('dav.example.com');
  });

  it('refuses a server URL that is not http(s)', async () => {
    await expect(
      connectCalibreWebDAV(
        { ...values, serverUrl: 'file:///etc' },
        { createProvider: () => providerWithDb(true), setPassword: vi.fn(), appService },
      ),
    ).rejects.toThrow(/http/);
  });

  it('sends the password in the clear only on the home network', async () => {
    const connect = (serverUrl: string) =>
      connectCalibreWebDAV(
        { ...values, serverUrl },
        { createProvider: () => providerWithDb(true), setPassword: vi.fn(), appService },
      );

    for (const url of [
      'http://192.168.1.20:8080',
      'http://10.0.0.5/dav',
      'http://172.20.1.1',
      'http://localhost:8099',
      'http://nas.local/dav',
      'http://100.101.102.103',
    ]) {
      await expect(connect(url)).resolves.toMatchObject({ kind: 'webdav' });
    }
    for (const url of ['http://dav.example.com', 'http://8.8.8.8', 'http://172.32.0.1']) {
      await expect(connect(url)).rejects.toThrow(/https/);
    }
    await expect(connect('https://dav.example.com')).resolves.toMatchObject({ kind: 'webdav' });
  });
});
