import clsx from 'clsx';
import React, { useEffect, useState } from 'react';
import { useAppRouter } from '@/hooks/useAppRouter';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { saveSysSettings } from '@/helpers/settings';
import { eventDispatcher } from '@/utils/event';
import { clearSecureItem } from '@/utils/bridge';
import {
  buildCalibreDriveClient,
  runCalibreDriveConnect,
  runCalibreDriveDisconnect,
} from '@/services/calibre/calibreDriveConnect';
import type { CalibreLibraryFolder } from '@/services/calibre/calibreDriveClient';
import { CALIBRE_WEBDAV_PASSWORD_KEY } from '@/services/calibre/buildCalibreSource';
import { connectCalibreWebDAV } from '@/services/calibre/calibreWebdavConnect';
import { isCalibreConfigured } from '@/services/calibre/calibreSettings';
import { BoxedList, NavigationRow, SettingsInput, SettingsRow, Tips } from '../primitives';

const disconnectButtonClass = clsx(
  'eink-bordered',
  'h-10 rounded-lg px-4 text-sm font-medium',
  'text-error hover:bg-error/10',
  'transition-colors duration-150',
  'focus-visible:ring-error/40 focus-visible:outline-hidden focus-visible:ring-2',
);

const primaryButtonClass = clsx(
  'btn btn-contrast',
  'h-10 min-h-10 rounded-lg border-0 px-5 text-sm font-medium',
  'focus-visible:ring-base-content/40 focus-visible:outline-hidden focus-visible:ring-2',
);

type SourceKind = 'gdrive' | 'webdav';

const toast = (type: 'info' | 'error', message: string) =>
  eventDispatcher.dispatch('toast', { type, message });

