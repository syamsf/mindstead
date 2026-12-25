import { findAgain } from '../topic/groups.ts';
import type { Workbook } from '../xmind/types.ts';
import type { Edit } from './topics.ts';

/** The document together with what is being looked at. */
export interface Moment {
  workbook: Workbook;
  sheetIndex: number;
  /** Keys of the selected topics, see topic/path.ts. */
  selection: string[];
}

interface Step {
  before: Moment;
  after: Moment;
  /** Steps in a row with the same mark become one, such as the colors passed while dragging through a color picker. */
  merge?: string;
}

/** Old workbooks cost little to keep, because edits share everything they do not change. */
export interface History {
  steps: Step[];
  /** How many of the steps are in effect. The rest can be redone. */
  done: number;
  present: Moment;
}

export function startHistory(workbook: Workbook): History {
  return { steps: [], done: 0, present: { workbook, sheetIndex: 0, selection: [] } };
}

/**
 * Makes `after` the present, as a step that can be undone. Steps undone earlier are forgotten.
 * If the last step has the same `merge` mark, this one takes it over.
 */
export function record(history: History, after: Moment, merge?: string): History {
  const last = history.steps.at(-1);
  const isJoining = merge !== undefined && history.done === history.steps.length && last?.merge === merge;
  const kept = history.steps.slice(0, isJoining ? -1 : history.done);
  const step: Step = { before: isJoining ? last!.before : history.present, after, ...(merge !== undefined && { merge }) };
  return { steps: [...kept, step], done: kept.length + 1, present: after };
}

/**
 * Another version of the whole map, which came from somewhere else, as a step that can be undone. The same sheet
 * stays in view and the same topics stay selected, as far as they still exist.
 */
export function arrive(history: History, workbook: Workbook): History {
  const { workbook: old, sheetIndex, selection } = history.present;
  const { sheets } = workbook;
  const before = old.sheets[sheetIndex]!;
  const isSame = (index: number) => sheets[index] !== undefined && sheets[index].id === before.id;
  const index = isSame(sheetIndex) ? sheetIndex : before.id === undefined ? -1 : sheets.findIndex((_, i) => isSame(i));
  if (index === -1) return record(history, { workbook, sheetIndex: 0, selection: [] });
  const kept = selection.flatMap(key => findAgain(before, sheets[index]!, key) ?? []);
  return record(history, { workbook, sheetIndex: index, selection: kept });
}

/** Changes only what is being looked at, which undo does not cover. */
export function look(history: History, view: { sheetIndex?: number; selection?: string[] }): History {
  const { present } = history;
  const sheetIndex = view.sheetIndex ?? present.sheetIndex;
  const selection = view.selection ?? (sheetIndex === present.sheetIndex ? present.selection : []);
  return { ...history, present: { ...present, sheetIndex, selection } };
}

export function undo(history: History): History {
  const step = history.steps[history.done - 1];
  return step ? { ...history, done: history.done - 1, present: step.before } : history;
}

export function redo(history: History): History {
  const step = history.steps[history.done];
  return step ? { ...history, done: history.done + 1, present: step.after } : history;
}

/** The moment after an edit to the sheet being looked at. */
export function withEdit(moment: Moment, edit: Edit): Moment {
  const sheets = moment.workbook.sheets.with(moment.sheetIndex, edit.sheet);
  return { ...moment, workbook: { ...moment.workbook, sheets }, selection: edit.selection };
}
