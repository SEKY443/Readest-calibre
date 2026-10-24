import clsx from 'clsx';
import React, { useEffect, useState } from 'react';
import { useAppRouter } from '@/hooks/useAppRouter';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { saveSysSettings } from '@/helpers/settings';
import { eventDispatcher } from '@/utils/event';
import {
  buildCalibreDriveClient,
  runCalibreDriveConnect,
  runCalibreDriveDisconnect,
} from '@/services/calibre/calibreDriveConnect';
import type { CalibreLibraryFolder } from '@/services/calibre/calibreDriveClient';
import { BoxedList, NavigationRow, Tips } from '../primitives';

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

/**
 * Connect Google Drive (read-only) and pick the folder that holds a Calibre
 * library's `metadata.db`. The library itself opens at `/calibre-drive`.
 */
const CalibreDriveForm: React.FC = () => {
  const _ = useTranslation();
  const router = useAppRouter();
  const { envConfig } = useEnv();
  const stored = useSettingsStore((s) => s.settings.calibreDrive);
  const isConnected = !!stored?.accountLabel;
  const hasLibrary = !!stored?.libraryFolderId;

  const [isConnecting, setIsConnecting] = useState(false);
  const [libraries, setLibraries] = useState<CalibreLibraryFolder[] | null>(null);
  const [isChanging, setIsChanging] = useState(false);
  const isPicking = isConnected && (!hasLibrary || isChanging);

  useEffect(() => {
    if (!isPicking) return;
    let cancelled = false;
    (async () => {
      try {
        const client = await buildCalibreDriveClient();
        const found = (await client?.findLibraries()) ?? [];
        if (!cancelled) setLibraries(found);
      } catch (e) {
        console.warn('[calibre-drive] library search failed', e);
        if (!cancelled) setLibraries([]);
        eventDispatcher.dispatch('toast', { type: 'error', message: _('Failed to load') });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isPicking, _]);

  const handleConnect = async () => {
    if (isConnecting) return;
    setIsConnecting(true);
    try {
      const { accountLabel } = await runCalibreDriveConnect();
      await saveSysSettings(envConfig, 'calibreDrive', {
        accountLabel: accountLabel ?? _('Connected'),
      });
      eventDispatcher.dispatch('toast', { type: 'info', message: _('Connected') });
    } catch (e) {
      console.warn('[calibre-drive] connect failed', e);
      eventDispatcher.dispatch('toast', { type: 'error', message: _('Failed to connect') });
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    await runCalibreDriveDisconnect();
    await saveSysSettings(envConfig, 'calibreDrive', {});
    setLibraries(null);
    setIsChanging(false);
    eventDispatcher.dispatch('toast', { type: 'info', message: _('Disconnected') });
  };

  const handlePick = async (library: CalibreLibraryFolder) => {
    await saveSysSettings(envConfig, 'calibreDrive', {
      accountLabel: stored?.accountLabel,
      libraryFolderId: library.folderId,
      libraryName: library.name,
      dbFileId: library.dbFileId,
    });
    setIsChanging(false);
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

  return (
    <div className='space-y-5'>
      {isPicking ? (
        libraries === null ? (
          <div className='flex justify-center py-6'>
            <span className='loading loading-spinner loading-md' />
          </div>
        ) : libraries.length === 0 ? (
          <Tips>
            <li>{_('No Calibre library found. Look for a folder that contains metadata.db.')}</li>
          </Tips>
        ) : (
          <BoxedList title={_('Choose a Calibre library')}>
            {libraries.map((library) => (
              <NavigationRow
                key={library.dbFileId}
                title={library.name}
                onClick={() => handlePick(library)}
              />
            ))}
          </BoxedList>
        )
      ) : (
        <BoxedList>
          <NavigationRow
            title={_('Open library')}
            status={stored?.libraryName}
            onClick={() => router.push('/calibre-drive')}
          />
          <NavigationRow
            title={_('Change library')}
            onClick={() => {
              setLibraries(null);
              setIsChanging(true);
            }}
          />
        </BoxedList>
      )}
      <Tips>
        <li>{_('Connected as {{account}}.', { account: stored?.accountLabel })}</li>
      </Tips>
      <div className='flex justify-end'>
        <button type='button' onClick={handleDisconnect} className={disconnectButtonClass}>
          {_('Disconnect')}
        </button>
      </div>
    </div>
  );
};

export default CalibreDriveForm;
