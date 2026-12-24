import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from 'vitest';
import type { FontSpec, Glyph } from '@mindmap/core';
import { equationShapes } from '../src/export/pdf.ts';
import { createLetters, type FontPart } from '../src/export/letters.ts';
import { render } from '../src/mathjax.ts';

const require = createRequire(import.meta.url);
const part = (name: string, ranges: FontPart['ranges'], isItalic = false): FontPart => ({
  bytes: new Uint8Array(readFileSync(require.resolve(`@fontsource-variable/inter/files/inter-${name}-wght-${isItalic ? 'italic' : 'normal'}.woff2`))),
  ranges,
  isItalic,
});
const PARTS = [part('latin', [[0, 0xff], [0x2191, 0x2193]]), part('latin', [[0, 0xff]], true), part('greek', [[0x370, 0x3ff]])];
const font: FontSpec = { family: 'Inter Variable', size: 20, weight: 500, italic: false };
const plain = createLetters(PARTS, () => null);
const textOf = (glyphs: Glyph[] | null) => glyphs?.map(({ text }) => text).join('');
const widthOf = (glyphs: Glyph[] | null) => glyphs!.reduce((sum, { advance }) => sum + advance, 0);

test('letters come from our own font, in every part of it', () => {
  for (const text of ['Coffee (12%)', 'fi -> ffl', 'Ελλάς AVA', 'é e\u0301']) expect(textOf(plain(text, font))).toBe(text.normalize('NFC'));
  const [a] = plain('A', font)!;
  expect(a!.d).toMatch(/^M[-\d.]+ [-\d.]+L/);
  expect(a!.advance).toBeGreaterThan(500);
  expect(a!.advance).toBeLessThan(900);
  expect(plain('A', { ...font, weight: 900 })![0]!.d).not.toBe(a!.d);
  expect(plain('A', { ...font, italic: true })![0]!.d).not.toBe(a!.d);
  const ids = [font, { ...font, weight: 900 }, { ...font, italic: true }].map(each => plain('A', each)![0]!.id);
  expect(new Set(ids).size).toBe(3);
});

test('what the font lacks, or what runs from right to left, is left to a picture', () => {
  for (const text of ['中文', 'Coffee 中', 'مرحبا', 'שלום', '👨‍👩‍👧', 'a\u202eb', 'Кофе']) expect(plain(text, font), text).toBeNull();
});

test('a line is as wide as on the screen', () => {
  const wide = createLetters(PARTS, () => 100);
  expect((widthOf(wide('Coffee', font)) * font.size) / 1000).toBeCloseTo(100);
  expect(widthOf(createLetters(PARTS, () => 0)('Coffee', font))).toBe(widthOf(plain('Coffee', font)));
});

test('equations become shapes', () => {
  for (const latex of ['E = mc^2', '\\frac{a}{\\sqrt{b}}', '\\color{red}{x}', '\\ce{H2O}']) {
    const { svg, w, h } = render(latex, 16);
    const shapes = equationShapes(svg, { x: 10, y: 20, w: 2 * w, h: 2 * h }, color => (color === 'red' ? '#ff0000' : color));
    expect(shapes, latex).not.toBeNull();
    expect(JSON.stringify(shapes)).toContain('"tag":"path"');
    if (latex.includes('red')) expect(JSON.stringify(shapes)).toContain('#ff0000');
  }
  const { svg } = render('\\text{中}', 16);
  expect(equationShapes(svg, { x: 0, y: 0, w: 10, h: 10 }, color => color)).toBeNull();
  expect(equationShapes('<svg', { x: 0, y: 0, w: 10, h: 10 }, color => color)).toBeNull();
});
