import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, fireEvent } from '@testing-library/react';
import { page } from 'vitest/browser';
import { DropdownProvider } from '@/context/DropdownContext';
import Menu from '@/components/Menu';
import LibraryHeader from '@/app/library/components/LibraryHeader';
import { DEFAULT_BOOK_SEARCH_CONFIG } from '@/services/constants';

vi.mock('@/context/EnvContext', () => ({ useEnv: () => ({ appService: null }) }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (s: string) => s }));
vi.mock('@/hooks/useTrafficLight', () => ({
  useTrafficLight: () => ({ isTrafficLightVisible: false }),
}));
vi.mock('@/hooks/useShortcuts', () => ({ default: () => {} }));
vi.mock('@/app/library/components/SettingsMenu', () => ({
  default: () => <Menu className='settings-menu dropdown-content no-triangle mt-2'>Settings</Menu>,
}));
vi.mock('@/app/library/components/ViewMenu', () => ({
  default: () => (
    <Menu
      className='view-menu dropdown-content no-triangle mt-2'
      style={{ marginRight: window.innerWidth < 640 ? '-40px' : 0 }}
    >
      View
    </Menu>
  ),
}));
await import('@/styles/globals.css');
const noop = () => {};
afterEach(() => {
  cleanup();
  document.documentElement.dir = 'ltr';
});

const renderHeader = () =>
  render(
    <DropdownProvider>
      <div className='relative w-full'>
        <LibraryHeader
          isSelectMode={false}
          isSelectAll={false}
          searchQuery=''
          searchTarget='books'
          searchConfig={DEFAULT_BOOK_SEARCH_CONFIG}
          onToggleSelectMode={noop}
          onSelectAll={noop}
          onDeselectAll={noop}
          onSearchConfigChange={noop}
          onSearchQueryChange={noop}
          onSearchTargetChange={noop}
        />
      </div>
    </DropdownProvider>,
  );

it.each([
  390, 627,
])('matches mobile menu gaps and dismisses outside taps at %ipx', async (width) => {
  await page.viewport(width, 900);
  const { container, getByRole } = renderHeader();
  const gaps: number[] = [];
  for (const [label, selector] of [
    ['View Menu', '.view-menu'],
    ['Settings Menu', '.settings-menu'],
  ]) {
    const toggle = getByRole('button', { name: label });
    fireEvent.click(toggle);
    const menu = container.querySelector(selector!) as HTMLElement;
    const overlay = container.querySelector('.overlay') as HTMLElement;
    gaps.push(menu.getBoundingClientRect().top - toggle.getBoundingClientRect().bottom);
    expect(menu.getBoundingClientRect().right).toBe(width - 16);
    expect(getComputedStyle(overlay).position).toBe('fixed');
    const outside = document.elementFromPoint(16, 880) as HTMLElement;
    expect(outside).toBe(overlay);
    fireEvent.click(outside);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  }
  expect(gaps[0]).toBe(gaps[1]);
});
