import { taskIn, type TaskContent } from '@mindmap/core';
import { expect, test } from 'vitest';
import { countDue, grouped, groupOf } from '../src/due.ts';
import type { DueTask } from '../src/server.ts';

const TODAY = '2027-03-10';
/** At nine in the morning of this day in March 2027. Before 1 and after 31 are the months around it. */
const at = (day: number) => new Date(2027, 2, day, 9).getTime();
const group = (content: TaskContent) => groupOf(taskIn(content)!, TODAY);

test('each task has its place by its day', () => {
  expect(group({ due: at(9) })).toBe('late');
  expect(group({ start: at(1), due: at(9), progress: 0.9 })).toBe('late');
  expect(group({ due: at(10) })).toBe('today');
  expect(group({ start: at(-20) })).toBe('today'); // it has started, and nothing says when it has to be done
  expect(group({ start: at(10) })).toBe('today');
  expect(group({ due: at(11), start: at(3) })).toBe('week');
  expect(group({ due: at(17) })).toBe('week'); // with a change of the clocks before it in some places
  expect(group({ start: at(17) })).toBe('week');
  expect(group({ due: at(18) })).toBe('later');
  expect(group({ status: 'todo' })).toBe('undated');
  expect(group({ progress: 0.5 })).toBe('undated');
});

test('within a group they are by day, then by map, then as they are in the map', () => {
  const task = (path: string, title: string, content: TaskContent): DueTask => ({ path, version: 'v', sheet: 1, sheetTitle: null, name: title, title, above: [], task: content });
  const tasks = [
    task('b.xmind', 'b2', { due: at(2) }),
    task('b.xmind', 'b1', { due: at(2) }),
    task('b.xmind', 'b0', { due: at(1) }),
    task('Work/a 10.xmind', 'a', { due: at(2) }),
    task('Work/a 9.xmind', 'a9', { due: at(2) }),
    task('c.xmind', 'no day', { status: 'todo' }),
    task('c.xmind', 'now', { due: at(10) }),
  ];
  const { late, today, week, later, undated } = grouped(tasks, TODAY);
  expect([late, today, week, later, undated].map(list => list.map(({ title }) => title))).toEqual([['b0', 'b2', 'b1', 'a9', 'a'], ['now'], [], [], ['no day']]);
  expect(countDue(tasks, TODAY)).toBe(6);
});
