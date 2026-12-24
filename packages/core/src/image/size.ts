export type ImageType = 'png' | 'jpeg' | 'gif' | 'webp' | 'svg';

export interface Size {
  w: number;
  h: number;
}

/** Longer texts than this before the first tag, or longer first tags, are nothing a drawing program writes. */
const SVG_START = 65_536;
/** What browsers assume for an SVG picture that does not say how large it is. */
const DEFAULT_SVG: Size = { w: 300, h: 150 };

const letters = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** What kind of picture this is, judged by its contents only. Names of files can lie. */
export function imageType(bytes: Uint8Array): ImageType | null {
  if (letters(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (letters(bytes, 0, 3) === '\xff\xd8\xff') return 'jpeg';
  if (/^GIF8[79]a/.test(letters(bytes, 0, 6))) return 'gif';
  if (letters(bytes, 0, 4) === 'RIFF' && letters(bytes, 8, 12) === 'WEBP') return 'webp';
  return svgTag(bytes) === null ? null : 'svg';
}

/** The size a browser shows the picture in, or null if it cannot be told. Reads only the beginning of the file. */
export function imageSize(bytes: Uint8Array): Size | null {
  try {
    const size = readSize(bytes);
    return size && size.w > 0 && size.h > 0 ? size : null;
  } catch (error) {
    if (error instanceof RangeError) return null; // cut off
    throw error;
  }
}

function readSize(bytes: Uint8Array): Size | null {
  const view = viewOf(bytes);
  switch (imageType(bytes)) {
    case 'png':
      return { w: view.getUint32(16), h: view.getUint32(20) };
    case 'gif':
      return { w: view.getUint16(6, true), h: view.getUint16(8, true) };
    case 'jpeg':
      return jpegSize(view, bytes);
    case 'webp':
      return webpSize(view, bytes);
    case 'svg':
      return svgSize(svgTag(bytes)!);
    case null:
      return null;
  }
}

function webpSize(view: DataView, bytes: Uint8Array): Size | null {
  switch (letters(bytes, 12, 16)) {
    case 'VP8X':
      return { w: (view.getUint32(24, true) & 0xffffff) + 1, h: view.getUint16(27, true) + (view.getUint8(29) << 16) + 1 };
    case 'VP8L': {
      const bits = view.getUint32(21, true); // 14 bits each
      return { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case 'VP8 ':
      return { w: view.getUint16(26, true) & 0x3fff, h: view.getUint16(28, true) & 0x3fff };
    default:
      return null;
  }
}

function jpegSize(view: DataView, bytes: Uint8Array): Size | null {
  let isTurned = false;
  for (let at = 2; ; ) {
    if (view.getUint8(at) !== 0xff) return null;
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) {
      at++; // any number of these may stand in front
      continue;
    }
    const isStartOfFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isStartOfFrame) {
      const [h, w] = [view.getUint16(at + 5), view.getUint16(at + 7)];
      return isTurned ? { w: h, h: w } : { w, h };
    }
    if (marker === 0xe1 && letters(bytes, at + 4, at + 10) === 'Exif\0\0') isTurned = isOnItsSide(view, at + 10);
    at += 2 + view.getUint16(at + 2);
  }
}

/** Whether the camera was held upright, so that the picture has to be turned by 90° either way. */
function isOnItsSide(view: DataView, start: number): boolean {
  try {
    const isLittle = view.getUint16(start) === 0x4949;
    const list = start + view.getUint32(start + 4, isLittle);
    const count = view.getUint16(list, isLittle);
    for (let i = 0; i < count; i++) {
      const at = list + 2 + i * 12;
      if (view.getUint16(at, isLittle) === 0x0112) return view.getUint16(at + 8, isLittle) >= 5;
    }
  } catch {
    // Such details are often broken, and the picture is fine without them.
  }
  return false;
}

/* ---------- SVG ---------- */

/** The attributes of the outermost tag, or null if this is no SVG file. */
function svgTag(bytes: Uint8Array): string | null {
  const text = new TextDecoder().decode(bytes.subarray(0, SVG_START));
  let at = 0;
  for (;;) {
    while (/\s/.test(text[at] ?? '')) at++;
    if (text.startsWith('<!--', at)) at = after(text, '-->', at + 4);
    else if (text.startsWith('<?', at)) at = after(text, '?>', at);
    else if (/^<!doctype/i.test(text.slice(at, at + 9))) at = afterDoctype(text, at);
    else break;
    if (at === -1) return null;
  }
  if (!/^<svg[\s/>]/.test(text.slice(at, at + 5))) return null;
  const end = text.indexOf('>', at);
  return end === -1 ? null : text.slice(at + 4, end);
}

function after(text: string, end: string, from: number): number {
  const at = text.indexOf(end, from);
  return at === -1 ? -1 : at + end.length;
}

function afterDoctype(text: string, from: number): number {
  const [bracket, end] = [text.indexOf('[', from), text.indexOf('>', from)];
  if (bracket === -1 || bracket > end) return end === -1 ? -1 : end + 1;
  const close = text.indexOf(']', bracket);
  return close === -1 ? -1 : after(text, '>', close);
}

/** How many pixels each unit has. Without a font to go by, `em` counts as 16. */
const UNITS: Record<string, number> = { '': 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, em: 16, ex: 8 };

function svgSize(attributes: string): Size {
  const values = new Map([...attributes.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, name, a, b]) => [name!, a ?? b!]));
  const length = (name: string) => {
    const [, number, unit] = /^\s*([\d.]+(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(values.get(name) ?? '') ?? [];
    const factor = UNITS[unit?.toLowerCase() ?? ''];
    return number === undefined || factor === undefined ? null : Math.round(Number(number) * factor * 100) / 100;
  };
  const [, , boxW, boxH] = (values.get('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const box = boxW! > 0 && boxH! > 0 ? { w: boxW!, h: boxH! } : null;
  const [w, h] = [length('width'), length('height')];
  if (w !== null && h !== null) return { w, h };
  if (!box) return { w: w ?? DEFAULT_SVG.w, h: h ?? DEFAULT_SVG.h };
  if (w !== null) return { w, h: (w * box.h) / box.w };
  if (h !== null) return { w: (h * box.w) / box.h, h };
  return box;
}
