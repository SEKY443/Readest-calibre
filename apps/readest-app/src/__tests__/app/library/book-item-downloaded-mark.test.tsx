import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Book } from '@/types/book';

vi.mock('@/context/EnvContext', () => ({ useEnv: () => ({ envConfig: {}, appService: null }) }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (text: string) => text }));
vi.mock('@/hooks/useResponsiveSize', () => ({ useResponsiveSize: (size: number) => size }));
vi.mock('@/hooks/useMedianPageDurationSecs', () => ({
  useMedianPageDurationSecs: () => undefined,
}));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({ settings: { librarySkeuomorphicCovers: false } }),
}));
vi.mock('@/components/BookCover', () => ({ default: () => null }));

import BookItem from '@/app/library/components/BookItem';

const calibre = { libraryKey: 'k', id: 1, path: 'A/B (1)', format: 'EPUB', fileName: 'B' };
const base: Book = {
  hash: 'h',
  title: 'Dune',
  author: 'Frank Herbert',
  format: 'EPUB',
  createdAt: 1,
  updatedAt: 1,
};

const renderItem = (book: Book, mode: 'grid' | 'list' = 'grid') =>
  render(
    <BookItem
      mode={mode}
      book={book}
      coverFit='crop'
      isSelectMode={false}
      bookSelected={false}
      showBookDetailsModal={vi.fn()}
      showTimeRemaining={false}
    />,
  );

afterEach(cleanup);

describe.each(['grid', 'list'] as const)('downloaded mark in %s mode', (mode) => {
  it('marks a Calibre book that is on the device', () => {
    renderItem({ ...base, calibre, downloadedAt: 5 }, mode);
    expect(screen.getByLabelText('Downloaded')).toBeTruthy();
  });

  it('does not mark a Calibre book that has not been downloaded', () => {
    renderItem({ ...base, calibre, downloadedAt: null }, mode);
    expect(screen.queryByLabelText('Downloaded')).toBeNull();
  });

  it('does not mark books that did not come from Calibre', () => {
    renderItem({ ...base, downloadedAt: 5 }, mode);
    expect(screen.queryByLabelText('Downloaded')).toBeNull();
  });
});
