const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

/** The checksum zip files use. */
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const END_SIGNATURE = 0x06054b50;
const END64_SIGNATURE = 0x06064b50;
const RECORD_SIZE = 46;

/**
 * The checksum of each file in a zip's directory, in directory order. fflate neither checks
 * nor exposes them. Expects bytes that fflate has already listed without an error.
 */
export function storedChecksums(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (view.getUint32(end, true) !== END_SIGNATURE) end--;

  let count = view.getUint16(end + 8, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) {
    // The zip64 variant keeps the real numbers in another record, found through a locator.
    const end64 = view.getUint32(end - 12, true);
    if (view.getUint32(end64, true) === END64_SIGNATURE) {
      count = view.getUint32(end64 + 32, true);
      at = view.getUint32(end64 + 48, true);
    }
  }

  const checksums: number[] = [];
  for (let i = 0; i < count; i++) {
    checksums.push(view.getUint32(at + 16, true));
    at += RECORD_SIZE + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return checksums;
}
