import { describe, expect, it } from 'vitest';
import {
  CJK_SERIF_FONTS,
  MONOSPACE_FONTS,
  DEFAULT_BOOK_FONT,
  SANS_SERIF_FONTS,
  SERIF_FONTS,
} from '@/services/constants';

describe('bundled fonts', () => {
  it('makes Huiwen Mincho the default serif and CJK font', () => {
    expect(DEFAULT_BOOK_FONT.serifFont).toBe('HuiwenMincho-S2T-v2');
    expect(DEFAULT_BOOK_FONT.defaultCJKFont).toBe('HuiwenMincho-S2T-v2');
    expect(DEFAULT_BOOK_FONT.defaultFont).toBe('Serif');
  });

  it('offers both bundled fonts in the font pickers', () => {
    expect(SERIF_FONTS).toContain('HuiwenMincho-S2T-v2');
    expect(SERIF_FONTS).not.toContain('Brother Deluxe 1350');
    expect(MONOSPACE_FONTS).toContain('Brother Deluxe 1350');
    expect(CJK_SERIF_FONTS).toContain('HuiwenMincho-S2T-v2');
    expect(SANS_SERIF_FONTS).not.toContain('Brother Deluxe 1350');
  });
});
