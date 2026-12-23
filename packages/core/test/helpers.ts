import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';

export function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`./fixtures/${name}.xmind`, import.meta.url)));
}

/** Zips `sheets` as content.json, plus any extra files. */
export function buildXmind(sheets: unknown, extra: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync({ 'content.json': strToU8(JSON.stringify(sheets)), ...extra });
}
