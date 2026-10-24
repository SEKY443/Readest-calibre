import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { HardwarePageTurnerSettings } from '@/types/settings';

const h = vi.hoisted(() => ({
  isMobileApp: false,
  acquireVolumeKeyInterception: vi.fn(),
  releaseVolumeKeyInterception: vi.fn(),
  settings: {
    globalViewSettings: { volumeKeysToFlip: false },
    hardwarePageTurner: {
      enabled: true,
      bindings: {
        pagePrev: { source: 'dom', id: 'ArrowRight', label: 'Arrow Right' },
        pageNext: null,
        sectionPrev: null,
        sectionNext: null,
        refresh: null,
      },
    } satisfies HardwarePageTurnerSettings,
  },
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig: {}, appService: { isMobileApp: h.isMobileApp } }),
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (value: string) => value,
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({ settings: h.settings }),
}));

vi.mock('@/store/readerStore', () => ({
  useReaderStore: () => ({ getViewSettings: () => h.settings.globalViewSettings }),
}));

vi.mock('@/store/deviceStore', () => ({
  useDeviceControlStore: () => ({
    setKeyLearnMode: vi.fn(),
    acquireVolumeKeyInterception: h.acquireVolumeKeyInterception,
    releaseVolumeKeyInterception: h.releaseVolumeKeyInterception,
  }),
}));

vi.mock('@/hooks/useResetSettings', () => ({
  useResetViewSettings: () => vi.fn(),
}));

vi.mock('@/helpers/settings', () => ({
  saveSysSettings: vi.fn(),
  saveViewSettings: vi.fn(),
}));

vi.mock('@/components/settings/primitives', () => ({
  BoxedList: ({ children }: PropsWithChildren) => <div>{children}</div>,
  SettingsRow: ({ children }: PropsWithChildren) => <div>{children}</div>,
  SettingsSwitchRow: () => null,
}));

import { saveSysSettings } from '@/helpers/settings';
import PageTurnerSettings from '@/components/settings/PageTurnerSettings';

beforeEach(() => {
  vi.clearAllMocks();
  h.isMobileApp = false;
  h.settings.globalViewSettings.volumeKeysToFlip = false;
});

afterEach(() => {
  cleanup();
});

describe('PageTurnerSettings key recorder', () => {
  test('waits through a modifier keydown and records the completed chord', () => {
    render(<PageTurnerSettings bookKey='book-1' />);
    fireEvent.click(screen.getByRole('button', { name: 'Next Page: Set key' }));

    fireEvent.keyDown(window, { key: 'Control', code: 'ControlRight', ctrlKey: true });
    expect(saveSysSettings).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Next Page: Listening…' })).toBeTruthy();

    fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight', ctrlKey: true });

    expect(saveSysSettings).toHaveBeenCalledWith(
      {},
      'hardwarePageTurner',
      expect.objectContaining({
        bindings: expect.objectContaining({
          pagePrev: { source: 'dom', id: 'ArrowRight', label: 'Arrow Right' },
          pageNext: {
            source: 'dom',
            id: 'ArrowRight',
            label: 'Arrow Right',
            ctrlKey: true,
          },
        }),
      }),
    );
    expect(screen.getByText('Ctrl + Arrow Right')).toBeTruthy();
  });

  test('records a released modifier when no chord key follows it', () => {
    render(<PageTurnerSettings bookKey='book-1' />);
    fireEvent.click(screen.getByRole('button', { name: 'Next Page: Set key' }));

    fireEvent.keyDown(window, { key: 'Control', code: 'ControlRight', ctrlKey: true });
    expect(saveSysSettings).not.toHaveBeenCalled();

    fireEvent.keyUp(window, { key: 'Control', code: 'ControlRight' });

    expect(saveSysSettings).toHaveBeenCalledWith(
      {},
      'hardwarePageTurner',
      expect.objectContaining({
        bindings: expect.objectContaining({
          pageNext: { source: 'dom', id: 'ControlRight', label: 'ControlRight' },
        }),
      }),
    );
  });
});

// The reader owns the volume-key interception. Interception is reference counted,
// so a panel that acquired it on every open, and never let go, left the keys
// swallowed after Read Aloud started and the reader let go (volume keys stopped
// changing the volume).
describe('PageTurnerSettings volume-key interception', () => {
  test('does not take the volume keys when the panel opens', () => {
    h.isMobileApp = true;
    h.settings.globalViewSettings.volumeKeysToFlip = true;

    render(<PageTurnerSettings bookKey='book-1' />);

    expect(h.acquireVolumeKeyInterception).not.toHaveBeenCalled();
    expect(h.releaseVolumeKeyInterception).not.toHaveBeenCalled();
  });
});
