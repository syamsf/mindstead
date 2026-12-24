import { strToU8 } from 'fflate';

const END_SIGNATURE = 0x06054b50;
const END64_SIGNATURE = 0x06064b50;
const RECORD_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const END_SIZE = 22;
const RECORD_SIZE = 46;
const LOCAL_SIZE = 30;
const UTF8 = 0x800;
const ENCRYPTED = 1;
/** Midnight on January 1, 1980, the earliest date there is. */
const FIXED_DATE = 0x00210000;

/** What a zip's directory says about one file. */
export interface Listed {
  checksum: number;
  /** Whether the name is marked as UTF-8. */
  isUtf8: boolean;
  isEncrypted: boolean;
  /** How it is packed. */
  method: number;
  packedSize: number;
  size: number;
  /** Where the file begins, with a header of its own. */
  offset: number;
}

/**
 * The files in a zip's directory, in order. fflate neither checks the checksums nor exposes the rest.
 * Expects bytes that fflate has already listed without an error.
 */
export function readDirectory(bytes: Uint8Array): Listed[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - END_SIZE;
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

  const files: Listed[] = [];
  for (let i = 0; i < count; i++) {
    const flags = view.getUint16(at + 8, true);
    const [nameLength, extraLength] = [view.getUint16(at + 28, true), view.getUint16(at + 30, true)];
    const [size, packedSize, offset] = largeNumbers(
      view,
      [view.getUint32(at + 24, true), view.getUint32(at + 20, true), view.getUint32(at + 42, true)],
      at + RECORD_SIZE + nameLength,
      extraLength,
    );
    files.push({
      checksum: view.getUint32(at + 16, true),
      isUtf8: (flags & UTF8) !== 0,
      isEncrypted: (flags & ENCRYPTED) !== 0,
      method: view.getUint16(at + 10, true),
      packedSize: packedSize!,
      size: size!,
      offset: offset!,
    });
    at += RECORD_SIZE + nameLength + extraLength + view.getUint16(at + 32, true);
  }
  return files;
}

/** In zip64 files, numbers that are all ones stand in an extra field instead, in the same order. */
function largeNumbers(view: DataView, numbers: number[], start: number, length: number): number[] {
  if (!numbers.includes(0xffffffff)) return numbers;
  for (let at = start; at + 4 <= start + length; at += 4 + view.getUint16(at + 2, true)) {
    if (view.getUint16(at, true) !== 1) continue;
    let next = at + 4;
    return numbers.map(number => {
      if (number !== 0xffffffff) return number;
      next += 8;
      return Number(view.getBigUint64(next - 8, true));
    });
  }
  return numbers;
}

/** A file as it is in a zip, not unpacked. */
export interface Packed {
  name: string;
  checksum: number;
  method: number;
  size: number;
  data: Uint8Array;
}

/** The packed contents of one file from the directory. Throws a RangeError if they are not all there. */
export function packedData(bytes: Uint8Array, { offset, packedSize }: Listed): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(offset, true) !== LOCAL_SIGNATURE) throw new RangeError('No file where one should be');
  const start = offset + LOCAL_SIZE + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
  if (start + packedSize > bytes.length) throw new RangeError('A file is cut off');
  return bytes.subarray(start, start + packedSize);
}

/** A zip of files that are packed already. Together they must stay below 4 GB. */
export function joinPacked(files: Packed[]): Uint8Array {
  const names = files.map(({ name }) => strToU8(name));
  const nameBytes = names.reduce((sum, name) => sum + name.length, 0);
  const dataBytes = files.reduce((sum, { data }) => sum + data.length, 0);
  const zip = new Uint8Array(files.length * (LOCAL_SIZE + RECORD_SIZE) + 2 * nameBytes + dataBytes + END_SIZE);
  const view = new DataView(zip.buffer);

  /** The part that both headers of a file have, from the flags to the lengths of the name and the extra field. */
  function writeShared(at: number, { method, checksum, data, size }: Packed, name: Uint8Array) {
    view.setUint16(at, 20, true); // the version needed to unpack it
    view.setUint16(at + 2, UTF8, true);
    view.setUint16(at + 4, method, true);
    view.setUint32(at + 6, FIXED_DATE, true);
    view.setUint32(at + 10, checksum, true);
    view.setUint32(at + 14, data.length, true);
    view.setUint32(at + 18, size, true);
    view.setUint16(at + 22, name.length, true);
  }

  let at = 0;
  const offsets = files.map((file, i) => {
    const offset = at;
    view.setUint32(at, LOCAL_SIGNATURE, true);
    writeShared(at + 4, file, names[i]!);
    zip.set(names[i]!, at + LOCAL_SIZE);
    zip.set(file.data, at + LOCAL_SIZE + names[i]!.length);
    at += LOCAL_SIZE + names[i]!.length + file.data.length;
    return offset;
  });
  const directory = at;
  for (const [i, file] of files.entries()) {
    view.setUint32(at, RECORD_SIGNATURE, true);
    view.setUint16(at + 4, 20, true);
    writeShared(at + 6, file, names[i]!);
    view.setUint32(at + 42, offsets[i]!, true);
    zip.set(names[i]!, at + RECORD_SIZE);
    at += RECORD_SIZE + names[i]!.length;
  }
  view.setUint32(at, END_SIGNATURE, true);
  view.setUint16(at + 8, files.length, true);
  view.setUint16(at + 10, files.length, true);
  view.setUint32(at + 12, at - directory, true);
  view.setUint32(at + 16, directory, true);
  return zip;
}
