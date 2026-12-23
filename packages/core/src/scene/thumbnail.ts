import type { Sheet } from '../xmind/types.ts';
import { FLAG_WIDTH, type MeasureText } from '../text/measure.ts';
import { buildScene, type Rect, type SceneNode } from './build.ts';

const WIDTH = 480;
const HEIGHT = 300;
const MARGIN = 16;
/** Titles smaller than this, in pixels of the picture, cannot be read and are left out. */
const SMALLEST_TEXT = 4;

/** Close enough for a small picture. Only a browser can really measure text. */
const estimate: MeasureText = (text, { size }) =>
  [...text].reduce((sum, letter) => sum + (letter > '\u2e7f' ? 1 : 0.55), 0) * size;

/** A small picture of a sheet, as a complete SVG file. */
export function thumbnailSvg(sheet: Sheet): string {
  const scene = buildScene(sheet, estimate);
  const { bounds } = scene;
  const scale = Math.min(1, (WIDTH - 2 * MARGIN) / bounds.w, (HEIGHT - 2 * MARGIN) / bounds.h);
  const view: Rect = { w: WIDTH / scale, h: HEIGHT / scale, x: 0, y: 0 };
  view.x = bounds.x + (bounds.w - view.w) / 2;
  view.y = bounds.y + (bounds.h - view.h) / 2;

  const lines = scene.edges.map(
    ({ d, color, width }) => `<path d="${roundNumbers(d)}" stroke="${escape(color)}" stroke-width="${round(width)}"/>`,
  );
  const topics = scene.nodes.map(node => {
    const title = node.style.fontSize * scale >= SMALLEST_TEXT ? titleOf(node) : '';
    return `<g data-topic="">${outlineOf(node, scene.background)}${title}</g>`;
  });
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="${[view.x, view.y, view.w, view.h].map(round).join(' ')}">` +
    `<rect ${place(view)} fill="${escape(scene.background)}"/>` +
    `<g fill="none">${lines.join('')}</g>${topics.join('')}</svg>`
  );
}

function outlineOf({ box, style, kind }: SceneNode, background: string): string {
  // Lines start at the central topic's center, so an unfilled one still has to cover them.
  const fill = `fill="${escape(style.fill ?? (kind === 'central' ? background : 'none'))}"`;
  const border = style.borderWidth > 0 ? ` stroke="${escape(style.borderColor)}" stroke-width="${round(style.borderWidth)}"` : '';
  if (style.shape === 'underline') {
    const filled = style.fill === null ? '' : `<rect ${place(box)} ${fill}/>`;
    return `${filled}<path d="M${round(box.x)} ${round(box.y + box.h)}h${round(box.w)}" fill="none"${border}/>`;
  }
  if (style.shape === 'ellipse') {
    const [rx, ry] = [box.w / 2, box.h / 2];
    return `<ellipse cx="${round(box.x + rx)}" cy="${round(box.y + ry)}" rx="${round(rx)}" ry="${round(ry)}" ${fill}${border}/>`;
  }
  return `<rect ${place(box)}${style.shape === 'roundedRect' ? ' rx="8"' : ''} ${fill}${border}/>`;
}

function titleOf({ box, size, style, flags }: SceneNode): string {
  const left = box.x + size.padX;
  const right = box.x + box.w - size.padX - flags.length * FLAG_WIDTH;
  const [x, anchor] = { left: [left, 'start'], center: [(left + right) / 2, 'middle'], right: [right, 'end'] }[style.align] as [number, string];
  const first = box.y + box.h / 2 - ((size.lines.length - 1) * size.lineHeight) / 2 + style.fontSize * 0.36;
  const look =
    `font-family="${escape(style.fontFamily)}" font-size="${round(style.fontSize)}" font-weight="${style.fontWeight}"` +
    `${style.italic ? ' font-style="italic"' : ''} fill="${escape(style.textColor)}" text-anchor="${anchor}"`;
  const lines = size.lines.map((line, i) =>
    line.trim() === '' ? '' : `<text x="${round(x)}" y="${round(first + i * size.lineHeight)}" ${look}>${escape(line)}</text>`,
  );
  return lines.join('');
}

const place = ({ x, y, w, h }: Rect) => `x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}"`;
const round = (value: number) => Math.round(value * 10) / 10;
const roundNumbers = (path: string) => path.replace(/-?\d+\.\d+/g, number => String(round(Number(number))));

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escape(text: string): string {
  // SVG is XML, which has no way at all to write most control characters.
  return text.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd-\uffff]/g, '').replace(/[&<>"']/g, character => ENTITIES[character]!);
}
