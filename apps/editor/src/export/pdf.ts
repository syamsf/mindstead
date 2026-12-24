import {
  drawScene,
  equationOf,
  imageType,
  pdfFile,
  sceneSize,
  TEXT_PICTURE,
  textPictures,
  type Drawn,
  type GlyphsOf,
  type Highlight,
  type PdfPicture,
  type Rect,
  type Scene,
} from '@mindmap/core';
import { createBrowserMeasure } from '../browserMeasure.ts';
import { renderEquation } from '../equation.ts';
import type { Pictures } from '../pictures.ts';
import { fontParts } from './fonts.ts';

/** What is not made of shapes gets this many pixels for each one on the map. */
const SHARP = { text: 4, svg: 3, most: 4 };
/** Browsers can make no larger pictures. */
const MOST_PIXELS = 16_000;
const QUALITY = 0.92;

export interface Page {
  scene: Scene;
  faded: Highlight | null;
}

/** A PDF file with one page for each scene. Calls `onPage` with the number of each page before it is made. */
export async function toPdf(pages: Page[], title: string, pictures: Pictures, onPage: (number: number) => Promise<void>): Promise<Uint8Array> {
  const drawings: { scene: Scene; shapes: Drawn[] }[] = [];
  const found = new Map<string, PdfPicture | null>();
  for (const [i, { scene, faded }] of pages.entries()) {
    await onPage(i + 1);
    const shapes = await withEquations(drawScene(scene, faded), scene);
    for (const [href, size] of imagesIn(shapes, new Map())) {
      if (!found.has(href)) found.set(href, await pictureAt(href, size, pictures));
    }
    drawings.push({ scene, shapes });
  }

  const measure = createBrowserMeasure();
  const all = drawings.flatMap(({ shapes }) => shapes);
  const { createLetters } = await import('./letters.ts');
  const glyphsOf: GlyphsOf = createLetters(await fontParts(textIn(all), hasItalics(all)), measure);
  const lines = new Map(textPictures(all, glyphsOf).map(line => [line.key, line]));
  const pictureOf = (key: string) => {
    const line = lines.get(key);
    return line ? pictureOfLine(line, measure(line.text, line.font)) : (found.get(key) ?? null);
  };
  return pdfFile(drawings.map(({ scene, shapes }) => ({ shapes, view: sceneSize(scene), background: scene.background })), title, glyphsOf, pictureOf);
}

function* everyShape(shapes: Drawn[]): Generator<Drawn> {
  for (const shape of shapes) {
    yield shape;
    if (shape.children) yield* everyShape(shape.children);
  }
}
const textIn = (shapes: Drawn[]) => [...everyShape(shapes)].map(({ text }) => text ?? '').join('');
const hasItalics = (shapes: Drawn[]) => [...everyShape(shapes)].some(({ attributes }) => attributes.fontStyle === 'italic');

/** The addresses of all images, and the largest size each is shown in. */
function imagesIn(shapes: Drawn[], sizes: Map<string, number>): Map<string, number> {
  for (const { tag, attributes } of everyShape(shapes)) {
    if (tag !== 'image') continue;
    const href = String(attributes.href);
    sizes.set(href, Math.max(sizes.get(href) ?? 0, Number(attributes.width), Number(attributes.height)));
  }
  return sizes;
}

/* ---------- pictures ---------- */

/** The pixels of an image in the map, or null if it cannot be shown. `shown` is its longer side on the map. */
async function pictureAt(href: string, shown: number, pictures: Pictures): Promise<PdfPicture | null> {
  const bytes = pictures.bytesOf(href);
  if (!bytes) return null;
  try {
    const type = imageType(bytes);
    const image = new Image();
    // With a web page inside, an SVG can only be read from an address that holds it all.
    image.src = (type === 'svg' ? await pictures.dataUrlOf(href) : pictures.urlOf(href))!;
    await image.decode();
    const longest = Math.max(image.naturalWidth, image.naturalHeight) || 1;
    // Nobody zooms in far enough to see more than that.
    const scale = Math.min(type === 'svg' ? (shown * SHARP.svg) / longest : Math.min(1, (shown * SHARP.most) / longest), MOST_PIXELS / longest);
    const [w, h] = [image.naturalWidth, image.naturalHeight].map(side => Math.max(1, Math.round(side * scale))) as [number, number];
    const { canvas, context } = canvasOf(w, h);
    context.drawImage(image, 0, 0, w, h);
    // Drawn anew, a photo stands upright, whichever way the camera was held.
    if (type === 'jpeg') return { w, h, jpeg: await jpegOf(canvas) };
    return { w, h, rgba: new Uint8Array(context.getImageData(0, 0, w, h).data.buffer) };
  } catch (error) {
    console.warn('A picture could not be read', error);
    return null;
  }
}

