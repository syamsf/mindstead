import { expect, test } from 'vitest';
import { addSheet, buildScene, hardToRead, resetHardToRead, newWorkbook, openXmind, saveXmind, setBackground, setTheme, setTopicStyle, startHistory, themeOf, THEMES, type MeasureText, type Sheet, type Topic } from '../src/index.ts';
import { deepFreeze, everything, fixture } from './helpers.ts';
import { lineContrasts, textContrasts } from './readable.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const real = (name = 'xmind-2026') => openXmind(fixture(name)).sheets[0]!;
const withTheme = (sheet: Sheet, id: string) => setTheme(sheet, id)!.sheet;

/** One of everything, with a main topic in each color and a floating one. */
function full(): Sheet {
  const { style: _, ...sheet } = everything('#ffffff');
  const { attached } = sheet.rootTopic.children!;
  const more: Topic[] = Array.from({ length: 7 }, (_, i) => ({ title: `main ${i}`, labels: ['x'], children: { attached: [{ title: `sub ${i}`, notes: { plain: { content: 'n' } }, notesDisplay: 'block', children: { attached: [{ title: `deep ${i}` }] } } as Topic] } }));
  const folded: Topic = { title: 'floating', branch: 'folded', children: { attached: [{ title: 'x' }] } };
  return { ...sheet, rootTopic: { ...sheet.rootTopic, children: { ...sheet.rootTopic.children, attached: [...attached!, ...more], detached: [folded] } } };
}

test('there are eight themes, each with a name', () => {
  expect(THEMES.map(({ name }) => name)).toEqual(['Classic', 'Paper', 'Slate', 'Meadow', 'Harbor', 'Ember', 'Mono', 'Candy']);
  expect(new Set(THEMES.map(({ id }) => id)).size).toBe(8);
});

for (const { id, name, theme } of THEMES) {
  test(`${name}: everything can be read, and every line can be seen`, () => {
    const scene = buildScene(withTheme(full(), id), measure);
    const texts = textContrasts(scene);
    expect(texts.length).toBeGreaterThan(70);
    expect(texts.filter(({ ratio, fontSize }) => ratio < (fontSize >= 24 ? 3 : 4.5))).toEqual([]);
    // Those with a red border chose it themselves.
    expect(lineContrasts(scene).filter(({ ratio }) => ratio < 1.5)).toEqual([]);
  });

  test(`${name}: is found again after saving and opening`, () => {
    const workbook = { ...newWorkbook('a'), sheets: [withTheme(real(), id)] };
    expect(themeOf(openXmind(saveXmind(workbook)).sheets[0]!)).toBe(id);
  });

  test(`${name}: says how every kind of thing looks`, () => {
    const kinds = ['map', 'centralTopic', 'mainTopic', 'subTopic', 'floatingTopic', 'summaryTopic', 'calloutTopic', 'boundary', 'summary', 'relationship'];
    expect(Object.keys(theme).sort()).toEqual(kinds.sort());
  });
}

test('a theme takes the place of what the old one said, and of nothing else', () => {
  const sheet = deepFreeze(setBackground({ ...real(), theme: { ...real().theme, level3: { properties: { 'fo:color': '#ff0000' } } } }, '#123456')!.sheet);
  expect(themeOf(sheet)).toBeNull();
  const { sheet: after, selection } = setTheme(sheet, 'slate')!;
  expect(after.rootTopic).toBe(sheet.rootTopic);
  expect(after.style).toBeUndefined();
  expect(selection).toEqual([]);
  expect(after.theme).toHaveProperty('importantTopic', sheet.theme!.importantTopic);
  for (const name of ['level3', 'skeletonThemeId', 'colorThemeId']) expect(after.theme).not.toHaveProperty(name);
  expect(themeOf(after)).toBe('slate');
  expect(setTheme(after, 'slate')).toBeNull();
  expect(setTheme(after, 'no such theme')).toBeNull();
});

test('choosing the theme a sheet already has gives back its background', () => {
  const sheet = setBackground(withTheme(real(), 'paper'), '#000000')!.sheet;
  expect(themeOf(sheet)).toBe('paper');
  expect(setTheme(sheet, 'paper')!.sheet).not.toHaveProperty('style');
});

test('the themes of XMind and sheets without one are none of these', () => {
  for (const name of ['xmind-2026', 'xmind-zen']) expect(themeOf(real(name))).toBeNull();
  expect(themeOf({ rootTopic: {} })).toBeNull();
});

