import type { Rect, Scene } from './build.ts';
import { drawScene, missingImage, type Drawn } from './draw.ts';
import type { Highlight } from './highlight.ts';

const MARGIN = 20;

export interface SvgOptions {
  isTransparent?: boolean;
  highlight?: Highlight | null;
  /** Rules for fonts. They go into the file as they are, so nothing from a map may be in them. */
  css?: string;
  /** Where the picture with this name in the map can be had, or null. */
  addressOf?: AddressOf;
}

export type AddressOf = (href: string) => string | null;

/** The part of the map that a picture of it shows, in whole pixels. */
export function sceneSize({ bounds }: Scene): Rect {
  const [x, y] = [Math.floor(bounds.x - MARGIN), Math.floor(bounds.y - MARGIN)];
  return { x, y, w: Math.ceil(bounds.x + bounds.w + MARGIN) - x, h: Math.ceil(bounds.y + bounds.h + MARGIN) - y };
}

/** The scene as a complete SVG file, and its size in pixels at 100%. */
export function sceneSvg(scene: Scene, { isTransparent = false, highlight = null, css = '', addressOf }: SvgOptions = {}): { svg: string; w: number; h: number } {
  const { x, y, w, h } = sceneSize(scene);
  const background: Drawn[] = isTransparent ? [] : [{ tag: 'rect', attributes: { x, y, width: w, height: h, fill: scene.background } }];
  const inside = (css && `<style>${css}</style>`) + toMarkup([...background, ...drawScene(scene, highlight)], undefined, addressOf);
  return { svg: svgFile({ x, y, w, h }, { w, h }, inside), w, h };
}

/** An SVG file that shows `view` at the given size. */
export function svgFile(view: { x: number; y: number; w: number; h: number }, size: { w: number; h: number }, inside: string): string {
  const box = [view.x, view.y, view.w, view.h].map(value => Math.round(value * 10) / 10).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size.w}" height="${size.h}" viewBox="${box}">${inside}</svg>`;
}

/** SVG text for these shapes. Numbers get at most this many decimals. Pictures without an address become gray boxes. */
export function toMarkup(shapes: Drawn[], decimals = 2, addressOf: AddressOf = () => null): string {
  function write({ tag, attributes: given, text, hint, children }: Drawn): string {
    const address = tag === 'image' ? addressOf(String(given.href)) : null;
    if (tag === 'image' && address === null) return missingImage(given).map(write).join('');
    const attributes = address === null ? given : { ...given, href: address };
    const written = Object.entries(attributes).map(([name, value]) => ` ${nameOf(name)}="${valueOf(name, value)}"`);
    const inside =
      (hint === undefined ? '' : `<title>${escape(hint)}</title>`) +
      (text === undefined ? '' : escape(text)) +
      (children?.map(write).join('') ?? '');
    return `<${tag}${written.join('')}${inside === '' ? '/>' : `>${inside}</${tag}>`}`;
  }
  const factor = 10 ** decimals;
  const round = (value: number) => Math.round(value * factor) / factor + 0; // + 0 turns -0 into 0
  function valueOf(name: string, value: string | number): string {
    if (typeof value === 'number') return String(round(value));
    if (name === 'd' || name === 'transform') return escape(value.replace(/-?\d+\.\d+(?:e-?\d+)?/g, number => String(round(Number(number)))));
    return escape(value);
  }
  return shapes.map(write).join('');
}

/** 'strokeWidth' -> 'stroke-width' */
function nameOf(name: string): string {
  return name === 'xmlSpace' ? 'xml:space' : name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escape(text: string): string {
  // SVG is XML, which has no way at all to write most control characters.
  return text
    .toWellFormed()
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd-\uffff]/g, '')
    .replace(/[&<>"']/g, character => ENTITIES[character]!);
}
