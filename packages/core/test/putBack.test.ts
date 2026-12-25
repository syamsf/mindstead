import { expect, test } from 'vitest';
import { compareWorkbooks, deleteTopics, listTopics, moveTopics, openXmind, putBack, topicAt, type MapChange, type Sheet, type Topic, type Workbook } from '../src/index.ts';
import { collectIds } from '../src/edit/clip.ts';
import { deepFreeze, fixture } from './helpers.ts';

const t = (title: string, ...attached: Topic[]): Topic => ({ id: `id ${title}`, title, ...(attached.length > 0 && { children: { attached } }) });
const book = (rootTopic: Topic, more: Partial<Sheet> = {}, entries: Workbook['entries'] = {}): Workbook => deepFreeze({ sheets: [{ id: 'sheet', title: 'One', rootTopic, ...more }], entries });
const without = (workbook: Workbook, ...keys: string[]): Workbook => deepFreeze({ ...workbook, sheets: workbook.sheets.with(0, deleteTopics(workbook.sheets[0]!, keys)!.sheet) });
const move = (workbook: Workbook, key: string, parent: string, index = 0): Workbook => deepFreeze({ ...workbook, sheets: workbook.sheets.with(0, moveTopics(workbook.sheets[0]!, [key], { parent, index, joins: 'previous' })!.sheet) });
const at = (key: string, sheetIndex = 0) => ({ sheetIndex, key });
const outline = (workbook: Workbook, sheetIndex = 0) => listTopics({ sheets: [workbook.sheets[sheetIndex]!], entries: {} }).map(({ key, title }) => `${key} ${title}`);
const deleted = (before: Workbook, now: Workbook) => compareWorkbooks(before, now).changes.filter(change => change.kind === 'deleted' || change.kind === 'sheet-deleted');

test('comes back where it was, with all it had', () => {
  const picture = new Uint8Array([1, 2, 3]);
  const rich = {
    ...t('b', t('b1'), t('b2')),
    notes: { plain: { content: 'A note' } },
    image: { src: 'xap:resources/b.png' },
    style: { id: 'style', properties: { 'svg:fill': '#ff0000' } },
    boundaries: [{ id: 'frame', range: '(0,1)' }],
    ofTheFuture: { kept: [1, null] },
  };
  const before = book(t('root', t('a'), rich, t('c')), {}, { 'resources/b.png': picture, 'manifest.json': new TextEncoder().encode('{"file-entries":{}}') });
  const now: Workbook = { ...without(before, 'r.1'), entries: { 'manifest.json': before.entries['manifest.json']! } };
  const { workbook, place, missing } = putBack(now, before, at('r.1'))!;
  expect(outline(workbook)).toEqual(outline(before));
  expect(topicAt(workbook.sheets[0]!, 'r.1')).toEqual(rich);
  expect([place, missing]).toEqual([at('r.1'), []]);
  expect(workbook.entries['resources/b.png']).toBe(picture);
  expect(new TextDecoder().decode(workbook.entries['manifest.json'])).toContain('resources/b.png');
  expect(putBack(workbook, before, at('r.1'))).toBeNull();
  expect(compareWorkbooks(before, workbook)).toEqual({ changes: [], isOtherwiseDifferent: false });
});

test('goes next to the neighbors that are left', () => {
  const before = book(t('root', t('a'), t('b'), t('c'), t('d')));
  expect(outline(putBack(without(before, 'r.0', 'r.1'), before, at('r.1'))!.workbook)).toEqual(['r root', 'r.0 b', 'r.1 c', 'r.2 d']);
  expect(outline(putBack(without(before, 'r.1', 'r.2'), before, at('r.2'))!.workbook)).toEqual(['r root', 'r.0 a', 'r.1 c', 'r.2 d']);
  expect(outline(putBack(without(before, 'r.0', 'r.1', 'r.2', 'r.3'), before, at('r.2'))!.workbook)).toEqual(['r root', 'r.0 c']);
  const reordered = move(without(before, 'r.1'), 'r.0', 'r', 3);
  expect(outline(putBack(reordered, before, at('r.1'))!.workbook)).toEqual(['r root', 'r.0 c', 'r.1 d', 'r.2 a', 'r.3 b']);
});

