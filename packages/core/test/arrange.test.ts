import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import type { Sheet, Topic } from '../src/index.ts';
import { deleteTopics, moveTopics, shiftTopic, type Place } from '../src/edit/arrange.ts';
import type { Edit } from '../src/edit/topics.ts';
import { isWithin, rawChildren, topicAt } from '../src/topic/path.ts';
import { deepFreeze } from './helpers.ts';

const t = (title: string, ...attached: Topic[]): Topic => ({ id: title, title, ...(attached.length > 0 && { children: { attached } }) });
const sheet: Sheet = deepFreeze({
  rootTopic: {
    ...t('root'),
    children: {
      attached: [t('a', t('a0', t('a00')), t('a1'), t('a2')), t('b', t('b0')), t('c')],
      detached: [{ ...t('f', t('f0')), position: { x: 1, y: 2 } }, { ...t('g'), position: { x: 3, y: 4 } }],
    },
  },
  relationships: [
    { id: 'r1', end1Id: 'a00', end2Id: 'c' },
    { id: 'r2', end1Id: 'b', end2Id: 'c' },
    { id: 'r3', end1Id: 'gone', end2Id: 'c' },
  ],
});
/** 'root(a(a0 a1) b)', floating topics after it. */
const outline = (topic: Topic): string => {
  const children = rawChildren(topic).map(child => outline(child as Topic));
  return `${topic.title}${children.length > 0 ? `(${children.join(' ')})` : ''}`;
};
const draw = (s: Sheet) => [s.rootTopic, ...(rawChildren(s.rootTopic, 'detached') as Topic[])].map(outline).join(' + ');
const selected = (edit: Edit | null) => edit!.selection.map(key => topicAt(edit!.sheet, key)!.title);
const into = (parent: string, index: number, joins: 'previous' | 'next' = 'previous'): Place => ({ parent, index, joins });

test('deleting selects a neighbor', () => {
  const cases: [string[], string, string[]][] = [
    [['r.0.0'], 'root(a(a1 a2) b(b0) c) + f(f0) + g', ['a1']],
    [['r.0.2'], 'root(a(a0(a00) a1) b(b0) c) + f(f0) + g', ['a1']],
    [['r.1.0'], 'root(a(a0(a00) a1 a2) b c) + f(f0) + g', ['b']],
    [['r.0', 'r.0.1', 'r.1'], 'root(c) + f(f0) + g', ['c']],
    [['f0'], 'root(a(a0(a00) a1 a2) b(b0) c) + g', ['root']],
    [['r', 'f0', 'f1', 'r.0'], 'root(b(b0) c)', ['root']],
    [['f0.0'], 'root(a(a0(a00) a1 a2) b(b0) c) + f + g', ['f']],
  ];
  for (const [keys, after, selection] of cases) {
    const edit = deleteTopics(sheet, keys);
    expect(draw(edit!.sheet), String(keys)).toBe(after);
    expect(selected(edit), String(keys)).toEqual(selection);
  }
  expect(deleteTopics(sheet, ['r'])).toBeNull();
  expect(deleteTopics(sheet, ['r.9'])).toBeNull();
  expect(deleteTopics(sheet, [])).toBeNull();
});

const relationships = (edit: Edit | null) => (edit!.sheet.relationships as { id: string }[]).map(r => r.id);

test('deleting removes relationships that ended there', () => {
  expect(relationships(deleteTopics(sheet, ['r.0']))).toEqual(['r2', 'r3']);
  expect(relationships(deleteTopics(sheet, ['r.2']))).toEqual([]);
  expect(relationships(moveTopics(sheet, ['r.0'], into('r.1', 0)))).toEqual(['r1', 'r2', 'r3']);
  expect(deleteTopics(sheet, ['f1'])!.sheet.relationships).toBe(sheet.relationships);
});

test('a summary that loses all its topics takes its relationships along', () => {
  const s: Sheet = deepFreeze({
    rootTopic: {
      ...t('root', t('a'), t('b')),
      summaries: [{ range: '(0,0)', topicId: 'sum' }],
      children: { attached: [t('a'), t('b')], summary: [t('sum')] },
    },
    relationships: [{ id: 'r1', end1Id: 'sum', end2Id: 'b' }],
  });
  const { rootTopic, relationships: left } = deleteTopics(s, ['r.0'])!.sheet;
  expect(rootTopic).toEqual(t('root', t('b')));
  expect(left).toEqual([]);
});

