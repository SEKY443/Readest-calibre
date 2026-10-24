import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import LibraryEmptyState from '@/app/library/components/LibraryEmptyState';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string) => key,
}));

const routerStub = { push: vi.fn(), replace: vi.fn(), back: vi.fn() };
vi.mock('@/hooks/useAppRouter', () => ({
  useAppRouter: () => routerStub,
}));

const isCalibreDriveSupportedMock = vi.fn();
vi.mock('@/services/calibre/calibreDriveConnect', () => ({
  isCalibreDriveSupported: () => isCalibreDriveSupportedMock(),
}));

const useEnvMock = vi.fn();
vi.mock('@/context/EnvContext', () => ({
  useEnv: () => useEnvMock(),
}));

afterEach(() => {
  cleanup();
  routerStub.push.mockReset();
  isCalibreDriveSupportedMock.mockReset();
  useEnvMock.mockReset();
});

describe('LibraryEmptyState', () => {
  it('renders the title, desktop description and the import button', () => {
    useEnvMock.mockReturnValue({ appService: { isMobile: false } });
    isCalibreDriveSupportedMock.mockReturnValue(false);
    render(<LibraryEmptyState onImport={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Start your library' })).toBeTruthy();
    expect(screen.getByText(/drop a book anywhere on this window/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import Books' })).toBeTruthy();
  });

  it('renders mobile description (no drag-drop language) when appService.isMobile', () => {
    useEnvMock.mockReturnValue({ appService: { isMobile: true } });
    isCalibreDriveSupportedMock.mockReturnValue(false);
    render(<LibraryEmptyState onImport={vi.fn()} />);

    expect(screen.getByText(/pick a book from your device/i)).toBeTruthy();
    expect(screen.queryByText(/drop a book anywhere on this window/i)).toBeNull();
  });

  it('offers no sign-in prompt', () => {
    useEnvMock.mockReturnValue({ appService: { isMobile: false } });
    isCalibreDriveSupportedMock.mockReturnValue(false);
    render(<LibraryEmptyState onImport={vi.fn()} />);

    expect(screen.queryByRole('button', { name: /sign in/i })).toBeNull();
  });

  it('calls onImport when the Import Books button is clicked', () => {
    useEnvMock.mockReturnValue({ appService: { isMobile: false } });
    isCalibreDriveSupportedMock.mockReturnValue(false);
    const handleImport = vi.fn();
    render(<LibraryEmptyState onImport={handleImport} />);

    fireEvent.click(screen.getByRole('button', { name: 'Import Books' }));

    expect(handleImport).toHaveBeenCalledTimes(1);
  });

  it('opens Calibre on Google Drive straight from the empty library', () => {
    useEnvMock.mockReturnValue({ appService: { isMobile: false } });
    isCalibreDriveSupportedMock.mockReturnValue(true);
    render(<LibraryEmptyState onImport={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'From Calibre (Google Drive)' }));

    expect(routerStub.push).toHaveBeenCalledWith('/calibre-drive');
  });
});
