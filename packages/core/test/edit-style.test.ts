import { describe, expect, test } from 'vitest';
import { branchPalette, resetStyle, setBranchColor, setTopicStyle, type StylePatch } from '../src/edit/style.ts';
import { openXmind, type Edit, type Sheet, type Topic, type TopicStyle } from '../src/index.ts';
import { styledAt, styledTopics } from '../src/style/tree.ts';
import { topicAt } from '../src/topic/path.ts';
import { deepFreeze, fixture } from './helpers.ts';

const t = (title: string, ...attached: Topic[]): Topic => ({ title, ...(attached.length > 0 && { children: { attached } }) });
const tree = () => t('root', t('a', t('a0', t('a00', t('a000')), t('a01'))), t('b'));
const sheet: Sheet = deepFreeze({ rootTopic: tree() });
const styleOf = (s: Sheet, key: string) => styledAt(s, key)!.style;
const own = (edit: Edit | null, key: string) => topicAt(edit!.sheet, key)!.style?.properties;

const PATCHES: [StylePatch, Partial<TopicStyle>, Record<string, string>][] = [
  [{ fill: '#ffeedd' }, { fill: '#ffeedd' }, { 'svg:fill': '#FFEEDD', 'fill-pattern': 'solid' }],
  [{ fill: 'none' }, { fill: null }, { 'fill-pattern': 'none' }],
  [{ textColor: '#123' }, { textColor: '#112233' }, { 'fo:color': '#112233' }],
  [{ fontSize: 18 }, { fontSize: 18 }, { 'fo:font-size': '18pt' }],
  [{ fontWeight: 700 }, { fontWeight: 700 }, { 'fo:font-weight': '700' }],
  [{ align: 'right' }, { align: 'right' }, { 'fo:text-align': 'right' }],
  [{ shape: 'ellipse' }, { shape: 'ellipse' }, { 'shape-class': 'org.xmind.topicShape.ellipse' }],
  [{ borderColor: '#00ff00' }, { borderColor: '#00ff00' }, { 'border-line-color': '#00FF00' }],
  [{ borderWidth: 3 }, { borderWidth: 3 }, { 'border-line-width': '3pt' }],
  [{ lineShape: 'roundedElbow' }, { lineShape: 'roundedElbow' }, { 'line-class': 'org.xmind.branchConnection.roundedElbow' }],
  [{ lineWidth: 5 }, { lineWidth: 5 }, { 'line-width': '5pt' }],
];

test.each(PATCHES)('%j can be set and taken back', (patch, resolved, properties) => {
  for (const key of ['r', 'r.0', 'r.0.0']) {
    const edit = setTopicStyle(sheet, [key], patch);
    expect(styleOf(edit!.sheet, key)).toMatchObject(resolved);
    expect(own(edit, key)).toEqual(properties);
    expect(topicAt(edit!.sheet, key)!.style!.id).toEqual(expect.any(String));
    const cleared = Object.fromEntries(Object.keys(patch).map(name => [name, null]));
    expect(setTopicStyle(edit!.sheet, [key], cleared)!.sheet).toEqual(sheet);
    expect(setTopicStyle(edit!.sheet, [key], patch)).toBeNull();
  }
});

test('other properties and the id of a style survive', () => {
  const s: Sheet = deepFreeze({ rootTopic: { title: 'r', style: { id: 'x', type: 'topic', properties: { 'fo:color': '#111111', odd: 1 } } } });
  const edit = setTopicStyle(s, ['r'], { fontSize: 20 });
  expect(topicAt(edit!.sheet, 'r')!.style).toEqual({ id: 'x', type: 'topic', properties: { 'fo:color': '#111111', odd: 1, 'fo:font-size': '20pt' } });
  expect(topicAt(resetStyle(edit!.sheet, ['r'])!.sheet, 'r')!.style).toEqual({ id: 'x', type: 'topic', properties: { odd: 1 } });
});

test('values that are no colors are not written', () => {
  expect(setTopicStyle(sheet, ['r.0'], { fill: 'url(#x)', textColor: 'red' })).toBeNull();
  expect(setBranchColor(sheet, ['r.0'], 'url(#x)')).toBeNull();
});