test('no change leaves a relationship without its end', () => {
  const s: Sheet = deepFreeze({
    rootTopic: {
      title: 'root',
      summaries: [{ id: 's', range: '(0,0)', topicId: 'sum' }],
      boundaries: [{ id: 'box', range: '(0,0)' }],
      children: { attached: [t('a'), t('b')], summary: [t('sum')] },
    },
    relationships: [
      { id: 'r1', end1Id: 'sum', end2Id: 'b' },
      { id: 'r2', end1Id: 'b', end2Id: 'box' },
      { id: 'r3', end1Id: 'a', end2Id: 'b' },
    ],
  });
  expect(relationships(moveTopics(s, ['r.0'], into('r.1', 0)))).toEqual(['r3']);
  expect(relationships(moveTopics(s, ['r.0'], { floating: { 'r.0': { x: 0, y: 0 } } }))).toEqual(['r3']);
  expect(relationships(deleteTopics(s, ['r.0']))).toEqual([]);
  expect(relationships(moveTopics(s, ['r.1'], into('r', 0, 'next')))).toEqual(['r1', 'r2', 'r3']);
});

test('links to a deleted topic are kept', () => {
  const s: Sheet = { rootTopic: t('root', t('a'), { ...t('b'), href: 'xmind:#a' }) };
  expect(topicAt(deleteTopics(s, ['r.0'])!.sheet, 'r.0')!.href).toBe('xmind:#a');
});

test('moves topics, keeping them and their order', () => {
  const edit = moveTopics(sheet, ['r.2', 'r.0.0'], into('r.1', 0, 'next'));
  expect(draw(edit!.sheet)).toBe('root(a(a1 a2) b(a0(a00) c b0)) + f(f0) + g');
  expect(edit!.selection).toEqual(['r.1.0', 'r.1.1']);
  expect(topicAt(edit!.sheet, 'r.1.0')).toBe(topicAt(sheet, 'r.0.0'));
});

test('keys are read before the move, even when the target shifts', () => {
  const edit = moveTopics(sheet, ['r.0'], into('r.2', 0));
  expect(draw(edit!.sheet)).toBe('root(b(b0) c(a(a0(a00) a1 a2))) + f(f0) + g');
  expect(edit!.selection).toEqual(['r.1.0']);
  expect(draw(moveTopics(sheet, ['r.0.0'], into('r.0', 3))!.sheet)).toContain('a(a1 a2 a0(a00))');
  expect(draw(moveTopics(sheet, ['r.0.2'], into('r.0', 0, 'next'))!.sheet)).toContain('a(a2 a0(a00) a1)');
});

test('impossible and empty moves give null', () => {
  expect(moveTopics(sheet, ['r.0'], into('r.0', 0))).toBeNull();
  expect(moveTopics(sheet, ['r.0'], into('r.0.0', 0))).toBeNull();
  expect(moveTopics(sheet, ['r.0.1'], into('r.0', 1))).toBeNull();
  expect(moveTopics(sheet, ['r.0.1'], into('r.0', 2))).toBeNull();
  expect(moveTopics(sheet, ['r'], into('r.0', 0))).toBeNull();
  expect(moveTopics(sheet, ['r.0'], into('r.9', 0))).toBeNull();
  expect(moveTopics(sheet, ['f0'], { floating: { f0: { x: 1, y: 2 } } })).toBeNull();
  expect(moveTopics(sheet, ['f0'], { floating: {} })).toBeNull();
});

test('moving into a collapsed topic expands it', () => {
  const s: Sheet = { rootTopic: t('root', { ...t('a', t('a0')), branch: 'folded' }, t('b')) };
  const edit = moveTopics(s, ['r.1'], into('r.0', 1))!;
  expect(topicAt(edit.sheet, 'r.0')).toEqual(t('a', t('a0'), t('b')));
});

test('to and from floating', () => {
  const out = moveTopics(sheet, ['r.0.1', 'r.2'], { floating: { 'r.0.1': { x: 100, y: 50 }, 'r.2': { x: -7, y: 300 } } })!;
  expect(draw(out.sheet)).toBe('root(a(a0(a00) a2) b(b0)) + f(f0) + g + a1 + c');
  expect(out.selection).toEqual(['f2', 'f3']);
  expect(out.selection.map(key => topicAt(out.sheet, key)!.position)).toEqual([{ x: 100, y: 50 }, { x: -7, y: 300 }]);

  const nudged = moveTopics(sheet, ['f0'], { floating: { f0: { x: 9, y: 9 } } })!;
  expect(nudged.selection).toEqual(['f0']);
  const partly = moveTopics(sheet, ['r.0', 'f0'], { floating: { f0: { x: 9, y: 9 } } })!;
  expect(draw(partly.sheet)).toBe(draw(sheet));
  expect(partly.selection).toEqual(['r.0', 'f0']);
  expect(topicAt(nudged.sheet, 'f0')).toEqual({ ...topicAt(sheet, 'f0'), position: { x: 9, y: 9 } });

  const back = moveTopics(sheet, ['f1'], into('r.2', 0))!;
  expect(topicAt(back.sheet, 'r.2.0')).toEqual(t('g'));
  expect(draw(back.sheet)).toBe('root(a(a0(a00) a1 a2) b(b0) c(g)) + f(f0)');
});

