import type { FontSpec, Glyph, GlyphsOf } from '@mindmap/core';
import { create, registerFormat, type Font, type FontCollection, type Path } from 'fontkit/core';
import { WOFF2Font } from 'fontkit/formats/WOFF2Font';

registerFormat(WOFF2Font);

/** One of the files that our font comes in, each for some writing systems. */
export interface FontPart {
  bytes: Uint8Array;
  /** The letters it is used for. */
  ranges: [from: number, to: number][];
  isItalic: boolean;
}

/** These turn the order of letters around, unseen. */
const TURNS = /[\u061c\u200f\u202a-\u202e\u2066-\u2069]/;
const [NARROWEST, WIDEST] = [0.5, 2];

/** Gives the outlines of letters. `widthOf` says how wide a line is on the screen, where another font can be in use, or null. */
export function createLetters(parts: FontPart[], widthOf: (text: string, font: FontSpec) => number | null): GlyphsOf {
  const fonts = parts.map(part => ({ ...part, font: single(create(part.bytes)), weights: new Map<number, Font>() }));
  type Loaded = (typeof fonts)[number];
  const known = new Map<string, Glyph[] | null>();
  const outlines = new Map<string, string>();
  const segmenter = new Intl.Segmenter();

  function partFor(cluster: string, isItalic: boolean): Loaded | undefined {
    const codes = [...cluster].map(letter => letter.codePointAt(0)!);
    const isFor = ({ ranges }: Loaded) => ranges.some(([from, to]) => codes[0]! >= from && codes[0]! <= to);
    return fonts.find(each => each.isItalic === isItalic && isFor(each) && codes.every(code => each.font.hasGlyphForCodePoint(code)));
  }
  function inWeight(part: Loaded, weight: number): Font {
    let font = part.weights.get(weight);
    if (!font) part.weights.set(weight, (font = part.font.getVariation({ wght: weight })));
    return font;
  }
  function lettersOf(text: string, part: Loaded, weight: number): Glyph[] {
    const font = inWeight(part, weight);
    const { glyphs, positions } = font.layout(text);
    const scale = 1000 / font.unitsPerEm;
    return glyphs.map((glyph, i) => {
      const { xAdvance, xOffset, yOffset } = positions[i]!;
      const id = [fonts.indexOf(part), weight, glyph.id, xOffset, yOffset].join(' ');
      let d = outlines.get(id);
      if (d === undefined) outlines.set(id, (d = outlineOf(glyph.path, scale, xOffset, yOffset)));
      return { id, d, advance: xAdvance * scale, text: String.fromCodePoint(...glyph.codePoints) };
    });
  }
  function lineOf(text: string, { weight, italic }: FontSpec): Glyph[] | null {
    if (TURNS.test(text)) return null;
    // Letters next to each other from the same file are looked at together, because their distances depend on each other.
    const runs: { part: Loaded; text: string }[] = [];
    for (const { segment } of segmenter.segment(text.normalize('NFC'))) {
      const part = partFor(segment, italic);
      if (!part) return null;
      const last = runs.at(-1);
      if (last?.part === part) last.text += segment;
      else runs.push({ part, text: segment });
    }
    return runs.flatMap(run => lettersOf(run.text, run.part, Math.min(900, Math.max(100, weight))));
  }

  return (text, font) => {
    const key = JSON.stringify([text, font.family, font.size, font.weight, font.italic]);
    let line = known.get(key);
    if (line === undefined) {
      line = lineOf(text, font);
      if (line) line = fitted(line, widthOf(text, font), font.size);
      known.set(key, line);
    }
    return line;
  };
}

/** The same letters, a little closer or further apart, so that the line is this wide. */
function fitted(line: Glyph[], width: number | null, size: number): Glyph[] {
  const own = (line.reduce((sum, { advance }) => sum + advance, 0) * size) / 1000;
  const factor = width === null || own === 0 ? 1 : width / own;
  if (Math.abs(factor - 1) < 1e-4 || factor < NARROWEST || factor > WIDEST) return line;
  return line.map(letter => ({ ...letter, advance: letter.advance * factor }));
}

function single(font: Font | FontCollection): Font {
  if (!('layout' in font)) throw new Error('This file holds several fonts');
  return font;
}

const NAMES = { moveTo: 'M', lineTo: 'L', quadraticCurveTo: 'Q', bezierCurveTo: 'C', closePath: 'Z' };

function outlineOf(path: Path, scale: number, dx: number, dy: number): string {
  const place = (value: number, i: number) => Math.round((value + (i % 2 === 0 ? dx : dy)) * scale * 100) / 100;
  return path.commands.map(({ command, args }) => NAMES[command] + args.map(place).join(' ')).join('');
}