describe('branch colors', () => {
  test('reach everything beneath, except what has a color of its own', () => {
    const [mine] = [setBranchColor(sheet, ['r.0.0.0'], '#00aa00')!.sheet];
    const { sheet: colored } = setBranchColor(mine, ['r.0.0'], '#123456')!;
    expect(own({ sheet: colored, selection: [] }, 'r.0.0')).toEqual({ 'line-color': '#123456' });
    const lines = Object.fromEntries(styledTopics(colored).map(({ key, style }) => [key, style.lineColor]));
    expect(lines).toMatchObject({ 'r.0': '#d9534a', 'r.0.0': '#123456', 'r.0.0.1': '#123456', 'r.0.0.0': '#00aa00', 'r.0.0.0.0': '#00aa00', 'r.1': '#d98324' });
  });

  test('automatic takes the color back', () => {
    const { sheet: colored } = setBranchColor(sheet, ['r.0', 'r.1'], '#123456')!;
    expect(setBranchColor(colored, ['r.0', 'r.1'], null)!.sheet).toEqual(sheet);
    expect(setBranchColor(sheet, ['r.0'], null)).toBeNull();
    expect(setBranchColor(sheet, ['r'], '#123456')).toBeNull();
    expect(setBranchColor(colored, ['r.0'], '#123456')).toBeNull();
  });

  const white: Sheet = deepFreeze({
    rootTopic: tree(),
    theme: {
      map: { properties: { 'multi-line-colors': '#ff0000 #00ff00' } },
      mainTopic: { properties: { 'svg:fill': '#FFFFFF', 'fill-pattern': 'solid', 'fo:color': '#000000' } },
    },
  });

  test('also fill a topic that the theme fills with a fixed color', () => {
    const dark = setBranchColor(white, ['r.0'], '#223A5E')!;
    expect(own(dark, 'r.0')).toEqual({ 'line-color': '#223A5E', 'svg:fill': '#223A5E', 'fo:color': '#FFFFFF' });
    const light = setBranchColor(dark.sheet, ['r.0'], '#ffee00')!;
    expect(own(light, 'r.0')).toEqual({ 'line-color': '#FFEE00', 'svg:fill': '#FFEE00' }); // black is fine again
    expect(setBranchColor(light.sheet, ['r.0'], null)!.sheet).toEqual(white);
    expect(setBranchColor(dark.sheet, ['r.0'], null)!.sheet).toEqual(white);
  });

  test('leave a fill alone that somebody chose', () => {
    const dark = setBranchColor(white, ['r.0'], '#223A5E')!.sheet;
    const chosen = setTopicStyle(dark, ['r.0'], { fill: '#abcdef' })!.sheet;
    const automatic = setBranchColor(chosen, ['r.0'], null)!;
    expect(own(automatic, 'r.0')).toMatchObject({ 'svg:fill': '#ABCDEF' });
    expect(own(automatic, 'r.0')).not.toHaveProperty('line-color');
    const before = setTopicStyle(white, ['r.0'], { fill: '#abcdef' })!.sheet;
    expect(own(setBranchColor(before, ['r.0'], '#223A5E'), 'r.0')).toMatchObject({ 'svg:fill': '#ABCDEF', 'line-color': '#223A5E' });
  });

  test('leave a fill alone that somebody chose, also in the color of the branch', () => {
    const chosen = setTopicStyle(sheet, ['r.0.0'], { fill: '#d9534a', textColor: '#ffffff' })!.sheet;
    const red = setBranchColor(chosen, ['r.0.0'], '#d9534a')!.sheet;
    expect(own(setBranchColor(red, ['r.0.0'], '#3f73c9'), 'r.0.0')).toEqual({ 'svg:fill': '#D9534A', 'fill-pattern': 'solid', 'fo:color': '#FFFFFF', 'line-color': '#3F73C9' });
    expect(own(resetStyle(red, ['r.0.0']), 'r.0.0')).toEqual({ 'line-color': '#D9534A' });
  });

  test('change only the line where the fill follows it anyway', () => {
    const inherited: Sheet = { ...white, theme: { ...white.theme, mainTopic: { properties: { 'svg:fill': 'inherited', 'fill-pattern': 'solid' } } } };
    expect(own(setBranchColor(inherited, ['r.0'], '#223A5E'), 'r.0')).toEqual({ 'line-color': '#223A5E' });
    expect(own(setBranchColor(white, ['r.0.0'], '#223A5E'), 'r.0.0')).toEqual({ 'line-color': '#223A5E' });
  });

  test('stay when the style is reset', () => {
    const dark = setBranchColor(white, ['r.0'], '#223A5E')!.sheet;
    const styled = setTopicStyle(dark, ['r.0'], { fontSize: 30, shape: 'ellipse' })!.sheet;
    expect(own(resetStyle(styled, ['r.0']), 'r.0')).toEqual(own({ sheet: dark, selection: [] }, 'r.0'));
    expect(resetStyle(dark, ['r.0'])).toBeNull();
  });
});

