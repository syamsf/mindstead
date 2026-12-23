import { expect, test } from 'vitest';
import { openXmind, type Sheet } from '../src/index.ts';
import { darkShade, mix, parseColor, readableOn } from '../src/style/color.ts';
import { resolveStyle, sheetBackground } from '../src/style/resolve.ts';
import { attached } from '../src/topic/tree.ts';
import { fixture } from './helpers.ts';

const s2026 = openXmind(fixture('xmind-2026')).sheets[0]!;
const central = resolveStyle(s2026.rootTopic, { sheet: s2026, parent: null, parentKind: null, kind: 'central', mainIndex: 0 });
const main = (i: number) =>
  resolveStyle(attached(s2026.rootTopic)[i]!, { sheet: s2026, parent: central, parentKind: 'central', kind: 'main', mainIndex: i });
const bare: Sheet = { rootTopic: {} };

test('follows the file theme', () => {
  expect(central).toMatchObject({ fill: null, fontSize: 28, fontWeight: 600, borderColor: '#000229', lineWidth: 3 });
  expect(main(0)).toMatchObject({ fill: '#f9423a', lineColor: '#f9423a', textColor: '#ffffff', shape: 'roundedRect' });
  expect(main(1)).toMatchObject({ fill: '#f6a04d', textColor: '#000000' });
  const sub = resolveStyle({}, { sheet: s2026, parent: main(1), parentKind: 'main', kind: 'sub', mainIndex: 1 });
  expect(sub).toMatchObject({ fill: null, shape: 'underline', lineColor: '#f6a04d', borderColor: '#f6a04d' });
});

test('follows an older theme without a palette', () => {
  const zen = openXmind(fixture('xmind-zen')).sheets[0]!;
  const root = resolveStyle(zen.rootTopic, { sheet: zen, parent: null, parentKind: null, kind: 'central', mainIndex: 0 });
  expect(root).toMatchObject({ fill: '#ff535c', textColor: '#ffffff', fontSize: 20, lineColor: '#434b54' });
  const first = resolveStyle({}, { sheet: zen, parent: root, parentKind: 'central', kind: 'main', mainIndex: 0 });
  expect(first).toMatchObject({ fill: '#dbe2e3', textColor: '#494a46', incomingColor: '#434b54', lineColor: '#434b54' });
  const floating = resolveStyle({}, { sheet: zen, parent: root, parentKind: 'central', kind: 'floating', mainIndex: 0 });
  expect(floating).toMatchObject({ fill: '#494a46', lineColor: '#f0b67f' });
});

test('a fill of "none" leaves the topic unfilled', () => {
  const zen = openXmind(fixture('xmind-zen')).sheets[1]!;
  const root = resolveStyle(zen.rootTopic, { sheet: zen, parent: null, parentKind: null, kind: 'central', mainIndex: 0 });
  const first = resolveStyle(attached(zen.rootTopic)[0]!, { sheet: zen, parent: root, parentKind: 'central', kind: 'main', mainIndex: 0 });
  expect(first).toMatchObject({ fill: null, shape: 'underline' });

  const own = { style: { properties: { 'svg:fill': 'none' } } };
  expect(resolveStyle(own, { sheet: s2026, parent: central, parentKind: 'central', kind: 'main', mainIndex: 0 })).toMatchObject({
    fill: null,
    textColor: '#620703',
  });
});

/** A theme as XMind writes it today: colors are left to the app, and level3 styles the first subtopics. */
const modern = (background = '#ffffff'): Sheet => ({
  rootTopic: {},
  theme: {
    map: { properties: { 'svg:fill': background, 'multi-line-colors': '#FF6B6B #F6A04D' } },
    centralTopic: { properties: { 'svg:fill': '#000229', 'fill-pattern': 'none', 'fo:color': 'inherited' } },
    mainTopic: { properties: { 'svg:fill': 'inherited', 'fill-pattern': 'solid', 'line-class': 'org.xmind.branchConnection.roundedElbow' } },
    subTopic: { properties: { 'svg:fill': 'inherited', 'fill-pattern': 'none', 'fo:font-size': '14pt' } },
    level3: { properties: { 'fill-pattern': 'solid', 'fo:font-weight': '500' } },
  },
});
function modernBranch(sheet: Sheet, mainIndex: number) {
  const central = resolveStyle({}, { sheet, parent: null, parentKind: null, kind: 'central', mainIndex: 0 });
  const main = resolveStyle({}, { sheet, parent: central, parentKind: 'central', kind: 'main', mainIndex });
  const first = resolveStyle({}, { sheet, parent: main, parentKind: 'main', kind: 'sub', mainIndex });
  const second = resolveStyle({}, { sheet, parent: first, parentKind: 'sub', kind: 'sub', mainIndex });
  return { central, main, first, second };
}

test('first subtopics follow level3 and are tinted with the branch color', () => {
  const { first, second } = modernBranch(modern(), 0);
  expect(first).toMatchObject({ fill: '#ffe2e2', fontWeight: 500, fontSize: 14 });
  expect(second).toMatchObject({ fill: null, fontWeight: 400 });
});

test('text without a color of its own takes a dark shade of the branch', () => {
  const { central, main, first, second } = modernBranch(modern(), 1);
  expect(central.textColor).toBe('#000229');
  expect(main.textColor).toBe('#000000');
  expect(first.textColor).toBe('#613204');
  expect(second.textColor).toBe('#613204');
});

