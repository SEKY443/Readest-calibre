// Books bought from the Kindle store are encrypted: the PalmDOC header of the first
// record has a non-zero encryption type (1 or 2) and the text is ciphertext. Decoding
// it gives fluent-looking nonsense, so it must be refused, not shown.

const PALMDB_HEADER_BYTES = 78;
const PALMDOC_ENCRYPTION_OFFSET = 12;

export const isMobiEncrypted = async (file: Blob): Promise<boolean> => {
  const header = new DataView(await file.slice(0, PALMDB_HEADER_BYTES + 4).arrayBuffer());
  if (header.byteLength < PALMDB_HEADER_BYTES + 4 || header.getUint16(76) === 0) return false;

  const firstRecord = header.getUint32(PALMDB_HEADER_BYTES);
  const palmDoc = new DataView(
    await file.slice(firstRecord, firstRecord + PALMDOC_ENCRYPTION_OFFSET + 2).arrayBuffer(),
  );
  return (
    palmDoc.byteLength >= PALMDOC_ENCRYPTION_OFFSET + 2 &&
    palmDoc.getUint16(PALMDOC_ENCRYPTION_OFFSET) !== 0
  );
};

export const assertMobiNotEncrypted = async (file: Blob): Promise<void> => {
  if (await isMobiEncrypted(file)) throw new Error('This book is protected by DRM');
};
