import { expect, test } from 'vitest';
import type { Topic } from '../src/index.ts';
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
        const { w: width, h: height, padX, padY } = measureTopic({ title, labels: ['a label'], extensions: flags ? PLAN : [] }, kind, ellipse, flags, measure);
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

const sizeOf = (topic: Topic, style = subStyle, flags = 0) => measureTopic(topic, 'sub', style, flags, measure);
const markers = (...ids: string[]) => ids.map(markerId => ({ markerId }));
const task = (content: object) => [{ provider: 'org.xmind.ui.task', content }];
const PLAN = task({ start: new Date(2027, 2, 15).getTime(), due: new Date(2027, 2, 18, 23, 59, 59).getTime(), progress: 0.4 });

test('markers and the checkbox come before the title, which wraps as before', () => {
  const title = 'word '.repeat(30);
  const plain = sizeOf({ title });
  const size = sizeOf({ title, markers: markers('priority-1', 'flag-red'), extensions: task({ status: 'done' }) });
  expect(size.lines).toEqual(plain.lines);
  expect(size.icons.map(({ kind, id }) => [kind, id])).toEqual([['check', 'done'], ['marker', 'priority-1'], ['marker', 'flag-red']]);
  expect(size.icons.map(({ x }) => x)).toEqual([size.padX, size.padX + 20, size.padX + 40]);
  expect(size.title.x).toBe(size.padX + 60);
  expect(size.title.w).toBe(plain.title.w);
  expect(size.w).toBe(plain.w + 60);
  for (const icon of size.icons) expect(icon.y + 8).toBeCloseTo(size.title.y + size.title.h / 2);
});

test('a small topic is tall enough for its icons', () => {
  const small: TopicStyle = { ...subStyle, fontSize: 6 };
  const { icons, h } = sizeOf({ title: 'a', markers: markers('flag-red') }, small);
  expect(icons[0]!.y).toBeGreaterThanOrEqual(0);
  expect(icons[0]!.y + 16).toBeLessThanOrEqual(h);
});

test('a plan has a card beneath the title', () => {
  const size = sizeOf({ title: 'a', extensions: PLAN });
  const card = size.card!;
  expect(size.w).toBeGreaterThanOrEqual(180);
  expect(card).toMatchObject({ percent: '40%', dates: 'Mar 15, 2027 – Mar 18, 2027', days: '4 days' });
  expect(card.bar.y).toBeGreaterThan(size.title.y + size.title.h);
  expect(card.y).toBeGreaterThan(card.bar.y);
  expect(card.y + 9).toBeLessThan(size.h);
  expect(card.bar.x + card.bar.w).toBeLessThan(size.w);
  const day = task({ start: new Date(2027, 2, 15).getTime(), duration: 86400000, progress: 0 });
  expect(sizeOf({ title: 'a', extensions: day }).card).toMatchObject({ percent: '0%', dates: 'Mar 15, 2027', days: '1 day' });
  const undated = sizeOf({ title: 'a', extensions: task({ progress: 0.5 }) });
  expect(undated.card).toMatchObject({ percent: '50%', dates: null, days: null });
  expect(undated.h).toBeLessThan(size.h);
  expect(sizeOf({ title: 'a' }).card).toBeNull();
});

test('labels go beneath the box in rows no wider than it', () => {
  const size = sizeOf({ title: 'a title of some length', labels: ['core group', 'survey', 'third', 'x'] });
  expect(size.labels.map(({ label }) => label)).toEqual(['core group', 'survey', 'third', 'x']);
  const rows = new Set(size.labels.map(({ rect }) => rect.y));
  expect(rows.size).toBeGreaterThan(1);
  for (const { rect } of size.labels) {
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.w).toBeLessThanOrEqual(size.w);
    expect(rect.y).toBeGreaterThan(size.h);
    expect(rect.y + rect.h).toBeLessThanOrEqual(size.h + size.below);
    expect(rect.h).toBe(18);
  }
  expect(sizeOf({ title: 'a' })).toMatchObject({ labels: [], below: 0 });
});

test('a topic is at least as wide as its widest label, and long labels are cut', () => {
  const size = sizeOf({ title: 'a', labels: ['x'.repeat(100)] });
  const [label] = size.labels;
  expect(label!.label).toBe('x'.repeat(100));
  expect(label!.text).toMatch(/^x+…$/);
  expect(w(label!.text)).toBeLessThanOrEqual(200);
  expect(size.w).toBeGreaterThanOrEqual(label!.rect.w);
});

/* ---------- images ---------- */

const natural = (sizes: Record<string, [number, number]>) => (name: string) => (sizes[name] ? { w: sizes[name][0], h: sizes[name][1] } : null);
const withImage = (image: Record<string, unknown>, title = 'abc', sizes = {}) =>
  measureTopic({ title, image: { src: 'xap:resources/p.png', ...image } }, 'sub', subStyle, 0, measure, natural(sizes));

test('an image goes above the title and moves everything else down', () => {
  const topic: Topic = { title: 'abc', labels: ['x'], extensions: PLAN, markers: [{ markerId: 'priority-1' }] };
  const plain = measureTopic(topic, 'sub', subStyle, 0, measure);
  const size = measureTopic({ ...topic, image: { src: 'xap:resources/p.png', width: 140, height: 80 } }, 'sub', subStyle, 0, measure);
  expect(size.image).toMatchObject({ name: 'resources/p.png', rect: { w: 140, h: 80, y: size.padY }, isEquation: false });
  expect(size.image!.rect.x + 70).toBeCloseTo(size.w / 2);
  expect(size.h - plain.h).toBe(86);
  expect(size.title.y - plain.title.y).toBe(86);
  expect(size.icons[0]!.y - plain.icons[0]!.y).toBe(86);
  expect(size.card!.bar.y - plain.card!.bar.y).toBe(86);
  expect(size.labels[0]!.rect.y - plain.labels[0]!.rect.y).toBe(86);
  expect(withImage({ width: 500, height: 10 }).w).toBeGreaterThanOrEqual(500);
});

test('an image without a title takes no room for one', () => {
  const size = withImage({ width: 100, height: 50 }, '');
  expect(size.h).toBe(50 + 2 * size.padY);
});

test.each([
  [{ width: 140, height: 80 }, [1000, 10], [140, 80]],
  [{ width: 140 }, [280, 100], [140, 50]],
  [{ height: 50 }, [280, 100], [140, 50]],
  [{}, [100, 50], [100, 50]],
  [{}, [1000, 500], [320, 160]],
  [{}, [100, 6400], [5, 320]],
  [{ width: 0, height: -3 }, [100, 50], [100, 50]],
  [{ width: 1e9, height: '80' }, [100, 50], [100, 50]],
  [{}, null, [120, 90]],
  [{ width: 60 }, null, [60, 45]],
] as const)('the size of an image with %j in the file and %j itself', (image, itself, [w, h]) => {
  expect(withImage(image, 'abc', itself ? { 'resources/p.png': itself } : {}).image!.rect).toMatchObject({ w, h });
});
