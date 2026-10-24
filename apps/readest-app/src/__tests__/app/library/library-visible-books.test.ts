import { describe, expect, it } from 'vitest';
import type { Book } from '@/types/book';
import { getVisibleLibraryBooks } from '@/app/library/utils/libraryUtils';

const book = (hash: string, over: Partial<Book> = {}): Book =>
  ({ hash, title: hash, author: 'A', format: 'EPUB', createdAt: 1, updatedAt: 1, ...over }) as Book;

const local = book('local', { downloadedAt: 1 });
const calibreDownloaded = book('cal-dl', { downloadedAt: 2, calibre: {} as never });
const calibreStub = book('cal-stub', { downloadedAt: null, calibre: {} as never });
const deleted = book('gone', { downloadedAt: 1, deletedAt: 5 });
const all = [local, calibreDownloaded, calibreStub, deleted];

describe('getVisibleLibraryBooks', () => {
  it('shows every live book, downloaded or not, by default', () => {
    expect(getVisibleLibraryBooks(all, false).map((b) => b.hash)).toEqual([
      'local',
      'cal-dl',
      'cal-stub',
    ]);
  });

  it('can show only the books that are on the device', () => {
    expect(getVisibleLibraryBooks(all, true).map((b) => b.hash)).toEqual(['local', 'cal-dl']);
  });
});
