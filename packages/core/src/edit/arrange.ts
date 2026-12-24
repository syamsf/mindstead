import { goesWith } from '../topic/groups.ts';
import { canMove, childrenOf, indexIn, isWithin, listOf, outermost, parentKey, rawChildren, replaceTopic, topicAt } from '../topic/path.ts';
import { isObject, objectsIn } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { rearrange, rightNumberAfterInsert, rightNumberOf } from './ranges.ts';
import { unfold, type Edit } from './topics.ts';

/** Where moved topics go. `index` counts the entries of `attached` before anything is moved. */
export type Place =
  /** `joins` is the neighbor to share a side with, where an unbalanced map changes sides. */
  | { parent: string; index: number; joins: 'previous' | 'next' }
  /** Floating, each topic by its key at its own center, as seen from the center of the central topic. Others stay. */
  | { floating: Record<string, { x: number; y: number }> };

export function deleteTopics(sheet: Sheet, keys: string[]): Edit | null {
  const doomed = outermost(keys.filter(key => key !== 'r' && topicAt(sheet, key)));
  if (doomed.length === 0) return null;
  const { sheet: next, successorOf } = rebuild(sheet, new Set(doomed.map(key => topicAt(sheet, key)!)));

  const last = doomed.at(-1)!;
  const selected = topicAt(sheet, neighborOf(sheet, last, key => doomed.some(gone => isWithin(key, gone))))!;
  return { sheet: next, selection: keysOf(next, new Set([successorOf(selected)])) };
}

export function moveTopics(sheet: Sheet, keys: string[], to: Place): Edit | null {
  const moving = movable(sheet, keys);
  if (moving.length === 0) return null;
  const topics = moving.map(key => topicAt(sheet, key)!);

  if ('floating' in to) {
    const placed = new Map<Topic, Topic>();
    for (const [i, key] of moving.entries()) {
      const position = to.floating[key];
      const topic = topics[i]!;
      const old = parentKey(key) === null ? topic.position : undefined;
      if (position && (old?.x !== position.x || old.y !== position.y)) placed.set(topic, { ...topic, position });
    }
    if (placed.size === 0) return null;
    const { sheet: next, successorOf } = rebuild(sheet, new Set(placed.keys()), { floating: placed });
    return { sheet: next, selection: keysOf(next, new Set(topics.map(topic => placed.get(topic) ?? successorOf(topic)))) };
  }

  const parent = topicAt(sheet, to.parent);
  if (!parent || moving.some(key => isWithin(to.parent, key)) || goesWith(moving, to.parent, key => topicAt(sheet, key))) return null;
  const placed = topics.map((topic, i) => (parentKey(moving[i]!) === null ? withoutPosition(topic) : topic));
  const { sheet: next } = rebuild(sheet, new Set(topics), { parent, index: to.index, joins: to.joins, topics: placed });
  if (moving.every(key => parentKey(key) === to.parent) && isSameArrangement(sheet, next, to.parent)) return null;
  return { sheet: next, selection: keysOf(next, new Set(placed)) };
}

/** Moves a topic one place along the order in the file. */
export function shiftTopic(sheet: Sheet, key: string, by: -1 | 1): Edit | null {
  const above = parentKey(key);
  const topic = topicAt(sheet, key);
  if (above === null || !topic || !canMove(key)) return null;
  const list = [...rawChildren(topicAt(sheet, above)!)];
  const from = indexIn(key);
  let to = from + by;
  while (to >= 0 && to < list.length && !isObject(list[to])) to += by;
  const other = list[to];
  if (!isObject(other)) return null;
  [list[from], list[to]] = [other, topic];
  return { sheet: replaceTopic(sheet, above, parent => rearrange(parent, list, new Set([topic]))), selection: [`${above}.${to}`] };
}

/** The outermost of the topics that exist and can be moved. */
function movable(sheet: Sheet, keys: string[]): string[] {
  return outermost(keys.filter(key => canMove(key) && topicAt(sheet, key)));
}

/** The next sibling that stays, else the previous one, else the parent. */
function neighborOf(sheet: Sheet, key: string, isGone: (key: string) => boolean): string {
  const above = parentKey(key);
  if (above === null) return 'r';
  if (listOf(key) !== 'attached') return above;
  const siblings = rawChildren(topicAt(sheet, above)!).flatMap((child, i) => (isObject(child) ? [i] : []));
  const staying = siblings.filter(i => !isGone(`${above}.${i}`));
  const index = staying.find(i => i > indexIn(key)) ?? staying.at(-1);
  return index === undefined ? above : `${above}.${index}`;
}

type Insertion =
  | { parent: Topic; index: number; joins: 'previous' | 'next'; topics: Topic[] }
  /** Topics that become or stay floating, with their new versions. */
  | { floating: Map<Topic, Topic> };

/**
 * Takes `removed` out of the tree and puts them back at `insertion`, in one pass that goes by
 * object identity, because keys would change halfway through.
 */
