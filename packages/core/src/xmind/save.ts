import { strToU8, zipSync, type Zippable } from 'fflate';
import type { Workbook } from './types.ts';

export const ALREADY_COMPRESSED = /\.(png|jpe?g|gif|webp|zip|xmind)$/i;

// Zip dates are local time and cannot be earlier than 1980, so build this one from local parts.
const FIXED_DATE = new Date(1980, 0, 1);

export function saveXmind(workbook: Workbook): Uint8Array {
  const files: Zippable = { 'content.json': strToU8(JSON.stringify(workbook.sheets)) };
  for (const [name, data] of Object.entries(workbook.entries)) {
    files[name] = [data, { level: ALREADY_COMPRESSED.test(name) ? 0 : 6 }];
  }
  return zipSync(files, { level: 6, mtime: FIXED_DATE });
}
