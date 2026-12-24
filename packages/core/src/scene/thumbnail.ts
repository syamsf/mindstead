import type { MeasureText } from '../text/measure.ts';
import type { Sheet } from '../xmind/types.ts';
import { buildScene, type Rect, type SceneNode } from './build.ts';
import { drawBack, drawBadge, drawBrackets, drawEdge, drawFront, drawOutline, drawTabs, drawTopic, type Drawn } from './draw.ts';
import { svgFile, toMarkup } from './svg.ts';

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
    const topic = isReadable(node.style.fontSize) ? drawTopic(node, scene, false) : [...drawOutline(node, scene), ...barFor(node)];
    const badge = isReadable(11) ? drawBadge(node, scene) : [];
    return `<g data-topic="">${toMarkup([...topic, ...badge], DECIMALS)}</g>`;
  });
  const background: Drawn = { tag: 'rect', attributes: { x: view.x, y: view.y, width: view.w, height: view.h, fill: scene.background } };
  return svgFile(view, { w: WIDTH, h: HEIGHT }, toMarkup([background, ...drawBack(scene), ...scene.edges.map(drawEdge), ...drawTabs(scene, null, isReadable), ...drawBrackets(scene)], DECIMALS) + topics.join('') + toMarkup(drawFront(scene, null, isReadable), DECIMALS));
}

function barFor({ box, size, style }: SceneNode): Drawn[] {
  if (size.lines.every(line => line.trim() === '')) return [];
  const { x, y, w, h } = size.title;
  const height = h - size.lineHeight + style.fontSize * 0.5;
  return [
    {
      tag: 'rect',
      attributes: { x: box.x + x, y: box.y + y + (h - height) / 2, width: w, height, fill: style.textColor, opacity: 0.3 },
    },
  ];
}
