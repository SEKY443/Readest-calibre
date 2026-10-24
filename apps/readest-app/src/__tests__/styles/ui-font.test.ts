import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '../../styles/globals.css'), 'utf8');

describe('app UI font', () => {
  it('uses Huiwen Mincho first, ahead of system fonts, and leaves Brother Deluxe out', () => {
    const stack = /--font-sans:\s*([^;]+);/.exec(css)![1]!;
    const families = stack.split(',').map((f) => f.trim().replace(/['"]/g, ''));
    expect(families[0]).toBe('HuiwenMincho-S2T-v2');
    expect(families).not.toContain('Brother Deluxe 1350');
    expect(families).toContain('system-ui');
  });

  it('loads both fonts from the bundled files', () => {
    expect(css).toContain("url('/fonts/BrotherDeluxe1350.woff2')");
    expect(css).toContain("url('/fonts/HuiwenMincho-S2T-v2.woff2')");
  });

  it('no longer ships the Inter UI font', () => {
    expect(css).not.toContain('InterVariable');
  });
});
