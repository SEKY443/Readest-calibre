import { describe, expect, test } from 'vitest';
import { TxtToEpubConverter } from '@/utils/txt';

// Bytes of one paragraph of text per legacy encoding, made with Python's codecs.
const fromHex = (parts: string[]) => {
  const hex = parts.join('');
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
};

// Traditional Chinese, Big5.
const BIG5 = fromHex([
  'bbc8aa65c54bb944a4a7a95da143a6d1ae76abfcb5dbb6c2aa4fa457c461b1beaabaa46aac50b9cfb0dda147a741adcc',
  'aabeb944b36fb1f8beeeb8f3a4d1aac5aabaa5d5a6e2b161a46cac4fa4b0bbf2b6dca148b3eca45aa5a7a743a455c059',
  'a141a54ca8e4b9eaaabeb944a141ab6fa853a6b3c17ca4e2a143bbc8aa65c54bb944a4a7a95da143a6d1ae76abfcb5db',
  'b6c2aa4fa457c461b1beaabaa46aac50b9cfb0dda147a741adccaabeb944b36fb1f8beeeb8f3a4d1aac5aabaa5d5a6e2',
  'b161a46cac4fa4b0bbf2b6dca148b3eca45aa5a7a743a455c059a141a54ca8e4b9eaaabeb944a141ab6fa853a6b3c17c',
  'a4e2a143bbc8aa65c54bb944a4a7a95da143a6d1ae76abfcb5dbb6c2aa4fa457c461b1beaabaa46aac50b9cfb0dda147',
  'a741adccaabeb944b36fb1f8beeeb8f3a4d1aac5aabaa5d5a6e2b161a46cac4fa4b0bbf2b6dca148b3eca45aa5a7a743',
  'a455c059a141a54ca8e4b9eaaabeb944a141ab6fa853a6b3c17ca4e2a143bbc8aa65c54bb944a4a7a95da143a6d1ae76',
  'abfcb5dbb6c2aa4fa457c461b1beaabaa46aac50b9cfb0dda147a741adccaabeb944b36fb1f8beeeb8f3a4d1aac5aaba',
  'a5d5a6e2b161a46cac4fa4b0bbf2b6dca148b3eca45aa5a7a743a455c059a141a54ca8e4b9eaaabeb944a141ab6fa853',
  'a6b3c17ca4e2a143bbc8aa65c54bb944a4a7a95da143a6d1ae76abfcb5dbb6c2aa4fa457c461b1beaabaa46aac50b9cf',
  'b0dda147a741adccaabeb944b36fb1f8beeeb8f3a4d1aac5aabaa5d5a6e2b161a46cac4fa4b0bbf2b6dca148b3eca45a',
  'a5a7a743a455c059a141a54ca8e4b9eaaabeb944a141ab6fa853a6b3c17ca4e2a143bbc8aa65c54bb944a4a7a95da143',
  'a6d1ae76abfcb5dbb6c2aa4fa457c461b1beaabaa46aac50b9cfb0dda147a741adccaabeb944b36fb1f8beeeb8f3a4d1',
  'aac5aabaa5d5a6e2b161a46cac4fa4b0bbf2b6dca148b3eca45aa5a7a743a455c059a141a54ca8e4b9eaaabeb944a141',
  'ab6fa853a6b3c17ca4e2a143',
]);
// Simplified Chinese, GBK.
const GBK = fromHex([
  'd2f8bad3ccfab5c0d6aed2b9a1a3c0cfcaa6d6b8d7c5badab0e5c9cfd0fcb9d2b5c4b4f3d0c7cdbccecaa3bac4e3c3c7',
  'd6aab5c0d5e2ccf5bae1bfe7ccecbfd5b5c4b0d7c9abb4f8d7d3cac7cab2c3b4c2f0a3bfc7c7b7b2c4e1b5cdcfc2cdb7',
  'a3accbfbc6e4cab5d6aab5c0a3acc8b4c3bbd3d0bed9cad6a1a3d2f8bad3ccfab5c0d6aed2b9a1a3c0cfcaa6d6b8d7c5',
  'badab0e5c9cfd0fcb9d2b5c4b4f3d0c7cdbccecaa3bac4e3c3c7d6aab5c0d5e2ccf5bae1bfe7ccecbfd5b5c4b0d7c9ab',
  'b4f8d7d3cac7cab2c3b4c2f0a3bfc7c7b7b2c4e1b5cdcfc2cdb7a3accbfbc6e4cab5d6aab5c0a3acc8b4c3bbd3d0bed9',
  'cad6a1a3d2f8bad3ccfab5c0d6aed2b9a1a3c0cfcaa6d6b8d7c5badab0e5c9cfd0fcb9d2b5c4b4f3d0c7cdbccecaa3ba',
  'c4e3c3c7d6aab5c0d5e2ccf5bae1bfe7ccecbfd5b5c4b0d7c9abb4f8d7d3cac7cab2c3b4c2f0a3bfc7c7b7b2c4e1b5cd',
  'cfc2cdb7a3accbfbc6e4cab5d6aab5c0a3acc8b4c3bbd3d0bed9cad6a1a3d2f8bad3ccfab5c0d6aed2b9a1a3c0cfcaa6',
  'd6b8d7c5badab0e5c9cfd0fcb9d2b5c4b4f3d0c7cdbccecaa3bac4e3c3c7d6aab5c0d5e2ccf5bae1bfe7ccecbfd5b5c4',
  'b0d7c9abb4f8d7d3cac7cab2c3b4c2f0a3bfc7c7b7b2c4e1b5cdcfc2cdb7a3accbfbc6e4cab5d6aab5c0a3acc8b4c3bb',
  'd3d0bed9cad6a1a3d2f8bad3ccfab5c0d6aed2b9a1a3c0cfcaa6d6b8d7c5badab0e5c9cfd0fcb9d2b5c4b4f3d0c7cdbc',
  'cecaa3bac4e3c3c7d6aab5c0d5e2ccf5bae1bfe7ccecbfd5b5c4b0d7c9abb4f8d7d3cac7cab2c3b4c2f0a3bfc7c7b7b2',
  'c4e1b5cdcfc2cdb7a3accbfbc6e4cab5d6aab5c0a3acc8b4c3bbd3d0bed9cad6a1a3d2f8bad3ccfab5c0d6aed2b9a1a3',
  'c0cfcaa6d6b8d7c5badab0e5c9cfd0fcb9d2b5c4b4f3d0c7cdbccecaa3bac4e3c3c7d6aab5c0d5e2ccf5bae1bfe7ccec',
  'bfd5b5c4b0d7c9abb4f8d7d3cac7cab2c3b4c2f0a3bfc7c7b7b2c4e1b5cdcfc2cdb7a3accbfbc6e4cab5d6aab5c0a3ac',
  'c8b4c3bbd3d0bed9cad6a1a3',
]);
// Japanese, Shift_JIS.
const SJIS = fromHex([
  '8be289cd935393b982cc96e9814290e690b682cd8d9594c282c992dd82e982b582bd91e582ab82c890af8dc082cc907d',
  '82f08e7782b382b582c496e282a282dc82b582bd814282b182cc8bf382f089a190d882e9949282a282da82f182e282e8',
  '82b582bd91d182f089bd82c68cbe82a482a9926d82c182c482a282dc82b782a981428be289cd935393b982cc96e98142',
  '90e690b682cd8d9594c282c992dd82e982b582bd91e582ab82c890af8dc082cc907d82f08e7782b382b582c496e282a2',
  '82dc82b582bd814282b182cc8bf382f089a190d882e9949282a282da82f182e282e882b582bd91d182f089bd82c68cbe',
  '82a482a9926d82c182c482a282dc82b782a981428be289cd935393b982cc96e9814290e690b682cd8d9594c282c992dd',
  '82e982b582bd91e582ab82c890af8dc082cc907d82f08e7782b382b582c496e282a282dc82b582bd814282b182cc8bf3',
  '82f089a190d882e9949282a282da82f182e282e882b582bd91d182f089bd82c68cbe82a482a9926d82c182c482a282dc',
  '82b782a981428be289cd935393b982cc96e9814290e690b682cd8d9594c282c992dd82e982b582bd91e582ab82c890af',
  '8dc082cc907d82f08e7782b382b582c496e282a282dc82b582bd814282b182cc8bf382f089a190d882e9949282a282da',
  '82f182e282e882b582bd91d182f089bd82c68cbe82a482a9926d82c182c482a282dc82b782a98142',
]);

const detect = (bytes: Uint8Array) =>
  new TxtToEpubConverter()['detectEncoding'](
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  );

describe('TXT encoding detection', () => {
  test('Traditional Chinese in Big5 is not mistaken for GBK', () => {
    expect(detect(BIG5)).toBe('big5');
  });

  test('Simplified Chinese in GBK stays GBK', () => {
    expect(detect(GBK)).toBe('gbk');
  });

  test('Japanese in Shift_JIS stays Shift_JIS', () => {
    expect(detect(SJIS)).toBe('shift-jis');
  });

  test('the encodings it names are ones TextDecoder can decode back to the text', () => {
    expect(new TextDecoder(detect(BIG5)).decode(BIG5)).toContain('銀河鐵道之夜');
    expect(new TextDecoder(detect(GBK)).decode(GBK)).toContain('银河铁道之夜');
    expect(new TextDecoder(detect(SJIS)).decode(SJIS)).toContain('銀河鉄道の夜');
  });
});
