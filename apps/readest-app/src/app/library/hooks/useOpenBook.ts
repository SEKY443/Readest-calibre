import { useCallback } from 'react';
import { Book } from '@/types/book';
import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useAppRouter } from '@/hooks/useAppRouter';
import { eventDispatcher } from '@/utils/event';
import { navigateToReader, showReaderWindow } from '@/utils/nav';
import { useLibraryStore } from '@/store/libraryStore';
import { downloadCalibreStub } from '@/services/calibre/downloadCalibreStub';
import { isCalibreStub } from '@/services/calibre/calibreLibrarySync';

/**
 * Shared "open this book" flow used both by per-item taps (`BookshelfItem`) and
 * the recently-read shelf. A book whose file has been moved or deleted behind
 * the app's back is offered for removal instead of bouncing the user into a
 * reader that cannot load it.
 */
// Books being downloaded right now, so a second tap does not start a second download.
const downloading = new Set<string>();

export const useOpenBook = () => {
  const _ = useTranslation();
  const router = useAppRouter();
  const { appService } = useEnv();
  const { settings } = useSettingsStore();

  const downloadStub = useCallback(
    async (stub: Book): Promise<Book | null> => {
      if (!appService || downloading.has(stub.hash)) return null;
      downloading.add(stub.hash);
      eventDispatcher.dispatch('toast', {
        type: 'info',
        message: _('Downloading {{title}}…', { title: stub.title }),
        timeout: 2500,
      });
      try {
        const { library, setLibrary } = useLibraryStore.getState();
        return await downloadCalibreStub({
          appService,
          calibre: settings.calibre,
          stub,
          library,
          getLibrary: () => useLibraryStore.getState().library,
          onLibraryChange: setLibrary,
        });
      } catch (error) {
        console.error('Calibre download failed:', error);
        eventDispatcher.dispatch('toast', {
          type: 'error',
          message: _('Download failed') + `:\n${stub.title}`,
        });
        return null;
      } finally {
        downloading.delete(stub.hash);
      }
    },
    [appService, settings.calibre, _],
  );

  const openBook = useCallback(
    async (book: Book, cfi?: string, options?: { highlightSearchResult?: boolean }) => {
      // A Calibre book not on the device yet is fetched first; the downloaded
      // copy has its own hash, so that is the one to open.
      let target = book;
      if (isCalibreStub(book)) {
        const downloaded = await downloadStub(book);
        if (!downloaded) return;
        target = downloaded;
      } else if (!book.deletedAt && !(await appService?.isBookAvailable(book))) {
        eventDispatcher.dispatch('toast', {
          message: _('Book file no longer exists. Confirm deletion to remove it from the library.'),
          type: 'info',
        });
        eventDispatcher.dispatch('delete-books', { ids: [target.hash] });
        return;
      }
      const params = new URLSearchParams();
      if (cfi) params.set('cfi', cfi);
      if (cfi && options?.highlightSearchResult) params.set('highlight', 'search');
      const queryParams = params.size ? params.toString() : undefined;
      if (appService?.hasWindow && settings.openBookInNewWindow) {
        showReaderWindow(appService, [target.hash], queryParams);
      } else {
        setTimeout(() => {
          navigateToReader(router, [target.hash], queryParams);
        }, 0);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [appService, settings.openBookInNewWindow, downloadStub],
  );

  return { openBook, downloadStub };
};
