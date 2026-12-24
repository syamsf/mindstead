import { strFromU8, strToU8 } from 'fflate';
import { expect, test } from 'vitest';
import type { Sheet, Topic, Workbook } from '../src/index.ts';
import { deleteTopics } from '../src/edit/arrange.ts';
import { resourcesUsed, withoutUnused } from '../src/xmind/resources.ts';
import { deepFreeze } from './helpers.ts';

const manifestOf = (workbook: Workbook) => Object.keys(JSON.parse(strFromU8(workbook.entries['manifest.json']!))['file-entries']);
const image = (name: string) => ({ image: { src: `xap:resources/${name}` } });
const topic = (title: string, more: Partial<Topic> = {}, ...attached: Topic[]): Topic => ({ title, ...more, children: { attached } });

function workbook(sheets: Topic[], ...names: string[]): Workbook {
  const files = Object.fromEntries(names.map((name, i) => [`resources/${name}`, new Uint8Array([i])]));
  const listed = Object.fromEntries(['content.json', ...Object.keys(files)].map(name => [name, {}]));
  return deepFreeze({
    sheets: sheets.map(rootTopic => ({ rootTopic })),
    entries: { ...files, 'manifest.json': strToU8(JSON.stringify({ 'file-entries': listed })), 'other.bin': new Uint8Array(1) },
  });
}
const withSheet = (before: Workbook, index: number, sheet: Sheet): Workbook => ({ ...before, sheets: before.sheets.with(index, sheet) });
const filesIn = (map: Workbook) => Object.keys(map.entries).filter(name => name.startsWith('resources/'));

test('finds files in every part of a topic and beneath it', () => {
  const root = topic('root', { notes: { realHTML: { content: '<img src="xap:resources/n.png"><p>xap:resources/m.png</p>' } } }, topic('a', image('a b.png')));
  root.children!.summary = [topic('s', { href: 'xap:resources/s.pdf' })];
  expect(resourcesUsed(root)).toEqual(new Set(['resources/n.png', 'resources/m.png', 'resources/a b.png', 'resources/s.pdf']));
  expect(resourcesUsed(root)).toBe(resourcesUsed(root)); // remembered
});

test('a file goes with the last topic that uses it', () => {
  const before = workbook([topic('root', {}, topic('a', image('x.png')), topic('b', image('x.png')), topic('c', image('y.png')))], 'x.png', 'y.png', 'unused.png');
  const one = withSheet(before, 0, deleteTopics(before.sheets[0]!, ['r.0'])!.sheet);
  expect(withoutUnused(one, before)).toBe(one);
  const none = withoutUnused(withSheet(one, 0, deleteTopics(one.sheets[0]!, ['r.0'])!.sheet), one);
  expect(filesIn(none)).toEqual(['resources/y.png', 'resources/unused.png']); // what no topic ever used is not ours to drop
  expect(manifestOf(none)).toEqual(['content.json', 'resources/y.png', 'resources/unused.png']);
  expect(none.entries).toHaveProperty(['other.bin']);
});

test('a file stays while another sheet, a note, a style or an encoded address has it', () => {
  const gone = (before: Workbook) => filesIn(withoutUnused(withSheet(before, 0, { ...before.sheets[0]!, rootTopic: { title: 'root' } }), before));
  const holder = topic('root', image('x y.png'));
  expect(gone(workbook([holder], 'x y.png'))).toEqual([]);
  expect(gone(workbook([holder, topic('other', image('x y.png'))], 'x y.png'))).toEqual(['resources/x y.png']);
  expect(gone(workbook([holder, topic('other', { notes: { realHTML: { content: '<img src="xap:resources/x%20y.png">' } } })], 'x y.png'))).toEqual(['resources/x y.png']);
  const themed = workbook([holder], 'x y.png');
  const sheets = [{ ...themed.sheets[0]!, theme: { map: { properties: { 'background-image': 'resources/x y.png' } } } }];
  expect(gone({ ...themed, sheets })).toEqual(['resources/x y.png']);
});

test('a deleted sheet takes its files along', () => {
  const before = workbook([topic('one', image('x.png')), topic('two', image('y.png'))], 'x.png', 'y.png');
  expect(filesIn(withoutUnused({ ...before, sheets: before.sheets.slice(0, 1) }, before))).toEqual(['resources/x.png']);
});

test('edits that touch no file cost nothing', () => {
  const before = workbook([topic('root', image('x.png'), topic('a'))], 'x.png');
  const after = withSheet(before, 0, deleteTopics(before.sheets[0]!, ['r.0'])!.sheet);
  expect(withoutUnused(after, before)).toBe(after);
});
