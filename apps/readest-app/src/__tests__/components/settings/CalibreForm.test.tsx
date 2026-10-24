import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CalibreSettings } from '@/types/settings';

const state = vi.hoisted(() => ({ calibre: {} as CalibreSettings }));
const push = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/hooks/useAppRouter', () => ({ useAppRouter: () => ({ push }) }));
vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig: {}, appService: {} }),
}));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (selector: (s: { settings: { calibre: CalibreSettings } }) => unknown) =>
    selector({ settings: { calibre: state.calibre } }),
}));
vi.mock('@/helpers/settings', () => ({ saveSysSettings: vi.fn(async () => {}) }));
vi.mock('@/utils/bridge', () => ({ clearSecureItem: vi.fn(async () => ({ success: true })) }));
vi.mock('@/services/calibre/calibreDriveConnect', () => ({
  buildCalibreDriveClient: vi.fn(async () => null),
  runCalibreDriveConnect: vi.fn(),
  runCalibreDriveDisconnect: vi.fn(),
}));
vi.mock('@/services/calibre/calibreWebdavConnect', () => ({ connectCalibreWebDAV: vi.fn() }));

const { default: CalibreForm } = await import('@/components/settings/integrations/CalibreForm');

afterEach(() => {
  cleanup();
  push.mockReset();
});

describe('CalibreForm', () => {
  it('offers Google Drive and WebDAV when no library is set up', () => {
    state.calibre = {};
    render(<CalibreForm />);

    expect(screen.getByRole('tab', { name: 'Google Drive' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'WebDAV' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy();
  });

  it('shows the WebDAV fields, including the library folder, on the WebDAV tab', () => {
    state.calibre = {};
    render(<CalibreForm />);
    fireEvent.click(screen.getByRole('tab', { name: 'WebDAV' }));

    for (const label of ['Server URL', 'Username', 'Password', 'Library folder']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('opens a configured WebDAV library and names its source', () => {
    state.calibre = {
      kind: 'webdav',
      webdavUrl: 'https://dav.test',
      webdavUsername: 'me',
      libraryPath: '/Calibre',
      libraryName: 'Calibre',
    };
    render(<CalibreForm />);

    expect(screen.getByText('Calibre · WebDAV')).toBeTruthy();
    fireEvent.click(screen.getByText('Open library'));
    expect(push).toHaveBeenCalledWith('/calibre');
  });
});
