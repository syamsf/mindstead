import { expect, test } from 'vitest';
import { compareWorkbooks, deleteTopics, moveTopics, openXmind, saveXmind, setFolded, type Comparison, type Sheet, type Topic, type Workbook } from '../src/index.ts';
import { deepFreeze, fixture } from './helpers.ts';

const t = (title: string, ...attached: Topic[]): Topic => ({ id: `id ${title}`, title, ...(attached.length > 0 && { children: { attached } }) });
const book = (...sheets: Sheet[]): Workbook => deepFreeze({ sheets, entries: {} });
const sheet = (rootTopic: Topic, more: Partial<Sheet> = {}): Sheet => ({ id: 'sheet', title: 'One', rootTopic, ...more });
const NOTHING: Comparison = { changes: [], isOtherwiseDifferent: false };
/** Compares a map with one topic, before and after. */
const own = (before: object, after: object, files: [Workbook['entries'], Workbook['entries']] = [{}, {}]) => {
  const of = (more: object, entries: Workbook['entries']): Workbook => ({ ...book(sheet(t('root', { ...t('a'), ...more }))), entries });
  return compareWorkbooks(of(before, files[0]), of(after, files[1]));
};
const aspects = (comparison: Comparison) => comparison.changes.flatMap(change => (change.kind === 'changed' ? change.aspects : [change.kind]));
const task = (content: object) => ({ extensions: [{ provider: 'org.xmind.ui.task', content }] });
const equation = (content: string) => ({ extensions: [{ provider: 'org.xmind.ui.mathJax', content: { content } }] });
const picture = (src: string, width = 10) => ({ image: { src: `xap:resources/${src}`, width } });
const note = (content: string) => ({ notes: { plain: { content } } });

test.each<[string, object, object]>([
  ['title', { title: 'a' }, { title: 'b' }],
  ['title', { attributedTitle: [{ text: 'a', 'fo:font-weight': 'bold' }] }, { title: 'b', attributedTitle: [{ text: 'b' }] }],
  ['note', note('x'), note('y')],
  ['note', {}, note('y')],
  ['note', { notes: { plain: { content: 'x' }, realHTML: { content: '<b>x</b>' } } }, { notes: { plain: { content: 'x' }, realHTML: { content: 'x' } } }],
  ['labels', { labels: ['x'] }, { labels: ['x', 'y'] }],
  ['markers', { markers: [{ markerId: 'flag-red' }] }, {}],
  ['task', task({ status: 'todo' }), task({ status: 'done' })],
  ['task', {}, task({ progress: 1 })],
  ['link', { href: 'https://a.example' }, { href: 'https://b.example' }],
  ['picture', picture('a.png'), picture('b.png')],
  ['picture', picture('a.png', 10), picture('a.png', 20)],
  ['picture', {}, equation('x^2')],
  ['look', {}, { style: { id: 's', properties: { 'svg:fill': '#ff0000' } } }],
  ['look', {}, { structureClass: 'org.xmind.ui.tree.right' }],
  ['look', { attributedTitle: [{ text: 'a' }] }, { attributedTitle: [{ text: 'a', 'fo:font-weight': 'bold' }] }],
  ['look', note('x'), { ...note('x'), notesDisplay: 'block' }],
])('names what changed: %s', (aspect, before, after) => {
  const comparison = own(before, after);
  expect(aspects(comparison)).toEqual([aspect]);
  expect(comparison.isOtherwiseDifferent).toBe(false);
});

test('says where, and what the title was', () => {
  const before = book(sheet(t('root', t('a', t('b', { ...t('c'), title: 'old' })))));
  const after = book(sheet(t('root', t('new'), t('a', t('b', { ...t('c'), title: 'now', labels: ['x'] })))));
  expect(compareWorkbooks(before, after).changes).toEqual([
    { kind: 'added', place: { sheetIndex: 0, key: 'r.0' }, title: 'new', above: ['root'], count: 0 },
    { kind: 'changed', before: { sheetIndex: 0, key: 'r.0.0.0' }, after: { sheetIndex: 0, key: 'r.1.0.0' }, title: 'now', oldTitle: 'old', above: ['root', 'a', 'b'], aspects: ['title', 'labels'] },
  ]);
});

test('a file that holds something else now is a change', () => {
  const [one, two] = [new Uint8Array([1, 2]), new Uint8Array([1, 3])];
  const files = (bytes: Uint8Array) => ({ 'resources/a.png': bytes });
  expect(aspects(own(picture('a.png'), picture('a.png'), [files(one), files(two)]))).toEqual(['picture']);
  expect(aspects(own({ href: 'xap:resources/a.png' }, { href: 'xap:resources/a.png' }, [files(one), files(two)]))).toEqual(['link']);
  expect(own(picture('a.png'), picture('a.png'), [files(one), files(new Uint8Array([1, 2]))])).toEqual(NOTHING);
});

