import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { openXmind, saveXmind, type Sheet, type Topic, type Workbook } from '../src/index.ts';
import { deleteTopics, moveTopics } from '../src/edit/arrange.ts';
import { arrive, look, record, redo, startHistory, undo, withEdit, type History, type Moment } from '../src/edit/history.ts';
import { deleteSheet } from '../src/edit/sheets.ts';
import { addChild, addSibling, setFolded, setTitle, type Edit } from '../src/edit/topics.ts';
import { rawChildren, topicAt } from '../src/topic/path.ts';
import { deepFreeze, fixture } from './helpers.ts';

const workbook: Workbook = deepFreeze({
  sheets: [{ rootTopic: { title: 'one', children: { attached: [{ title: 'a' }] } } }, { rootTopic: { title: 'two' } }],
  entries: {},
});
const sheetOf = (h: History): Sheet => h.present.workbook.sheets[h.present.sheetIndex]!;
const edit = (h: History, change: (sheet: Sheet) => Edit | null) => {
  const result = change(sheetOf(h));
  return result ? record(h, withEdit(h.present, result)) : h;
};

test('undo and redo go through the same states', () => {
  const start = look(startHistory(workbook), { selection: ['r.0'] });
  const once = edit(start, s => addChild(s, 'r.0'));
  const twice = edit(once, s => setTitle(s, 'r.0.0', 'new'));
  expect(twice.present.selection).toEqual(['r.0.0']);
  expect(undo(twice).present).toEqual(once.present);
  expect(undo(undo(twice)).present.workbook).toBe(workbook);
  expect(undo(undo(twice)).present.selection).toEqual(['r.0']);
  expect(redo(redo(undo(undo(twice)))).present).toEqual(twice.present);
});

test('undo returns to the sheet where the change was made, and so does redo', () => {
  const changed = edit(look(startHistory(workbook), { sheetIndex: 1 }), s => setTitle(s, 'r', 'changed'));
  const elsewhere = look(changed, { sheetIndex: 0, selection: ['r.0'] });
  const undone = undo(elsewhere);
  expect(undone.present).toMatchObject({ sheetIndex: 1, workbook });
  const redone = redo(look(undone, { sheetIndex: 0 }));
  expect(redone.present.sheetIndex).toBe(1);
  expect(sheetOf(redone).rootTopic.title).toBe('changed');
});

test('a deleted sheet comes back', () => {
  const start = look(startHistory(workbook), { sheetIndex: 1 });
  const gone = record(start, deleteSheet(start.present, 1)!);
  expect(gone.present.workbook.sheets).toHaveLength(1);
  expect(undo(gone).present).toMatchObject({ sheetIndex: 1, workbook });
});

test('the ends of the history, and new edits after undo', () => {
  const start = startHistory(workbook);
  expect(start.present).toEqual({ workbook, sheetIndex: 0, selection: [] });
  expect(undo(start)).toBe(start);
  expect(redo(start)).toBe(start);
  const undone = undo(edit(start, s => setTitle(s, 'r', 'x')));
  const other = edit(undone, s => setTitle(s, 'r', 'y'));
  expect(redo(other)).toBe(other);
  expect(sheetOf(undo(other)).rootTopic.title).toBe('one');
});

test('switching sheets clears the selection', () => {
  const h = look(startHistory(workbook), { selection: ['r.0'] });
  expect(look(h, { sheetIndex: 1 }).present.selection).toEqual([]);
  expect(look(h, { sheetIndex: 0 }).present.selection).toEqual(['r.0']);
});

const keysOf = (topic: Topic, key = 'r'): string[] => [key, ...rawChildren(topic).flatMap((c, i) => keysOf(c as Topic, `${key}.${i}`))];

test('undoing everything gives back the original file', async () => {
  const original = deepFreeze(openXmind(fixture('xmind-2026')));
  await fc.assert(
    fc.property(fc.array(fc.tuple(fc.nat(5), fc.nat(), fc.nat()), { minLength: 1, maxLength: 12 }), steps => {
      let h = startHistory(original);
      for (const [action, p, q] of steps) {
        const keys = keysOf(sheetOf(h).rootTopic);
        const [a, b] = [keys[p % keys.length]!, keys[q % keys.length]!];
        const actions: ((s: Sheet) => Edit | null)[] = [
          s => setTitle(s, a, String(q)),
          s => addChild(s, a),
          s => addSibling(s, a, q % 2 ? 'before' : 'after'),
          s => deleteTopics(s, [a, b]),
          s => moveTopics(s, [a], { parent: b, index: 0, joins: 'next' }),
          s => setFolded(s, [a, b], true),
        ];
        h = edit(h, actions[action]!);
      }
      const { steps: made } = h;
      while (h.done > 0) h = undo(h);
      expect(h.present.workbook).toBe(original);
      while (h.done < made.length) h = redo(h);
      expect(h.present).toEqual(made.at(-1)?.after ?? h.present);
    }),
    { numRuns: 100 },
  );
  expect(saveXmind(original)).toEqual(saveXmind(openXmind(fixture('xmind-2026'))));
});

test.each(['xmind-2026', 'xmind-zen'])('one edit in %s changes nothing else in the saved file', name => {
  const start = startHistory(openXmind(fixture(name)));
  const after = openXmind(saveXmind(edit(start, s => setTitle(s, 'r.0', 'Changed')).present.workbook));
  const expected: Workbook = structuredClone(openXmind(fixture(name)));
  const topic = topicAt(expected.sheets[0]!, 'r.0')!;
  topic.title = 'Changed';
  if (topic.attributedTitle) topic.attributedTitle = [{ text: 'Changed' }];
  expect(after).toEqual(expected);
});

