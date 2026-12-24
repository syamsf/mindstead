import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import type { Topic } from '../src/index.ts';
import { rearrange } from '../src/edit/ranges.ts';
import { deepFreeze } from './helpers.ts';

const [a, b, c, d, x] = ['a', 'b', 'c', 'd', 'x'].map(title => ({ title })) as [Topic, Topic, Topic, Topic, Topic];
const parent = (range = '(1,2)'): Topic =>
  deepFreeze({
    title: 'p',
    summaries: [{ id: 's', range, topicId: 't' }],
    boundaries: [{ id: 'b', range, title: 'kept' }],
    children: { attached: [a, b, c, d], summary: [{ id: 't', title: 'sum' }] },
  });
const ranges = (topic: Topic) => [topic.summaries, topic.boundaries].map(list => (list as { range: string }[] | undefined)?.[0]?.range);

test.each<[string, Topic[], Topic[], string]>([
  ['insert before the first', [x, a, b, c, d], [], '(2,3)'],
  ['insert inside', [a, b, x, c, d], [], '(1,3)'],
  ['insert just before', [a, x, b, c, d], [], '(2,3)'],
  ['insert just after', [a, b, c, x, d], [], '(1,2)'],
  ['delete before', [b, c, d], [], '(0,1)'],
  ['delete a member', [a, c, d], [], '(1,1)'],
  ['swap the members', [a, c, b, d], [c], '(1,2)'],
  ['move a member away', [a, c, d, b], [b], '(1,1)'],
  ['move another inside', [b, a, c, d], [a], '(0,2)'],
])('%s', (_, after, moved, expected) => {
  const next = rearrange(parent(), after, new Set(moved));
  expect(ranges(next)).toEqual([expected, expected]);
  expect(next.children!.attached).toEqual(after);
  expect((next.boundaries as { title: string }[])[0]!.title).toBe('kept');
});

test('a range around one topic follows it', () => {
  expect(ranges(rearrange(parent('(1,1)'), [a, c, d, b], new Set([b])))).toEqual(['(3,3)', '(3,3)']);
});

test('a summary without members goes away with its topic', () => {
  const next = rearrange(parent(), [a, d], new Set());
  expect(next).toEqual({ title: 'p', children: { attached: [a, d] } });
  expect(rearrange(parent(), [], new Set())).toEqual({ title: 'p' });
});

test('other ranges stay as they are', () => {
  for (const range of ['master', '', 'junk', '(9,9)']) {
    expect(ranges(rearrange(parent(range), [b, c, d], new Set())), range).toEqual([range, range]);
  }
  // These are drawn, so they have to follow their topics as well.
  expect(ranges(rearrange(parent('(2,1)'), [b, c, d], new Set()))).toEqual(['(0,1)', '(0,1)']);
  expect(ranges(rearrange(parent('(1,99)'), [b, c, d], new Set()))).toEqual(['(0,2)', '(0,2)']);
  const untouched = { title: 'p', children: { attached: [a, b] } };
  expect(rearrange(untouched, [b, a], new Set([a]))).toEqual({ title: 'p', children: { attached: [b, a] } });
});

test('surviving ranges are in bounds and cover every member that stayed', async () => {
  const plan = fc
    .record({ size: fc.integer({ min: 1, max: 8 }), seed: fc.array(fc.nat(), { minLength: 12, maxLength: 12 }) })
    .map(({ size, seed }) => {
      const before = Array.from({ length: size }, (_, i): Topic => ({ title: String(i) }));
      const [from, to] = [seed[0]! % size, seed[1]! % size].sort((p, q) => p - q) as [number, number];
      const kept = before.filter((_, i) => seed[2 + (i % 4)]! % 3 !== 0 || seed[11]! % 2 === 0);
      const moved = new Set(kept.filter((_, i) => seed[6 + (i % 4)]! % 3 === 0));
      const after = kept.filter(t => !moved.has(t));
      after.splice(seed[10]! % (after.length + 1), 0, ...moved, ...(seed[5]! % 2 ? [{ title: 'new' }] : []));
      return { before, after, moved, from, to };
    });
  await fc.assert(
    fc.property(plan, ({ before, after, moved, from, to }) => {
      const topic: Topic = { boundaries: [{ range: `(${from},${to})` }], children: { attached: before } };
      const next = rearrange(topic, after, moved);
      const present = before.slice(from, to + 1).filter(t => after.includes(t));
      const range = (next.boundaries as { range: string }[] | undefined)?.[0]?.range;
      if (present.length === 0) {
        expect(range).toBeUndefined();
        return;
      }
      const [first, last] = /^\((\d+),(\d+)\)$/.exec(range!)!.slice(1).map(Number) as [number, number];
      expect(first).toBeLessThanOrEqual(last);
      expect(last).toBeLessThan(after.length);
      const still = present.filter(t => !moved.has(t));
      for (const member of still.length > 0 ? still : present) {
        expect(after.indexOf(member)).toBeGreaterThanOrEqual(first);
        expect(after.indexOf(member)).toBeLessThanOrEqual(last);
      }
    }),
    { numRuns: 500 },
  );
});

test('ranges beyond the list cannot come alive around topics that are added', () => {
  const next = rearrange(parent('(4,5)'), [a, b, c, d, x], new Set());
  expect(ranges(next)).toEqual([undefined, undefined]);
  expect(next.children!.summary).toEqual([{ id: 't', title: 'sum' }]); // it was in view, and stays
  const fewer = rearrange(parent('(4,5)'), [a, b, c], new Set());
  expect(ranges(fewer)).toEqual(['(4,5)', '(4,5)']);
  for (const other of ['master', 'odd']) expect(ranges(rearrange(parent(other), [a, b, c, d, x], new Set()))).toEqual([other, other]);
});
