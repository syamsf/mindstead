import { isObject, objectsIn } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { childrenOf, isTopicKey, keyOfId, listOf, parentKey, rawChildren, topicAt } from './path.ts';

/** Some subtopics in a row. The positions are those in `attached`, both included. */
export interface Range {
  from: number;
  to: number;
}

/** The keys of these subtopics of the topic at `parent`. */
export const keysIn = (parent: string, { from, to }: Range): string[] => Array.from({ length: to - from + 1 }, (_, i) => `${parent}.${from + i}`);

export interface Boundary extends Range {
  /** Its position in `boundaries`. */
  index: number;
  title: string;
}

export interface Summary extends Range {
  /** Its position in `summaries`. */
  index: number;
  /** Where its topic is beneath the parent, such as 's0'. */
  key: string;
}

/** The part of a list with `count` entries that a range such as '(0,2)' means, or null if there is none. */
export function rangeIn(value: unknown, count: number): Range | null {
  const match = typeof value === 'string' ? /^\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)\s*$/.exec(value) : null;
  if (!match) return null;
  const [from, to] = [Number(match[1]), Number(match[2])].sort((a, b) => a - b) as [number, number];
  return from < count ? { from, to: Math.min(to, count - 1) } : null;
}

/** The same for the subtopics of a topic, of which there has to be one in that part. */
function subtopicsIn(value: unknown, topic: Topic): Range | null {
  const entries = rawChildren(topic);
  const range = rangeIn(value, entries.length);
  return range && entries.slice(range.from, range.to + 1).some(isObject) ? range : null;
}

const listed = (list: unknown): [Record<string, unknown>, number][] =>
  Array.isArray(list) ? list.flatMap((entry, i): [Record<string, unknown>, number][] => (isObject(entry) ? [[entry, i]] : [])) : [];
const titleIn = ({ title }: Record<string, unknown>) => (typeof title === 'string' ? title : '');

/** The boundaries around subtopics of this topic. */
export function boundariesOf(topic: Topic): Boundary[] {
  return listed(topic.boundaries).flatMap(([boundary, index]) => {
    const range = subtopicsIn(boundary.range, topic);
    return range ? [{ index, ...range, title: titleIn(boundary) }] : [];
  });
}

/** The boundaries around the topic itself, with everything beneath it. */
export function masterBoundariesOf(topic: Topic): Omit<Boundary, 'from' | 'to'>[] {
  return listed(topic.boundaries).flatMap(([boundary, index]) => (boundary.range === 'master' ? [{ index, title: titleIn(boundary) }] : []));
}

/** The summaries of subtopics of this topic. Those without a range or without a topic of their own are left out. */
export function summariesOf(topic: Topic): Summary[] {
  if (!Array.isArray(topic.summaries)) return [];
  const topics = new Map<unknown, number>();
  for (const [{ id }, i] of listed(topic.children?.summary)) if (id !== undefined && !topics.has(id)) topics.set(id, i);
  return listed(topic.summaries).flatMap(([{ range: value, topicId }, index]) => {
    const [range, at] = [subtopicsIn(value, topic), topics.get(topicId)];
    if (!range || at === undefined) return [];
    topics.delete(topicId); // one topic cannot be in two places
    return [{ index, ...range, key: `s${at}` }];
  });
}

/** Summary topics that no summary refers to. They are shown like ordinary subtopics, or nobody would know of them. */
export function straysOf(topic: Topic): { topic: Topic; key: string }[] {
  if (objectsIn(topic.children?.summary).length === 0) return [];
  const used = new Set(summariesOf(topic).map(({ key }) => key));
  return listed(topic.children?.summary).flatMap(([stray, i]) => (used.has(`s${i}`) ? [] : [{ topic: stray as Topic, key: `s${i}` }]));
}

/** Something on the map that is no topic. `index` is its place in the file's list. */
export type Part = { kind: 'boundary'; topic: string; index: number } | { kind: 'relationship'; index: number };

