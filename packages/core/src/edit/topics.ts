import { listTopics } from '../topic/links.ts';
import { canMove, indexIn, isWithin, parentKey, rawChildren, replaceTopic, topicAt } from '../topic/path.ts';
import { attached, titleOf } from '../topic/tree.ts';
import { unified } from '../text/runs.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { newId } from './id.ts';
import { rearrange, rightNumberAfterInsert, rightNumberOf } from './ranges.ts';

/** The result of an edit, with the keys of the topics to select afterwards. */
export interface Edit {
  sheet: Sheet;
  selection: string[];
}

/*
 * Edits never change the sheet they are given: they return a new one that shares every
 * untouched part. They return null when nothing would change, so undo gets no empty steps.
 */

export function setTitle(sheet: Sheet, key: string, title: string): Edit | null {
  const topic = topicAt(sheet, key);
  // Text fields know only one kind of line break.
  if (!topic || unified(titleOf(topic)) === unified(title)) return null;
  const change = ({ titleUnedited, ...rest }: Topic): Topic => ({
    ...rest,
    title,
    ...('attributedTitle' in rest && { attributedTitle: [{ text: title }] }),
    ...(titleUnedited !== undefined && titleUnedited !== true && { titleUnedited }),
  });
  return { sheet: replaceTopic(sheet, key, change), selection: [key] };
}

export function addChild(sheet: Sheet, key: string): Edit | null {
  const parent = topicAt(sheet, key);
  if (!parent) return null;
  return insertTopics(sheet, key, rawChildren(parent).length, [newTopic(nextTitle(parent, key))], 'previous');
}

export function addSibling(sheet: Sheet, key: string, where: 'before' | 'after'): Edit | null {
  const above = parentKey(key);
  if (above === null) return addChild(sheet, key);
  const parent = topicAt(sheet, above);
  if (!parent || !topicAt(sheet, key) || !canMove(key)) return null;
  const index = indexIn(key) + (where === 'after' ? 1 : 0);
  return insertTopics(sheet, above, index, [newTopic(nextTitle(parent, above))], where === 'after' ? 'previous' : 'next');
}

/** Puts a new topic in this one's place, with this one beneath it. */
export function addParent(sheet: Sheet, key: string): Edit | null {
  const above = parentKey(key);
  if (!canMove(key) || !topicAt(sheet, key)) return null;
  function wrap(topic: Topic): Topic {
    if (above !== null) return { ...newTopic(nextTitle(topicAt(sheet, above)!, above)), children: { attached: [topic] } };
    const { position, ...rest } = topic;
    return { ...newTopic('Floating topic'), ...(position && { position }), children: { attached: [rest] } };
  }
  return { sheet: replaceTopic(sheet, key, wrap), selection: [key] };
}

export function addFloating(sheet: Sheet, position: { x: number; y: number }): Edit {
  return insertFloating(sheet, [{ ...newTopic('Floating topic'), position }]);
}

export function setFolded(sheet: Sheet, keys: string[], folded: boolean): Edit | null {
  let next = sheet;
  for (const key of keys) {
    const topic = topicAt(next, key);
    if (!topic || attached(topic).length === 0 || (topic.branch === 'folded') === folded) continue;
    if (folded && key === 'r') continue;
    next = replaceTopic(next, key, t => (folded ? { ...t, branch: 'folded' } : unfold(t)));
  }
  if (next === sheet) return null;
  const isHidden = (key: string) => keys.some(other => other !== key && other !== 'r' && isWithin(key, other));
  return { sheet: next, selection: folded ? keys.filter(key => !isHidden(key)) : keys };
}

/** The sheet with everything at and beneath `key` expanded. */
export function unfoldAll(sheet: Sheet, key: string): Sheet {
  const folded = listTopics({ sheets: [sheet], entries: {} }).filter(each => isWithin(each.key, key) && each.topic.branch === 'folded');
  return setFolded(sheet, folded.map(each => each.key), false)?.sheet ?? sheet;
}

/** Puts `topics` under `key` at `index`, expanding it, and selects them. */
export function insertTopics(sheet: Sheet, key: string, index: number, topics: Topic[], joins: 'previous' | 'next'): Edit {
  const right = key === 'r' ? rightNumberOf(sheet) : null;
  const rightAfter = right === null ? undefined : topics.reduce((n, _, i) => rightNumberAfterInsert(n, index + i, joins), right);
  const next = replaceTopic(sheet, key, parent =>
    rearrange(unfold(parent), rawChildren(parent).toSpliced(index, 0, ...topics), new Set(), rightAfter),
  );
  return { sheet: next, selection: topics.map((_, i) => `${key}.${index + i}`) };
}

export function insertFloating(sheet: Sheet, topics: Topic[]): Edit {
  const { rootTopic } = sheet;
  const before = rawChildren(rootTopic, 'detached') as Topic[];
  const children = { ...rootTopic.children, detached: [...before, ...topics] };
  return {
    sheet: { ...sheet, rootTopic: { ...rootTopic, children } },
    selection: topics.map((_, i) => `f${before.length + i}`),
  };
}

export function unfold(topic: Topic): Topic {
  if (topic.branch !== 'folded') return topic;
  const { branch: _, ...rest } = topic;
  return rest;
}

function newTopic(title: string): Topic {
  return { id: newId(), title }; // XMind allows `class: 'topic'` on the central topic only
}

function nextTitle(parent: Topic, key: string): string {
  return `${key === 'r' ? 'Main topic' : 'Subtopic'} ${attached(parent).length + 1}`;
}
