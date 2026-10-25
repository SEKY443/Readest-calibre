import { Blob as NodeBlob } from 'node:buffer';
import { describe, expect, test } from 'vitest';
import { assertMobiNotEncrypted, isMobiEncrypted } from '@/libs/mobiDrm';
import { getImportErrorMessage } from '@/services/errors';

// A PalmDB header with one record whose PalmDOC header carries the given
// encryption type (0 none, 1 and 2 are Mobipocket / Kindle DRM).
const makeMobi = (encryption: number) => {
  const firstRecord = 82 + 2;
  const bytes = new Uint8Array(firstRecord + 32);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode('BOOKMOBI'), 60);
  view.setUint16(76, 1);
  view.setUint32(78, firstRecord);
  view.setUint16(firstRecord, 17480); // compression
  view.setUint16(firstRecord + 12, encryption);
  return new NodeBlob([bytes]) as unknown as Blob;
};

describe('Kindle DRM detection', () => {
  test('a book with encryption type 2 is encrypted', async () => {
    expect(await isMobiEncrypted(makeMobi(2))).toBe(true);
  });

  test('the old Mobipocket encryption type 1 is encrypted too', async () => {
    expect(await isMobiEncrypted(makeMobi(1))).toBe(true);
  });

  test('a book with encryption type 0 is not', async () => {
    expect(await isMobiEncrypted(makeMobi(0))).toBe(false);
  });

  test('a file too short to be a PalmDB is left to the parser', async () => {
    expect(await isMobiEncrypted(new NodeBlob(['short']) as unknown as Blob)).toBe(false);
  });

  test('an encrypted book is refused with a message that says why', async () => {
    const error = await assertMobiNotEncrypted(makeMobi(2)).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect(getImportErrorMessage((error as Error).message)).toBe(
      'This book is protected by DRM and cannot be opened',
    );
    await expect(assertMobiNotEncrypted(makeMobi(0))).resolves.toBeUndefined();
  });
});
