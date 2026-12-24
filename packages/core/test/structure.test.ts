import { describe, expect, test } from 'vitest';
import { layoutAt, type Sheet, type Topic } from '../src/index.ts';
import { arrangementsTo, structureFor, wanted, type Arrangement } from '../src/topic/structure.ts';

const SKELETON = 'org.xmind.ui.skeleton.structure.style';
const sheetWith = (rootTopic: Topic, content?: unknown): Sheet => ({ rootTopic, ...(content !== undefined && { extensions: [{ provider: SKELETON, content }] }) });

describe('what each class is drawn as', () => {
  const table: [cls: string, arrangement: Arrangement, side: 'left' | 'right' | null, instead: boolean][] = [
    ['org.xmind.ui.map', 'beside', null, false],
    ['org.xmind.ui.map.balanced', 'beside', null, false],
    ['org.xmind.ui.map.clockwise', 'beside', null, false],
    ['org.xmind.ui.map.anticlockwise', 'beside', null, false],
    ['org.xmind.ui.map.unbalanced', 'beside', null, false],
    ['org.xmind.ui.map.floating.clockwise', 'beside', null, false],
    ['org.xmind.ui.logic.right', 'beside', 'right', false],
    ['org.xmind.ui.logic.left', 'beside', 'left', false],
    ['org.xmind.ui.logic-chart.left', 'beside', 'left', false],
    ['org.xmind.ui.org-chart.down', 'org', null, false],
    ['org.xmind.ui.tree.right', 'tree', 'right', false],
    ['org.xmind.ui.tree.left', 'tree', 'left', false],
    ['org.xmind.ui.timeline.horizontal', 'timeline', 'right', false],
    ['org.xmind.ui.timeline.horizontal.up', 'timeline', 'right', false],
    ['org.xmind.ui.fishbone.rightHeaded', 'fishbone', 'left', false],
    ['org.xmind.ui.fishbone.leftHeaded', 'fishbone', 'right', false],
    ['org.xmind.ui.org-chart.up', 'org', null, true],
    ['org.xmind.ui.timeline.vertical', 'tree', 'right', true],
    ['org.xmind.ui.tree.up', 'tree', 'right', true],
    ['org.xmind.ui.spreadsheet', 'beside', 'right', true],
    ['com.example.other', 'beside', 'right', true],
  ];
  test.each(table)('%s', (structureClass, arrangement, side, instead) => {
    const topic: Topic = { structureClass };
    const central = structureFor(sheetWith(topic), topic, 'central', null);
    expect(central).toMatchObject({ arrangement, side, instead: instead ? structureClass : null });
    const main = structureFor(sheetWith({ children: { attached: [topic] } }), topic, 'main', central);
    expect(main.arrangement).toBe(arrangement);
  });
});

test('a class that says nothing counts as missing', () => {
  for (const structureClass of [undefined, null, 5, '', ' ', 'inherited']) {
    const topic = { structureClass } as Topic;
    expect(structureFor(sheetWith(topic, { centralTopic: 'org.xmind.ui.org-chart.down' }), topic, 'central', null).arrangement).toBe('org');
    expect(wanted(sheetWith(topic), topic, 'central')).toBeNull();
  }
});

test('the skeleton speaks for each kind of topic, and what is below inherits', () => {
  const deep: Topic = { title: 'deep' };
  const main: Topic = { title: 'main', children: { attached: [deep] } };
  const root: Topic = { children: { attached: [main] } };
  const at = (sheet: Sheet, key: string) => arrangementsTo(sheet, key).at(-1)!.arrangement;
  const org = sheetWith(root, { centralTopic: 'org.xmind.ui.org-chart.down', mainTopic: 'org.xmind.ui.tree.right' });
  expect([at(org, 'r'), at(org, 'r.0'), at(org, 'r.0.0')]).toEqual(['org', 'tree', 'tree']);
  const timeline = sheetWith(root, { centralTopic: 'org.xmind.ui.timeline.horizontal' });
  expect([at(timeline, 'r.0'), at(timeline, 'r.0.0')]).toEqual(['tree', 'beside']);
  const own = sheetWith({ children: { attached: [{ ...main, structureClass: 'org.xmind.ui.tree.right' }] } }, { centralTopic: 'org.xmind.ui.timeline.horizontal' });
  expect(at(own, 'r.0.0')).toBe('tree');
  const fish = sheetWith(root, { centralTopic: 'org.xmind.ui.fishbone.rightHeaded' });
  expect([at(fish, 'r.0'), at(fish, 'r.0.0')]).toEqual(['twigs', 'beside']);
});

test('floating topics do not inherit from the center', () => {
  const sheet = sheetWith({ structureClass: 'org.xmind.ui.org-chart.down', children: { detached: [{ title: 'f' }] } });
  expect(arrangementsTo(sheet, 'f0').at(-1)!.arrangement).toBe('beside');
  const own = sheetWith({ children: { detached: [{ title: 'f' }] } }, { floatingTopic: 'org.xmind.ui.tree.right' });
  expect(arrangementsTo(own, 'f0').at(-1)!.arrangement).toBe('tree');
});

test('says which layout a topic has, and whether it is its own', () => {
  const sheet = sheetWith({
    structureClass: 'org.xmind.ui.map.clockwise',
    children: { attached: [{ structureClass: 'org.xmind.ui.fishbone.rightHeaded' }, {}] },
  });
  expect(layoutAt(sheet, 'r')).toMatchObject({ name: 'balanced', isOwn: true });
  expect(layoutAt(sheet, 'r.0')).toMatchObject({ name: 'fishbone', isOwn: true });
  expect(layoutAt(sheet, 'r.1')).toMatchObject({ name: 'logicRight', isOwn: false });
  expect(layoutAt(sheetWith({ structureClass: 'org.xmind.ui.logic.left' }), 'r')!.name).toBe('logicLeft');
  expect(layoutAt(sheet, 'r.9')).toBeNull();
});