test('collapsing is no change', () => {
  const before = sheet(t('root', t('a', t('b'))));
  expect(compareWorkbooks(book(before), book(setFolded(before, ['r.0'], true)!.sheet))).toEqual(NOTHING);
});

test('a branch is one change', () => {
  const [small, large] = [sheet(t('root', t('a'))), sheet(t('root', t('a', t('b', t('c'), t('d', t('e'), t('f'))))))];
  expect(compareWorkbooks(book(small), book(large)).changes).toEqual([{ kind: 'added', place: { sheetIndex: 0, key: 'r.0.0' }, title: 'b', above: ['root', 'a'], count: 4 }]);
  expect(compareWorkbooks(book(large), book(small)).changes).toEqual([{ kind: 'deleted', place: { sheetIndex: 0, key: 'r.0.0' }, title: 'b', above: ['root', 'a'], count: 4 }]);
});

test('another parent is another place, but another index is only another order', () => {
  const before = sheet(t('root', t('a', t('a1')), t('b'), t('c')));
  const under = (keys: string[], parent: string, index: number) => book(moveTopics(before, keys, { parent, index, joins: 'previous' })!.sheet);
  expect(compareWorkbooks(book(before), under(['r.0.0'], 'r.1', 0))).toMatchObject({ changes: [{ title: 'a1', above: ['root', 'b'], oldTitle: null, aspects: ['place'] }], isOtherwiseDifferent: false });
  expect(compareWorkbooks(book(before), under(['r.2'], 'r', 0))).toEqual({ changes: [], isOtherwiseDifferent: true });
  // What only made room for another one has not moved.
  expect(compareWorkbooks(book(before), book(sheet(t('root', t('new'), t('a', t('a1')), t('b'), t('c'))))).isOtherwiseDifferent).toBe(false);
  const floating = book(moveTopics(before, ['r.2'], { floating: { 'r.2': { x: 1, y: 2 } } })!.sheet);
  expect(aspects(compareWorkbooks(book(before), floating))).toEqual(['place']);
});

test('something moved out of a deleted branch is still there', () => {
  const before = book(sheet(t('root', t('a', t('b'), t('c', t('d'), t('e'))), t('x'))));
  const after = book(sheet(t('root', t('x', t('c', t('d'))))));
  expect(compareWorkbooks(before, after).changes).toMatchObject([
    { kind: 'changed', title: 'c', aspects: ['place'] },
    { kind: 'deleted', title: 'a', count: 1 },
    { kind: 'deleted', title: 'e', above: ['root', 'a', 'c'], count: 0 },
  ]);
});

test('sheets that are new, gone, moved or only look different', () => {
  const [one, two] = [sheet(t('root')), { id: 'second', title: 'Two', rootTopic: t('center', t('a')) }];
  expect(compareWorkbooks(book(one, two), book(two, one))).toEqual({ changes: [], isOtherwiseDifferent: true });
  expect(compareWorkbooks(book(one), book(two, one))).toEqual({ changes: [{ kind: 'sheet-added', sheetIndex: 0, title: 'Two', count: 2 }], isOtherwiseDifferent: false });
  expect(compareWorkbooks(book(one, two), book(one)).changes).toEqual([{ kind: 'sheet-deleted', sheetIndex: 1, title: 'Two', count: 2 }]);
  for (const more of [{ theme: { id: 'x' } }, { title: 'Other' }, { relationships: [{ id: 'l' }] }]) expect(compareWorkbooks(book(one), book({ ...one, ...more }))).toEqual({ changes: [], isOtherwiseDifferent: true });
  const moved = book(sheet(t('root', t('a'))), { ...two, rootTopic: t('center') });
  expect(aspects(compareWorkbooks(book(one, two), moved))).toEqual(['place']);
});