test('text stays readable on a dark background', () => {
  const { central, first, second } = modernBranch(modern('#101820'), 1);
  for (const style of [central, first, second]) expect(style.textColor).toBe('#ffffff');
});

test('an underline is as thick as the line leading to it unless the file says otherwise', () => {
  const zen = openXmind(fixture('xmind-zen')).sheets[0]!;
  const parent = resolveStyle({}, { sheet: zen, parent: null, parentKind: null, kind: 'main', mainIndex: 0 });
  expect(parent.lineWidth).toBe(1);
  const context = { sheet: zen, parent, parentKind: 'main', kind: 'sub', mainIndex: 0 } as const;
  expect(resolveStyle({}, context).borderWidth).toBe(1);
  expect(resolveStyle({ style: { properties: { 'border-line-width': '4pt' } } }, context).borderWidth).toBe(4);
  const boxed = { style: { properties: { 'shape-class': 'org.xmind.topicShape.roundedRect' } } };
  expect(resolveStyle(boxed, context).borderWidth).toBe(0);
});

test('lines between subtopics stay as thin as the branch', () => {
  const zen = openXmind(fixture('xmind-zen')).sheets[0]!;
  const parent = resolveStyle({}, { sheet: zen, parent: null, parentKind: null, kind: 'main', mainIndex: 0 });
  expect(resolveStyle({}, { sheet: zen, parent, parentKind: 'main', kind: 'sub', mainIndex: 0 }).lineWidth).toBe(1);
});

test('colors repeat after the palette ends', () => {
  const style = resolveStyle({}, { sheet: s2026, parent: central, parentKind: 'central', kind: 'main', mainIndex: 6 });
  expect(style.lineColor).toBe('#f9423a');
  expect(style.incomingColor).toBe('#f9423a');
});

test("a topic's own color wins and passes to its subtopics", () => {
  const topic = { style: { properties: { 'line-color': '#123456' } } };
  const own = resolveStyle(topic, { sheet: s2026, parent: central, parentKind: 'central', kind: 'main', mainIndex: 0 });
  expect(own).toMatchObject({ lineColor: '#123456', incomingColor: '#123456' });
  const sub = resolveStyle({}, { sheet: s2026, parent: own, parentKind: 'main', kind: 'sub', mainIndex: 0 });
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
  const root = resolveStyle({}, { sheet, parent: null, parentKind: null, kind: 'central', mainIndex: 0 });
  const first = resolveStyle({}, { sheet, parent: root, parentKind: 'central', kind: 'main', mainIndex: 0 });
  expect(first).toMatchObject({ incomingColor: '#111111', lineColor: '#222222' });
});

test('works without a theme, or with only a theme id', () => {
  for (const sheet of [bare, { rootTopic: {}, theme: { id: 'x' } }]) {
    const root = resolveStyle({}, { sheet, parent: null, parentKind: null, kind: 'central', mainIndex: 0 });
    expect(root).toMatchObject({ fill: '#1d2329', textColor: '#ffffff', fontSize: 24 });
    const first = resolveStyle({}, { sheet, parent: root, parentKind: 'central', kind: 'main', mainIndex: 0 });
    expect(first).toMatchObject({ fill: '#d9534a', fontSize: 16, incomingColor: '#d9534a' });
    expect(sheetBackground(sheet)).toBe('#ffffff');
  }
});

test('ignores values that are not plain colors or sizes', () => {
  const topic = {
    style: { properties: { 'svg:fill': 'url(https://example.com/x)', 'fo:font-size': '99999pt', 'border-line-width': 'wide' } },
  };
  const style = resolveStyle(topic, { sheet: bare, parent: null, parentKind: null, kind: 'central', mainIndex: 0 });
  expect(style).toMatchObject({ fill: '#1d2329', fontSize: 200, borderWidth: 0 });
});

test('font names are cleaned and always end with the bundled font', () => {
  const family = (value: string) =>
    resolveStyle({ style: { properties: { 'fo:font-family': value } } }, { sheet: bare, parent: null, parentKind: null, kind: 'central', mainIndex: 0 }).fontFamily;
  const fallback = '"Inter Variable", system-ui, sans-serif';
  expect(family("NeverMind Hand,'全瀨體'")).toBe(`"NeverMind Hand", "全瀨體", ${fallback}`);
  expect(family('x"; url(evil)')).toBe(fallback);
});

test('knows rounded elbows from square ones', () => {
  expect(modernBranch(modern(), 0).main.lineShape).toBe('roundedElbow');
  const square = { style: { properties: { 'line-class': 'org.xmind.branchConnection.elbow' } } };
  expect(resolveStyle(square, { sheet: bare, parent: null, parentKind: null, kind: 'central', mainIndex: 0 }).lineShape).toBe('elbow');
});

test('shades match the ones XMind draws', () => {
  expect(['#f9423a', '#f6a04d', '#f3d321'].map(darkShade)).toEqual(['#620703', '#613204', '#605205']);
  expect(mix('#ff6b6b', '#ffffff', 0.196)).toBe('#ffe2e2');
});

test('reads colors', () => {
  expect(parseColor('#ABC')).toBe('#aabbcc');
  expect(parseColor('#ABCDEF')).toBe('#abcdef');
  expect(parseColor('url(https://example.com/x)')).toBeNull();
  expect(parseColor('inherited')).toBeNull();
  expect(parseColor(7)).toBeNull();
});

test('picks readable text', () => {
  expect(readableOn('#ffffff')).toBe('#000000');
  expect(readableOn('#1d2329')).toBe('#ffffff');
});
