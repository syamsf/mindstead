import { expect, test } from 'vitest';
import { buildScene, drawBadge, drawCollapse, newWorkbook, openXmind, setBackground, type MeasureText, type Sheet } from '../src/index.ts';
import { contrast } from '../src/style/color.ts';
import { everything, fixture } from './helpers.ts';
import { lineContrasts, textContrasts } from './readable.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const DARK = '#1d2329';

/** One of everything, looking as it would with the theme of each kind of file. */
const THEMED: [string, Sheet][] = [
  ['no theme', everything('#ffffff')],
  ['a new map', { ...everything('#ffffff'), theme: newWorkbook('a').sheets[0]!.theme! }],
  ...['xmind-2026', 'xmind-zen'].map((name): [string, Sheet] => [name, { ...everything('#ffffff'), theme: openXmind(fixture(name)).sheets[0]!.theme! }]),
];

for (const [name, sheet] of THEMED) {
  test(`${name}: everything can be read after the background was made dark`, () => {
    const scene = buildScene(setBackground(sheet, DARK)!.sheet, measure);
    expect(scene.background).toBe(DARK);
    expect(textContrasts(scene).length).toBeGreaterThan(40);
    expect(textContrasts(scene).filter(({ ratio }) => ratio < 3)).toEqual([]);
    expect(lineContrasts(scene).filter(({ ratio }) => ratio < 2)).toEqual([]);
  });
}

test('the signs beside a topic can be read on a dark background', () => {
  const scene = buildScene(setBackground(everything('#ffffff'), DARK)!.sheet, measure);
  const node = scene.nodes.find(({ hiddenCount }) => hiddenCount > 0)!;
  expect(contrast(String(drawBadge(node, scene)[1]!.attributes.fill), DARK)).toBeGreaterThan(4.5);
  expect(contrast(String(drawCollapse(node, scene)[1]!.attributes.stroke), DARK)).toBeGreaterThan(4.5);
});

test('filled topics still stand out from the background', () => {
  for (const [, sheet] of THEMED) {
    for (const background of [DARK, '#000000', '#e3e7ea', '#ffffff']) {
      const { nodes } = buildScene(setBackground(sheet, background)?.sheet ?? sheet, measure);
      const filled = nodes.filter(({ kind, style }) => (kind === 'central' || kind === 'callout' || kind === 'main') && style.fill !== null);
      expect(filled.length).toBeGreaterThan(1);
      expect(filled.filter(({ style }) => contrast(style.fill!, background) < 1.3)).toEqual([]);
      expect(filled.filter(({ style }) => contrast(style.fill!, style.textColor) < 2.8)).toEqual([]);
    }
  }
});

test('a color that was chosen for one topic stays, however hard it is to read', () => {
  const sheet = setBackground({ rootTopic: { title: 'a', style: { properties: { 'fo:color': '#222222', 'fill-pattern': 'none' } } } }, DARK)!.sheet;
  expect(buildScene(sheet, measure).nodes[0]!.style.textColor).toBe('#222222');
});
