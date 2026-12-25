import { matchTopics } from '../topic/compare.ts';
import type { Place } from '../topic/links.ts';
import { indexIn, isWithin, listOf, parentKey, rawChildren, replaceTopic, topicAt } from '../topic/path.ts';
import { objectsIn } from '../xmind/guards.ts';
import { addResources, mapResources, mapStrings, resourceNames } from '../xmind/resources.ts';
import type { Sheet, Topic, Workbook } from '../xmind/types.ts';
import { deleteTopics } from './arrange.ts';
import { collectIds, withNewIds } from './clip.ts';
import { insertFloating, insertTopics, type Edit } from './topics.ts';

export interface PutBack {
  workbook: Workbook;
  /** Where it is now. */
  place: Place;
  /** Files it refers to that are nowhere to be found. */
  missing: string[];
}

/**
 * Returns a topic or a whole sheet of an older version, as it was, with everything beneath it that is gone as well.
 * What has been moved elsewhere stays there. Null if it is there already.
 */
export function putBack(now: Workbook, before: Workbook, what: Place | { sheetIndex: number }): PutBack | null {
  if (!('key' in what) || what.key === 'r') return putSheetBack(now, before, what.sheetIndex);
  const from = what;
  const { before: old, after, later, laterSheet } = matchTopics(before, now);
  const at = old.findIndex(({ sheetIndex, key }) => sheetIndex === from.sheetIndex && key === from.key);
  if (at === -1 || later[at] !== null) return null;

  const stillThere = old.flatMap(({ sheetIndex, key }, i) =>
    sheetIndex === from.sheetIndex && later[i] !== null && isWithin(key, from.key) ? [`r${key.slice(from.key.length)}`] : [],
  );
  const branch: Sheet = { rootTopic: old[at]!.topic };
  const { value: topic, entries, missing } = bring(now, before, (deleteTopics(branch, stillThere)?.sheet ?? branch).rootTopic);

  /** The outermost topic on the way there that is gone too, so that the one above it is left. */
  let via = at;
  while (old[via]!.above !== null && later[old[via]!.above!] === null) via = old[via]!.above!;
  const above = old[via]!.above;
  const parent = above === null ? null : after[later[above]!]!;
  const sheetIndex = parent?.sheetIndex ?? laterSheet[from.sheetIndex] ?? Math.min(from.sheetIndex, now.sheets.length - 1);
  const sheet = now.sheets[sheetIndex]!;

  function insert(): Edit {
    const isFloating = parentKey(from.key) === null;
    if (isFloating && laterSheet[from.sheetIndex] !== null) return insertFloating(sheet, [topic]);
    if (listOf(from.key) === 'callout' && via === at) return insertCallout(sheet, parent!.key, topic);
    const { position, ...attached } = topic;
    const added = [isFloating ? attached : topic];
    const target = parent?.key ?? 'r';
    const end = rawChildren(topicAt(sheet, target)!).length;
    if (!parent || listOf(old[via]!.key) !== 'attached') return insertTopics(sheet, target, end, added, 'previous');

    /** The key of an old neighbor, if it still is beneath the same topic. */
    const neighbor = (index: number) => {
      const i = old.findIndex(each => each.sheetIndex === from.sheetIndex && each.key === `${old[above!]!.key}.${index}`);
      const there = i === -1 || later[i] === null ? null : after[later[i]!]!;
      return there && there.sheetIndex === sheetIndex && parentKey(there.key) === target && listOf(there.key) === 'attached' ? there.key : null;
    };
    const place = indexIn(old[via]!.key);
    for (let i = place - 1; i >= 0; i--) {
      const key = neighbor(i);
      if (key !== null) return insertTopics(sheet, target, indexIn(key) + 1, added, 'previous');
    }
    for (let i = place + 1; i < rawChildren(old[above!]!.topic).length; i++) {
      const key = neighbor(i);
      if (key !== null) return insertTopics(sheet, target, indexIn(key), added, 'next');
    }
    return insertTopics(sheet, target, end, added, 'previous');
  }

  const { sheet: next, selection } = insert();
  const sheets = now.sheets.with(sheetIndex, withLines(next, before.sheets[from.sheetIndex]!, topic));
  return { workbook: { ...now, sheets, entries }, place: { sheetIndex, key: selection[0]! }, missing };
}

function putSheetBack(now: Workbook, before: Workbook, sheetIndex: number): PutBack | null {
  const { before: old, later, laterSheet } = matchTopics(before, now);
  const sheet = before.sheets[sheetIndex];
  if (!sheet || laterSheet[sheetIndex] !== null) return null;
  const stillThere = old.flatMap(({ sheetIndex: on, key }, i) => (on === sheetIndex && later[i] !== null && key !== 'r' ? [key] : []));
  const { value, entries, missing } = bring(now, before, deleteTopics(sheet, stillThere)?.sheet ?? sheet);
  const previous = laterSheet.slice(0, sheetIndex).findLast(index => index !== null);
  const index = previous == null ? 0 : previous + 1;
  return { workbook: { ...now, sheets: now.sheets.toSpliced(index, 0, value), entries }, place: { sheetIndex: index, key: 'r' }, missing };
}

/** Makes part of an older version fit into the map: with its files, and with new ids where others have them by now. */
function bring<T>(now: Workbook, before: Workbook, part: T): { value: T; entries: Workbook['entries']; missing: string[] } {
  const taken = collectIds(now.sheets);
  const own = withNewIds(part, id => taken.has(id));
  const files = [...resourceNames(own)].flatMap(name => (Object.hasOwn(before.entries, name) ? [[name, before.entries[name]!] as const] : []));
  const { entries, renamed } = addResources(now.entries, Object.fromEntries(files));
  const value = renamed.size === 0 ? own : mapStrings(own, text => mapResources(text, name => renamed.get(name) ?? name));
  return { value, entries, missing: [...resourceNames(value)].filter(name => !Object.hasOwn(entries, name)) };
}

function insertCallout(sheet: Sheet, key: string, topic: Topic): Edit {
  const index = rawChildren(topicAt(sheet, key)!, 'callout').length;
  const next = replaceTopic(sheet, key, parent => ({ ...parent, children: { ...parent.children, callout: [...(rawChildren(parent, 'callout') as Topic[]), topic] } }));
  return { sheet: next, selection: [`${key}.c${index}`] };
}

/** The sheet with the old relationships that went away with this topic, as far as both of their ends are there. */
function withLines(sheet: Sheet, old: Sheet, topic: Topic): Sheet {
  const [back, all] = [collectIds(topic), collectIds(sheet.rootTopic)];
  const there = objectsIn(sheet.relationships);
  const isThere = (line: Record<string, unknown>) =>
    there.some(({ id, end1Id, end2Id }) => (line.id === undefined ? end1Id === line.end1Id && end2Id === line.end2Id : id === line.id));
  const lines = objectsIn(old.relationships).filter(line => {
    const ends = [line.end1Id, line.end2Id] as string[];
    return ends.every(id => all.has(id)) && ends.some(id => back.has(id)) && !isThere(line);
  });
  return lines.length === 0 ? sheet : { ...sheet, relationships: [...(Array.isArray(sheet.relationships) ? sheet.relationships : []), ...lines] };
}
