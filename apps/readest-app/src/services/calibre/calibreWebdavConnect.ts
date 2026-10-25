import type { AppService } from '@/types/system';
import type { CalibreSettings, WebDAVSettings } from '@/types/settings';
import { DEFAULT_WEBDAV_SETTINGS } from '@/services/constants';
import { createWebDAVProvider } from '@/services/sync/providers/webdav/WebDAVProvider';
import type { FileSyncProvider } from '@/services/sync/file/provider';
import { setSecureItem } from '@/utils/bridge';
import { CALIBRE_WEBDAV_PASSWORD_KEY } from './buildCalibreSource';
import { createProviderSource } from './calibreSource';

export interface CalibreWebDAVValues {
  serverUrl: string;
  username: string;
  password: string;
  /** The folder that holds metadata.db, relative to the server URL. */
  libraryPath: string;
}

interface ConnectDeps {
  appService: AppService;
  createProvider?: (settings: WebDAVSettings) => FileSyncProvider;
  setPassword?: (password: string) => Promise<void>;
}

const storePassword = async (password: string) => {
  const res = await setSecureItem({ key: CALIBRE_WEBDAV_PASSWORD_KEY, value: password });
  if (!res.success) throw new Error(res.error ?? 'Could not store the password securely');
};

/** Hosts reachable only from a home or private network, where a password over plain http stays inside it. */
const isHomeNetworkHost = (serverUrl: string): boolean => {
  let host: string;
  try {
    host = new URL(serverUrl).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return false;
  }
  return (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host === '::1' ||
    /^(fc|fd|fe80)/.test(host) ||
    /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(
      host,
    )
  );
};

/**
 * Check that a WebDAV server holds a Calibre library at `libraryPath` and, only
 * then, keep the password in the keychain. Returns the settings to save; the
 * password is deliberately not part of them.
 */
export const connectCalibreWebDAV = async (
  values: CalibreWebDAVValues,
  { appService, createProvider = createWebDAVProvider, setPassword = storePassword }: ConnectDeps,
): Promise<CalibreSettings> => {
  const serverUrl = values.serverUrl.trim().replace(/\/+$/, '');
  const username = values.username.trim();
  const rawPath = values.libraryPath.trim();
  const folder = rawPath.replace(/^\/+|\/+$/g, '');
  if (!serverUrl || !username || !values.password || !rawPath) {
    throw new Error('Server URL, username, password and library path are required');
  }
  if (!/^https?:\/\//i.test(serverUrl))
    throw new Error('The server URL must start with http(s)://');
  if (/^http:/i.test(serverUrl) && !isHomeNetworkHost(serverUrl)) {
    throw new Error('Use https:// unless the server is on your home network');
  }

  const libraryPath = `/${folder}`;
  const provider = createProvider({
    ...DEFAULT_WEBDAV_SETTINGS,
    serverUrl,
    username,
    password: values.password,
    rootPath: '/',
  });
  // Throws when metadata.db is not there.
  await createProviderSource({ provider, libraryPath, appService }).dbStamp();

  await setPassword(values.password);
  return {
    kind: 'webdav',
    webdavUrl: serverUrl,
    webdavUsername: username,
    libraryPath,
    libraryName: folder ? folder.split('/').pop() : new URL(serverUrl).hostname,
  };
};