describe('a fill that would hide the text color of the theme', () => {
  const sheet: Sheet = deepFreeze({
    rootTopic: tree(),
    theme: { map: { properties: {} }, mainTopic: { properties: { 'svg:fill': '#FFFFFF', 'fill-pattern': 'solid', 'fo:color': '#000000' } } },
  });
  const fill = (from: Sheet, color: string | null) => setTopicStyle(from, ['r.0'], { fill: color })!;

  test('brings one that can be read, and takes it back', () => {
    const dark = fill(sheet, '#223a5e');
    expect(own(dark, 'r.0')).toEqual({ 'svg:fill': '#223A5E', 'fill-pattern': 'solid', 'fo:color': '#FFFFFF' });
    expect(own(fill(dark.sheet, '#ffee00'), 'r.0')).toEqual({ 'svg:fill': '#FFEE00', 'fill-pattern': 'solid' });
    expect(fill(dark.sheet, null).sheet).toEqual(sheet);
  });

  test('also counts when there is no fill anymore', () => {
    const white: Sheet = { ...sheet, theme: { ...sheet.theme, mainTopic: { properties: { 'svg:fill': '#000000', 'fill-pattern': 'solid', 'fo:color': '#FFFFFF' } } } };
    expect(own(fill(white, 'none'), 'r.0')).toEqual({ 'fill-pattern': 'none', 'fo:color': '#000000' });
  });

  test('leaves a text color alone that somebody chose', () => {
    const chosen = setTopicStyle(sheet, ['r.0'], { textColor: '#ffeeaa' })!.sheet;
    expect(own(fill(chosen, '#ffffff'), 'r.0')).toMatchObject({ 'fo:color': '#FFEEAA' });
    const both = setTopicStyle(sheet, ['r.0'], { fill: '#223a5e', textColor: '#334455' })!;
    expect(own(both, 'r.0')).toMatchObject({ 'fo:color': '#334455' });
  });
});

test("offers the theme's colors first, then the app's", () => {
  const themed: Sheet = { rootTopic: {}, theme: { map: { properties: { 'multi-line-colors': '#FF0000 #d9534a #FF0000' } } } };
  expect(branchPalette(themed).slice(0, 3)).toEqual(['#ff0000', '#d9534a', '#d98324']);
  expect(branchPalette(themed)).toHaveLength(9);
  expect(branchPalette({ rootTopic: {}, theme: { mainTopic: {} } })).toHaveLength(8);
  const many = Array.from({ length: 20 }, (_, i) => `#0000${10 + i}`).join(' ');
  expect(branchPalette({ rootTopic: {}, theme: { map: { properties: { 'multi-line-colors': many } } } })).toHaveLength(12);
});

test('a style read alone is the style in the whole map', () => {
  for (const name of ['xmind-2026', 'xmind-zen']) {
    for (const s of openXmind(fixture(name)).sheets) {
      const all = styledTopics(s, 'r', true);
      expect(all.length).toBeGreaterThan(2);
      for (const { key, style, kind, parentKey } of all) expect(styledAt(s, key)).toMatchObject({ key, kind, style, parentKey });
    }
  }
  expect(styledAt(sheet, 'r.9')).toBeNull();
});
