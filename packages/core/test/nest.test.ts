import { expect, test } from 'vitest';
import { moveIn, moveOut, shiftTopic, topicAt, waysOf, type Edit, type Sheet, type Topic } from '../src/index.ts';
import { rawChildren } from '../src/topic/path.ts';
import { deepFreeze } from './helpers.ts';

const t = (title: string, ...attached: Topic[]): Topic => ({ id: title, title, ...(attached.length > 0 && { children: { attached } }) });
const sheet: Sheet = deepFreeze({
  rootTopic: {
    ...t('root'),
    children: {
      attached: [t('a', t('a0'), t('a1', t('a10')), t('a2')), { ...t('b', t('b0')), branch: 'folded' }, { ...t('c'), custom: { kept: true } }],
      summary: [t('s', t('s0'))],
      detached: [{ ...t('f', t('f0'), t('f1')), position: { x: 1, y: 2 } }, { ...t('g'), position: { x: 3, y: 4 } }],
    },
    summaries: [{ id: 'sum', range: '(0,1)', topicId: 's' }],
  },
});
const outline = (topic: Topic): string => {
  const children = rawChildren(topic).map(child => outline(child as Topic));
  return `${topic.title}${children.length > 0 ? `(${children.join(' ')})` : ''}`;
};
const result = (edit: Edit | null) => edit && [outline(edit.sheet.rootTopic), edit.selection.map(key => topicAt(edit.sheet, key)!.title)];

test('in: beneath the topic before it, as the last one', () => {
  expect(result(moveIn(sheet, 'r.2'))).toEqual(['root(a(a0 a1(a10) a2) b(b0 c))', ['c']]);
  expect(result(moveIn(sheet, 'r.0.2'))).toEqual(['root(a(a0 a1(a10 a2)) b(b0) c)', ['a2']]);
  const moved = moveIn(sheet, 'r.2')!;
  expect(topicAt(moved.sheet, 'r.1')!.branch).toBeUndefined();
  expect(topicAt(moved.sheet, moved.selection[0]!)).toEqual({ ...t('c'), custom: { kept: true } });
  expect(outline(topicAt(moveIn(sheet, 'f0.1')!.sheet, 'f0')!)).toBe('f(f0(f1))');
});

test('in: not without a topic before it', () => {
  for (const key of ['r', 'r.0', 'r.0.0', 'f0', 'f1', 'r.s0', 'r.s0.0', 'r.9']) expect(moveIn(sheet, key), key).toBeNull();
  const odd = { rootTopic: { title: 'r', children: { attached: [null, t('a'), 'text', t('b')] } } } as unknown as Sheet;
  expect(moveIn(odd, 'r.1')).toBeNull();
  expect(moveIn(odd, 'r.3')!.sheet.rootTopic.children!.attached![1]).toEqual(t('a', t('b')));
});

test('out: right after the topic it was beneath', () => {
  expect(result(moveOut(sheet, 'r.0.1'))).toEqual(['root(a(a0 a2) a1(a10) b(b0) c)', ['a1']]);
  expect(result(moveOut(sheet, 'r.0.1.0'))).toEqual(['root(a(a0 a1 a10 a2) b(b0) c)', ['a10']]);
});

test('out: not from the top, nor out of what is shown alone', () => {
  for (const key of ['r', 'r.0', 'f0', 'f0.0', 'r.s0', 'r.s0.0', 'r.9.0']) expect(moveOut(sheet, key), key).toBeNull();
  expect(moveOut(sheet, 'r.0.1', 'r.0')).toBeNull();
  expect(result(moveOut(sheet, 'r.0.1.0', 'r.0'))).toEqual(['root(a(a0 a1 a10 a2) b(b0) c)', ['a10']]);
});

test('in and out again gives the same order', () => {
  const there = moveIn(sheet, 'r.2')!;
  expect(outline(moveOut(there.sheet, there.selection[0]!)!.sheet.rootTopic)).toBe(outline(sheet.rootTopic));
});

test('says beforehand which ways a topic can go', () => {
  const odd = { rootTopic: { title: 'r', children: { attached: [null, t('a'), 'text', t('b', t('c'))] } } } as unknown as Sheet;
  const goes = (edit: Edit | null) => edit !== null;
  for (const [each, root] of [[sheet, 'r'], [sheet, 'r.0'], [sheet, 'r.0.1'], [odd, 'r']] as const)
    for (const key of ['r', 'r.0', 'r.1', 'r.2', 'r.3', 'r.3.0', 'r.0.0', 'r.0.1', 'r.0.2', 'r.0.1.0', 'r.1.0', 'r.s0', 'r.s0.0', 'f0', 'f0.0', 'f0.1', 'f1', 'r.9']) {
      const expected = { in: goes(moveIn(each, key)), out: goes(moveOut(each, key, root)), up: goes(shiftTopic(each, key, -1)), down: goes(shiftTopic(each, key, 1)) };
      expect(waysOf(each, key, root), `${key} in ${root}`).toEqual(key === root ? { in: false, out: false, up: false, down: false } : expected);
    }
});
