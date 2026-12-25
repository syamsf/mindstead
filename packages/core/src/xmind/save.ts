import { strToU8, zipSync, type Zippable } from 'fflate';
import type { Workbook } from './types.ts';

export const ALREADY_COMPRESSED = /\.(png|jpe?g|gif|webp|zip|xmind)$/i;

export function saveXmind(workbook: Workbook): Uint8Array {
  const files: Zippable = { 'content.json': strToU8(JSON.stringify(workbook.sheets)) };
  for (const [name, data] of Object.entries(workbook.entries)) {
    files[name] = [data, { level: ALREADY_COMPRESSED.test(name) ? 0 : 6 }];
  }
  // Always the same date. Zip dates are local time and cannot be earlier than 1980, so it is made from local parts,
  // and each time, because the server sets its time zone after this file was loaded.
  return zipSync(files, { level: 6, mtime: new Date(1980, 0, 1) });
}