test('without its parent it goes to the nearest one above that is left', () => {
  const before = book(t('root', t('a', t('a0'), t('b', t('c', t('d'))), t('a2')), t('z')));
  const now = without(before, 'r.0.1');
  expect(outline(putBack(now, before, at('r.0.1.0'))!.workbook)).toEqual(['r root', 'r.0 a', 'r.0.0 a0', 'r.0.1 c', 'r.0.1.0 d', 'r.0.2 a2', 'r.1 z']);
  expect(outline(putBack(without(before, 'r.0'), before, at('r.0.1.0.0'))!.workbook)).toEqual(['r root', 'r.0 d', 'r.1 z']);
});

test('the parent can be somewhere else by now, and is expanded', () => {
  const before = book(t('root', t('a', t('b')), t('c')));
  const now = move(without(before, 'r.0.0'), 'r.0', 'r.1');
  const folded = book({ ...now.sheets[0]!.rootTopic, children: { attached: [{ ...t('c', { ...t('a', t('new')), branch: 'folded' }) }] } });
  const { workbook, place } = putBack(folded, before, at('r.0.0'))!;
  expect(outline(workbook)).toEqual(['r root', 'r.0 c', 'r.0.0 a', 'r.0.0.0 new', 'r.0.0.1 b']);
  expect(place).toEqual(at('r.0.0.1'));
  expect(topicAt(workbook.sheets[0]!, 'r.0.0')!.branch).toBeUndefined();
});

test('what had been moved elsewhere does not come back a second time', () => {
  const root = t('root', { ...t('a', t('b'), t('c', t('c0')), t('d')), boundaries: [{ id: 'frame', range: '(1,2)' }] }, t('x'));
  const before = book(root);
  const now = without(move(before, 'r.0.1', 'r.1'), 'r.0');
  const { workbook } = putBack(now, before, at('r.0'))!;
  expect(outline(workbook)).toEqual(['r root', 'r.0 a', 'r.0.0 b', 'r.0.1 d', 'r.1 x', 'r.1.0 c', 'r.1.0.0 c0']);
  expect(topicAt(workbook.sheets[0]!, 'r.0')!.boundaries).toEqual([{ id: 'frame', range: '(1,1)' }]);
});

test('floating topics float where they were', () => {
  const before = book({ ...t('root'), children: { detached: [{ ...t('f', t('f0')), position: { x: 30, y: -40 } }] } });
  const { workbook, place } = putBack(without(before, 'f0'), before, at('f0'))!;
  expect(topicAt(workbook.sheets[0]!, 'f0')).toEqual(topicAt(before.sheets[0]!, 'f0'));
  expect(place).toEqual(at('f0'));
  expect(outline(putBack(without(before, 'f0'), before, at('f0.0'))!.workbook)).toEqual(['r root', 'r.0 f0']);
});

test('a summary topic becomes a subtopic, and a callout a callout again', () => {
  const before = book({ ...t('root'), children: { attached: [t('a'), t('b')], summary: [t('s')], callout: [t('note')] }, summaries: [{ id: 'sum', range: '(0,1)', topicId: 'id s' }] });
  const now = without(before, 'r.s0', 'r.c0');
  const first = putBack(now, before, at('r.s0'))!;
  expect([outline(first.workbook), first.place]).toEqual([['r root', 'r.0 a', 'r.1 b', 'r.2 s'], at('r.2')]);
  const second = putBack(first.workbook, before, at('r.c0'))!;
  expect([outline(second.workbook).at(-1), second.place]).toEqual(['r.c0 note', at('r.c0')]);
  expect(deleted(before, second.workbook)).toEqual([]);
});

