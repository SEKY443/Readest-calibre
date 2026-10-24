/**
 * Sign-in for browsing a Calibre library in Google Drive. Reuses the Drive
 * OAuth client and platform runners, but asks for the read-only Drive scope
 * (the sync backend's `drive.file` scope cannot see files Readest did not
 * create) and keeps its own keychain slot, so connecting or disconnecting here
 * never touches Drive sync.
 */
import { isTauriAppPlatform } from '@/services/environment';
import { createGoogleDriveAuth } from '@/services/sync/providers/gdrive/googleDriveAuth';
import {
  getGoogleClientId,
  resolveFetch,
} from '@/services/sync/providers/gdrive/buildGoogleDriveProvider';
import { resolveOAuthRunner } from '@/services/sync/providers/gdrive/googleDriveConnect';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  type ConnectGoogleDriveResult,
} from '@/services/sync/providers/gdrive/connectGoogleDrive';
import { createKeychainTokenPersistence } from '@/services/sync/providers/oauth/keychainTokenStore';
import { createCalibreDriveClient, type CalibreDriveClient } from './calibreDriveClient';

export const CALIBRE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
export const CALIBRE_DRIVE_TOKEN_KEY = 'calibre_gdrive_token_set';

/** False off-Tauri: the refresh token needs the OS keychain, and web has none. */
export const isCalibreDriveSupported = (): boolean => isTauriAppPlatform();

const persistence = () => createKeychainTokenPersistence(CALIBRE_DRIVE_TOKEN_KEY, 'Calibre Drive');

export const runCalibreDriveConnect = async (): Promise<ConnectGoogleDriveResult> => {
  const clientId = getGoogleClientId();
  if (!clientId) throw new Error('Google Drive is not configured in this build');
  const store = await persistence();
  if (!store) throw new Error('Calibre on Google Drive requires secure storage');
  return connectGoogleDrive({
    clientId,
    fetchFn: resolveFetch(),
    persistence: store,
    runOAuth: resolveOAuthRunner(),
    scope: CALIBRE_DRIVE_SCOPE,
  });
};

export const runCalibreDriveDisconnect = async (): Promise<void> => {
  const store = await persistence();
  if (store) await disconnectGoogleDrive(store);
};

/** A client bound to the stored token, or null when not connected / unsupported. */
export const buildCalibreDriveClient = async (): Promise<CalibreDriveClient | null> => {
  const clientId = getGoogleClientId();
  const store = await persistence();
  if (!clientId || !store) return null;
  const fetchFn = resolveFetch();
  const auth = createGoogleDriveAuth({ clientId, fetchFn, persistence: store });
  return createCalibreDriveClient({ fetchFn, getAccessToken: () => auth.getAccessToken() });
};
