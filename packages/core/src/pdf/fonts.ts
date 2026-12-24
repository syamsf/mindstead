import { stepsOf, write } from './path.ts';
import { utf16, type PdfObjects } from './write.ts';

/** One letter of a font. Sizes are in 1/1000 of the font size, and y goes up. */
export interface Glyph {
  /** The same for the same shape only. */
  id: string;
  d: string;
  /** How far away the next letter starts. */
  advance: number;
  /** What it stands for. A mark on the letter before it has none. */
  text: string;
}

/** As many letters as one font can have. */
const MOST = 255;

interface Letter {
  code: number;
  width: number;
  glyphs: Glyph[];
}

interface Font {
  name: string;
  number: number;
  letters: Letter[];
}

/** The letters used in a file, as fonts that draw each letter as a shape. */
export class PdfFonts {
  readonly fonts: Font[] = [];
  private readonly known = new Map<string, { font: Font; letter: Letter }>();
  /** The font that new letters of a style go into. */
  private readonly open = new Map<string, Font>();
  private readonly objects: PdfObjects;

  constructor(objects: PdfObjects) {
    this.objects = objects;
  }

  /** The operators that show these letters. The text matrix has to be set already. */
  show(glyphs: Glyph[], style: string): string {
    const shown: string[] = [];
    let current: Font | null = null;
    let run = '';
    const finish = () => {
      if (current) shown.push(`/${current.name} 1 Tf\n[${run}] TJ`);
      run = '';
    };
    for (const cluster of clusters(glyphs)) {
      const { font, letter } = this.letterFor(cluster, style);
      if (font !== current) {
        finish();
        current = font;
      }
      run += `<${letter.code.toString(16).padStart(2, '0')}>`;
      const moved = letter.width - widthOf(cluster);
      if (Math.abs(moved) >= 0.001) run += write(moved);
    }
    finish();
    return shown.join('\n');
  }

  private letterFor(glyphs: Glyph[], style: string) {
    const key = JSON.stringify([style, ...glyphs.map(({ id, text }) => [id, text])]);
    let found = this.known.get(key);
    if (!found) {
      let font = this.open.get(style);
      if (!font || font.letters.length === MOST) {
        font = { name: `F${this.fonts.length + 1}`, number: this.objects.reserve(), letters: [] };
        this.fonts.push(font);
        this.open.set(style, font);
      }
      const letter = { code: font.letters.length + 1, width: widthOf(glyphs), glyphs };
      font.letters.push(letter);
      this.known.set(key, (found = { font, letter }));
    }
    return found;
  }

  /** Writes all of them, once every letter is known. */
  finish(): void {
    for (const { number, letters } of this.fonts) {
      const boxes = letters.map(({ glyphs }) => boxOf(glyphs));
      const shapes = letters.map(({ width, glyphs }, i) => this.objects.addStream('', `${write(width)} 0 ${boxes[i]!.map(write).join(' ')} d1\n${outline(glyphs)}`));
      const names = letters.map(({ code }) => `/g${code}`);
      const box = [0, 1, 2, 3].map(side => Math[side < 2 ? 'min' : 'max'](...boxes.map(each => each[side]!)));
      const entries = [
        '/Type/Font/Subtype/Type3/FontMatrix[.001 0 0 .001 0 0]',
        `/FontBBox[${box.map(write).join(' ')}]`,
        `/CharProcs<<${names.map((name, i) => `${name} ${shapes[i]} 0 R`).join('')}>>`,
        `/Encoding<</Type/Encoding/Differences[1${names.join('')}]>>`,
        `/FirstChar 1/LastChar ${letters.length}/Widths[${letters.map(({ width }) => write(width)).join(' ')}]`,
        `/ToUnicode ${this.objects.addStream('', meaningOf(letters))} 0 R/Resources<<>>`,
      ];
      this.objects.add(`<<${entries.join('')}>>`, number);
    }
  }
}

/** Letters with the marks on them, which belong together when text is copied. */
function clusters(glyphs: Glyph[]): Glyph[][] {
  const found: Glyph[][] = [];
  for (const glyph of glyphs) {
    if (glyph.text === '' && found.length > 0) found.at(-1)!.push(glyph);
    else found.push([glyph]);
  }
  return found;
}

const widthOf = (glyphs: Glyph[]) => glyphs.reduce((sum, { advance }) => sum + advance, 0);

function outline(glyphs: Glyph[]): string {
  let left = 0;
  const shapes = glyphs.flatMap(({ d, advance }) => {
    const x = left;
    left += advance;
    const steps = stepsOf(d);
    if (steps.length === 0) return [];
    return steps.map(([name, ...numbers]) => [...numbers.map((value, i) => write(i % 2 === 0 ? value + x : value)), name].join(' '));
  });
  return shapes.length > 0 ? [...shapes, 'f'].join('\n') : '';
}

/** What the shape covers. Some readers go wrong if it says more or less. */
function boxOf(glyphs: Glyph[]): [number, number, number, number] {
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  let left = 0;
  for (const { d, advance } of glyphs) {
    for (const [, ...numbers] of stepsOf(d)) {
      for (let i = 0; i < numbers.length; i += 2) {
        const [x, y] = [numbers[i]! + left, numbers[i + 1]!];
        [box[0], box[1], box[2], box[3]] = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
      }
    }
    left += advance;
  }
  return box[0] === Infinity ? [0, 0, 0, 0] : box;
}

/** Tells which text each letter stands for, for searching and copying. */
function meaningOf(letters: Letter[]): string {
  const lines = letters.map(({ code, glyphs }) => `<${code.toString(16).padStart(2, '0')}><${utf16(glyphs.map(({ text }) => text).join(''))}>`);
  const blocks = Array.from({ length: Math.ceil(lines.length / 100) }, (_, i) => lines.slice(i * 100, (i + 1) * 100)); // more are not allowed in one
  return [
    '/CIDInit/ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo<</Registry(Adobe)/Ordering(UCS)/Supplement 0>>def',
    '/CMapName/Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<00><ff>',
    'endcodespacerange',
    ...blocks.flatMap(block => [`${block.length} beginbfchar`, ...block, 'endbfchar']),
    'endcmap',
    'CMapName currentdict/CMap defineresource pop',
    'end',
    'end',
  ].join('\n');
}
