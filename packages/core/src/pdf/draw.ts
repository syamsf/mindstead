import { missingImage, type Drawn } from '../scene/draw.ts';
import type { FontSpec, Rect } from '../text/measure.ts';
import { PdfFonts, type Glyph } from './fonts.ts';
import { pathToPdf, write } from './path.ts';
import { PdfObjects, textString } from './write.ts';

export type { Glyph };

/** The letters of a line, or null if one is not in the font or has to be written from right to left. */
export type GlyphsOf = (text: string, font: FontSpec) => Glyph[] | null;

/** `jpeg` is a file as it is, `rgba` has four bytes for each pixel. */
export interface PdfPicture {
  w: number;
  h: number;
  jpeg?: Uint8Array;
  rgba?: Uint8Array;
}

export interface PdfPage {
  shapes: Drawn[];
  /** The part of the drawing that is on the page. */
  view: Rect;
  /** Null for none. */
  background: string | null;
}

/** How much a picture of a line shows around its baseline and around its letters, in font sizes. */
export const TEXT_PICTURE = { above: 1.25, below: 0.5, aside: 0.25 };

const POINTS = 0.75;
/** 200 inches. Readers show no more of a page, unless its unit is larger. */
const LONGEST = 14_400;

/** A PDF file with these pages, each as large as what it shows. `pictureOf` gets the address of an image, or a key from `textPictures`. */
export function pdfFile(pages: PdfPage[], title: string, glyphsOf: GlyphsOf, pictureOf: (key: string) => PdfPicture | null): Uint8Array {
  const objects = new PdfObjects();
  const shared: Shared = { objects, glyphsOf, pictureOf, fonts: new PdfFonts(objects), resources: objects.reserve(), named: new Map(), opacities: new Map(), images: new Map() };
  const parent = objects.reserve();
  const numbers = pages.map(({ shapes, view, background }) => {
    const unit = Math.max(1, (Math.max(view.w, view.h) * POINTS) / LONGEST);
    const scale = POINTS / unit;
    const [w, h] = [view.w * scale, view.h * scale];
    const matrix: Matrix = [scale, 0, 0, -scale, -view.x * scale, (view.y + view.h) * scale];
    const ground: Drawn[] = background === null ? [] : [{ tag: 'rect', attributes: { x: view.x, y: view.y, width: view.w, height: view.h, fill: background } }];
    // SVG cuts off the points of sharp corners earlier than PDF.
    const content = ['4 M', transform(matrix), draw([...ground, ...shapes], { shared, view, inherited: {} })].join('\n');
    const contents = objects.addStream('', content);
    const size = `/MediaBox[0 0 ${write(w)} ${write(h)}]${unit > 1 ? `/UserUnit ${unit.toFixed(6)}` : ''}`;
    return objects.add(`<</Type/Page/Parent ${parent} 0 R${size}/Contents ${contents} 0 R/Resources ${shared.resources} 0 R>>`);
  });
  objects.add(`<</Type/Pages/Kids[${numbers.map(number => `${number} 0 R`).join(' ')}]/Count ${numbers.length}>>`, parent);
  shared.fonts.finish();
  objects.add(resourcesIn(shared), shared.resources);
  const root = objects.add(`<</Type/Catalog/Pages ${parent} 0 R>>`);
  return objects.file(root, objects.add(title === '' ? '<<>>' : `<</Title${textString(title)}>>`));
}

/** The lines that `glyphsOf` has no letters for. The file needs a picture for each. */
export function textPictures(shapes: Drawn[], glyphsOf: GlyphsOf): { key: string; text: string; font: FontSpec; fill: string }[] {
  const found = new Map<string, { key: string; text: string; font: FontSpec; fill: string }>();
  function search(shape: Drawn, inherited: Attributes) {
    const attributes = { ...inherited, ...styleIn(shape.attributes) };
    for (const { text, font, fill } of shape.tag === 'text' ? linesOf({ ...shape, attributes: { ...attributes, ...shape.attributes } }) : []) {
      const key = keyOf(text, font, fill);
      if (!found.has(key) && glyphsOf(text, font) === null) found.set(key, { key, text, font, fill });
    }
    if (shape.tag === 'g') for (const child of shape.children ?? []) search(child, attributes);
  }
  for (const shape of shapes) search(shape, {});
  return [...found.values()];
}

