import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';

export function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', `${name}.xmind`)));
}

/** Zips `sheets` as content.json, plus any extra files. */
export function buildXmind(sheets: unknown, extra: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync({ 'content.json': strToU8(JSON.stringify(sheets)), ...extra });
}

/** Makes any later change to `value` throw. */
export function deepFreeze<T>(value: T): T {
  // Bytes cannot be frozen, and are never edited in place anyway.
  if (typeof value !== 'object' || value === null || Object.isFrozen(value) || ArrayBuffer.isView(value)) return value;
  Object.freeze(value);
  Object.values(value).forEach(deepFreeze);
  return value;
}

/** Rewrites the end of a zip the way zip64 writers do: the real numbers move to a record of their own. */
export function asZip64(bytes: Uint8Array): Uint8Array {
  const end = bytes.length - 22;
  const old = new DataView(bytes.buffer, bytes.byteOffset + end, 22);
  const out = new Uint8Array(end + 56 + 20 + 22);
  out.set(bytes.subarray(0, end));
  out.set(bytes.subarray(end), end + 76);
  const view = new DataView(out.buffer);
  view.setUint32(end, 0x06064b50, true);
  view.setUint32(end + 32, old.getUint16(8, true), true);
  view.setUint32(end + 48, old.getUint32(16, true), true);
  view.setUint32(end + 56, 0x07064b50, true);
  view.setUint32(end + 64, end, true);
  view.setUint16(end + 76 + 8, 0xffff, true);
  view.setUint32(end + 76 + 16, 0xffffffff, true);
  return out;
}

/** Zips a file under this name, marked as not being UTF-8. */
export function unmarkedName(name: Uint8Array): Uint8Array {
  const zip = zipSync({ 'content.json': strToU8('[{"rootTopic":{}}]'), ['x'.repeat(name.length)]: strToU8('data') });
  const at = (from: number) => zip.findIndex((_, i) => i >= from && zip.subarray(i, i + name.length).every(byte => byte === 120));
  for (let i = at(0); i !== -1; i = at(i + name.length)) zip.set(name, i);
  return zip;
}
