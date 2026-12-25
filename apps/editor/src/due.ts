import { dayAt, shiftDay, startOf, taskIn, type Day, type Task } from '@mindmap/core';
import { useEffect, useState } from 'react';
import type { DueTask } from './server.ts';

export type Group = 'late' | 'today' | 'week' | 'later' | 'undated';

/** The day a task is listed under. One that has no end is there from its start on. */
export function dayOf(task: Task): Day | null {
  return task.kind === 'plan' ? (task.due ?? task.start) : null;
}

export function groupOf(task: Task, today: Day): Group {
  const day = dayOf(task);
  if (day === null) return 'undated';
  if (day < today) return task.kind === 'plan' && task.due !== null ? 'late' : 'today';
  if (day === today) return 'today';
  return day <= shiftDay(today, 7)! ? 'week' : 'later';
}

const byPath = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/** Within each group by day, then by map, then as they are in the map. */
export function grouped<T extends Pick<DueTask, 'path' | 'task'>>(tasks: T[], today: Day): Record<Group, T[]> {
  const groups: Record<Group, T[]> = { late: [], today: [], week: [], later: [], undated: [] };
  const dated = tasks.flatMap(each => {
    const task = taskIn(each.task);
    return task ? [{ each, group: groupOf(task, today), day: dayOf(task) ?? '' }] : [];
  });
  dated.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : byPath(a.each.path, b.each.path)));
  for (const { each, group } of dated) groups[group].push(each);
  return groups;
}

/** How many tasks are late or for today. */
export function countDue(tasks: DueTask[], today: Day): number {
  const { late, today: now } = grouped(tasks, today);
  return late.length + now.length;
}

export const todayNow = (): Day => dayAt(Date.now())!;

/** Changes when a new day begins, or when the page comes back into view on another one. */
export function useToday(): Day {
  const [today, setToday] = useState(todayNow);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const look = () => {
      const now = todayNow();
      setToday(now);
      clearTimeout(timer);
      timer = setTimeout(look, Math.max(1000, startOf(shiftDay(now, 1)!) - Date.now()));
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  return today;
}

/** '3 Mar', with the year if it is another one. */
export function spoken(day: Day, today: Day): string {
  const isThisYear = day.slice(0, 4) === today.slice(0, 4);
  return new Date(`${day}T00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(!isThisYear && { year: 'numeric' }) });
}