const keyOf = (text: string, { family, size, weight, italic }: FontSpec, fill: string) => `text:${JSON.stringify([text, family, size, weight, italic, fill])}`;

/* ---------- drawing ---------- */

type Attributes = Drawn['attributes'];
/** As `cm` takes it: x' = ax + cy + e, y' = bx + dy + f. */
type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

/** What all pages of a file have in common. */
interface Shared {
  objects: PdfObjects;
  fonts: PdfFonts;
  glyphsOf: GlyphsOf;
  pictureOf: (key: string) => PdfPicture | null;
  /** The number of the list of everything that drawings refer to by name. */
  resources: number;
  /** Pictures and see-through groups, by name. */
  named: Map<string, number>;
  opacities: Map<number, string>;
  images: Map<string, { name: string; w: number; h: number } | null>;
}

interface Context {
  shared: Shared;
  /** What is in sight, in the units of the shapes. */
  view: Rect;
  inherited: Attributes;
}

const STYLE = ['fill', 'stroke', 'strokeWidth', 'strokeLinecap', 'strokeLinejoin', 'strokeDasharray'];
/** What each shape can have besides a style, an opacity and a transform. */
const KNOWN: Record<Drawn['tag'], string[]> = {
  g: [],
  rect: ['x', 'y', 'width', 'height', 'rx'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  path: ['d'],
  image: ['x', 'y', 'width', 'height', 'href'],
  text: ['x', 'y', 'textAnchor', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'textDecoration', 'xmlSpace'],
  tspan: ['x', 'y'],
};
const styleIn = (attributes: Attributes): Attributes => Object.fromEntries(Object.entries(attributes).filter(([name]) => STYLE.includes(name)));

const draw = (shapes: Drawn[], context: Context): string => shapes.map(shape => drawShape(shape, context)).filter(Boolean).join('\n');

function drawShape(shape: Drawn, context: Context): string {
  const { tag, attributes } = shape;
  for (const name of Object.keys(attributes)) {
    // Pointer events are for the mouse only.
    if (!KNOWN[tag]?.includes(name) && !STYLE.includes(name) && !['opacity', 'transform', 'pointerEvents'].includes(name)) throw new Error(`A PDF cannot have a ${tag} with ${name}`);
  }
  const { opacity, transform: moved, ...others } = attributes;
  if (opacity !== undefined && Number(opacity) < 1) {
    const content = drawShape({ ...shape, attributes: { ...others, ...(moved !== undefined && { transform: moved }) } }, context);
    return content && drawFaded(content, Number(opacity), context);
  }
  if (moved !== undefined) {
    const matrix = matrixOf(String(moved));
    const content = drawShape({ ...shape, attributes: others }, { ...context, view: seenFrom(matrix, context.view) });
    return content && `q\n${transform(matrix)}\n${content}\nQ`;
  }
  const own = { ...context.inherited, ...others };
  const number = (name: string, missing?: number) => numberIn(own, name, missing);
  switch (tag) {
    case 'g':
      return draw(shape.children ?? [], { ...context, inherited: { ...context.inherited, ...styleIn(others) } });
    case 'path':
      return paint(pathToPdf(String(own.d)), own);
    case 'rect':
      return paint(rectangle(number('x', 0), number('y', 0), number('width'), number('height'), number('rx', 0)), own);
    case 'circle':
      return paint(ellipse(number('cx', 0), number('cy', 0), number('r'), number('r')), own);
    case 'ellipse':
      return paint(ellipse(number('cx', 0), number('cy', 0), number('rx'), number('ry')), own);
    case 'image':
      return drawImage(shape, context);
    case 'text':
      return linesOf({ ...shape, attributes: own }).map(line => drawLine(line, context)).join('\n');
    default:
      throw new Error(`A PDF cannot have a ${tag}`);
  }
}

function numberIn(attributes: Attributes, name: string, missing?: number): number {
  const value = attributes[name] === undefined ? missing : Number(attributes[name]);
  if (value === undefined || !Number.isFinite(value)) throw new Error(`${name} is ${attributes[name]}`);
  return value;
}

const transform = (matrix: Matrix) => `${matrix.map((value, i) => (i < 4 ? precise(value) : write(value))).join(' ')} cm`;
/** Scales need more digits than places. */
const precise = (value: number) => String(Number(value.toFixed(8)) + 0).replace(/^(-?\d)(?:\.(\d+))?e-(\d+)$/, () => value.toFixed(8));

function matrixOf(text: string): Matrix {
  let result: Matrix = [1, 0, 0, 1, 0, 0];
  const rest = text.replace(/\s*(\w+)\(([^)]*)\)\s*,?/g, (_, name: string, list: string) => {
    const values = list.trim().split(/[\s,]+/).map(Number);
    const [a, b = name === 'scale' ? a! : 0] = values as [number, number?];
    const next: Matrix | null =
      name === 'translate' && values.length <= 2 ? [1, 0, 0, 1, a, b]
      : name === 'scale' && values.length <= 2 ? [a, 0, 0, b, 0, 0]
      : name === 'matrix' && values.length === 6 ? (values as Matrix)
      : null;
    if (!next || !values.every(Number.isFinite)) throw new Error(`A PDF cannot have the transform ${text}`);
    result = combined(result, next);
    return '';
  });
  if (rest.trim() !== '') throw new Error(`A PDF cannot have the transform ${text}`);
  return result;
}