test('relationships come back once both of their ends are there', () => {
  const relationships = [
    { id: 'l1', end1Id: 'id a', end2Id: 'id b', title: 'because' },
    { id: 'l2', end1Id: 'id c', end2Id: 'frame' },
    { id: 'l3', end1Id: 'id c', end2Id: 'id nowhere' },
  ];
  const before = book(t('root', { ...t('a', t('a0')), boundaries: [{ id: 'frame', range: 'master' }] }, t('b'), t('c')), { relationships });
  const now = without(before, 'r.0', 'r.1');
  const lines = (workbook: Workbook) => (workbook.sheets[0]!.relationships ?? []).map(line => (line as { id: string }).id);
  expect(lines(now)).toEqual(['l3']);
  const first = putBack(now, before, at('r.0'))!.workbook;
  expect(lines(first)).toEqual(['l3', 'l2']);
  const both = putBack(first, before, at('r.1'))!.workbook;
  expect(lines(both)).toEqual(['l3', 'l2', 'l1']);
  expect(both.sheets[0]!.relationships!.at(-1)).toEqual(relationships[0]);
});

test('a deleted sheet comes back at its place, without what is on another one by now', () => {
  const second: Sheet = { id: 'second', title: 'Two', rootTopic: t('center', t('p'), t('q', t('q0'))), theme: { id: 'theme' } };
  const third: Sheet = { id: 'third', title: 'Three', rootTopic: t('end') };
  const first = book(t('root', t('a'))).sheets[0]!;
  const before = deepFreeze<Workbook>({ sheets: [first, second, third], entries: {} });
  const now = deepFreeze<Workbook>({ sheets: [{ ...third, rootTopic: t('end', t('q', t('q0'))) }, first], entries: {} });
  const { workbook, place } = putBack(now, before, { sheetIndex: 1 })!;
  expect(workbook.sheets.map(sheet => sheet.title)).toEqual(['Three', 'One', 'Two']);
  expect(place).toEqual(at('r', 2));
  expect(outline(workbook, 2)).toEqual(['r center', 'r.0 p']);
  expect(workbook.sheets[2]!.theme).toEqual({ id: 'theme' });
  expect(putBack(workbook, before, { sheetIndex: 1 })).toBeNull();
  expect(putBack(now, before, { sheetIndex: 9 })).toBeNull();
  // A single topic of a sheet that is gone goes to the center of one that is there.
  expect(outline(putBack(now, before, at('r.0', 1))!.workbook, 1)).toEqual(['r root', 'r.0 a', 'r.1 p']);
});

test('a file whose name is taken by another gets a new name', () => {
  const [old, other] = [new Uint8Array([1]), new Uint8Array([2])];
  const before = book(t('root', { ...t('a'), image: { src: 'xap:resources/x.png' }, href: 'xap:resources/gone.pdf' }), {}, { 'resources/x.png': old });
  const now = book(t('root', { ...t('b'), image: { src: 'xap:resources/x.png' } }), {}, { 'resources/x.png': other });
  const { workbook, missing } = putBack(now, before, at('r.0'))!;
  const name = (topicAt(workbook.sheets[0]!, 'r.1')!.image as { src: string }).src.slice(4);
  expect(name).toMatch(/^resources\/.+\.png$/);
  expect(name).not.toBe('resources/x.png');
  expect([workbook.entries[name], workbook.entries['resources/x.png']]).toEqual([old, other]);
  expect(missing).toEqual(['resources/gone.pdf']);
});

test('without ids, it is there already if one of the same title is at its place', () => {
  const plain = (title: string, ...attached: Topic[]): Topic => ({ title, ...(attached.length > 0 && { children: { attached } }) });
  const before = book(plain('root', plain('a'), plain('b')));
  expect(putBack(before, before, at('r.1'))).toBeNull();
  expect(outline(putBack(book(plain('root', plain('a'))), before, at('r.1'))!.workbook)).toEqual(['r root', 'r.0 a', 'r.1 b']);
  const twice = book(t('root', t('a'), t('a', t('b')), t('c')));
  const back = putBack(without(twice, 'r.1'), twice, at('r.1'))!.workbook;
  expect(outline(back)).toHaveLength(5);
  expect(new Set(listTopics(back).map(({ id }) => id)).size).toBe(5);
});

