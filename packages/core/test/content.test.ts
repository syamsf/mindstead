import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { openXmind, type Topic } from '../src/index.ts';
import { dayCount, labelsOf, markersOf, taskOf } from '../src/topic/content.ts';
import { fixture } from './helpers.ts';

const DAY = 86_400_000;
const withTask = (content: unknown): Topic => ({ extensions: [{ provider: 'other' }, { provider: 'org.xmind.ui.task', content }] });

test('reads labels and markers', () => {
  expect(labelsOf({ labels: ['core group', 'survey'] })).toEqual(['core group', 'survey']);
  expect(markersOf({ markers: [{ markerId: 'flag-red' }, { markerId: 'priority-1' }] })).toEqual(['flag-red', 'priority-1']);
  const { rootTopic } = openXmind(fixture('xmind-2026')).sheets[0]!;
  const found: string[] = [];
  const walk = (topic: Topic) => {
    found.push(...markersOf(topic));
    Object.values(topic.children ?? {}).forEach(list => list?.forEach(walk));
  };
  walk(rootTopic);
  expect(found.toSorted()).toEqual(['c_symbol_like', 'flag-orange', 'people-orange', 'priority-2', 'star-orange', 'tag-orange', 'task-oct']);
});

test('skips what cannot be used', () => {
  const odd = (fields: object) => fields as Topic;
  expect(labelsOf(odd({ labels: 'x' }))).toEqual([]);
  expect(labelsOf(odd({ labels: [null, 5, '', 'a', 'a', ' '] }))).toEqual(['a']);
  expect(markersOf(odd({ markers: [null, {}, { markerId: 5 }, { markerId: '' }, { markerId: 'x' }] }))).toEqual(['x']);
  expect(markersOf(odd({ markers: {} }))).toEqual([]);
  expect(taskOf({})).toBeNull();
  for (const content of [null, 'x', [], {}]) expect(taskOf(withTask(content))).toBeNull();
});

test('a simple task is done or not', () => {
  expect(taskOf(withTask({ status: 'todo' }))).toEqual({ kind: 'check', isDone: false });
  expect(taskOf(withTask({ status: 'done' }))).toEqual({ kind: 'check', isDone: true });
});

test('unusable parts of a plan are left out', () => {
  const plan = (content: object) => taskOf(withTask(content));
  const start = new Date(2027, 2, 15).getTime();
  expect(plan({ start, progress: 7 })).toEqual({ kind: 'plan', progress: 1, start: '2027-03-15', due: null });
  expect(plan({ start, progress: 'x' })).toMatchObject({ progress: 0 });
  expect(plan({ start, progress: -1 })).toMatchObject({ progress: 0 });
  expect(plan({ start, progress: NaN })).toMatchObject({ progress: 0 });
  expect(plan({ start, due: 1e300 })).toMatchObject({ start: '2027-03-15', due: null });
  expect(plan({ due: 1e300 })).toBeNull();
  expect(plan({ start: 'x', due: {}, progress: 0.5 })).toEqual({ kind: 'plan', progress: 0.5, start: null, due: null });
  expect(plan({ due: new Date(2027, 2, 15).getTime(), duration: 1e300 })).toMatchObject({ start: null, due: '2027-03-15' });
});

test('counts both the first and the last day', () => {
  expect(dayCount('2027-03-15', '2027-03-15')).toBe(1);
  expect(dayCount('2027-02-27', '2027-03-02')).toBe(4);
});

describe.each(['Asia/Jakarta', 'America/New_York', 'UTC'])('in %s', zone => {
  const before = process.env.TZ;
  beforeAll(() => void (process.env.TZ = zone));
  afterAll(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });

  test('dates are read as local days', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
    for (const [first, last, days] of [[[2027, 2, 15], [2027, 2, 18], 4], [[2027, 2, 12], [2027, 2, 16], 5], [[2027, 10, 6], [2027, 10, 8], 3]] as const) {
      const start = new Date(...(first as [number, number, number])).getTime();
      const due = new Date(...(last as [number, number, number]), 23, 59, 59).getTime();
      const text = ([y, m, d]: readonly number[]) => `${y}-${String(m! + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const task = { kind: 'plan', progress: 0.4, start: text(first), due: text(last) };
      expect(taskOf(withTask({ start, due, duration: days * DAY, progress: 0.4 }))).toEqual(task);
      expect(taskOf(withTask({ due, duration: days * DAY, progress: 0.4 }))).toEqual(task);
      expect(taskOf(withTask({ start, duration: days * DAY, progress: 0.4 }))).toEqual(task);
    }
  });

  test("a due date from XMind's command line, which knows no time zones", () => {
    const day = zone === 'America/New_York' ? '2027-03-14' : '2027-03-15';
    expect(taskOf(withTask({ due: 1805068800000, duration: DAY }))).toEqual({ kind: 'plan', progress: 0, start: day, due: day });
  });
});