test('new maps are Classic, and a new sheet has the theme of the one before', () => {
  const workbook = newWorkbook('a');
  expect(themeOf(workbook.sheets[0]!)).toBe('classic');
  const moment = startHistory({ ...workbook, sheets: [withTheme(workbook.sheets[0]!, 'candy')] }).present;
  expect(themeOf(addSheet(moment).workbook.sheets[1]!)).toBe('candy');
});

test('finds topics whose own text color cannot be read on the theme', () => {
  const text = (title: string, properties: object, ...attached: Topic[]): Topic => ({ title, style: { properties }, children: { attached } }) as Topic;
  const dark = { 'fo:color': '#1d2329', 'fill-pattern': 'none' };
  const sheet: Sheet = {
    rootTopic: {
      title: 'root',
      children: {
        attached: [text('a', dark, { ...text('b', dark), branch: 'folded', children: { attached: [text('hidden', dark)] } }), text('filled', { ...dark, 'fill-pattern': 'solid', 'svg:fill': '#ffffff' }), text('light', { ...dark, 'fo:color': '#eeeeee' }), { title: 'plain' }],
        detached: [text('floating', dark)],
      },
    },
  };
  expect(hardToRead(withTheme(sheet, 'paper'))).toEqual(['r.2']);
  const slate = withTheme(sheet, 'slate');
  expect(hardToRead(slate)).toEqual(['r.0', 'r.0.0', 'r.0.0.0', 'f0']);
  expect(hardToRead(resetHardToRead(slate)!.sheet)).toEqual([]);
});

test('colors a person chose for a topic and its fill together are left alone', () => {
  const own = { 'fo:color': '#777777', 'svg:fill': '#666666', 'fill-pattern': 'solid' };
  expect(hardToRead(withTheme({ rootTopic: { style: { properties: own } } }, 'slate'))).toEqual([]);
});

test('parts of a title whose color cannot be read are found, and lose only that color', () => {
  const [first, second, light] = [
    { text: 'black ', 'fo:color': '#000000', 'fo:font-weight': '700' },
    { text: 'inside ', style: { id: 'x', properties: { 'fo:color': '#101010', 'fo:font-style': 'italic' } } },
    { text: 'light', 'fo:color': '#ffffff' },
  ];
  const slate = withTheme({ rootTopic: { title: 'root', children: { attached: [{ title: 'main', children: { attached: [{ title: 'black inside light', attributedTitle: [first, second, light] } as Topic, { title: 'other', attributedTitle: [first] } as Topic] } }] } } }, 'slate');
  expect(hardToRead(slate)).toEqual(['r.0.0']); // the second is not shown, because it is not the title
  const { sheet } = resetHardToRead(slate)!;
  const beneath = ({ rootTopic }: Sheet) => rootTopic.children!.attached![0]!.children!.attached!;
  expect(beneath(sheet)[0]!.attributedTitle).toEqual([
    { text: 'black ', 'fo:font-weight': '700' },
    { text: 'inside ', style: { id: 'x', properties: { 'fo:font-style': 'italic' } } },
    light,
  ]);
  expect(beneath(sheet)[1]).toBe(beneath(slate)[1]);
  expect(hardToRead(sheet)).toEqual([]);
  expect(resetHardToRead(sheet)).toBeNull();
});

test('titles of relationships and boundaries that cannot be read are found too', () => {
  const black = { properties: { 'fo:color': '#000000', 'line-width': '3pt' } };
  const relationships = [{ id: 'x', end1Id: 'a', end2Id: 'b', title: 'needs', style: black }, { id: 'y', end1Id: 'a', end2Id: 'b', style: black }];
  const boundaries = [{ range: '(0,0)', title: 'group', style: { properties: { 'fo:color': '#4a5563' } } }, { range: '(0,1)', title: 'own', style: { properties: { 'fo:color': '#111111', 'line-color': '#222222' } } }];
  const slate = withTheme({ rootTopic: { title: 'root', boundaries, children: { attached: [{ title: 'a', id: 'a' }, { title: 'b', id: 'b' }] } }, relationships } as unknown as Sheet, 'slate');
  const { sheet } = resetHardToRead(slate)!;
  expect(hardToRead(slate)).toContain('relationship:0');
  expect(hardToRead(slate)).not.toContain('relationship:1'); // there is no title
  expect(hardToRead(slate)).not.toContain('boundary:r:1');
  expect(sheet.relationships![0]).toHaveProperty('style.properties', { 'line-width': '3pt' });
  expect(hardToRead(sheet)).toEqual([]);
});
