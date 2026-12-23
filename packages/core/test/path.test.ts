import { expect, test } from 'vitest';
import { buildScene, type MeasureText, type Sheet, type Topic } from '../src/index.ts';
import { indexIn, isWithin, outermost, parentKey, replaceTopic, topicAt } from '../src/topic/path.ts';
import { deepFreeze } from './helpers.ts';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const sheet: Sheet = {
  rootTopic: {
    title: 'r',
    children: {
      attached: [null, { title: 'a', children: { attached: [{ title: 'a0' }, { title: 'a1' }] } }, { title: 'b' }] as Topic[],
      detached: [{ title: 'f' }],
    },
  },
};

test('keys are positions in the file', () => {
  const { nodes } = buildScene(sheet, measure);
  expect(nodes.map(n => [n.key, n.topic.title])).toEqual([
    ['r', 'r'],
    ['r.1', 'a'],
    ['r.1.0', 'a0'],
    ['r.1.1', 'a1'],
    ['r.2', 'b'],
    ['f0', 'f'],
  ]);
  for (const { key, topic } of nodes) expect(topicAt(sheet, key)).toBe(topic);
  for (const bad of ['r.0', 'r.9', 'f3', 'x', '', 'r.-1', 'r.', 'r.1.', 'f']) expect(topicAt(sheet, bad), bad).toBeUndefined();
});

test('replacing a topic copies only the way to it', () => {
  const before = deepFreeze(structuredClone(sheet));
  const after = replaceTopic(before, 'r.1.0', t => ({ ...t, title: 'new' }));
  expect(topicAt(after, 'r.1.0')!.title).toBe('new');
  expect(topicAt(after, 'r.1')).not.toBe(topicAt(before, 'r.1'));
  for (const key of ['r.1.1', 'r.2', 'f0']) expect(topicAt(after, key)).toBe(topicAt(before, key));
  expect(after.rootTopic.children!.attached![0]).toBeNull();
  const floating = replaceTopic(before, 'f0', t => ({ ...t, title: 'new' }));
  expect(topicAt(floating, 'f0')!.title).toBe('new');
  expect(topicAt(floating, 'r.1')).toBe(topicAt(before, 'r.1'));
  expect(replaceTopic(before, 'r.9', t => ({ ...t }))).toBe(before);
});

test('reads keys', () => {
  expect(['r.0.2', 'r.1', 'f1.3', 'r', 'f1'].map(parentKey)).toEqual(['r.0', 'r', 'f1', null, null]);
  expect(['r.0.12', 'f3', 'f3.4', 'r'].map(indexIn)).toEqual([12, 3, 4, 0]);
  expect(isWithin('r.1.0', 'r.1')).toBe(true);
  expect(isWithin('r.1', 'r.1')).toBe(true);
  expect(isWithin('r.10', 'r.1')).toBe(false);
  expect(isWithin('f0', 'r')).toBe(false);
});

test('outermost keeps only the top of each branch, in file order', () => {
  expect(outermost(['r.1.0', 'r.10', 'f0', 'r.1', 'r.2', 'r.2'])).toEqual(['r.1', 'r.2', 'r.10', 'f0']);
  expect(outermost(['f0', 'r.3', 'r'])).toEqual(['r', 'f0']);
});
