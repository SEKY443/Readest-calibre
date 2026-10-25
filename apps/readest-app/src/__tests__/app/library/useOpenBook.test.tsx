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

const downloadCalibreStub = vi.hoisted(() => vi.fn());
vi.mock('@/services/calibre/downloadCalibreStub', () => ({ downloadCalibreStub }));
const setLibrary = vi.hoisted(() => vi.fn());
vi.mock('@/store/libraryStore', () => ({
  useLibraryStore: { getState: () => ({ library: [], setLibrary }) },
}));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({ settings: { calibre: { libraryFolderId: 'f', dbFileId: 'd' } } }),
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

  it('downloads a Calibre book that is not on the device yet, then opens the downloaded copy', async () => {
    downloadCalibreStub.mockResolvedValue(makeBook({ hash: 'real', downloadedAt: 9 }));
    const stub = makeBook({
      hash: 'stub',
      downloadedAt: null,
      calibre: { libraryKey: 'k', id: 1, path: 'A/B (1)', format: 'EPUB', fileName: 'B' },
    });
    const { result } = renderHook(() => useOpenBook());
    await result.current.openBook(stub);
    await flushNavigation();

    expect(downloadCalibreStub).toHaveBeenCalledTimes(1);
    expect(isBookAvailable).not.toHaveBeenCalled();
    expect(navigateToReader).toHaveBeenCalledWith(expect.anything(), ['real'], undefined);
    // The download merges into the library as it is when it finishes and reports it back.
    expect(downloadCalibreStub).toHaveBeenCalledWith(
      expect.objectContaining({ onLibraryChange: setLibrary, getLibrary: expect.any(Function) }),
    );
  });

  it('stays on the library and says so when a Calibre book cannot be downloaded', async () => {
    downloadCalibreStub.mockRejectedValue(new Error('offline'));
    const stub = makeBook({
      hash: 'stub',
      downloadedAt: null,
      calibre: { libraryKey: 'k', id: 1, path: 'A/B (1)', format: 'EPUB', fileName: 'B' },
    });
    const { result } = renderHook(() => useOpenBook());
    await result.current.openBook(stub);
    await flushNavigation();

    expect(navigateToReader).not.toHaveBeenCalled();
    expect(deleteIntents).toEqual([]);
  });

  it('opens a downloaded Calibre book like any other book', async () => {
    isBookAvailable.mockResolvedValue(true);
    const book = makeBook({
      downloadedAt: 5,
      calibre: { libraryKey: 'k', id: 1, path: 'A/B (1)', format: 'EPUB', fileName: 'B' },
    });
    const { result } = renderHook(() => useOpenBook());
    await result.current.openBook(book);
    await flushNavigation();
    expect(downloadCalibreStub).not.toHaveBeenCalled();
    expect(navigateToReader).toHaveBeenCalledTimes(1);
  });
});