async function jpegOf(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
  if (!blob) throw new Error('The browser could not store a photo');
  return new Uint8Array(await blob.arrayBuffer());
}

function canvasOf(width: number, height: number) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser could not make a picture');
  return { canvas, context };
}

/** A line in writing that our font does not have, drawn by the browser. */
function pictureOfLine({ text, font, fill }: ReturnType<typeof textPictures>[number], width: number): PdfPicture {
  const { above, below, aside } = TEXT_PICTURE;
  const [fullWidth, fullHeight] = [width + 2 * aside * font.size, (above + below) * font.size];
  const h = Math.ceil(fullHeight * Math.min(SHARP.text, MOST_PIXELS / fullWidth));
  const scale = h / fullHeight;
  const w = Math.max(1, Math.round(fullWidth * scale));
  const { context } = canvasOf(w, h);
  context.font = `${font.italic ? 'italic ' : ''}${font.weight} ${font.size * scale}px ${font.family}`;
  context.direction = 'ltr';
  context.fillStyle = fill;
  context.fillText(text, aside * font.size * scale, above * font.size * scale);
  return { w, h, rgba: new Uint8Array(context.getImageData(0, 0, w, h).data.buffer) };
}

/* ---------- equations ---------- */

/** With shapes in place of the pictures of equations, so that they are sharp in any size. */
async function withEquations(shapes: Drawn[], scene: Scene): Promise<Drawn[]> {
  const equations = new Map<string, string>();
  for (const { topic, size } of scene.nodes) {
    const latex = equationOf(topic);
    if (size.image?.isEquation && size.image.name !== null && latex !== null) equations.set(`xap:${size.image.name}`, latex);
  }
  if (equations.size === 0) return shapes;
  const drawn = new Map<string, string>();
  for (const [href, latex] of equations) {
    try {
      drawn.set(href, (await renderEquation(latex)).svg);
    } catch (error) {
      console.warn('An equation stays a picture', error);
    }
  }
  const replace = (shape: Drawn): Drawn => {
    if (shape.children) return { ...shape, children: shape.children.map(replace) };
    const svg = shape.tag === 'image' ? drawn.get(String(shape.attributes.href)) : undefined;
    if (svg === undefined) return shape;
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(name => Number(shape.attributes[name])) as [number, number, number, number];
    const parts = equationShapes(svg, { x, y, w, h }, hexOf);
    return parts ? { tag: 'g', attributes: {}, children: parts } : shape;
  };
  return shapes.map(replace);
}

/** Any color of a style sheet as '#rrggbb'. */
function hexOf(color: string): string {
  const { context } = canvasOf(1, 1);
  context.fillStyle = color;
  return String(context.fillStyle);
}

/** An equation as shapes that fill this place, or null if there is something in it that a PDF cannot have. */
export function equationShapes(svg: string, { x, y, w, h }: Rect, colorOf: (color: string) => string): Drawn[] | null {
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  const [left, top, width, height] = (root.getAttribute('viewBox') ?? '').split(' ').map(Number) as [number, number, number, number];
  if (!(width > 0) || !(height > 0)) return null;
  const scale = Math.min(w / width, h / height);
  const [dx, dy] = [x + (w - width * scale) / 2 - left * scale, y + (h - height * scale) / 2 - top * scale];
  const shape: Drawn = { tag: 'g', attributes: { transform: `translate(${dx} ${dy}) scale(${scale})` }, children: [...root.children].map(child => shapeOf(child, colorOf)) };
  try {
    pdfFile([{ shapes: [shape], view: { x, y, w, h }, background: null }], '', () => null, () => null); // throws if there is anything it does not know
    return [shape];
  } catch (error) {
    console.warn('An equation stays a picture', error);
    return null;
  }
}

function shapeOf(element: Element, colorOf: (color: string) => string): Drawn {
  const attributes: Drawn['attributes'] = {};
  for (const { name, value } of element.attributes) {
    if (name.startsWith('xmlns')) continue;
    const isColor = (name === 'fill' || name === 'stroke') && value !== 'none';
    attributes[name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())] = isColor ? colorOf(value) : value;
  }
  if (element.tagName === 'line') {
    const { x1 = 0, y1 = 0, x2 = 0, y2 = 0, ...others } = attributes;
    return { tag: 'path', attributes: { ...others, d: `M${x1} ${y1}L${x2} ${y2}` } };
  }
  const children = [...element.children].map(child => shapeOf(child, colorOf));
  return { tag: element.tagName as Drawn['tag'], attributes, ...(children.length > 0 && { children }) };
}
