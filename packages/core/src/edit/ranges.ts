import { UNBALANCED } from '../layout/sheet.ts';
import { rangeIn } from '../topic/groups.ts';
import { rawChildren } from '../topic/path.ts';
import { wanted } from '../topic/structure.ts';
import { isObject, objectsIn } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';

/**
 * Gives `parent` the subtopics `after` and corrects everything that refers to them by position:
 * summary and boundary ranges, and how many main topics an unbalanced map has on the right.
 * `moved` names the topics that changed place, as opposed to those that others moved around.
 */
export function rearrange(parent: Topic, after: unknown[], moved: Set<unknown>, rightNumber?: number): Topic {
  const before = rawChildren(parent);
  const positions = new Map(after.map((topic, i) => [topic, i]));

  /** Null if its topics are all gone, and undefined if there never were any. */
  function newRange(value: unknown): string | null | undefined {
    const range = rangeIn(value, before.length);
    if (!range) {
      // Beyond the list it was not in view, and must not come alive around topics that are added.
      const isBeyond = after.length > before.length && rangeIn(value, Infinity) !== null;
      return isBeyond ? undefined : (value as string); // "master" or something unknown
    }
    const present = before.slice(range.from, range.to + 1).filter(topic => positions.has(topic));
    const stayed = present.filter(topic => !moved.has(topic));
    const places = (stayed.length > 0 ? stayed : present).map(topic => positions.get(topic)!);
    if (places.length === 0) return null;
    let [from, to] = [Math.min(...places), Math.max(...places)];
    const members = new Set(present);
    while (members.has(after[from - 1])) from--;
    while (members.has(after[to + 1])) to++;
    return `(${from},${to})`;
  }

  /** The list with its ranges corrected, and the entries whose topics are all gone. */
  function correct(list: unknown): { kept: unknown[]; dropped: Record<string, unknown>[] } {
    const dropped: Record<string, unknown>[] = [];
    const kept = (Array.isArray(list) ? list : []).flatMap(entry => {
      if (!isObject(entry)) return [entry];
      const range = newRange(entry.range);
      if (range === null) dropped.push(entry);
      return range == null ? [] : [range === entry.range ? entry : { ...entry, range }];
    });
    return { kept, dropped };
  }

  const next: Topic = { ...parent };
  const children: Record<string, unknown> = { ...parent.children, attached: after };
  if (after.length === 0) delete children.attached;
  for (const field of ['summaries', 'boundaries'] as const) {
    if (!Array.isArray(parent[field])) continue;
    const { kept, dropped } = correct(parent[field]);
    if (kept.length > 0 || (parent[field] as unknown[]).length === 0) next[field] = kept;
    else delete next[field];
    if (field === 'summaries' && dropped.length > 0) {
      const gone = new Set(dropped.map(summary => summary.topicId));
      for (const { topicId } of objectsIn(kept)) gone.delete(topicId);
      gone.delete(undefined);
      const summaryTopics = objectsIn(children.summary).filter(topic => !gone.has(topic.id));
      if (summaryTopics.length > 0) children.summary = summaryTopics;
      else delete children.summary;
    }
  }
  if (Object.keys(children).length > 0) next.children = children as Topic['children'];
  else delete next.children;
  return rightNumber === undefined ? next : withRightNumber(next, rightNumber);
}

/** How many main topics an unbalanced map puts on the right, or null if the app decides that itself. */
export function rightNumberOf(sheet: Sheet): number | null {
  if (wanted(sheet, sheet.rootTopic, 'central') !== UNBALANCED) return null;
  const value = Number(settingIn(sheet.rootTopic)?.content ?? NaN);
  return Number.isInteger(value) && value >= 0 && value <= rawChildren(sheet.rootTopic).length ? value : null;
}

/** The number after a topic is put at `index`, next to the sibling before or after that place. */
export function rightNumberAfterInsert(count: number, index: number, joins: 'previous' | 'next'): number {
  return index < count || (index === count && joins === 'previous') ? count + 1 : count;
}

const isSetting = (item: unknown) => isObject(item) && item.name === 'right-number';

function settingIn(central: Topic): Record<string, unknown> | undefined {
  const extension = objectsIn(central.extensions).find(e => e.provider === UNBALANCED);
  return objectsIn(extension?.content).find(isSetting);
}

function withRightNumber(central: Topic, value: number): Topic {
  const extensions = central.extensions!.map(extension => {
    if (extension?.provider !== UNBALANCED || !Array.isArray(extension.content)) return extension;
    const content = extension.content.map(item => (isSetting(item) ? { ...item, content: String(value) } : item));
    return { ...extension, content };
  });
  return { ...central, extensions };
}