/** Sign in to Google Drive (read-only) and pick the folder that holds metadata.db. */
const DriveSetup: React.FC = () => {
  const _ = useTranslation();
  const { envConfig } = useEnv();
  const stored = useSettingsStore((s) => s.settings.calibre);
  const isConnected = !!stored?.accountLabel;
  const [isConnecting, setIsConnecting] = useState(false);
  const [libraries, setLibraries] = useState<CalibreLibraryFolder[] | null>(null);

  useEffect(() => {
    if (!isConnected) return;
    let cancelled = false;
    (async () => {
      try {
        const client = await buildCalibreDriveClient();
        const found = (await client?.findLibraries()) ?? [];
        if (!cancelled) setLibraries(found);
      } catch (e) {
        console.warn('[calibre] library search failed', e);
        if (!cancelled) setLibraries([]);
        toast('error', _('Failed to load'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isConnected, _]);

  const handleConnect = async () => {
    if (isConnecting) return;
    setIsConnecting(true);
    try {
      const { accountLabel } = await runCalibreDriveConnect();
      await saveSysSettings(envConfig, 'calibre', {
        kind: 'gdrive',
        accountLabel: accountLabel ?? _('Connected'),
      });
      // The password of the WebDAV library this replaces has no use any more.
      if (stored?.kind === 'webdav') {
        await clearSecureItem({ key: CALIBRE_WEBDAV_PASSWORD_KEY }).catch(() => undefined);
      }
      toast('info', _('Connected'));
    } catch (e) {
      console.warn('[calibre] connect failed', e);
      toast('error', _('Failed to connect'));
    } finally {
      setIsConnecting(false);
    }
  };

  if (!isConnected) {
    return (
      <div className='space-y-5'>
        <div className='flex justify-end pt-1'>
          <button
            type='button'
            onClick={handleConnect}
            disabled={isConnecting}
            className={clsx(primaryButtonClass, isConnecting && 'opacity-60')}
          >
            {isConnecting ? (
              <>
                <span className='loading loading-spinner loading-sm' />
                {_('Waiting for sign-in…')}
              </>
            ) : (
              _('Connect')
            )}
          </button>
        </div>
        <Tips>
          <li>{_('Sign-in opens in your browser.')}</li>
          <li>
            {_('Readest gets read-only access to your Google Drive to find your Calibre library.')}
          </li>
        </Tips>
      </div>
    );
  }

  if (libraries === null) {
    return (
      <div className='flex justify-center py-6'>
        <span className='loading loading-spinner loading-md' />
      </div>
    );
  }
  if (libraries.length === 0) {
    return (
      <Tips>
        <li>{_('No Calibre library found. Look for a folder that contains metadata.db.')}</li>
      </Tips>
    );
  }
  return (
    <BoxedList title={_('Choose a Calibre library')}>
      {libraries.map((library) => (
        <NavigationRow
          key={library.dbFileId}
          title={library.name}
          onClick={() =>
            saveSysSettings(envConfig, 'calibre', {
              kind: 'gdrive',
              accountLabel: stored?.accountLabel,
              libraryFolderId: library.folderId,
              libraryName: library.name,
              dbFileId: library.dbFileId,
            })
          }
        />
      ))}
    </BoxedList>
  );
};

/** Point the app at a Calibre folder on a WebDAV server (NAS, Nextcloud, …). */
const WebDAVSetup: React.FC = () => {
  const _ = useTranslation();
  const { envConfig, appService } = useEnv();
  const stored = useSettingsStore((s) => s.settings.calibre);
  const [serverUrl, setServerUrl] = useState(stored?.webdavUrl ?? '');
  const [username, setUsername] = useState(stored?.webdavUsername ?? '');
  const [password, setPassword] = useState('');
  const [libraryPath, setLibraryPath] = useState(stored?.libraryPath ?? '');
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    if (isSaving || !appService) return;
    setIsSaving(true);
    try {
      const settings = await connectCalibreWebDAV(
        { serverUrl, username, password, libraryPath },
        { appService },
      );
      await saveSysSettings(envConfig, 'calibre', settings);
      // Likewise the Google Drive sign-in, which holds a refresh token.
      if (stored && stored.kind !== 'webdav' && stored.accountLabel) {
        await runCalibreDriveDisconnect().catch(() => undefined);
      }
      toast('info', _('Connected'));
    } catch (e) {
      console.warn('[calibre] WebDAV connect failed', e);
      toast(
        'error',
        e instanceof Error && e.message.startsWith('Use https')
          ? _('Use https:// unless the server is on your home network')
          : _('Could not find metadata.db there. Check the address, login and folder.'),
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className='space-y-5'>
      <BoxedList>
        <SettingsRow label={_('Server URL')}>
          <SettingsInput
            type='url'
            inputMode='url'
            autoCapitalize='none'
            autoCorrect='off'
            placeholder='https://dav.example.com/remote.php/dav/files/me'
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
          />
        </SettingsRow>
        <SettingsRow label={_('Username')}>
          <SettingsInput
            autoCapitalize='none'
            autoCorrect='off'
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </SettingsRow>
        <SettingsRow label={_('Password')}>
          <SettingsInput
            type='password'
            autoComplete='off'
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </SettingsRow>
        <SettingsRow label={_('Library folder')} description={_('The folder with metadata.db')}>
          <SettingsInput
            autoCapitalize='none'
            autoCorrect='off'
            placeholder='/Calibre Library'
            value={libraryPath}
            onChange={(e) => setLibraryPath(e.target.value)}
          />
        </SettingsRow>
      </BoxedList>
      <div className='flex justify-end'>
        <button
          type='button'
          onClick={handleSave}
          disabled={isSaving}
          className={clsx(primaryButtonClass, isSaving && 'opacity-60')}
        >
          {isSaving ? <span className='loading loading-spinner loading-sm' /> : _('Save')}
        </button>
      </div>
      <Tips>
        <li>{_('Use https when the server is outside your home network.')}</li>
        <li>{_('The password is kept in the secure storage of this device.')}</li>
      </Tips>
    </div>
  );
};

/**
 * Where the Calibre library is: Google Drive (read-only) or a WebDAV server.
 * The library itself opens at `/calibre`.
 */
const CalibreForm: React.FC = () => {
  const _ = useTranslation();
  const router = useAppRouter();
  const { envConfig } = useEnv();
  const stored = useSettingsStore((s) => s.settings.calibre);
  const configured = isCalibreConfigured(stored);
  const [kind, setKind] = useState<SourceKind>(stored?.kind ?? 'gdrive');
  const [isChanging, setIsChanging] = useState(false);

  const handleRemove = async () => {
    if (stored?.kind === 'webdav') {
      await clearSecureItem({ key: CALIBRE_WEBDAV_PASSWORD_KEY }).catch(() => undefined);
    } else {
      await runCalibreDriveDisconnect();
    }
    await saveSysSettings(envConfig, 'calibre', {});
    setIsChanging(false);
    toast('info', _('Disconnected'));
  };

  const sourceLabel = stored?.kind === 'webdav' ? _('WebDAV') : _('Google Drive');

  if (configured && !isChanging) {
    return (
      <div className='space-y-5'>
        <BoxedList>
          <NavigationRow
            title={_('Open library')}
            status={`${stored?.libraryName ?? ''} · ${sourceLabel}`}
            onClick={() => router.push('/calibre')}
          />
          <NavigationRow
            title={_('Change library')}
            onClick={() => {
              setKind(stored?.kind ?? 'gdrive');
              setIsChanging(true);
            }}
          />
        </BoxedList>
        <div className='flex justify-end'>
          <button type='button' onClick={handleRemove} className={disconnectButtonClass}>
            {_('Disconnect')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className='space-y-5'>
      <div role='tablist' className='tabs tabs-box'>
        {(['gdrive', 'webdav'] as const).map((option) => (
          <button
            key={option}
            type='button'
            role='tab'
            aria-selected={kind === option}
            className={clsx('tab flex-1', kind === option && 'tab-active')}
            onClick={() => setKind(option)}
          >
            {option === 'gdrive' ? _('Google Drive') : _('WebDAV')}
          </button>
        ))}
      </div>
      {kind === 'gdrive' ? <DriveSetup /> : <WebDAVSetup />}
      {(isChanging || stored?.accountLabel) && (
        <div className='flex justify-end'>
          <button type='button' onClick={handleRemove} className={disconnectButtonClass}>
            {_('Disconnect')}
          </button>
        </div>
      )}
    </div>
  );
};

export default CalibreForm;