/** First `inner`, then `outer`. */
const combined = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];

/** The rectangle around `view` as it is within a transform. */
function seenFrom([a, b, c, d, e, f]: Matrix, view: Rect): Rect {
  const size = a * d - b * c;
  if (size === 0) return view; // nothing of it can be seen
  const corners = [view.x, view.x + view.w].flatMap(x => [view.y, view.y + view.h].map(y => [(d * (x - e) - c * (y - f)) / size, (a * (y - f) - b * (x - e)) / size]));
  const [xs, ys] = [corners.map(([x]) => x!), corners.map(([, y]) => y!)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/* ---------- shapes ---------- */

function paint(path: string, attributes: Attributes): string {
  const fill = attributes.fill === 'none' ? null : colorOf(attributes.fill ?? '#000000');
  const width = numberIn(attributes, 'strokeWidth', 1);
  const stroke = attributes.stroke === undefined || attributes.stroke === 'none' || width <= 0 ? null : colorOf(attributes.stroke);
  if (path === '' || (fill === null && stroke === null)) return '';
  const lines = [...(fill === null ? [] : [`${fill} rg`]), ...(stroke === null ? [] : strokeStyle(attributes, `${stroke} RG`, width))];
  const operator = fill === null ? 'S' : stroke === null ? 'f' : 'B';
  // Around lines, so that a dash pattern does not go on to the next one.
  return stroke === null ? [...lines, path, operator].join('\n') : ['q', ...lines, path, operator, 'Q'].join('\n');
}

function strokeStyle({ strokeLinecap = 'butt', strokeLinejoin = 'miter', strokeDasharray }: Attributes, color: string, width: number): string[] {
  const [cap, join] = [['butt', 'round', 'square'].indexOf(String(strokeLinecap)), ['miter', 'round', 'bevel'].indexOf(String(strokeLinejoin))];
  if (cap === -1 || join === -1) throw new Error(`A PDF cannot have lines with ${strokeLinecap} and ${strokeLinejoin}`);
  const dashes = strokeDasharray === undefined || strokeDasharray === 'none' ? null : String(strokeDasharray).trim().split(/[\s,]+/).map(value => write(Number(value)));
  return [color, `${precise(width)} w`, ...(cap > 0 ? [`${cap} J`] : []), ...(join > 0 ? [`${join} j`] : []), ...(dashes ? [`[${dashes.join(' ')}] 0 d`] : [])];
}

function colorOf(value: string | number): string {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(value));
  if (!match) throw new Error(`A PDF cannot have the color ${value}`);
  return match.slice(1).map(part => write(parseInt(part, 16) / 255)).join(' ');
}

function rectangle(x: number, y: number, w: number, h: number, radius: number): string {
  if (w <= 0 || h <= 0) return '';
  const [rx, ry] = [Math.min(radius, w / 2), Math.min(radius, h / 2)];
  if (rx <= 0) return `${[x, y, w, h].map(write).join(' ')} re`;
  const corner = `a${rx} ${ry} 0 0 1 `;
  return pathToPdf(`M${x + rx} ${y}h${w - 2 * rx}${corner}${rx} ${ry}v${h - 2 * ry}${corner}${-rx} ${ry}h${2 * rx - w}${corner}${-rx} ${-ry}v${2 * ry - h}${corner}${rx} ${-ry}z`);
}

function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  if (rx <= 0 || ry <= 0) return '';
  return pathToPdf(`M${cx - rx} ${cy}a${rx} ${ry} 0 0 1 ${2 * rx} 0a${rx} ${ry} 0 0 1 ${-2 * rx} 0z`);
}

