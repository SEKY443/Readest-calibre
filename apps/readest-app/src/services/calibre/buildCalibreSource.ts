import type { AppService } from '@/types/system';
import type { CalibreSettings } from '@/types/settings';
import { DEFAULT_WEBDAV_SETTINGS } from '@/services/constants';
import { createWebDAVProvider } from '@/services/sync/providers/webdav/WebDAVProvider';
import { getSecureItem } from '@/utils/bridge';
import { buildCalibreDriveClient } from './calibreDriveConnect';
import { createDriveSource, createProviderSource, type CalibreSource } from './calibreSource';
import { isCalibreConfigured } from './calibreSettings';

/** Keychain slot of the WebDAV password; it is never kept in the settings file. */
export const CALIBRE_WEBDAV_PASSWORD_KEY = 'calibre_webdav_password';

/** The configured library's source, or null when not set up or signed out. */
export const buildCalibreSource = async (
  settings: CalibreSettings | undefined,
  appService: AppService,
): Promise<CalibreSource | null> => {
  if (!settings || !isCalibreConfigured(settings)) return null;

  if (settings.kind === 'webdav') {
    const secret = await getSecureItem({ key: CALIBRE_WEBDAV_PASSWORD_KEY });
    if (secret.error || !secret.value) return null;
    const provider = createWebDAVProvider({
      ...DEFAULT_WEBDAV_SETTINGS,
      serverUrl: settings.webdavUrl!,
      username: settings.webdavUsername!,
      password: secret.value,
      rootPath: '/',
    });
    return createProviderSource({ provider, libraryPath: settings.libraryPath!, appService });
  }

  const client = await buildCalibreDriveClient();
  if (!client) return null;
  return createDriveSource({
    client,
    libraryFolderId: settings.libraryFolderId!,
    dbFileId: settings.dbFileId!,
  });
};
