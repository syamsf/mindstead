import { uniqueIds } from '../agent/names.ts';
import { changeTopics } from '../edit/content.ts';
import type { Edit } from '../edit/topics.ts';
import type { Extension, Sheet, Workbook } from '../xmind/types.ts';
import { TASK_PROVIDER, taskContentOf, taskIn, type TaskContent } from './content.ts';
import { listTopics, type Place } from './links.ts';
import { titlesAbove } from './search.ts';
import { titleOf } from './tree.ts';

/** A task that is not done yet. */
export interface OpenTask extends Place {
  /** What to call the topic, see `Names`. */
  name: string;
  title: string;
  /** The titles of the topics above it, the outermost first. */
  above: string[];
  task: TaskContent;
}

/** Those of every sheet, in the order of the map. */
export function openTasks(workbook: Workbook): OpenTask[] {
  const listed = listTopics(workbook);
  const ids = uniqueIds(listed);
  return listed.flatMap((each): OpenTask[] => {
    const { sheetIndex, key, id, title, topic } = each;
    const task = taskContentOf(topic);
    if (!task || !isOpen(task)) return [];
    return [{ sheetIndex, key, name: id !== undefined && ids.has(id) ? id : key, title, above: titlesAbove(listed, each), task }];
  });
}

function isOpen(content: TaskContent): boolean {
  const task = taskIn(content);
  return task?.kind === 'check' ? !task.isDone : task !== null && task.progress < 1;
}

/** The task when it is done. */
export function doneTask(task: TaskContent): TaskContent {
  return taskIn(task)?.kind === 'plan' ? { ...task, progress: 1 } : { ...task, status: 'done' };
}

/** Changes how far a task is. Null if the topic has another title than `title`, or another task than `from`. */
export function changeTask(sheet: Sheet, key: string, title: string, from: TaskContent, to: TaskContent): Edit | null {
  return changeTopics(sheet, [key], topic => {
    const now = taskContentOf(topic);
    if (!now || titleOf(topic) !== title || !isSameContent(now, from)) return topic;
    const extensions = topic.extensions as Extension[];
    const at = extensions.findIndex(extension => extension?.provider === TASK_PROVIDER);
    const content = { ...(extensions[at]!.content as Record<string, unknown>) };
    for (const field of ['status', 'progress'] as const) {
      if (to[field] === from[field]) continue; // it may hold something that is not understood
      if (to[field] === undefined) delete content[field];
      else content[field] = to[field];
    }
    return { ...topic, extensions: extensions.with(at, { ...extensions[at]!, content }) };
  });
}

const FIELDS = ['status', 'start', 'due', 'duration', 'progress'] as const;
const isSameContent = (a: TaskContent, b: TaskContent) => FIELDS.every(field => a[field] === b[field]);