/** As a group of its own, or parts that lie on each other would show through. */
function drawFaded(content: string, opacity: number, { shared, view }: Context): string {
  const { objects, named, opacities, resources } = shared;
  let state = opacities.get(opacity);
  if (state === undefined) opacities.set(opacity, (state = `O${opacities.size + 1}`));
  const box = [view.x, view.y, view.x + view.w, view.y + view.h].map(write).join(' ');
  const name = `G${named.size + 1}`;
  named.set(name, objects.addStream(`/Type/XObject/Subtype/Form/BBox[${box}]/Group<</S/Transparency>>/Resources ${resources} 0 R`, content));
  return `q\n/${state} gs\n/${name} Do\nQ`;
}

/* ---------- pictures ---------- */

function drawImage(shape: Drawn, context: Context): string {
  const image = addPicture(String(shape.attributes.href), context.shared);
  if (!image) return draw(missingImage(shape.attributes), context);
  const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(name => numberIn(shape.attributes, name)) as [number, number, number, number];
  // Whole and in the middle, as browsers do.
  const scale = Math.min(w / image.w, h / image.h);
  const [width, height] = [image.w * scale, image.h * scale];
  return place(image.name, { x: x + (w - width) / 2, y: y + (h - height) / 2, w: width, h: height });
}

const place = (name: string, { x, y, w, h }: Rect) => `q\n${precise(w)} 0 0 ${precise(-h)} ${write(x)} ${write(y + h)} cm\n/${name} Do\nQ`;

function addPicture(key: string, { images, pictureOf, objects, named }: Shared) {
  let image = images.get(key);
  if (image !== undefined) return image;
  const picture = pictureOf(key);
  image = picture && { name: `G${named.size + 1}`, w: picture.w, h: picture.h };
  if (picture && image) named.set(image.name, writePicture(picture, objects));
  images.set(key, image);
  return image;
}

function writePicture({ w, h, jpeg, rgba }: PdfPicture, objects: PdfObjects): number {
  const entries = (space: string) => `/Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/${space}/BitsPerComponent 8`;
  if (jpeg) return objects.addStream(entries('DeviceRGB'), jpeg, 'DCTDecode');
  if (!rgba || rgba.length !== w * h * 4) throw new Error('A picture has no pixels, or too many');
  const [colors, alpha] = [new Uint8Array(w * h * 3), new Uint8Array(w * h)];
  let isSolid = true;
  for (let i = 0; i < alpha.length; i++) {
    for (let part = 0; part < 3; part++) colors[i * 3 + part] = rgba[i * 4 + part]!;
    alpha[i] = rgba[i * 4 + 3]!;
    isSolid &&= alpha[i] === 255;
  }
  const mask = isSolid ? '' : `/SMask ${objects.addStream(entries('DeviceGray'), alpha)} 0 R`;
  return objects.addStream(entries('DeviceRGB') + mask, colors);
}

/* ---------- text ---------- */

