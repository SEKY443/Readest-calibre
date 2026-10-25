import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalibreSettings } from '@/types/settings';

const h = vi.hoisted(() => ({
  calibre: undefined as CalibreSettings | undefined,
  finishers: [] as Array<() => void>,
  sync: vi.fn(),
}));

vi.mock('@/context/EnvContext', () => ({ useEnv: () => ({ appService: {} }) }));
vi.mock('@/store/libraryStore', () => ({
  useLibraryStore: Object.assign(
    (selector: (s: { libraryLoaded: boolean }) => unknown) => selector({ libraryLoaded: true }),
    { getState: () => ({ library: [], setLibrary: vi.fn(), setBookCoverThumbnail: vi.fn() }) },
  ),
}));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (selector: (s: { settings: { calibre?: CalibreSettings } }) => unknown) =>
    selector({ settings: { calibre: h.calibre } }),
}));
vi.mock('@/services/calibre/syncCalibreIntoLibrary', () => ({
  syncCalibreIntoLibrary: (params: { calibre?: CalibreSettings }) => {
    h.sync(params.calibre);
    return new Promise((resolve) => h.finishers.push(() => resolve({})));
  },
}));

import { useCalibreLibrarySync } from '@/hooks/useCalibreLibrarySync';

const library = (path: string): CalibreSettings => ({
  kind: 'webdav',
  webdavUrl: 'https://dav.test',
  webdavUsername: 'me',
  libraryPath: path,
});

beforeEach(() => {
  h.calibre = library('/A');
  h.finishers = [];
  h.sync.mockClear();
});
afterEach(async () => {
  // The hook's state is per module: let every sync a test left running finish.
  while (h.finishers.length) await act(async () => h.finishers.shift()!());
  cleanup();
});

describe('useCalibreLibrarySync', () => {
  it('syncs the other library when the settings change during a running sync', async () => {
    const { rerender } = renderHook(() => useCalibreLibrarySync());
    expect(h.sync).toHaveBeenCalledTimes(1);
    expect(h.sync).toHaveBeenLastCalledWith(library('/A'));

    h.calibre = library('/B');
    rerender();
    // The first sync is still running, so nothing starts yet.
    expect(h.sync).toHaveBeenCalledTimes(1);

    await act(async () => h.finishers[0]!());

    expect(h.sync).toHaveBeenCalledTimes(2);
    expect(h.sync).toHaveBeenLastCalledWith(library('/B'));
  });

  it('does not sync again when the settings stayed the same', async () => {
    h.calibre = library('/C');
    const { rerender } = renderHook(() => useCalibreLibrarySync());
    await act(async () => h.finishers[0]!());
    rerender();
    expect(h.sync).toHaveBeenCalledTimes(1);
  });
});
