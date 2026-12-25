import { canMove, indexIn, parentKey, rawChildren, topicAt } from '../topic/path.ts';
import { isObject } from '../xmind/guards.ts';
import type { Sheet } from '../xmind/types.ts';
import { moveTopics } from './arrange.ts';
import type { Edit } from './topics.ts';

/** Moves a topic beneath the one before it, as the last one there. Null if it is the first. */
export function moveIn(sheet: Sheet, key: string): Edit | null {
  const above = parentKey(key);
  if (above === null || !canMove(key)) return null;
  const siblings = rawChildren(topicAt(sheet, above) ?? {});
  const before = siblings.slice(0, indexIn(key)).findLastIndex(isObject);
  if (before === -1) return null;
  const target = `${above}.${before}`;
  return moveTopics(sheet, [key], { parent: target, index: rawChildren(topicAt(sheet, target)!).length, joins: 'previous' });
}

/** Moves a topic right after the one it is beneath. Null if that would lead out of the branch at `root`, or if nothing can be there. */
export function moveOut(sheet: Sheet, key: string, root = 'r'): Edit | null {
  const above = parentKey(key);
  const target = above === null || above === root || !canMove(above) ? null : parentKey(above);
  if (above === null || target === null) return null;
  return moveTopics(sheet, [key], { parent: target, index: indexIn(above) + 1, joins: 'previous' });
}
