import { describe, expect, it } from 'vitest';
import { calibreLibraryKey, isCalibreConfigured } from '@/services/calibre/calibreSettings';

describe('isCalibreConfigured', () => {
  it('needs a Drive folder and database for Google Drive, which is the default source', () => {
    expect(isCalibreConfigured(undefined)).toBe(false);
    expect(isCalibreConfigured({})).toBe(false);
    expect(isCalibreConfigured({ libraryFolderId: 'f' })).toBe(false);
    expect(isCalibreConfigured({ libraryFolderId: 'f', dbFileId: 'd' })).toBe(true);
    expect(isCalibreConfigured({ kind: 'gdrive', libraryFolderId: 'f', dbFileId: 'd' })).toBe(true);
  });

  it('needs a server URL, username and library path for WebDAV', () => {
    const base = { kind: 'webdav' as const, webdavUrl: 'https://dav.test', webdavUsername: 'me' };
    expect(isCalibreConfigured({ ...base })).toBe(false);
    expect(isCalibreConfigured({ ...base, libraryPath: '/Calibre' })).toBe(true);
    expect(isCalibreConfigured({ ...base, libraryPath: '/Calibre', webdavUrl: '' })).toBe(false);
  });
});

describe('calibreLibraryKey', () => {
  it('is stable for one library and differs between libraries and sources', () => {
    const a = { kind: 'webdav' as const, webdavUrl: 'https://dav.test', libraryPath: '/A' };
    const sameA = { ...a };
    const b = { ...a, libraryPath: '/B' };
    const drive = { libraryFolderId: 'f', dbFileId: 'd' };
    expect(calibreLibraryKey(a)).toBe(calibreLibraryKey(sameA));
    expect(calibreLibraryKey(a)).not.toBe(calibreLibraryKey(b));
    expect(calibreLibraryKey(a)).not.toBe(calibreLibraryKey(drive));
  });

  it('is safe to use in a file name', () => {
    expect(
      calibreLibraryKey({ kind: 'webdav', webdavUrl: 'https://x/y z', libraryPath: '/a b' }),
    ).toMatch(/^[a-f0-9]+$/);
  });
});
