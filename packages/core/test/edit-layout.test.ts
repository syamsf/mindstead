import { expect, test } from 'vitest';
import { layoutAt, ownBackground, setBackground, setLayout, type Sheet } from '../src/index.ts';
import { deepFreeze } from './helpers.ts';

const SKELETON = 'org.xmind.ui.skeleton.structure.style';
const sheet: Sheet = deepFreeze({
  title: 'S',
  rootTopic: {
    title: 'root',
    structureClass: 'org.xmind.ui.map.clockwise',
    children: { attached: [{ title: 'a' }, { title: 'b', structureClass: 'org.xmind.ui.org-chart.down' }] },
  },
  extensions: [
    { provider: 'other', content: 1 },
    { provider: SKELETON, content: { centralTopic: 'org.xmind.ui.map.clockwise', mainTopic: 'org.xmind.ui.logic.right', floatingTopic: 'org.xmind.ui.tree.right' } },
  ],
});

test('another layout for the whole map changes the center and the skeleton, and nothing else', () => {
  const after = setLayout(sheet, ['r'], 'org')!.sheet;
  expect(after).toEqual({
    ...sheet,
    rootTopic: { ...sheet.rootTopic, structureClass: 'org.xmind.ui.org-chart.down' },
    extensions: [
      { provider: 'other', content: 1 },
      { provider: SKELETON, content: { centralTopic: 'org.xmind.ui.org-chart.down', floatingTopic: 'org.xmind.ui.tree.right' } },
    ],
  });
  expect(after.rootTopic.children).toBe(sheet.rootTopic.children);
  expect(setLayout(after, ['r'], 'org')).toBeNull();
});

test('no skeleton is made up for maps that have none', () => {
  const plain: Sheet = deepFreeze({ rootTopic: { title: 'x' } });
  expect(setLayout(plain, ['r'], 'timeline')!.sheet).toEqual({ rootTopic: { title: 'x', structureClass: 'org.xmind.ui.timeline.horizontal' } });
});

test('a balanced map keeps the way it is balanced', () => {
  const unbalanced: Sheet = deepFreeze({ rootTopic: { structureClass: 'org.xmind.ui.map.unbalanced' } });
  expect(setLayout(unbalanced, ['r'], 'balanced')).toBeNull();
  expect(setLayout({ rootTopic: { structureClass: 'org.xmind.ui.logic.left' } }, ['r'], 'balanced')!.sheet.rootTopic.structureClass).toBe('org.xmind.ui.map.clockwise');
});

test('picking the layout something else is drawn as writes it down', () => {
  const vertical: Sheet = { rootTopic: { structureClass: 'org.xmind.ui.timeline.vertical' } };
  expect(layoutAt(vertical, 'r')!.name).toBe('tree');
  expect(setLayout(vertical, ['r'], 'tree')!.sheet.rootTopic.structureClass).toBe('org.xmind.ui.tree.right');
});

test('branches get a layout of their own, or follow the map again', () => {
  const both = setLayout(sheet, ['r.0', 'r.1'], 'fishbone')!;
  expect(both.selection).toEqual(['r.0', 'r.1']);
  expect(both.sheet.rootTopic.children!.attached!.map(topic => topic.structureClass)).toEqual(Array(2).fill('org.xmind.ui.fishbone.rightHeaded'));
  expect(both.sheet.extensions).toBe(sheet.extensions);
  expect(setLayout(sheet, ['r.0', 'r.1'], null)!.sheet.rootTopic.children!.attached).toEqual([{ title: 'a' }, { title: 'b' }]);
  expect(setLayout(sheet, ['r.0'], null)).toBeNull();
  expect(setLayout(sheet, ['r'], null)).toBeNull();
});

test('the background is the sheet’s own, or that of the theme', () => {
  const colored = setBackground(sheet, '#ABCDEF')!.sheet;
  expect(colored.style!.properties).toEqual({ 'svg:fill': '#ABCDEF' });
  expect(setBackground(colored, '#abcdef')).toBeNull();
  expect(setBackground(colored, 'red')).toBeNull();
  expect(setBackground(colored, null)!.sheet).toEqual(sheet);
  expect(setBackground(sheet, null)).toBeNull();
  const other: Sheet = { rootTopic: {}, style: { id: 'x', properties: { 'svg:fill': '#000000', other: 1 } } };
  expect(setBackground(other, null)!.sheet.style).toEqual({ id: 'x', properties: { other: 1 } });
});

test('says whether a sheet has a background of its own', () => {
  const sheet = { rootTopic: {}, theme: { map: { properties: { 'svg:fill': '#FBF7EF' } } } };
  expect(ownBackground(sheet)).toBeNull();
  expect(ownBackground(setBackground(sheet, '#123')!.sheet)).toBe('#112233');
});

test('says whether a layout is drawn just as the file has it', () => {
  const sheet = { rootTopic: { structureClass: 'org.xmind.ui.org-chart.up', children: { attached: [{ structureClass: 'org.xmind.ui.tree.left' }, {}] } } };
  expect(layoutAt(sheet, 'r')).toMatchObject({ name: 'org', isExact: false });
  expect(layoutAt(sheet, 'r.0')).toMatchObject({ name: 'tree', isExact: true });
  expect(layoutAt(sheet, 'r.1')).toMatchObject({ name: 'org', isOwn: false, isExact: true });
});
