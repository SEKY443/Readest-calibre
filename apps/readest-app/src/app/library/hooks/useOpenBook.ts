import { useCallback } from 'react';
import { Book } from '@/types/book';
import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useAppRouter } from '@/hooks/useAppRouter';
import { eventDispatcher } from '@/utils/event';
import { navigateToReader, showReaderWindow } from '@/utils/nav';
import { isAudiobook } from '@/utils/audiobook';

/**
 * Shared "open this book" flow used both by per-item taps (`BookshelfItem`) and
 * the recently-read shelf. A book whose file has been moved or deleted behind
 * the app's back is offered for removal instead of bouncing the user into a
 * reader that cannot load it.
 */
export const useOpenBook = () => {
  const _ = useTranslation();
  const router = useAppRouter();
  const { appService } = useEnv();
  const { settings } = useSettingsStore();

  const openBook = useCallback(
    async (book: Book, cfi?: string, options?: { highlightSearchResult?: boolean }) => {
      // A streaming audiobook has no local file and no document loader path -
      // it opens in the full-screen player instead of the reader.
      if (isAudiobook(book)) {
        router.push(`/player?id=${book.hash}`);
        return;
      }
      if (!book.deletedAt && !(await appService?.isBookAvailable(book))) {
        eventDispatcher.dispatch('toast', {
          message: _('Book file no longer exists. Confirm deletion to remove it from the library.'),
          type: 'info',
        });
        eventDispatcher.dispatch('delete-books', { ids: [book.hash] });
        return;
      }
      const params = new URLSearchParams();
      if (cfi) params.set('cfi', cfi);
      if (cfi && options?.highlightSearchResult) params.set('highlight', 'search');
      const queryParams = params.size ? params.toString() : undefined;
      if (appService?.hasWindow && settings.openBookInNewWindow) {
        showReaderWindow(appService, [book.hash], queryParams);
      } else {
        setTimeout(() => {
          navigateToReader(router, [book.hash], queryParams);
        }, 0);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [appService, settings.openBookInNewWindow],
  );

  return { openBook };
};
