import { useEffect, useRef, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useLibraryStore } from '@/store/libraryStore';
import { useSettingsStore } from '@/store/settingsStore';
import { syncCalibreIntoLibrary } from '@/services/calibre/syncCalibreIntoLibrary';
import { calibreLibraryKey, isCalibreConfigured } from '@/services/calibre/calibreSettings';

/** A visit to the library re-reads Calibre at most this often. */
const MIN_INTERVAL_MS = 5 * 60 * 1000;

let inFlight = false;
let lastSynced: { key: string; at: number } | null = null;

/**
 * Keep the library's Calibre books up to date: stubs for books not yet
 * downloaded, refreshed when the library page opens and when the Calibre
 * settings change.
 */
export const useCalibreLibrarySync = () => {
  const { appService } = useEnv();
  const calibre = useSettingsStore((s) => s.settings.calibre);
  const libraryLoaded = useLibraryStore((s) => s.libraryLoaded);
  const key = calibre && isCalibreConfigured(calibre) ? calibreLibraryKey(calibre) : '';
  // The library the settings point at now, for a sync that ends after they changed.
  const currentKey = useRef(key);
  currentKey.current = key;
  const [syncedAgain, setSyncedAgain] = useState(0);

  useEffect(() => {
    if (!appService || !libraryLoaded || inFlight) return;
    if (key && lastSynced?.key === key && Date.now() - lastSynced.at < MIN_INTERVAL_MS) return;

    inFlight = true;
    syncCalibreIntoLibrary({
      appService,
      calibre,
      getLibrary: () => useLibraryStore.getState().library,
      setLibrary: (books) => useLibraryStore.getState().setLibrary(books),
      setCoverThumbnails: (entries) =>
        useLibraryStore
          .getState()
          .setBookCoverThumbnails(entries.map(({ hash, url }) => ({ hash, coverHash: null, url }))),
    })
      .then((summary) => {
        if (summary) lastSynced = { key, at: Date.now() };
      })
      .catch((error) => console.warn('[calibre] library sync failed', error))
      .finally(() => {
        inFlight = false;
        // The settings changed while this ran, and the effect had to wait for it.
        if (currentKey.current !== key) setSyncedAgain((n) => n + 1);
      });
    // `calibre` is covered by `key`; re-running on unrelated settings writes would be wasteful.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appService, libraryLoaded, key, syncedAgain]);
};
