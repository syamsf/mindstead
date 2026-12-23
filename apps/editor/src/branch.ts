import { isWithin, keyOfId, topicAt, type Moment, type Sheet } from '@mindmap/core';

/**
 * Which topic stays in the center after something changed, when only one branch is shown. `root` is its key
 * before. The result is 'r', which means the whole map, if the branch is gone or if the change was elsewhere.
 */
export function rootAfter(before: Moment, after: Moment, root: string): string {
  if (root === 'r' || showsAnotherSheet(before, after)) return 'r';
  const next = findAgain(sheetOf(before), sheetOf(after), root);
  const { selection } = after;
  const isElsewhere = selection.length > 0 && !selection.some(key => isWithin(key, next));
  return isElsewhere ? 'r' : next;
}

/** Undo can change which sheet is shown, and moving a sheet changes only its position. */
export function showsAnotherSheet(before: Moment, after: Moment): boolean {
  const [a, b] = [sheetOf(before), sheetOf(after)];
  return a !== b && (a.id !== b.id || before.sheetIndex !== after.sheetIndex);
}

const sheetOf = ({ workbook, sheetIndex }: Moment) => workbook.sheets[sheetIndex]!;

/** The new key of the topic that had this one. Without an id, it counts as the one in the same place. */
function findAgain(before: Sheet, after: Sheet, key: string): string {
  if (before === after) return key;
  const id = topicAt(before, key)?.id;
  const inPlace = topicAt(after, key);
  if (id === undefined || inPlace?.id === id) return inPlace ? key : 'r';
  return keyOfId(after, id) ?? 'r';
}
