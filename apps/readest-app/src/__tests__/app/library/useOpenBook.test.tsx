import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

import type { Book } from '@/types/book';
import type { AppService } from '@/types/system';

/**
 * Opening a book from the library: a book whose file is gone is offered for
 * removal instead of bouncing the user into a reader that cannot load it, and
 * an available book opens the reader.
 */

const isBookAvailable = vi.hoisted(() => vi.fn(async () => false));
const navigateToReader = vi.hoisted(() => vi.fn());
const routerPush = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (text: string) => text,
}));

vi.mock('@/hooks/useAppRouter', () => ({
  useAppRouter: () => ({ push: routerPush, replace: vi.fn() }),
}));

vi.mock('@/utils/nav', () => ({
  navigateToReader,
  showReaderWindow: vi.fn(),
}));

const appService = {
  isBookAvailable,
  hasWindow: false,
} as unknown as AppService;

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ appService }),
}));

const { useOpenBook } = await import('@/app/library/hooks/useOpenBook');
const { eventDispatcher } = await import('@/utils/event');

const makeBook = (over: Partial<Book> = {}): Book => ({
  hash: 'h1',
  format: 'EPUB',
  title: 'Title',
  sourceTitle: 'Title',
  author: 'Author',
  createdAt: 1000,
  updatedAt: 1000,
  ...over,
});

/** `openBook` hands the reader navigation to a setTimeout(0); let it land. */
const flushNavigation = () => new Promise((resolve) => setTimeout(resolve, 0));

let deleteIntents: string[][] = [];

eventDispatcher.on('delete-books', (event: CustomEvent) => {
  deleteIntents.push(event.detail.ids as string[]);
});

beforeEach(() => {
  vi.clearAllMocks();
  isBookAvailable.mockResolvedValue(false);
  deleteIntents = [];
});

describe('useOpenBook', () => {
  it('opens the reader for a book whose file is available', async () => {
    isBookAvailable.mockResolvedValue(true);
    const { result } = renderHook(() => useOpenBook());
    await result.current.openBook(makeBook());
    await flushNavigation();

    expect(navigateToReader).toHaveBeenCalledTimes(1);
    expect(deleteIntents).toEqual([]);
  });

  it('offers a book whose file is gone for removal and does not open the reader', async () => {
    const { result } = renderHook(() => useOpenBook());
    await result.current.openBook(makeBook({ filePath: '/home/reader/moved-away.epub' }));
    await flushNavigation();

    expect(deleteIntents).toEqual([['h1']]);
    expect(navigateToReader).not.toHaveBeenCalled();
  });

  it('routes an audiobook straight to /player without checking the file', async () => {
    const { result } = renderHook(() => useOpenBook());
    await result.current.openBook(makeBook({ format: 'ABS', filePath: 'abs://srv1/item1' }));
    await flushNavigation();

    expect(routerPush).toHaveBeenCalledWith('/player?id=h1');
    expect(navigateToReader).not.toHaveBeenCalled();
    expect(isBookAvailable).not.toHaveBeenCalled();
  });
});
