import { expect, test } from 'vitest';
import type { TopicStyle } from '../src/style/resolve.ts';
import { resolveStyle } from '../src/style/resolve.ts';
import { measureTopic, wrapText, type MeasureText } from '../src/text/measure.ts';

const w = (s: string) => [...s].length * 10;
const measure: MeasureText = text => w(text);
const subStyle: TopicStyle = resolveStyle({}, { sheet: { rootTopic: {} }, parent: null, parentKind: null, kind: 'sub', mainIndex: 0 });

test('wraps at spaces and keeps line breaks', () => {
  expect(wrapText('aa bb cc', 50, w)).toEqual(['aa bb', 'cc']);
  expect(wrapText('a\n\nb', 50, w)).toEqual(['a', '', 'b']);
  expect(wrapText('a\r\nb', 50, w)).toEqual(['a', 'b']);
  expect(wrapText('', 50, w)).toEqual(['']);
});

test('breaks long words without cutting a character in half', () => {
  expect(wrapText('abcdefgh', 30, w)).toEqual(['abc', 'def', 'gh']);
  expect(wrapText('a bcdefg', 30, w)).toEqual(['a', 'bcd', 'efg']);
  expect(wrapText('测试测试测', 20, w)).toEqual(['测试', '测试', '测']);
  const family = '👨‍👩‍👧';
  expect(wrapText(family.repeat(3), 1, w)).toEqual([family, family, family]);
});

test('a topic without a title still has a box', () => {
  const size = measureTopic({}, 'sub', subStyle, 0, measure);
  expect(size.w).toBeGreaterThanOrEqual(40);
  expect(size.h).toBeGreaterThanOrEqual(24);
});

test('flags add room, and long titles stop growing', () => {
  const plain = measureTopic({ title: 'abcdef' }, 'sub', subStyle, 0, measure);
  expect(measureTopic({ title: 'abcdef' }, 'sub', subStyle, 2, measure).w).toBe(plain.w + 2 * 18);
  const long = measureTopic({ title: 'word '.repeat(100) }, 'sub', subStyle, 0, measure);
  expect(long.w).toBeLessThanOrEqual(320 + 2 * long.padX);
  expect(long.lines.length).toBeGreaterThan(1);
  expect(long.h).toBeCloseTo(long.lines.length * long.lineHeight + 2 * long.padY);
});

test('the whole text block fits inside an ellipse', () => {
  const ellipse: TopicStyle = { ...subStyle, shape: 'ellipse' };
  for (const kind of ['central', 'main', 'sub', 'floating'] as const) {
    for (const title of ['', 'a', 'one line of text', 'word '.repeat(60)]) {
      for (const flags of [0, 3]) {
        const { w: width, h: height, padX, padY } = measureTopic({ title }, kind, ellipse, flags, measure);
        const x = (width / 2 - padX) / (width / 2);
        const y = (height / 2 - padY) / (height / 2);
        expect(x ** 2 + y ** 2, `${kind}, ${title.length} letters, ${flags} flags`).toBeLessThan(1);
      }
    }
  }
});

test("a topic's own width sets where text wraps", () => {
  const title = 'aa bb cc dd';
  expect(measureTopic({ title, width: 50 }, 'sub', subStyle, 0, measure).lines).toEqual(['aa bb', 'cc dd']);
  expect(measureTopic({ title, width: -5 }, 'sub', subStyle, 0, measure).lines).toEqual([title]);
});

test('measures with the font it is drawn in', () => {
  const fonts: unknown[] = [];
  measureTopic({ title: 'a' }, 'sub', subStyle, 0, (text, font) => (fonts.push(font), w(text)));
  expect(fonts[0]).toEqual({ family: subStyle.fontFamily, size: 14, weight: 400, italic: false });
});

test('a title that is not text does not break the map', () => {
  expect(measureTopic({ title: 5 as unknown as string }, 'sub', subStyle, 0, measure).lines).toEqual(['']);
});
