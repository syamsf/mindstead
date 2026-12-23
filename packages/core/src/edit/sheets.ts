import type { Sheet } from '../xmind/types.ts';
import { withNewIds } from './clip.ts';
import type { Moment } from './history.ts';
import { newId } from './id.ts';

/* Each function returns the next moment, or null when nothing would change. */

/** The name to show for a sheet, which files may leave out. */
export function sheetTitle(sheet: Sheet, index: number): string {
  return (typeof sheet.title === 'string' && sheet.title) || `Sheet ${index + 1}`;
}

export function addSheet(moment: Moment): Moment {
  const { sheets } = moment.workbook;
  const { theme, style } = sheets[moment.sheetIndex]!;
  const taken = new Set(sheets.map(sheetTitle));
  let number = 1;
  while (taken.has(`Sheet ${number}`)) number++;
  const sheet: Sheet = {
    id: newId(),
    class: 'sheet',
    title: `Sheet ${number}`,
    rootTopic: { id: newId(), class: 'topic', title: 'Central topic', structureClass: 'org.xmind.ui.map.clockwise' },
    ...(theme && { theme }),
    ...(style && { style }),
  };
  return insertAt(moment, moment.sheetIndex + 1, sheet);
}

export function duplicateSheet(moment: Moment, index: number): Moment | null {
  const sheet = moment.workbook.sheets[index];
  if (!sheet) return null;
  return insertAt(moment, index + 1, { ...withNewIds(sheet), title: `${sheetTitle(sheet, index)} copy` });
}

export function renameSheet(moment: Moment, index: number, title: string): Moment | null {
  const sheet = moment.workbook.sheets[index];
  const name = title.trim();
  if (!sheet || name === '' || name === sheet.title) return null;
  return withSheets(moment, moment.workbook.sheets.with(index, { ...sheet, title: name }));
}

/** `to` is the sheet's position after the move. */
export function moveSheet(moment: Moment, from: number, to: number): Moment | null {
  const { sheets } = moment.workbook;
  const sheet = sheets[from];
  if (!sheet || !sheets[to] || from === to) return null;
  const shown = sheets[moment.sheetIndex]!;
  const moved = sheets.toSpliced(from, 1).toSpliced(to, 0, sheet);
  return { ...withSheets(moment, moved), sheetIndex: moved.indexOf(shown) };
}

/** Shows the next sheet, or else the previous one, if the one being looked at is deleted. */
export function deleteSheet(moment: Moment, index: number): Moment | null {
  const { sheets } = moment.workbook;
  if (!sheets[index] || sheets.length === 1) return null;
  const left = withSheets(moment, sheets.toSpliced(index, 1));
  if (index < moment.sheetIndex) return { ...left, sheetIndex: moment.sheetIndex - 1 };
  if (index > moment.sheetIndex) return left;
  return { ...left, sheetIndex: Math.min(index, sheets.length - 2), selection: [] };
}

function insertAt(moment: Moment, index: number, sheet: Sheet): Moment {
  return { ...withSheets(moment, moment.workbook.sheets.toSpliced(index, 0, sheet)), sheetIndex: index, selection: [] };
}

function withSheets(moment: Moment, sheets: Sheet[]): Moment {
  return { ...moment, workbook: { ...moment.workbook, sheets } };
}
