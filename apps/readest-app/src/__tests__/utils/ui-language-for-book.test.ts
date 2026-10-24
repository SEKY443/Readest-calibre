import { describe, expect, it } from 'vitest';
import type { Book } from '@/types/book';
import { uiLanguageForBook } from '@/utils/lang';

const book = (language?: string | string[], primaryLanguage?: string): Book =>
  ({ primaryLanguage, metadata: language ? { language } : undefined }) as unknown as Book;

describe('uiLanguageForBook', () => {
  it('uses English for English books', () => {
    expect(uiLanguageForBook(book('en'))).toBe('en');
    expect(uiLanguageForBook(book('en-US'))).toBe('en');
    expect(uiLanguageForBook(book(['eng']))).toBe('en');
  });

  it('uses Simplified Chinese for plain or Simplified Chinese books', () => {
    expect(uiLanguageForBook(book('zh'))).toBe('zh-CN');
    expect(uiLanguageForBook(book('zh-CN'))).toBe('zh-CN');
    expect(uiLanguageForBook(book('zh-Hans'))).toBe('zh-CN');
    expect(uiLanguageForBook(book('chi'))).toBe('zh-CN');
  });

  it('uses Traditional Chinese for Traditional Chinese books', () => {
    expect(uiLanguageForBook(book('zh-TW'))).toBe('zh-TW');
    expect(uiLanguageForBook(book('zh-HK'))).toBe('zh-TW');
    expect(uiLanguageForBook(book(['zh-Hant']))).toBe('zh-TW');
  });

  it('falls back to the stored primary language when metadata has none', () => {
    expect(uiLanguageForBook(book(undefined, 'zh'))).toBe('zh-CN');
    expect(uiLanguageForBook(book(undefined, 'en'))).toBe('en');
  });

  it('leaves the language alone for other languages or no book', () => {
    expect(uiLanguageForBook(book('ja'))).toBeUndefined();
    expect(uiLanguageForBook(book('fr'))).toBeUndefined();
    expect(uiLanguageForBook(book())).toBeUndefined();
    expect(uiLanguageForBook(null)).toBeUndefined();
    expect(uiLanguageForBook(undefined)).toBeUndefined();
  });
});