test('moments share the unchanged sheets', () => {
  const next: Moment = edit(startHistory(workbook), s => setTitle(s, 'r', 'x')).present;
  expect(next.workbook.sheets[1]).toBe(workbook.sheets[1]);
  expect(next.workbook.entries).toBe(workbook.entries);
});

test('steps with the same mark become one', () => {
  const titled = (title: string): Moment => ({ workbook: { sheets: [{ rootTopic: { title } }], entries: {} }, sheetIndex: 0, selection: [] });
  const title = (history: History) => history.present.workbook.sheets[0]!.rootTopic.title;
  const start = startHistory(titled('0').workbook);
  let history = record(record(start, titled('1'), 'pick 1'), titled('2'), 'pick 1');
  expect(history.steps).toHaveLength(1);
  expect(title(history)).toBe('2');
  expect(title(undo(history))).toBe('0');
  expect(title(redo(undo(history)))).toBe('2');
  history = record(history, titled('3'), 'pick 2');
  expect(history.steps).toHaveLength(2);
  expect(record(record(start, titled('1')), titled('2')).steps).toHaveLength(2); // without a mark, never
  // After an undo a new step starts, even if the step before has the same mark.
  history = record(undo(history), titled('4'), 'pick 1');
  expect(history.steps).toHaveLength(2);
  expect(title(undo(history))).toBe('2');
});

/* ---------- a newer version from somewhere else ---------- */

const withId = (id: string, ...attached: Topic[]): Topic => ({ id, title: id, ...(attached.length > 0 && { children: { attached } }) });
const bookOf = (...sheets: Sheet[]): Workbook => ({ sheets, entries: {} });
const chosenIn = (h: History) => h.present.selection.map(key => topicAt(sheetOf(h), key)?.title);

test('a newer version keeps the same topics selected, wherever they are now', () => {
  const start = look(startHistory(bookOf({ id: 's', rootTopic: withId('root', withId('a', withId('a0')), withId('b')) })), { selection: ['r.0.0', 'r.1'] });
  const moved = arrive(start, bookOf({ id: 's', rootTopic: withId('root', withId('new'), withId('b', withId('a0'))) }));
  expect(moved.present.selection).toEqual(['r.1.0', 'r.1']);
  expect(chosenIn(moved)).toEqual(['a0', 'b']);
  const gone = arrive(moved, bookOf({ id: 's', rootTopic: withId('root', withId('b')) }));
  expect(gone.present.selection).toEqual(['r.0']);
});

test('topics without an id are found by their place', () => {
  const start = look(startHistory(bookOf({ rootTopic: { title: 'root', children: { attached: [{ title: 'a' }, { title: 'b' }] } } })), { selection: ['r.0', 'r.1'] });
  const after = arrive(start, bookOf({ rootTopic: { title: 'root', children: { attached: [{ title: 'other' }] } } }));
  expect(after.present.selection).toEqual(['r.0']);
});

test('boundaries and relationships stay selected too', () => {
  const sheet = (more: Topic[], relationships: unknown[]): Sheet => ({
    id: 's',
    rootTopic: { ...withId('root', ...more, withId('a'), withId('b')), boundaries: [...more.map((_, i) => ({ id: `other ${i}`, range: '(0,0)' })), { id: 'box', range: `(${more.length},${more.length})` }] },
    relationships,
  });
  const line = { id: 'line', end1Id: 'a', end2Id: 'b' };
  const before = startHistory(bookOf(sheet([], [line])));
  const after = bookOf(sheet([withId('new')], [{ id: 'first', end1Id: 'b', end2Id: 'a' }, line]));
  const keep = (key: string, next: Workbook) => arrive(look(before, { selection: [key] }), next).present.selection;
  expect(keep('boundary:r:0', after)).toEqual(['boundary:r:1']);
  expect(keep('relationship:0', after)).toEqual(['relationship:1']);
  expect(keep('relationship:0', bookOf(sheet([], [])))).toEqual([]);
  expect(keep('boundary:r:0', bookOf({ id: 's', rootTopic: withId('root') }))).toEqual([]);
});

test('a newer version shows the same sheet, or the first one if it is gone', () => {
  const [one, two, three] = ['one', 'two', 'three'].map((id): Sheet => ({ id, rootTopic: withId(`root ${id}`) })) as [Sheet, Sheet, Sheet];
  const start = look(startHistory(bookOf(one, two)), { sheetIndex: 1, selection: ['r'] });
  expect(arrive(start, bookOf(two, three, one)).present).toMatchObject({ sheetIndex: 0, selection: ['r'] });
  expect(arrive(start, bookOf(one, three)).present).toMatchObject({ sheetIndex: 0, selection: [] });
  // Without ids, the position has to do.
  const plain = look(startHistory(workbook), { sheetIndex: 1, selection: ['r'] });
  expect(arrive(plain, bookOf({ rootTopic: { title: 'x' } }, { rootTopic: { title: 'y' } })).present).toMatchObject({ sheetIndex: 1, selection: ['r'] });
  expect(arrive(plain, bookOf({ rootTopic: { title: 'x' } })).present).toMatchObject({ sheetIndex: 0, selection: [] });
});

test('a newer version is one step, on top of the earlier ones', () => {
  const start = startHistory(workbook);
  const mine = edit(look(start, { selection: ['r.0'] }), s => setTitle(s, 'r.0', 'mine'));
  const theirs = bookOf({ rootTopic: { title: 'theirs' } }, { rootTopic: { title: 'two' } });
  const after = arrive(mine, theirs);
  expect(after.present.workbook).toBe(theirs);
  expect(undo(after).present).toEqual(mine.present);
  expect(undo(undo(after)).present.workbook).toBe(workbook);
  expect(redo(undo(after)).present.workbook).toBe(theirs);
});