interface Line {
  text: string;
  x: number;
  y: number;
  font: FontSpec;
  fill: string;
  anchor: string;
  decoration: string;
}

/** What a part of a text can have of its own. */
const OF_PARTS = ['x', 'y', 'fill', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'textDecoration'];

function linesOf({ attributes, text, children }: Drawn): Line[] {
  const parts = children ?? [{ tag: 'tspan' as const, attributes: {}, text }];
  return parts.flatMap(({ tag, attributes: own, text: given = '', children: inner }) => {
    if (tag !== 'tspan' || inner !== undefined || Object.keys(own).some(name => !OF_PARTS.includes(name))) throw new Error('A PDF cannot have such a text');
    const all: Attributes = { ...attributes, ...own };
    const { fill = '#000000', textAnchor = 'start', textDecoration = 'none' } = all;
    if (!['start', 'middle', 'end'].includes(String(textAnchor)) || !['none', 'underline', 'line-through'].includes(String(textDecoration))) {
      throw new Error(`A PDF cannot have text with ${textAnchor} and ${textDecoration}`);
    }
    const font = { family: String(all.fontFamily), size: numberIn(all, 'fontSize'), weight: numberIn(all, 'fontWeight', 400), italic: all.fontStyle === 'italic' };
    const shown = visible(given, attributes.xmlSpace === 'preserve');
    if (shown.trim() === '') return [];
    return [{ text: shown, x: numberIn(all, 'x', 0), y: numberIn(all, 'y', 0), font, fill: String(fill), anchor: String(textAnchor), decoration: String(textDecoration) }];
  });
}

/** Text as browsers show it in an SVG picture. */
function visible(text: string, keepsSpaces: boolean): string {
  const clean = text.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
  return keepsSpaces ? clean.replace(/[\t\r\n]/g, ' ') : clean.replace(/[\r\n]/g, '').replace(/[ \t]+/g, ' ').replace(/^ | $/g, '');
}

/** Where each line through text is, in font sizes below the baseline, and how thick, as in browsers. */
const DECORATIONS: Record<string, number> = { underline: 0.1, 'line-through': -0.323 };
const THICKNESS = 0.1;

function drawLine({ text, x, y, font, fill, anchor, decoration }: Line, { shared }: Context): string {
  const { size } = font;
  const share = { start: 0, middle: 0.5, end: 1 }[anchor]!;
  const glyphs = shared.glyphsOf(text, font);
  let [shown, width] = ['', 0];
  if (glyphs) {
    width = (glyphs.reduce((sum, { advance }) => sum + advance, 0) * size) / 1000;
    const letters = shared.fonts.show(glyphs, `${font.weight} ${font.italic}`);
    shown = `BT\n${colorOf(fill)} rg\n${precise(size)} 0 0 ${precise(-size)} ${write(x - width * share)} ${write(y)} Tm\n${letters}\nET`;
  } else {
    const image = addPicture(keyOf(text, font, fill), shared);
    if (!image) throw new Error(`There is no picture of the text ${text}`);
    const { above, below, aside } = TEXT_PICTURE;
    const [h, margin] = [(above + below) * size, aside * size];
    const w = (image.w / image.h) * h;
    width = w - 2 * margin;
    shown = place(image.name, { x: x - width * share - margin, y: y - above * size, w, h });
  }
  if (decoration === 'none') return shown;
  const thickness = Math.max(1, size * THICKNESS);
  return `${shown}\n${paint(rectangle(x - width * share, y + DECORATIONS[decoration]! * size, width, thickness, 0), { fill })}`;
}

function resourcesIn({ fonts, named, opacities }: Shared): string {
  const list = (kind: string, entries: string[]) => (entries.length > 0 ? `/${kind}<<${entries.join('')}>>` : '');
  return `<<${[
    list('Font', fonts.fonts.map(({ name, number }) => `/${name} ${number} 0 R`)),
    list('XObject', [...named].map(([name, number]) => `/${name} ${number} 0 R`)),
    list('ExtGState', [...opacities].map(([opacity, name]) => `/${name}<</ca ${opacity}/CA ${opacity}>>`)),
  ].join('')}>>`;
}