/** What a key such as 'boundary:r.0:1' or 'relationship:2' stands for. Null for the key of a topic. */
export function partOf(key: string): Part | null {
  const [, topic, index] = /^(?:boundary:(.+)|relationship):(\d+)$/.exec(key) ?? [];
  if (index === undefined) return null;
  if (topic === undefined) return { kind: 'relationship', index: Number(index) };
  return isTopicKey(topic) ? { kind: 'boundary', topic, index: Number(index) } : null;
}

/** Whether `key` is, or is beneath, a summary topic all of whose topics are `moving`. It would go away with them. */
export function goesWith(moving: string[], key: string, topicAt: (key: string) => Topic | undefined): boolean {
  for (let at: string | null = key; at !== null; at = parentKey(at)) {
    if (listOf(at) !== 'summary') continue;
    const above = parentKey(at)!;
    const parent = topicAt(above);
    const summary = parent && summariesOf(parent).find(each => at === `${above}.${each.key}`);
    if (!summary) continue;
    const members = rawChildren(parent).slice(summary.from, summary.to + 1);
    if (members.every((topic, i) => !isObject(topic) || moving.includes(`${above}.${summary.from + i}`))) return true;
  }
  return false;
}

/** The key of the topic that holds a boundary, or of the topic itself. */
export function ownerOf(key: string): string {
  const part = partOf(key);
  return part?.kind === 'boundary' ? part.topic : key;
}

/**
 * The key that a topic, a boundary or a relationship has in another version of its sheet, or null if it is gone.
 * What has no id counts as the one in the same place.
 */
export function findAgain(before: Sheet, after: Sheet, key: string): string | null {
  if (before === after) return key;
  const part = partOf(key);
  if (!part) {
    const id = topicAt(before, key)?.id;
    const inPlace = topicAt(after, key);
    if (id === undefined || inPlace?.id === id) return inPlace ? key : null;
    return keyOfId(after, id);
  }
  if (part.kind === 'relationship') {
    const index = indexAgain(before.relationships, after.relationships, part.index);
    return index === null ? null : `relationship:${index}`;
  }
  const owner = findAgain(before, after, part.topic);
  const index = owner === null ? null : indexAgain(topicAt(before, part.topic)?.boundaries, topicAt(after, owner)?.boundaries, part.index);
  return index === null ? null : `boundary:${owner}:${index}`;
}

function indexAgain(before: unknown, after: unknown, index: number): number | null {
  const id = listed(before).find(([, i]) => i === index)?.[0].id;
  const entries = listed(after);
  const inPlace = entries.find(([, i]) => i === index);
  if (id === undefined || inPlace?.[0].id === id) return inPlace ? index : null;
  return entries.find(([entry]) => entry.id === id)?.[1] ?? null;
}

export interface Relationship {
  /** Its position in `relationships`. */
  index: number;
  /** The keys of the topics or boundaries it joins. Null for one that does not exist. */
  from: string | null;
  to: string | null;
}

/** Where relationships end. The id of a summary stands for its topic, and an id that is there twice for the first with it. */
export function relationshipsOf(sheet: Sheet): Relationship[] {
  const entries = listed(sheet.relationships);
  if (entries.length === 0) return [];
  const places = new Map<unknown, string>();
  const add = (id: unknown, key: string) => id !== undefined && !places.has(id) && places.set(id, key);
  const found: [string, Topic][] = [['r', sheet.rootTopic]];
  for (const [i, topic] of rawChildren(sheet.rootTopic, 'detached').entries()) if (isObject(topic)) found.push([`f${i}`, topic]);
  for (const [key, topic] of found) { // the list grows while it is walked
    add(topic.id, key);
    for (const [{ id }, i] of listed(topic.boundaries)) add(id, `boundary:${key}:${i}`);
    for (const summary of summariesOf(topic)) add((topic.summaries as Topic[])[summary.index]!.id, `${key}.${summary.key}`);
    for (const child of childrenOf(topic)) found.push([`${key}.${child.step}`, child.topic]);
  }
  return entries.map(([{ end1Id, end2Id }, index]) => ({ index, from: places.get(end1Id) ?? null, to: places.get(end2Id) ?? null }));
}
