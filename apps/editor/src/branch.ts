import { findAgain, isWithin, layoutAt, type Moment, ownerOf, partOf, relationshipsOf, type Sheet, topicAt } from '@mindmap/core';

/**
 * Which topic stays in the center after something changed, when only one branch is shown. `root` is its key
 * before. The result is 'r', which means the whole map, if the branch is gone or if the change was out of sight.
 */
export function rootAfter(before: Moment, after: Moment, root: string): string {
  if (root === 'r' || showsAnotherSheet(before, after)) return 'r';
  const [old, sheet] = [sheetOf(before), sheetOf(after)];
  const next = findAgain(old, sheet, root) ?? 'r';
  // Edits share every part they do not touch.
  const isUnseen = old.rootTopic !== sheet.rootTopic && next === root && topicAt(old, root) === topicAt(sheet, next);
  if (isUnseen) return 'r';
  const { selection } = after;
  const isElsewhere = selection.length > 0 && !selection.some(key => isInBranch(sheet, key, next));
  return isElsewhere ? 'r' : next;
}

/** The same when the whole map came from somewhere else. That is never a reason to show more than before. */
export function rootAfterArrival(before: Moment, after: Moment, root: string): string {
  const [old, sheet] = [sheetOf(before), sheetOf(after)];
  return root === 'r' || isOther(before, after) ? 'r' : (findAgain(old, sheet, root) ?? 'r');
}

/** Whether another sheet is shown, wherever in the row it is now. */
export function isOther(before: Moment, after: Moment): boolean {
  const { id } = sheetOf(before);
  return id !== sheetOf(after).id || (id === undefined && before.sheetIndex !== after.sheetIndex);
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
