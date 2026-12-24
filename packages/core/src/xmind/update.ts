import { strFromU8, strToU8 } from 'fflate';
import { isObject } from './guards.ts';
import { assertWithinLimits, explained, listZip, XmindError } from './open.ts';
import { saveXmind } from './save.ts';
import type { Workbook } from './types.ts';
import { joinPacked, packedData, type Packed } from './zip.ts';

/*
 * An update holds what is needed to turn one version of a file into the next: the length of the head in
 * 4 bytes, the head as JSON, and a zip with the sheets and all files that are new or different.
 * The head names the files to take over from the old version.
 */
const HEAD_AT = 4;

/** What changed since `saved`, or null if no file stays the same, so that all has to be sent anyway. */
export function updateOf(workbook: Workbook, saved: Workbook): Uint8Array | null {
  const files = Object.entries(workbook.entries);
  const isKept = ([name, data]: [string, Uint8Array]) => Object.hasOwn(saved.entries, name) && saved.entries[name] === data;
  const keep = files.filter(isKept).map(([name]) => name);
  if (keep.length === 0) return null;

  const head = strToU8(JSON.stringify({ keep }));
  const changed = saveXmind({ ...workbook, entries: Object.fromEntries(files.filter(file => !isKept(file))) });
  const update = new Uint8Array(HEAD_AT + head.length + changed.length);
  new DataView(update.buffer).setUint32(0, head.length, true);
  update.set(head, HEAD_AT);
  update.set(changed, HEAD_AT + head.length);
  return update;
}

/** The next version of a file. Everything stays packed. Throws an XmindError if the update does not fit the file. */
export function applyUpdate(file: Uint8Array, update: Uint8Array): Uint8Array {
  return explained(file, () => {
    const headEnd = HEAD_AT + new DataView(update.buffer, update.byteOffset, update.byteLength).getUint32(0, true);
    if (headEnd > update.length) throw new XmindError('damaged');
    const head: unknown = JSON.parse(strFromU8(update.subarray(HEAD_AT, headEnd)));
    if (!isObject(head) || !Array.isArray(head.keep)) throw new XmindError('damaged');

    const changed = packedFiles(update.subarray(headEnd));
    if (!changed.has('content.json')) throw new XmindError('damaged');
    const old = packedFiles(file);
    const files = new Map(changed);
    for (const name of head.keep as unknown[]) {
      const kept = old.get(name as string);
      if (!kept || files.has(kept.name)) throw new XmindError('damaged');
      files.set(kept.name, kept);
    }
    const all = [...files.values()];
    assertWithinLimits(all.map(({ name, size }) => ({ name, originalSize: size })));
    return joinPacked(all);
  });
}

function packedFiles(zip: Uint8Array): Map<string, Packed> {
  return new Map(
    listZip(zip).map(file => {
      if (file.isEncrypted) throw new XmindError('damaged');
      const { name, checksum, method, size } = file;
      return [name, { name, checksum, method, size, data: packedData(zip, file) }];
    }),
  );
}
