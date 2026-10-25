import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
const toast = vi.hoisted(() => vi.fn());
vi.mock('@/utils/event', () => ({ eventDispatcher: { dispatch: toast } }));
vi.mock('@/utils/bridge', () => ({ clearSecureItem: vi.fn(async () => ({ success: true })) }));
vi.mock('@/services/calibre/calibreDriveConnect', () => ({
  buildCalibreDriveClient: vi.fn(async () => null),
  runCalibreDriveConnect: vi.fn(),
  runCalibreDriveDisconnect: vi.fn(),
}));
vi.mock('@/services/calibre/calibreWebdavConnect', () => ({ connectCalibreWebDAV: vi.fn() }));

const { default: CalibreForm } = await import('@/components/settings/integrations/CalibreForm');
const { clearSecureItem } = await import('@/utils/bridge');
const { runCalibreDriveConnect, runCalibreDriveDisconnect } = await import(
  '@/services/calibre/calibreDriveConnect'
);
const { connectCalibreWebDAV } = await import('@/services/calibre/calibreWebdavConnect');

afterEach(() => {
  cleanup();
  push.mockReset();
  vi.clearAllMocks();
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

  it('forgets the Google Drive sign-in once a WebDAV library replaces it', async () => {
    state.calibre = {
      kind: 'gdrive',
      accountLabel: 'me@example.com',
      libraryFolderId: 'f',
      dbFileId: 'd',
      libraryName: 'Calibre',
    };
    vi.mocked(connectCalibreWebDAV).mockResolvedValue({
      kind: 'webdav',
      webdavUrl: 'https://dav.test',
      webdavUsername: 'me',
      libraryPath: '/Calibre',
      libraryName: 'Calibre',
    });
    const { container } = render(<CalibreForm />);
    fireEvent.click(screen.getByText('Change library'));
    fireEvent.click(screen.getByRole('tab', { name: 'WebDAV' }));
    const [url, user, folder] = screen.getAllByRole('textbox');
    fireEvent.change(url!, { target: { value: 'https://dav.test' } });
    fireEvent.change(user!, { target: { value: 'me' } });
    fireEvent.change(container.querySelector('input[type="password"]')!, {
      target: { value: 'secret' },
    });
    fireEvent.change(folder!, { target: { value: '/Calibre' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(runCalibreDriveDisconnect).toHaveBeenCalledTimes(1));
  });

  it('forgets the WebDAV password once Google Drive replaces it', async () => {
    state.calibre = {
      kind: 'webdav',
      webdavUrl: 'https://dav.test',
      webdavUsername: 'me',
      libraryPath: '/Calibre',
      libraryName: 'Calibre',
    };
    vi.mocked(runCalibreDriveConnect).mockResolvedValue({ accountLabel: 'me@example.com' });
    render(<CalibreForm />);
    fireEvent.click(screen.getByText('Change library'));
    fireEvent.click(screen.getByRole('tab', { name: 'Google Drive' }));
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    await waitFor(() =>
      expect(clearSecureItem).toHaveBeenCalledWith({ key: 'calibre_webdav_password' }),
    );
  });

  it('says why a plain http server outside the home network was refused', async () => {
    state.calibre = {};
    vi.mocked(connectCalibreWebDAV).mockRejectedValue(
      new Error('Use https:// unless the server is on your home network'),
    );
    render(<CalibreForm />);
    fireEvent.click(screen.getByRole('tab', { name: 'WebDAV' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'toast',
        expect.objectContaining({
          message: 'Use https:// unless the server is on your home network',
        }),
      ),
    );
  });
});
