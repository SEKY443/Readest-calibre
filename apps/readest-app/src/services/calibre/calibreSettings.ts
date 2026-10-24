import { md5 } from '@/utils/md5';
import type { CalibreSettings } from '@/types/settings';

export const isCalibreConfigured = (settings: CalibreSettings | undefined): boolean => {
  if (!settings) return false;
  if (settings.kind === 'webdav') {
    return !!(settings.webdavUrl && settings.webdavUsername && settings.libraryPath);
  }
  return !!(settings.libraryFolderId && settings.dbFileId);
};

/** A file-name-safe key for one library, used to cache its database. */
export const calibreLibraryKey = (settings: CalibreSettings): string =>
  md5(
    settings.kind === 'webdav'
      ? `webdav|${settings.webdavUrl}|${settings.libraryPath}`
      : `gdrive|${settings.libraryFolderId}|${settings.dbFileId}`,
  );
