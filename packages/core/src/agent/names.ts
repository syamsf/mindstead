import { listTopics, type ListedTopic, type Place } from '../topic/links.ts';
import { isTopicKey, topicAt } from '../topic/path.ts';
import type { Workbook } from '../xmind/types.ts';

/** How agents name topics: by id, or by position where the id is of no use. */
export interface Names {
  /** Without a sheet, it is the one that positions belong to. */
  nameOf(key: string, sheetIndex?: number): string;
  placeOf(name: string): Place | null;
}

const MOST_LETTERS = 100;
/** What would break the outline, in which names are in brackets. */
const UNSOUND = /[[\]\p{C}\u2028\u2029]/u;

/** `sheetIndex` is the sheet that positions such as 'r.0' belong to. Ids are found on every sheet. */
export function namesIn(workbook: Workbook, sheetIndex: number): Names {
  const places = uniqueIds(listTopics(workbook));
  return {
    nameOf(key, on = sheetIndex) {
      const id: unknown = topicAt(workbook.sheets[on]!, key)?.id;
      return typeof id === 'string' && places.has(id) ? id : key;
    },
    placeOf(name) {
      if (!isTopicKey(name)) return places.get(name) ?? null;
      const sheet = workbook.sheets[sheetIndex];
      return sheet && topicAt(sheet, name) ? { sheetIndex, key: name } : null;
    },
  };
}

/** Where the topics are whose id can stand for them. The others are named by position. */
export function uniqueIds(listed: ListedTopic[]): Map<string, Place> {
  const places = new Map<string, Place>();
  const repeated = new Set<string>();
  for (const { id, key, sheetIndex } of listed) {
    if (id === undefined || !isSound(id)) continue;
    if (places.has(id)) repeated.add(id);
    places.set(id, { sheetIndex, key });
  }
  for (const id of repeated) places.delete(id);
  return places;
}

function isSound(id: string): boolean {
  return id.trim() !== '' && id.length <= MOST_LETTERS && !UNSOUND.test(id) && !isTopicKey(id);
}
