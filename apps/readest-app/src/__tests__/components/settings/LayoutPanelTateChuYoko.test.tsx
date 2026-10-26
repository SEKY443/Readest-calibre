import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { DEFAULT_BOOK_LAYOUT, DEFAULT_VIEW_CONFIG } from '@/services/constants';
import type { ViewSettings } from '@/types/book';

const h = vi.hoisted(() => ({
  viewSettings: {} as ViewSettings,
  // Like the real one, remembers the value it was given.
  saveViewSettings: vi.fn(async (_env: unknown, _key: string, name: string, value: unknown) => {
    (h.viewSettings as unknown as Record<string, unknown>)[name] = value;
  }),
  contents: [] as { doc: Document }[],
  apply: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig: {}, appService: { isMobileApp: false } }),
}));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (s: string) => s }));
vi.mock('@/hooks/useResetSettings', () => ({ useResetViewSettings: () => vi.fn() }));
vi.mock('@/store/readerStore', () => ({
  useReaderStore: () => ({
    getView: () => ({ renderer: { getContents: () => h.contents } }),
    getViewSettings: () => h.viewSettings,
    getGridInsets: () => null,
    setViewSettings: vi.fn(),
    recreateViewer: vi.fn(),
  }),
}));
vi.mock('@/store/bookDataStore', () => ({ useBookDataStore: () => ({ getBookData: () => null }) }));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({ settings: { globalViewSettings: h.viewSettings } }),
}));
vi.mock('@/helpers/settings', () => ({ saveViewSettings: h.saveViewSettings }));
vi.mock('@/utils/bridge', () => ({ lockScreenOrientation: vi.fn() }));
vi.mock('@/utils/verticalText', () => ({
  applyTateChuYoko: h.apply,
  removeTateChuYoko: h.remove,
}));

import LayoutPanel from '@/components/settings/LayoutPanel';

const settings = (over: Partial<ViewSettings>) =>
  ({ ...DEFAULT_BOOK_LAYOUT, ...DEFAULT_VIEW_CONFIG, ...over }) as ViewSettings;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const switchOf = (label: string) =>
  screen.getByText(label).closest('label')!.querySelector('input[type="checkbox"]')!;

describe('LayoutPanel vertical text switch', () => {
  it('is on by default and is offered only for vertical text', () => {
    h.viewSettings = settings({ vertical: false });
    render(<LayoutPanel bookKey='b' onRegisterReset={vi.fn()} />);
    expect(screen.queryByText('Combine Digits in Vertical Text')).toBeNull();
    cleanup();

    h.viewSettings = settings({ vertical: true });
    render(<LayoutPanel bookKey='b' onRegisterReset={vi.fn()} />);
    expect((switchOf('Combine Digits in Vertical Text') as HTMLInputElement).checked).toBe(true);
  });

  it('saves the choice and re-marks or un-marks the sections that are open', async () => {
    h.viewSettings = settings({ vertical: true });
    const doc = document.implementation.createHTMLDocument('s');
    h.contents = [{ doc }];
    render(<LayoutPanel bookKey='b' onRegisterReset={vi.fn()} />);

    fireEvent.click(switchOf('Combine Digits in Vertical Text'));
    await waitFor(() =>
      expect(h.saveViewSettings).toHaveBeenCalledWith(
        {},
        'b',
        'verticalTateChuYoko',
        false,
        false,
        false,
      ),
    );
    expect(h.remove).toHaveBeenCalledWith(doc);

    fireEvent.click(switchOf('Combine Digits in Vertical Text'));
    await waitFor(() => expect(h.apply).toHaveBeenCalledWith(doc));
  });
});
