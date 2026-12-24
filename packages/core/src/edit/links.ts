import { linkTo, type Place } from '../topic/links.ts';
import { listOf, parentKey, replaceTopic, topicAt } from '../topic/path.ts';
import type { Sheet, Workbook } from '../xmind/types.ts';
import { changeTopics } from './content.ts';
import { newId } from './id.ts';
import { unfold, type Edit } from './topics.ts';

/** Also takes the place of an attached file, or removes it. */
export function setLink(sheet: Sheet, keys: string[], href: string | null): Edit | null {
  return changeTopics(sheet, keys, topic => {
    if (href !== null) return topic.href === href ? topic : { ...topic, href };
    if (!('href' in topic)) return topic;
    const { href: _, ...rest } = topic;
    return rest;
  });
}

/** Links to another topic, which can be on another sheet. It gets an id if it has none. */
export function linkToTopic(workbook: Workbook, sheetIndex: number, keys: string[], to: Place): Workbook | null {
  const target = workbook.sheets[to.sheetIndex] && topicAt(workbook.sheets[to.sheetIndex]!, to.key);
  if (!target) return null;
  let { sheets } = workbook;
  const id = target.id ?? newId();
  if (target.id === undefined) {
    sheets = sheets.with(to.sheetIndex, replaceTopic(sheets[to.sheetIndex]!, to.key, topic => ({ ...topic, id })));
  }
  const linked = sheets[sheetIndex] && setLink(sheets[sheetIndex], keys, linkTo(id));
  return linked ? { ...workbook, sheets: sheets.with(sheetIndex, linked.sheet) } : null;
}

/** Expands everything above a topic, so that it can be seen. Null if it can be already. */
export function unfoldTo(sheet: Sheet, key: string): Edit | null {
  let next = sheet;
  for (let at = key, above = parentKey(at); above !== null; at = above, above = parentKey(at)) {
    if (listOf(at) !== 'callout' && topicAt(next, above)?.branch === 'folded') next = replaceTopic(next, above, unfold);
  }
  return next === sheet ? null : { sheet: next, selection: [key] };
}