test('whatever was deleted and moved, everything can be put back, and nothing is there twice', () => {
  let seed = 11;
  const random = (below: number) => (seed = (seed * 16_807) % 2_147_483_647) % below;
  for (const name of ['xmind-2026', 'xmind-zen'])
    for (let round = 0; round < 25; round++) {
      const before = deepFreeze(openXmind(fixture(name)));
      let now = before;
      for (let i = 0; i < 8; i++) {
        const sheetIndex = random(now.sheets.length);
        const sheet = now.sheets[sheetIndex]!;
        const keys = listTopics({ sheets: [sheet], entries: {} }).map(({ key }) => key);
        const [one, other] = [keys[random(keys.length)]!, keys[random(keys.length)]!];
        const edit = random(2) === 0 ? deleteTopics(sheet, [one]) : moveTopics(sheet, [one], { parent: other, index: 0, joins: 'previous' });
        if (edit) now = { ...now, sheets: now.sheets.with(sheetIndex, edit.sheet) };
        if (random(12) === 0 && now.sheets.length > 1) now = { ...now, sheets: now.sheets.toSpliced(random(now.sheets.length), 1) };
      }
      const placeOf = (change: MapChange) => (change.kind === 'deleted' ? change.place : { sheetIndex: (change as { sheetIndex: number }).sheetIndex });
      for (const change of deleted(before, now)) now = putBack(now, before, placeOf(change))!.workbook;
      expect(deleted(before, now)).toEqual([]);
      const ids = listTopics(now).flatMap(({ id }) => id ?? []);
      expect(new Set(ids).size).toBe(new Set(listTopics(before).flatMap(({ id }) => id ?? [])).size);
      expect(ids).toHaveLength(listTopics(before).filter(({ id }) => id !== undefined).length);
      expect(collectIds(now.sheets).size).toBeLessThanOrEqual(collectIds(before.sheets).size);
    }
});

test.each(['none', 'the same'])('the same with ids: %s', ids => {
  let seed = 5;
  const random = (below: number) => (seed = (seed * 16_807) % 2_147_483_647) % below;
  const id = ids === 'none' ? {} : { id: 'same' };
  /** Titles from a few letters, so that some are there several times. */
  const make = (depth: number): Topic => {
    const some = (most: number) => Array.from({ length: depth === 0 ? 0 : random(most) }, () => make(depth - 1));
    return { ...id, title: 'abcdefghij'[random(10)]!, children: { attached: some(5), callout: some(2) } };
  };
  const counts = (workbook: Workbook) => {
    const count = new Map<string, number>();
    for (const { title } of listTopics(workbook)) count.set(title, (count.get(title) ?? 0) + 1);
    return count;
  };
  for (let round = 0; round < 300; round++) {
    const before = book({ ...make(3), title: 'root', children: { attached: [make(3), make(3), make(2)], detached: [make(1)] } });
    let now = before;
    for (let i = 0; i < 3; i++) {
      const sheet = now.sheets[0]!;
      const keys = listTopics(now).map(({ key }) => key);
      const [one, other] = [keys[random(keys.length)]!, keys[random(keys.length)]!];
      const edit = random(3) > 0 ? deleteTopics(sheet, [one]) : moveTopics(sheet, [one], { parent: other, index: 0, joins: 'previous' });
      if (edit) now = deepFreeze({ ...now, sheets: [edit.sheet] });
    }
    const wanted = counts(before);
    // Topics cannot be told apart for certain, but each press on "Put back" has to lead closer to the end.
    let left = listTopics(before).length;
    for (let gone = deleted(before, now); gone.length > 0; gone = deleted(before, now)) {
      expect(left--).toBeGreaterThan(0);
      now = putBack(now, before, (gone[0] as { place: { sheetIndex: number; key: string } }).place)!.workbook;
    }
    expect(counts(now)).toEqual(wanted);
  }
});
