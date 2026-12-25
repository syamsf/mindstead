import { labelsOf, plainNote } from '../topic/content.ts';
import { listTopics } from '../topic/links.ts';
import { parentKey, topicAt } from '../topic/path.ts';
import { titleOf } from '../topic/tree.ts';
import type { Workbook } from '../xmind/types.ts';
import { namesIn } from './names.ts';

export interface Found {
  sheetIndex: number;
  /** What to call the topic, see `Names`. */
  name: string;
  title: string;
  /** The titles of the topics above it, the outermost first. */
  above: string[];
  where: 'title' | 'note' | 'label';
}

/** The same for capitals and small letters, and however accents are written. */
export const comparable = (text: string) => text.normalize().toLowerCase();

/** Every topic with this text, once each. */
export function findText(workbook: Workbook, text: string): Found[] {
  const wanted = comparable(text.trim());
  if (wanted === '') return [];
  const has = (part: string) => comparable(part).includes(wanted);
  const names = namesIn(workbook, 0);
  return listTopics(workbook).flatMap(({ sheetIndex, key, title }): Found[] => {
    const sheet = workbook.sheets[sheetIndex]!;
    const topic = topicAt(sheet, key)!;
    const where = has(title) ? 'title' : has(plainNote(topic)) ? 'note' : labelsOf(topic).some(has) ? 'label' : null;
    if (where === null) return [];
    const above: string[] = [];
    for (let at = parentKey(key); at !== null; at = parentKey(at)) above.unshift(titleOf(topicAt(sheet, at)));
    return [{ sheetIndex, name: names.nameOf(key, sheetIndex), title, above, where }];
  });
}
