import { expect, test } from 'vitest';
import type { Sheet } from '../src/index.ts';
import type { Moment } from '../src/edit/history.ts';
import { addSheet, deleteSheet, duplicateSheet, moveSheet, renameSheet } from '../src/edit/sheets.ts';
import { topicAt } from '../src/topic/path.ts';
import { deepFreeze } from './helpers.ts';

const sheet = (title: string, more: Partial<Sheet> = {}): Sheet => ({ id: `id-${title}`, title, rootTopic: { id: `root-${title}`, title }, ...more });
const moment = (sheetIndex: number, ...sheets: Sheet[]): Moment => deepFreeze({ workbook: { sheets, entries: {} }, sheetIndex, selection: ['r'] });
const titles = (m: Moment | null) => m!.workbook.sheets.map(s => s.title);
const shown = (m: Moment | null) => m!.workbook.sheets[m!.sheetIndex]!.title;

test('adds a sheet that looks like the current one', () => {
  const theme = { map: { properties: { 'svg:fill': '#123456' } } };
  const style = { properties: { 'svg:fill': '#ffffff' } };
  const next = addSheet(moment(0, sheet('Sheet 1', { theme, style }), sheet('Sheet 3')))!;
  expect(titles(next)).toEqual(['Sheet 1', 'Sheet 2', 'Sheet 3']);
  expect(shown(next)).toBe('Sheet 2');
  expect(next.selection).toEqual([]);
  const added = next.workbook.sheets[1]!;
  expect(added).toEqual({
    id: expect.any(String),
    class: 'sheet',
    title: 'Sheet 2',
    rootTopic: { id: expect.any(String), class: 'topic', title: 'Central topic', structureClass: 'org.xmind.ui.map.clockwise' },
    theme,
    style,
  });
  expect(addSheet(moment(0, sheet('x')))!.workbook.sheets[1]).not.toHaveProperty('theme');
});

test('duplicates a sheet with new ids', () => {
  const original = sheet('Plan', {
    rootTopic: { id: 'r', children: { attached: [{ id: 'a' }] } },
    relationships: [{ id: 'x', end1Id: 'r', end2Id: 'a' }],
  });
  const next = duplicateSheet(moment(1, sheet('0'), original, sheet('2')), 1)!;
  expect(titles(next)).toEqual(['0', 'Plan', 'Plan copy', '2']);
  expect(shown(next)).toBe('Plan copy');
  const copy = next.workbook.sheets[2]!;
  expect([copy.id, copy.rootTopic.id]).not.toContain('r');
  expect(copy.id).not.toBe(original.id);
  expect((copy.relationships as { end2Id: string }[])[0]!.end2Id).toBe(topicAt(copy, 'r.0')!.id);
  expect(duplicateSheet(moment(0, { rootTopic: {} }), 0)!.workbook.sheets[1]!.title).toBe('Sheet 1 copy');
});

test('deletes any sheet but the last', () => {
  const three = (current: number) => moment(current, sheet('a'), sheet('b'), sheet('c'));
  expect(shown(deleteSheet(three(1), 1))).toBe('c');
  expect(shown(deleteSheet(three(2), 2))).toBe('b');
  expect(shown(deleteSheet(three(2), 0))).toBe('c');
  expect(shown(deleteSheet(three(0), 2))).toBe('a');
  expect(deleteSheet(moment(0, sheet('a')), 0)).toBeNull();
  expect(deleteSheet(three(0), 7)).toBeNull();
});

test('renames a sheet', () => {
  const m = moment(0, sheet('a'), sheet('b'));
  expect(titles(renameSheet(m, 1, '  New  '))).toEqual(['a', 'New']);
  expect(renameSheet(m, 1, '   ')).toBeNull();
  expect(renameSheet(m, 1, 'b')).toBeNull();
  expect(renameSheet(m, 5, 'x')).toBeNull();
});

test('moves a sheet, and keeps showing the same one', () => {
  const m = moment(1, sheet('a'), sheet('b'), sheet('c'));
  const cases: [number, number, string[]][] = [
    [0, 2, ['b', 'c', 'a']],
    [2, 0, ['c', 'a', 'b']],
    [1, 2, ['a', 'c', 'b']],
  ];
  for (const [from, to, expected] of cases) {
    const next = moveSheet(m, from, to);
    expect(titles(next)).toEqual(expected);
    expect(shown(next)).toBe('b');
    expect(next!.selection).toEqual(['r']);
  }
  for (const [from, to] of [[0, 0], [0, 3], [-1, 1]] as const) expect(moveSheet(m, from, to)).toBeNull();
});