function rebuild(sheet: Sheet, removed: Set<unknown>, insertion?: Insertion) {
  const successors = new Map<Topic, Topic>();
  const target = insertion && 'parent' in insertion ? insertion : null;
  const floating = insertion && 'floating' in insertion ? insertion.floating : new Map<Topic, Topic>();

  function rebuildTopic(topic: Topic): Topic {
    let next = topic;
    const before = rawChildren(topic);
    const insert = target?.parent === topic ? target : null;
    if (insert || before.some(child => removed.has(child))) {
      const after = [
        ...before.slice(0, insert?.index).filter(child => !removed.has(child)),
        ...(insert ? [...insert.topics, ...before.slice(insert.index).filter(child => !removed.has(child))] : []),
      ];
      const rightNumber = topic === sheet.rootTopic ? newRightNumber(before, insert) : undefined;
      next = rearrange(insert ? unfold(topic) : topic, after, removed, rightNumber);
    }
    next = withoutAside(next, removed);
    for (const list of ['attached', 'summary', 'callout'] as const) {
      const children = rawChildren(next, list);
      const rebuilt = children.map(child => (isObject(child) && !removed.has(child) ? rebuildTopic(child) : child));
      if (rebuilt.some((child, i) => child !== children[i])) {
        next = { ...next, children: { ...next.children, [list]: rebuilt as Topic[] } };
      }
    }
    successors.set(topic, next);
    return next;
  }

  function newRightNumber(before: unknown[], insert: Exclude<Insertion, { floating: unknown }> | null): number | undefined {
    const old = rightNumberOf(sheet);
    if (old === null) return undefined;
    const isGoneBefore = (end: number) => before.slice(0, end).filter(child => removed.has(child)).length;
    const left = old - isGoneBefore(old);
    if (!insert) return left;
    const index = insert.index - isGoneBefore(insert.index);
    return insert.topics.reduce((count, _, i) => rightNumberAfterInsert(count, index + i, insert.joins), left);
  }

  function rebuildFloating(rootTopic: Topic): Topic {
    const before = rawChildren(sheet.rootTopic, 'detached');
    const staying = before.flatMap(topic => {
      const replacement = floating.get(topic as Topic);
      if (replacement) return [replacement];
      if (removed.has(topic)) return [];
      return [isObject(topic) ? rebuildTopic(topic) : topic];
    });
    const added = [...floating].filter(([topic]) => !before.includes(topic)).map(([, replacement]) => replacement);
    const after = [...staying, ...added] as Topic[];
    if (after.length === before.length && after.every((topic, i) => topic === before[i])) return rootTopic;
    const { detached: _, ...children } = { ...rootTopic.children };
    if (after.length > 0) children.detached = after;
    if (Object.keys(children).length > 0) return { ...rootTopic, children };
    const { children: _gone, ...rest } = rootTopic;
    return rest;
  }

  const rootTopic = rebuildFloating(rebuildTopic(sheet.rootTopic));
  successors.set(sheet.rootTopic, rootTopic);
  return { sheet: withoutDeadRelationships(sheet, { ...sheet, rootTopic }), successorOf: (topic: Topic) => successors.get(topic) ?? topic };
}

/** Without those of its summary topics and callouts that are `removed`, and without the summaries that led to them. */
function withoutAside(topic: Topic, removed: Set<unknown>): Topic {
  const lists = (['summary', 'callout'] as const).filter(list => rawChildren(topic, list).some(child => removed.has(child)));
  if (lists.length === 0) return topic;
  const { children: before, summaries, ...rest } = topic;
  const children = { ...before };
  for (const list of lists) {
    const left = rawChildren(topic, list).filter(child => !removed.has(child));
    if (left.length > 0) children[list] = left as Topic[];
    else delete children[list];
  }
  const idsOf = (topics: unknown) => new Set(objectsIn(topics).map(({ id }) => id));
  const left = idsOf(children.summary);
  const gone = [...idsOf(before?.summary)].filter(id => !left.has(id));
  const kept = Array.isArray(summaries) ? summaries.filter(summary => !isObject(summary) || !gone.includes(summary.topicId)) : summaries;
  return {
    ...rest,
    ...(kept !== undefined && !(Array.isArray(kept) && kept.length === 0 && lists.includes('summary')) && { summaries: kept }),
    ...(Object.keys(children).length > 0 && { children }),
  };
}

function isSameArrangement(before: Sheet, after: Sheet, key: string): boolean {
  const [old, now] = [rawChildren(topicAt(before, key)!), rawChildren(topicAt(after, key)!)];
  return old.every((topic, i) => topic === now[i]) && rightNumberOf(before) === rightNumberOf(after);
}

function withoutPosition(topic: Topic): Topic {
  const { position: _, ...rest } = topic;
  return rest;
}

/** The keys of these very topic objects, in file order. */
function keysOf(sheet: Sheet, topics: Set<Topic>): string[] {
  const keys: string[] = [];
  function visit(topic: unknown, key: string) {
    if (!isObject(topic)) return;
    if (topics.has(topic)) keys.push(key);
    for (const { step, topic: child } of childrenOf(topic)) visit(child, `${key}.${step}`);
  }
  visit(sheet.rootTopic, 'r');
  rawChildren(sheet.rootTopic, 'detached').forEach((topic, i) => visit(topic, `f${i}`));
  return keys;
}

/** Drops relationships that ended on something `after` no longer has. Ones broken before stay. */
export function withoutDeadRelationships(before: Sheet, after: Sheet): Sheet {
  if (!Array.isArray(after.relationships)) return after;
  const left = idsIn(after.rootTopic);
  const gone = new Set([...idsIn(before.rootTopic)].filter(id => !left.has(id)));
  const relationships = after.relationships.filter(r => !isObject(r) || !(gone.has(r.end1Id) || gone.has(r.end2Id)));
  return relationships.length === after.relationships.length ? after : { ...after, relationships };
}

/** Everything a relationship can end on: a topic, all topics beneath it, and their boundaries and summaries. */
function idsIn(topic: Topic, ids = new Set<unknown>()): Set<unknown> {
  for (const { id } of [topic, ...objectsIn(topic.boundaries), ...objectsIn(topic.summaries)]) {
    if (id !== undefined) ids.add(id);
  }
  for (const list of Object.values(topic.children ?? {})) {
    for (const child of objectsIn(list)) idsIn(child, ids);
  }
  return ids;
}
