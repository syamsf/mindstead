import { isWithin, keyOfId, layoutAt, type Moment, ownerOf, partOf, relationshipsOf, type Sheet, topicAt } from '@mindmap/core';

/**
 * Which topic stays in the center after something changed, when only one branch is shown. `root` is its key
 * before. The result is 'r', which means the whole map, if the branch is gone or if the change was out of sight.
 */
export function rootAfter(before: Moment, after: Moment, root: string): string {
  if (root === 'r' || showsAnotherSheet(before, after)) return 'r';
  const [old, sheet] = [sheetOf(before), sheetOf(after)];
  const next = findAgain(old, sheet, root);
  // Edits share every part they do not touch.
  const isUnseen = old.rootTopic !== sheet.rootTopic && next === root && topicAt(old, root) === topicAt(sheet, next);
  if (isUnseen) return 'r';
  const { selection } = after;
  const isElsewhere = selection.length > 0 && !selection.some(key => isInBranch(sheet, key, next));
  return isElsewhere ? 'r' : next;
}

/** Whether a topic, or something around topics, is part of the branch at `root`. */
export function isInBranch(sheet: Sheet, key: string, root: string): boolean {
  if (root === 'r') return true;
  const part = partOf(key);
  if (part?.kind !== 'relationship') return isWithin(ownerOf(key), root);
  const relationship = relationshipsOf(sheet).find(({ index }) => index === part.index);
  return [relationship?.from, relationship?.to].every(end => end != null && isWithin(ownerOf(end), root));
}

/** Undo can change which sheet is shown, and moving a sheet changes only its position. */
export function showsAnotherSheet(before: Moment, after: Moment): boolean {
  const [a, b] = [sheetOf(before), sheetOf(after)];
  return a !== b && (a.id !== b.id || before.sheetIndex !== after.sheetIndex);
}

/** Whether everything in view was placed in another way. The topic in the center had the key `from`. */
export function isLaidOutAnew(before: Moment, after: Moment, from: string, to: string): boolean {
  const [a, b] = [sheetOf(before), sheetOf(after)];
  return a !== b && layoutAt(a, from)?.name !== layoutAt(b, to)?.name;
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
