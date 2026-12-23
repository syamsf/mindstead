import { expect, test } from 'vitest';
import { openXmind, type Sheet } from '../src/index.ts';
import { parseColor, readableOn } from '../src/style/color.ts';
import { resolveStyle, sheetBackground } from '../src/style/resolve.ts';
import { attached } from '../src/topic/tree.ts';
import { fixture } from './helpers.ts';

const s2026 = openXmind(fixture('xmind-2026')).sheets[0]!;
const central = resolveStyle(s2026.rootTopic, { sheet: s2026, parent: null, kind: 'central', mainIndex: 0 });
const main = (i: number) =>
  resolveStyle(attached(s2026.rootTopic)[i]!, { sheet: s2026, parent: central, kind: 'main', mainIndex: i });
const bare: Sheet = { rootTopic: {} };

test('follows the file theme', () => {
  expect(central).toMatchObject({ fill: null, fontSize: 28, fontWeight: 600, borderColor: '#000229', lineWidth: 3 });
  expect(main(0)).toMatchObject({ fill: '#f9423a', lineColor: '#f9423a', textColor: '#ffffff', shape: 'roundedRect' });
  expect(main(1)).toMatchObject({ fill: '#f6a04d', textColor: '#1d2329' });
  const sub = resolveStyle({}, { sheet: s2026, parent: main(1), kind: 'sub', mainIndex: 1 });
  expect(sub).toMatchObject({ fill: null, shape: 'underline', lineColor: '#f6a04d', borderColor: '#f6a04d' });
});

test('follows an older theme without a palette', () => {
  const zen = openXmind(fixture('xmind-zen')).sheets[0]!;
  const root = resolveStyle(zen.rootTopic, { sheet: zen, parent: null, kind: 'central', mainIndex: 0 });
  expect(root).toMatchObject({ fill: '#ff535c', textColor: '#ffffff', fontSize: 20, lineColor: '#434b54' });
  const first = resolveStyle({}, { sheet: zen, parent: root, kind: 'main', mainIndex: 0 });
  expect(first).toMatchObject({ fill: '#dbe2e3', textColor: '#494a46', incomingColor: '#434b54', lineColor: '#434b54' });
  const floating = resolveStyle({}, { sheet: zen, parent: root, kind: 'floating', mainIndex: 0 });
  expect(floating).toMatchObject({ fill: '#494a46', lineColor: '#f0b67f' });
});

test('a fill of "none" leaves the topic unfilled', () => {
  const zen = openXmind(fixture('xmind-zen')).sheets[1]!;
  const root = resolveStyle(zen.rootTopic, { sheet: zen, parent: null, kind: 'central', mainIndex: 0 });
  const first = resolveStyle(attached(zen.rootTopic)[0]!, { sheet: zen, parent: root, kind: 'main', mainIndex: 0 });
  expect(first).toMatchObject({ fill: null, shape: 'underline' });

  const own = { style: { properties: { 'svg:fill': 'none' } } };
  expect(resolveStyle(own, { sheet: s2026, parent: central, kind: 'main', mainIndex: 0 })).toMatchObject({
    fill: null,
    textColor: '#1d2329',
  });
});

test('an underline is as thick as the line leading to it unless the file says otherwise', () => {
  const zen = openXmind(fixture('xmind-zen')).sheets[0]!;
  const parent = resolveStyle({}, { sheet: zen, parent: null, kind: 'main', mainIndex: 0 });
  expect(parent.lineWidth).toBe(1);
  const context = { sheet: zen, parent, kind: 'sub', mainIndex: 0 } as const;
  expect(resolveStyle({}, context).borderWidth).toBe(1);
  expect(resolveStyle({ style: { properties: { 'border-line-width': '4pt' } } }, context).borderWidth).toBe(4);
  const boxed = { style: { properties: { 'shape-class': 'org.xmind.topicShape.roundedRect' } } };
  expect(resolveStyle(boxed, context).borderWidth).toBe(0);
});

test('colors repeat after the palette ends', () => {
  const style = resolveStyle({}, { sheet: s2026, parent: central, kind: 'main', mainIndex: 6 });
  expect(style.lineColor).toBe('#f9423a');
  expect(style.incomingColor).toBe('#f9423a');
});

test("a topic's own color wins and passes to its subtopics", () => {
  const topic = { style: { properties: { 'line-color': '#123456' } } };
  const own = resolveStyle(topic, { sheet: s2026, parent: central, kind: 'main', mainIndex: 0 });
  expect(own).toMatchObject({ lineColor: '#123456', incomingColor: '#123456' });
  const sub = resolveStyle({}, { sheet: s2026, parent: own, kind: 'sub', mainIndex: 0 });
  expect(sub).toMatchObject({ lineColor: '#123456', incomingColor: '#123456' });
});

test("a theme's line color applies to lines leaving the topic", () => {
  const sheet = {
    rootTopic: {},
    theme: {
      centralTopic: { properties: { 'line-color': '#111111' } },
      mainTopic: { properties: { 'line-color': '#222222' } },
    },
  };
  const root = resolveStyle({}, { sheet, parent: null, kind: 'central', mainIndex: 0 });
  const first = resolveStyle({}, { sheet, parent: root, kind: 'main', mainIndex: 0 });
  expect(first).toMatchObject({ incomingColor: '#111111', lineColor: '#222222' });
});

test('works without a theme, or with only a theme id', () => {
  for (const sheet of [bare, { rootTopic: {}, theme: { id: 'x' } }]) {
    const root = resolveStyle({}, { sheet, parent: null, kind: 'central', mainIndex: 0 });
    expect(root).toMatchObject({ fill: '#1d2329', textColor: '#ffffff', fontSize: 24 });
    const first = resolveStyle({}, { sheet, parent: root, kind: 'main', mainIndex: 0 });
    expect(first).toMatchObject({ fill: '#d9534a', fontSize: 16, incomingColor: '#d9534a' });
    expect(sheetBackground(sheet)).toBe('#ffffff');
  }
});

test('ignores values that are not plain colors or sizes', () => {
  const topic = {
    style: { properties: { 'svg:fill': 'url(https://example.com/x)', 'fo:font-size': '99999pt', 'border-line-width': 'wide' } },
  };
  const style = resolveStyle(topic, { sheet: bare, parent: null, kind: 'central', mainIndex: 0 });
  expect(style).toMatchObject({ fill: '#1d2329', fontSize: 200, borderWidth: 0 });
});

test('font names are cleaned and always end with the bundled font', () => {
  const family = (value: string) =>
    resolveStyle({ style: { properties: { 'fo:font-family': value } } }, { sheet: bare, parent: null, kind: 'central', mainIndex: 0 }).fontFamily;
  const fallback = '"Inter Variable", system-ui, sans-serif';
  expect(family("NeverMind Hand,'全瀨體'")).toBe(`"NeverMind Hand", "全瀨體", ${fallback}`);
  expect(family('x"; url(evil)')).toBe(fallback);
});

test('reads colors', () => {
  expect(parseColor('#ABC')).toBe('#aabbcc');
  expect(parseColor('#ABCDEF')).toBe('#abcdef');
  expect(parseColor('url(https://example.com/x)')).toBeNull();
  expect(parseColor('inherited')).toBeNull();
  expect(parseColor(7)).toBeNull();
});

test('picks readable text', () => {
  expect(readableOn('#ffffff')).toBe('#1d2329');
  expect(readableOn('#1d2329')).toBe('#ffffff');
});
