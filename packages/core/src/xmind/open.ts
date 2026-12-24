import { strFromU8, unzipSync, type Unzipped } from 'fflate';
import { crc32 } from './checksum.ts';
import { isObject } from './guards.ts';
import { parseKeeping } from './numbers.ts';
import type { Sheet, Workbook } from './types.ts';
import { readDirectory, type Listed } from './zip.ts';

export type XmindErrorCode = 'not-xmind' | 'legacy' | 'encrypted' | 'damaged' | 'too-large' | 'unsafe-path';

export class XmindError extends Error {
  readonly code: XmindErrorCode;

  constructor(code: XmindErrorCode, options?: ErrorOptions) {
    super(`Cannot open .xmind file: ${code}`, options);
    this.name = 'XmindError';
    this.code = code;
  }
}

const MAX_FILES = 10_000;
const MAX_TOTAL_BYTES = 1024 ** 3;
const MAX_SHEETS_BYTES = 32 * 1024 ** 2;

interface FileInfo {
  name: string;
  originalSize: number;
}

export function assertWithinLimits(files: FileInfo[]): void {
  const total = files.reduce((sum, file) => sum + file.originalSize, 0);
  if (files.length > MAX_FILES || total > MAX_TOTAL_BYTES) throw new XmindError('too-large');
}

function isUnsafePath(name: string): boolean {
  return name.startsWith('/') || name.includes('\\') || name.split('/').includes('..');
}

/**
 * Only the sheets, for pictures. However large the attachments are, this takes little memory, because they stay
 * packed. Contents that are unusually large themselves are refused.
 */
export function openSheets(bytes: Uint8Array): Sheet[] {
  const wanted = ['content.json', 'content.xml', 'manifest.json'];
  const { files, checksums } = unzip(bytes, file => wanted.includes(file.name) && file.originalSize <= MAX_SHEETS_BYTES);
  return parseSheets(checkedContent(files, checksums));
}

export function openXmind(bytes: Uint8Array): Workbook {
  const { files, checksums } = unzip(bytes);
  const content = checkedContent(files, checksums);

  const entries: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(files)) {
    if (name !== 'content.json' && !name.endsWith('/')) entries[name] = data;
  }
  return { sheets: parseSheets(content), entries };
}

function checkedContent(files: Unzipped, checksums: Map<string, number>): Uint8Array {
  const content = files['content.json'];
  if (!content) throw new XmindError(files['content.xml'] ? 'legacy' : 'not-xmind');
  if (isEncrypted(files['manifest.json'])) throw new XmindError('encrypted');
  // Saving writes fresh checksums, so damage missed here would look like good data from then on.
  for (const [name, data] of Object.entries(files)) {
    if (crc32(data) !== checksums.get(name)) throw new XmindError('damaged');
  }
  return content;
}

function listFiles(bytes: Uint8Array): FileInfo[] {
  const listed: FileInfo[] = [];
  unzipSync(bytes, {
    filter(file) {
      listed.push({ name: file.name, originalSize: file.originalSize });
      return false;
    },
  });
  return listed;
}

/** Whether this is a complete .xmind file, as far as can be told without unpacking it. */
export function isXmind(bytes: Uint8Array): boolean {
  try {
    return listFiles(bytes).some(file => file.name === 'content.json');
  } catch {
    return false;
  }
}

/** Every file in the zip under its real name, in order. Throws if anything about them is not acceptable. */
export function listZip(bytes: Uint8Array): (Listed & { name: string; nameInZip: string })[] {
  return explained(bytes, () => {
    // This reads only the file list, so limits apply before anything is unpacked.
    const listed = listFiles(bytes);
    assertWithinLimits(listed);
    if (listed.some(file => isUnsafePath(file.name))) throw new XmindError('unsafe-path');
    const directory = readDirectory(bytes);
    return listed.map(({ name }, i) => {
      const file = directory[i]!;
      return { ...file, nameInZip: name, name: file.isUtf8 ? name : (decodeName(name) ?? name) };
    });
  });
}

function unzip(bytes: Uint8Array, isWanted: (file: FileInfo) => boolean = () => true): { files: Unzipped; checksums: Map<string, number> } {
  const listed = listZip(bytes);
  return explained(bytes, () => {
    const unpacked = unzipSync(bytes, { filter: isWanted });
    const files: Unzipped = {};
    const checksums = new Map<string, number>();
    for (const { nameInZip, name, checksum } of listed) {
      if (!unpacked[nameInZip]) continue;
      files[name] = unpacked[nameInZip];
      checksums.set(name, checksum);
    }
    return { files, checksums };
  });
}

/** Says what is wrong with the bytes when `read` cannot make sense of them. */
export function explained<T>(bytes: Uint8Array, read: () => T): T {
  try {
    return read();
  } catch (cause) {
    if (cause instanceof XmindError) throw cause;
    const looksLikeZip = bytes[0] === 0x50 && bytes[1] === 0x4b; // "PK"
    throw new XmindError(looksLikeZip ? 'damaged' : 'not-xmind', { cause });
  }
}

/** Some programs write names in UTF-8 without marking them, and fflate then reads each byte as a letter. */
function decodeName(name: string): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(name, letter => letter.charCodeAt(0)));
  } catch {
    return null;
  }
}

function isEncrypted(manifest: Uint8Array | undefined): boolean {
  if (!manifest) return false;
  try {
    const parsed = JSON.parse(strFromU8(manifest));
    return Boolean(parsed?.['file-entries']?.['content.json']?.['encryption-data']);
  } catch {
    return false; // an unreadable manifest does not stop the map from opening
  }
}

function parseSheets(content: Uint8Array): Sheet[] {
  let parsed: unknown;
  try {
    parsed = parseKeeping(new TextDecoder('utf-8', { fatal: true }).decode(content));
  } catch (cause) {
    throw new XmindError('damaged', { cause });
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.every(isSheet)) throw new XmindError('damaged');
  return parsed;
}

function isSheet(value: unknown): value is Sheet {
  return isObject(value) && isObject(value.rootTopic);
}
