import { listTopics, type Place } from '../topic/links.ts';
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
  /** Null for an id that is there more than once. */
  const places = new Map<string, Place | null>();
  for (const { id, key, sheetIndex } of listTopics(workbook)) {
    if (id !== undefined && isSound(id)) places.set(id, places.has(id) ? null : { sheetIndex, key });
  }
  return {
    nameOf(key, on = sheetIndex) {
      const id: unknown = topicAt(workbook.sheets[on]!, key)?.id;
      return typeof id === 'string' && places.get(id) ? id : key;
    },
    placeOf(name) {
      if (!isTopicKey(name)) return places.get(name) ?? null;
      const sheet = workbook.sheets[sheetIndex];
      return sheet && topicAt(sheet, name) ? { sheetIndex, key: name } : null;
    },
  };
}

function isSound(id: string): boolean {
  return id.trim() !== '' && id.length <= MOST_LETTERS && !UNSOUND.test(id) && !isTopicKey(id);
}
