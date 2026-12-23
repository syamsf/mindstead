import type { Workbook } from '../xmind/types.ts';
import type { Edit } from './topics.ts';

/** The document together with what is being looked at. */
export interface Moment {
  workbook: Workbook;
  sheetIndex: number;
  /** Keys of the selected topics, see topic/path.ts. */
  selection: string[];
}

/** Old workbooks cost little to keep, because edits share everything they do not change. */
export interface History {
  steps: { before: Moment; after: Moment }[];
  /** How many of the steps are in effect. The rest can be redone. */
  done: number;
  present: Moment;
}

export function startHistory(workbook: Workbook): History {
  return { steps: [], done: 0, present: { workbook, sheetIndex: 0, selection: [] } };
}

/** Makes `after` the present, as a step that can be undone. Steps undone earlier are forgotten. */
export function record(history: History, after: Moment): History {
  const steps = [...history.steps.slice(0, history.done), { before: history.present, after }];
  return { steps, done: steps.length, present: after };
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
