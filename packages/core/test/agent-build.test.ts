import { expect, test } from 'vitest';
import { buildTopics, checkContents, type Contents, type NewTopic } from '../src/agent/build.ts';
import type { Topic } from '../src/index.ts';

const shape = ({ title, children }: Topic): unknown => (children?.attached ? { [title!]: children.attached.map(shape) } : title);
const list = (...levels: number[]): NewTopic[] => levels.map((level, i) => ({ level, title: `t${i}` }));

test('levels become topics beneath topics', () => {
  const { topics, ids, refs } = buildTopics([{ level: 1, title: 'a', ref: 'first' }, { level: 2, title: 'b' }, { level: 3, title: 'c', ref: 'deep' }, { level: 2, title: 'd' }, { level: 1, title: 'e' }]);
  expect(topics.map(shape)).toEqual([{ a: [{ b: ['c'] }, 'd'] }, 'e']);
  expect(new Set(ids).size).toBe(5);
  expect([topics[0]!.id, topics[1]!.id]).toEqual([ids[0], ids[4]]);
  expect([...refs]).toEqual([['first', ids[0]], ['deep', ids[2]]]);
  expect(Object.keys(topics[1]!).toSorted()).toEqual(['id', 'title']);
});

test('lists that make no sense', () => {
  const error = (topics: NewTopic[]) => { try { buildTopics(topics); } catch (e) { return (e as Error).message; } return 'none'; };
  expect(error([])).toMatch(/at least one topic/);
  expect(error(list(2))).toMatch(/^Topic 1 \("t0"\): .*level 1/);
  expect(error(list(1, 3))).toMatch(/^Topic 2 \("t1"\): .*level 3.*level 2 at most/);
  expect(error(list(0))).toMatch(/^Topic 1/);
  expect(error(list(1, 1.5))).toMatch(/^Topic 2/);
  expect(error(list(...Array.from({ length: 51 }, (_, i) => i + 1)))).toMatch(/^Topic 51 .*50 levels/);
  expect(error(list(...new Array<number>(5001).fill(1)))).toMatch(/5,000/);
  expect(error([{ level: 1, title: 'a', ref: 'x' }, { level: 1, title: 'b', ref: 'x' }])).toMatch(/^Topic 2 .*"x"/);
  expect(error([{ level: 1, title: 'a', ref: ' ' }])).toMatch(/^Topic 1 .*ref/);
  expect(error([{ level: 1, title: 'a', ref: 'r.0' }])).toMatch(/^Topic 1 .*ref/);
  expect(error([{ level: 1, title: 'a' }, { level: 1, title: 'b', color: 'red' }])).toMatch(/^Topic 2 .*#RRGGBB/);
  expect(error([{ level: 1, title: 'a', folded: true }])).toMatch(/^Topic 1 .*nothing beneath/);
});

test('what topics cannot have', () => {
  const error = (contents: Contents, present?: string[]) => { try { checkContents(contents, present); } catch (e) { return (e as Error).message; } return 'none'; };
  expect(error({ markers: ['priority-10'] })).toMatch(/"priority-10".*priority-1, priority-2/);
  expect(error({ markers: ['important'] })).toMatch(/"important".*priority-1.*star-/);
  expect(error({ markers: ['priority-1', 'flag-red', 'priority-2'] })).toMatch(/priority-1 and priority-2/);
  expect(error({ markers: ['my-own'] }, ['my-own'])).toBe('none');
  expect(error({ markers: ['priority-1', 'flag-red'] })).toBe('none');
  for (const day of ['2027-02-30', '2027-13-01', '27-01-01', '2027-1-1', '0000-01-01', 'tomorrow']) expect(error({ task: { due: day } })).toContain(`"${day}"`);
  expect(error({ task: { start: '2027-03-05', due: '2027-03-01' } })).toMatch(/2027-03-05 is after 2027-03-01/);
  expect(error({ task: { start: '2028-02-29', due: '2028-02-29', progress: 100 } })).toBe('none');
  for (const progress of [140, -1, NaN]) expect(error({ task: { progress } })).toMatch(/0 to 100/);
  expect(error({ task: { done: true, due: '2027-03-01' } as never })).toMatch(/either/);
  expect(error({ task: {} })).toMatch(/task/);
  expect(error({ color: '#12345' })).toMatch(/#RRGGBB/);
  expect(error({ color: '#12aBcD', labels: ['a'], note: 'x', title: '', task: null, markers: null, link: null })).toBe('none');
  expect(error({ labels: ['a', ' '] })).toMatch(/label/);
});