const unbalanced = (n: string): Sheet => ({
  rootTopic: {
    structureClass: 'org.xmind.ui.map.unbalanced',
    extensions: [{ provider: 'org.xmind.ui.map.unbalanced', content: [{ name: 'right-number', content: n }] }],
    children: { attached: [t('a', t('a0')), t('b'), t('c'), t('d')] },
  },
});
const right = (edit: Edit | null) => (edit!.sheet.rootTopic.extensions![0]!.content as { content: string }[])[0]!.content;

test('an unbalanced map keeps every other topic on its side', () => {
  expect(right(deleteTopics(unbalanced('2'), ['r.0', 'r.1']))).toBe('0');
  expect(right(deleteTopics(unbalanced('2'), ['r.1', 'r.3']))).toBe('1');
  expect(right(moveTopics(unbalanced('2'), ['r.2'], into('r', 2, 'previous')))).toBe('3'); // c dropped below b
  expect(right(moveTopics(unbalanced('2'), ['r.1'], into('r', 2, 'next')))).toBe('1'); // b dropped above c
  expect(right(moveTopics(unbalanced('2'), ['r.3'], into('r', 0, 'next')))).toBe('3');
  expect(right(moveTopics(unbalanced('2'), ['r.0.0'], into('r', 4, 'previous')))).toBe('2');
  expect(right(moveTopics(unbalanced('2'), ['r.0'], { floating: { 'r.0': { x: 0, y: 0 } } }))).toBe('1');
  expect(right(shiftTopic(unbalanced('2'), 'r.1', 1))).toBe('2');
});

test('shifts one place along the file order', () => {
  const edit = shiftTopic(sheet, 'r.0.0', 1)!;
  expect(draw(edit.sheet)).toContain('a(a1 a0(a00) a2)');
  expect(edit.selection).toEqual(['r.0.1']);
  for (const [key, by] of [['r.0', -1], ['r.2', 1], ['r', 1], ['f0', 1], ['r.9', 1]] as const) expect(shiftTopic(sheet, key, by)).toBeNull();
});

const { tree } = fc.letrec<{ tree: Topic }>(tie => ({
  tree: fc.array(tie('tree'), { maxLength: 4, depthIdentifier: 'arrange' }).chain(attached =>
    fc.tuple(fc.nat(), fc.nat()).map(([p, q]): Topic => {
      if (attached.length === 0) return {};
      const [from, to] = [p % attached.length, q % attached.length].sort((x, y) => x - y);
      return { boundaries: [{ range: `(${from},${to})` }], children: { attached } };
    }),
  ),
}));
const walk = (topic: Topic, key = 'r'): [string, Topic][] => [
  [key, topic],
  ...rawChildren(topic).flatMap((child, i) => walk(child as Topic, `${key}.${i}`)),
];

test('moves lose no topic and keep ranges in bounds', async () => {
  let changed = 0;
  await fc.assert(
    fc.property(tree, fc.array(fc.nat(), { minLength: 1, maxLength: 3 }), fc.nat(), fc.nat(), (root, picks, target, at) => {
      let n = 0;
      const numbered = (topic: Topic): Topic => ({
        ...topic,
        id: String(n++),
        ...(topic.children && { children: { attached: rawChildren(topic).map(child => numbered(child as Topic)) } }),
      });
      const before: Sheet = deepFreeze({ rootTopic: numbered(root) });
      const all = walk(before.rootTopic);
      const keys = picks.map(pick => all[pick % all.length]![0]);
      const [parent, parentTopic] = all[target % all.length]!;
      const edit = moveTopics(before, keys, into(parent, at % (rawChildren(parentTopic).length + 1)));
      if (!edit) return;
      changed++;
      const after = walk(edit.sheet.rootTopic);
      expect(after.map(([, topic]) => topic.id).sort()).toEqual(all.map(([, topic]) => topic.id).sort());
      const wanted = keys.filter(key => key !== 'r');
      for (const key of edit.selection) expect(wanted.some(k => topicAt(before, k)!.id === topicAt(edit.sheet, key)!.id)).toBe(true);
      expect(edit.selection.some(key => edit.selection.some(other => other !== key && isWithin(key, other)))).toBe(false);
      for (const [, topic] of after) {
        for (const { range } of (topic.boundaries ?? []) as { range: string }[]) {
          const [from, to] = range.slice(1, -1).split(',').map(Number) as [number, number];
          expect(from).toBeLessThanOrEqual(to);
          expect(to).toBeLessThan(rawChildren(topic).length);
        }
      }
    }),
    { numRuns: 500 },
  );
  expect(changed).toBeGreaterThan(50);
});
