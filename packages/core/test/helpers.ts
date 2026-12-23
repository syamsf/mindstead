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