test('without ids of their own, topics are compared by position', () => {
  const plain = (title: string, ...attached: Topic[]): Topic => ({ title, ...(attached.length > 0 && { children: { attached } }) });
  const before = book({ rootTopic: plain('root', plain('a', plain('b')), plain('c')) });
  expect(compareWorkbooks(before, before)).toEqual(NOTHING);
  expect(compareWorkbooks(before, book({ rootTopic: plain('root', plain('a', plain('x')), plain('c'), plain('d')) })).changes).toMatchObject([
    { kind: 'added', title: 'd' },
    { kind: 'changed', oldTitle: 'b', title: 'x', aspects: ['title'] },
  ]);
  // One that has got an id since, for example because something links to it.
  expect(compareWorkbooks(before, book({ rootTopic: plain('root', plain('a', plain('b')), t('c')) }))).toEqual(NOTHING);
  const twice = book(sheet(t('root', t('a'), t('a'), t('b'))));
  expect(compareWorkbooks(twice, twice)).toEqual(NOTHING);
  expect(compareWorkbooks(twice, book(sheet(t('root', t('a'), t('a')))))).toMatchObject({ changes: [{ kind: 'deleted', title: 'b' }] });
});

test('without ids of their own, what is among the same topics with the same title is the same', () => {
  const plain = (...titles: string[]) => book({ rootTopic: { title: 'root', children: { attached: titles.map(title => ({ title })) } } });
  const named = (before: Workbook, after: Workbook) => compareWorkbooks(before, after).changes.map(change => [change.kind, change.kind === 'changed' ? change.oldTitle : change.title]);
  expect(named(plain('a', 'b', 'c'), plain('new', 'a', 'b'))).toEqual([['added', 'new'], ['deleted', 'c']]);
  expect(named(plain('a', 'b', 'c'), plain('b', 'c'))).toEqual([['deleted', 'a']]);
  expect(named(plain('a', 'x', 'a'), plain('b', 'x', 'a'))).toEqual([['changed', 'a']]);
  expect(named(plain('a', 'b'), plain('b', 'a'))).toEqual([]);
  // The same id twice, of which one is gone.
  const twice = (...titles: string[]) => book(sheet(t('root', ...titles.map(title => ({ id: 'same', title })))));
  expect(named(twice('a', 'b', 'c'), twice('b', 'c'))).toEqual([['deleted', 'a']]);
  expect(named(twice('a', 'b'), twice('b'))).toEqual([['deleted', 'a']]);
});

test('callouts and summaries count as topics', () => {
  const before = sheet({ ...t('root', t('a'), t('b')), summaries: [{ id: 'sum', range: '(0,1)', topicId: 'id s' }] });
  before.rootTopic.children!.summary = [t('s')];
  before.rootTopic.children!.callout = [t('note')];
  const after = deleteTopics(before, ['r.s0', 'r.c0'])!.sheet;
  expect(compareWorkbooks(book(before), book(after)).changes).toMatchObject([{ kind: 'deleted', title: 's' }, { kind: 'deleted', title: 'note' }]);
});

test.each(['xmind-2026', 'xmind-zen'])('nothing differs between %s and itself', name => {
  const workbook = openXmind(fixture(name));
  expect(compareWorkbooks(workbook, workbook)).toEqual(NOTHING);
  expect(compareWorkbooks(workbook, openXmind(saveXmind(workbook)))).toEqual(NOTHING);
  expect(compareWorkbooks(openXmind(saveXmind(workbook)), workbook)).toEqual(NOTHING);
});

test('survives odd files', () => {
  const odd = { sheets: [{ rootTopic: { title: 5, labels: 'x', image: 'y', extensions: [null], children: { attached: [null, 'text', { id: 7, title: null }] } } }], entries: {} } as unknown as Workbook;
  expect(compareWorkbooks(odd, odd)).toEqual(NOTHING);
  expect(compareWorkbooks(odd, book(sheet(t('root')))).changes.length).toBeGreaterThan(0);
});

test('5,000 topics take less than half a second', () => {
  const large = (change: string) => ({ sheets: [sheet(t('root', ...Array.from({ length: 50 }, (_, i) => t(`${i}`, ...Array.from({ length: 100 }, (_, n) => ({ ...t(`${i} ${n}`), labels: [change] }))))))], entries: {} });
  const plain = (label: string) => book({ rootTopic: { title: 'root', children: { attached: Array.from({ length: 5000 }, () => ({ title: 'x', labels: [label] })) } } });
  const [some, others] = [plain('x'), plain('y')];
  const [before, after] = [large('x'), large('y')];
  const start = performance.now();
  expect(compareWorkbooks(before, after).changes).toHaveLength(5000);
  expect(performance.now() - start).toBeLessThan(500);
  const next = performance.now();
  expect(compareWorkbooks(some, others).changes).toHaveLength(5000);
  expect(compareWorkbooks(some, book({ rootTopic: { title: 'root' } })).changes).toHaveLength(5000);
  expect(performance.now() - next).toBeLessThan(500);
});
