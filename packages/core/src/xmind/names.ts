/** What common file systems allow for one name. */
export const MAX_NAME_BYTES = 255;

const encoder = new TextEncoder();
export const bytesIn = (text: string): number => encoder.encode(text).length;

/** The name of a file, such as "Plan copy.xmind". If that would be too long, `base` gets shorter, by whole characters. */
export function nameWith(base: string, suffix: string, ending: string): string {
  const rest = suffix + ending;
  let room = MAX_NAME_BYTES - bytesIn(rest);
  if (bytesIn(base) <= room) return base + rest;
  let kept = '';
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(base)) {
    room -= bytesIn(segment);
    if (room < 0) break;
    kept += segment;
  }
  return (kept.trimEnd() || 'Map') + rest;
}
