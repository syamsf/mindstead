import type { MeasureText } from '../text/measure.ts';
import { FLAG_WIDTH } from '../text/measure.ts';
import type { Sheet } from '../xmind/types.ts';
import { buildScene, type Rect, type SceneNode } from './build.ts';
import { drawBadge, drawEdge, drawOutline, drawTitle, type Drawn } from './draw.ts';
import { toMarkup } from './svg.ts';

const WIDTH = 480;
const HEIGHT = 300;
const MARGIN = 16;
/** Titles smaller than this, in pixels of the picture, cannot be read. A bar takes their place. */
const SMALLEST_TEXT = 4;
const DECIMALS = 1;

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

  const isReadable = (size: number) => size * scale >= SMALLEST_TEXT;
  const topics = scene.nodes.map(node => {
    const title = isReadable(node.style.fontSize) ? drawTitle(node) : barFor(node);
    const badge = isReadable(11) ? drawBadge(node, scene) : [];
    return `<g data-topic="">${toMarkup([...drawOutline(node), ...title, ...badge], DECIMALS)}</g>`;
  });
  const place = [view.x, view.y, view.w, view.h].map(value => Math.round(value * 10) / 10);
  const background: Drawn = { tag: 'rect', attributes: { x: view.x, y: view.y, width: view.w, height: view.h, fill: scene.background } };
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="${place.join(' ')}">` +
    `${toMarkup([background, ...scene.edges.map(drawEdge)], DECIMALS)}${topics.join('')}</svg>`
  );
}

function barFor({ box, size, style, flags }: SceneNode): Drawn[] {
  if (size.lines.every(line => line.trim() === '')) return [];
  const height = (size.lines.length - 1) * size.lineHeight + style.fontSize * 0.5;
  const width = Math.max(0, box.w - 2 * size.padX - flags.length * FLAG_WIDTH);
  return [
    {
      tag: 'rect',
      attributes: { x: box.x + size.padX, y: box.y + (box.h - height) / 2, width, height, fill: style.textColor, opacity: 0.3 },
    },
  ];
}
