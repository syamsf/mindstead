import { outermost, rawChildren, topicAt } from '../topic/path.ts';
import { attached, titleOf } from '../topic/tree.ts';
import { isObject } from '../xmind/guards.ts';
import { addResources, mapResources, mapStrings, resourceNames } from '../xmind/resources.ts';
import type { Topic, Workbook } from '../xmind/types.ts';
import { newId } from './id.ts';
import { insertTopics } from './topics.ts';

/** Topics on their way to another place, with everything they need there. */
export interface Clip {
  topics: Topic[];
  /** Relationships with both ends inside `topics`. */
  relationships: unknown[];
  /** Files the topics refer to, by their path in the zip. */
  resources: Record<string, Uint8Array>;
}

const MAX_TOPICS = 5_000;
const MAX_TEXT = 1_000_000;

export function copyTopics(workbook: Workbook, sheetIndex: number, keys: string[]): Clip {
  const sheet = workbook.sheets[sheetIndex]!;
  const topics = outermost(keys).flatMap(key => {
    const topic = topicAt(sheet, key);
    return topic ? [key === 'r' ? withoutCentralParts(topic) : topic] : [];
  });
  const ids = collectIds(topics);
  const relationships = (Array.isArray(sheet.relationships) ? sheet.relationships : []).filter(
    r => isObject(r) && ids.has(r.end1Id as string) && ids.has(r.end2Id as string),
  );
  const resources = Object.fromEntries(
    [...resourceNames(topics)].flatMap(name => (workbook.entries[name] ? [[name, workbook.entries[name]]] : [])),
  );
  return { topics, relationships, resources };
}

/** Adds copies beneath the topic at `key`. `missing` names files the topics refer to that are nowhere to be found. */
export function pasteTopics(
  workbook: Workbook,
  sheetIndex: number,
  key: string,
  clip: Clip,
): { workbook: Workbook; selection: string[]; missing: string[] } | null {
  const sheet = workbook.sheets[sheetIndex];
  const parent = sheet && topicAt(sheet, key);
  if (!parent || clip.topics.length === 0) return null;

  const { entries, renamed } = addResources(workbook.entries, clip.resources);
  const copy = withNewIds({ topics: clip.topics, relationships: clip.relationships });
  const topics = mapStrings(copy.topics, text => mapResources(text, name => renamed.get(name) ?? name)).map(
    ({ position: _, ...topic }) => topic as Topic,
  );
  const edit = insertTopics(sheet, key, rawChildren(parent).length, topics, 'previous');
  if (copy.relationships.length > 0) {
    edit.sheet = { ...edit.sheet, relationships: [...(edit.sheet.relationships ?? []), ...copy.relationships] };
  }
  return {
    workbook: { ...workbook, sheets: workbook.sheets.with(sheetIndex, edit.sheet), entries },
    selection: edit.selection,
    missing: [...resourceNames(topics)].filter(name => !entries[name]),
  };
}

/** The same topic without its layout and the topics floating around it. */
function withoutCentralParts(central: Topic): Topic {
  const { class: _class, structureClass: _structure, children, ...topic } = central;
  if (!children) return topic;
  const { detached: _detached, ...rest } = children;
  return Object.keys(rest).length > 0 ? { ...topic, children: rest } : topic;
}

/* ---------- ids ---------- */

/** Styles and themes have ids of their own, which nothing else refers to. */
const KEEP_IDS_IN = new Set(['style', 'theme', 'extensions']);

export function collectIds(value: unknown, ids = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) collectIds(item, ids);
  else if (isObject(value)) {
    if (typeof value.id === 'string') ids.add(value.id);
    for (const [key, child] of Object.entries(value)) if (!KEEP_IDS_IN.has(key)) collectIds(child, ids);
  }
  return ids;
}

/** A copy in which every topic, summary, boundary and relationship has a new id, or those that need one, with references among them kept. */
export function withNewIds<T>(value: T, isWanted: (id: string) => boolean = () => true): T {
  const newIds = new Map([...collectIds(value)].filter(isWanted).map(id => [id, newId()]));
  if (newIds.size === 0) return value;

  function copy(item: unknown, key: string): unknown {
    if (Array.isArray(item)) return item.map(child => copy(child, key));
    if (isObject(item)) {
      if (KEEP_IDS_IN.has(key)) return item;
      return Object.fromEntries(Object.entries(item).map(([name, child]) => [name, copy(child, name)]));
    }
    if (typeof item !== 'string') return item;
    if (key === 'id' || key.endsWith('Id')) return newIds.get(item) ?? item;
    return item.startsWith('xmind:#') ? `xmind:#${newIds.get(item.slice(7)) ?? item.slice(7)}` : item;
  }
  return copy(value, '') as T;
}

/* ---------- text ---------- */

/** One line per topic, a tab per level. */
export function topicsToText(topics: Topic[]): string {
  const lines: string[] = [];
  function write(topic: Topic, level: number) {
    const title = titleOf(topic);
    lines.push('\t'.repeat(level) + onOneLine(title));
    for (const child of attached(topic)) write(child, level + 1);
  }
  for (const topic of topics) write(topic, 0);
  return lines.join('\n');
}

/** Line ends, including the ones word processors put within a paragraph. */
export const LINE_END = /\r\n|[\r\n\u2028\u2029]/;

export function onOneLine(title: string): string {
  const lines = title.split(LINE_END);
  return lines.length === 1 ? title : lines.map(line => line.trim()).filter(Boolean).join(' ');
}

/** Topics from text in which deeper lines are indented further, by tabs or spaces. `isCut` says whether it holds more than is taken. */
export function readTopics(text: string): { topics: Topic[]; isCut: boolean } {
  const top: Topic[] = [];
  /** The topics the next line can go beneath, outermost first. */
  const open: { indent: number; children: Topic[]; topic: Topic }[] = [];
  let count = 0;
  let isCut = text.length > MAX_TEXT;
  for (const line of text.slice(0, MAX_TEXT).split(LINE_END)) {
    // The title is not part of the pattern: matching up to its trailing spaces would be very slow for long lines.
    const [start, space] = /^(\s*)(?:[-*•]\s+)?/.exec(line) as unknown as [string, string];
    const title = line.slice(start.length).trimEnd();
    if (title === '') continue;
    if (++count > MAX_TOPICS) {
      isCut = true;
      break;
    }
    const indent = [...space].reduce((width, character) => width + (character === '\t' ? 4 : 1), 0);
    while (open.length > 0 && open.at(-1)!.indent >= indent) open.pop();

    const topic: Topic = { id: newId(), title };
    const parent = open.at(-1);
    if (parent) {
      parent.children.push(topic);
      parent.topic.children = { attached: parent.children };
    } else {
      top.push(topic);
    }
    open.push({ indent, children: [], topic });
  }
  return { topics: top, isCut };
}
