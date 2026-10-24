import { useEffect } from 'react';
import type { Book } from '@/types/book';
import { useSettingsStore } from '@/store/settingsStore';
import { uiLanguageForBook } from '@/utils/lang';

/**
 * Switch the app language to the one that matches `book` (English book ->
 * English, Chinese book -> Chinese). Books in other languages leave the
 * current UI language unchanged.
 */
export const useBookUILanguage = (book: Book | null | undefined) => {
  const applyUILanguage = useSettingsStore((s) => s.applyUILanguage);
  const uiLanguage = uiLanguageForBook(book);
  useEffect(() => {
    if (uiLanguage) applyUILanguage(uiLanguage);
  }, [uiLanguage, applyUILanguage]);
};
