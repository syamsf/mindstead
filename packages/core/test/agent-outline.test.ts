import * as fc from 'fast-check';
import { afterEach, expect, test } from 'vitest';
import { findText, namesIn, openXmind, outlineOf, setTask, setTheme, type Sheet, type Topic, type Workbook } from '../src/index.ts';
import { listTopics } from '../src/topic/links.ts';
import { topicAt } from '../src/topic/path.ts';
import { everything, fixture } from './helpers.ts';

const t = (id: string, title: string, more: Topic = {}, ...attached: Topic[]): Topic => ({ id, title, ...more, ...(attached.length > 0 && { children: { attached } }) });
const bookOf = (...sheets: Sheet[]): Workbook => ({ sheets, entries: {} });
const outline = (workbook: Workbook, options: Partial<Parameters<typeof outlineOf>[2]> = {}, sheetIndex = 0) => outlineOf(workbook, sheetIndex, { timeZone: 'UTC', ...options });
/** The names in brackets at the beginnings of topics, also of summaries and callouts. */
const namesShown = (text: string) => text.split('\n').flatMap(line => /^ *(?:summary of [^:]*: |callout: |summary: )?\[([^\]]+)\] "/.exec(line)?.[1] ?? []);
const zone = process.env.TZ;
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

const task = (content: object) => ({ extensions: [{ provider: 'org.xmind.ui.task', content }] });

function plan(): Workbook {
  const root = t(
    'root', 'Project plan', {},
    t('design', 'Design', { labels: ['urgent', 'a; b'], markers: [{ markerId: 'priority-1' }] },
      t('sketches', 'Sketches', task({ status: 'done' })),
      t('review', 'Review', { href: 'https://example.com', image: { src: 'xap:resources/a.png' }, notes: { plain: { content: 'Ask two people\nfrom outside.\n' } } })),
    t('build', 'Build', { branch: 'folded', style: { properties: { 'line-color': '#2f6fed' } }, structureClass: 'org.xmind.ui.tree.right' },
      t('file', 'plan', { href: 'xap:resources/x.pdf', notes: { plain: { content: 'so' }, realHTML: { content: '<div><strong>so</strong></div>' } } }),
      t('jump', 'See the\nsketches', { href: 'xmind:#sketches' })),
  );
  root.children = { ...root.children, summary: [t('all', 'All of it', {}, t('sure', 'Really'))], callout: [t('careful', 'Careful')], detached: [t('ideas', 'Ideas', {}, t('one', 'One'))] };
  Object.assign(root, { summaries: [{ range: '(0,1)', topicId: 'all' }], boundaries: [{ range: '(1,1)', title: 'Phase 1' }] });
  const sheet: Sheet = { rootTopic: root, relationships: [{ end1Id: 'review', end2Id: 'build', title: 'needs' }] };
  return bookOf(setTask(setTheme(sheet, 'classic')!.sheet, ['r.0.1'], () => ({ kind: 'plan', start: '2027-03-01', due: '2027-03-05', progress: 0.4 }))!.sheet);
}

test('a sheet as an outline', () => {
  expect(outline(plan(), { timeZone: 'Europe/Berlin' })).toBe(`layout: balanced   theme: classic   time zone: Europe/Berlin

[root] "Project plan"
  [design] "Design"  {labels: "urgent", "a; b"; markers: priority-1}
    [sketches] "Sketches"  {task: done}
    [review] "Review"  {task: 2027-03-01 to 2027-03-05, 40%; link: https://example.com; picture}
      note: "Ask two people\\nfrom outside."
  [build] "Build"  {folded; color: #2F6FED; layout: tree}
    [file] "plan"  {file: "plan.pdf"}
      note (formatted): "so"
    [jump] "See the\\nsketches"  {link: [sketches]}
  summary of design to build: [all] "All of it"
    [sure] "Really"
  callout: [careful] "Careful"
Floating:
  [ideas] "Ideas"
    [one] "One"

Also here: 1 boundary ("Phase 1", around build), 1 relationship ("needs", review to build), 1 picture`);
});

test('one branch', () => {
  expect(outline(plan(), { key: 'r.1' })).toBe(`layout: balanced   theme: classic   time zone: UTC
in: "Project plan"

[build] "Build"  {folded; color: #2F6FED; layout: tree}
  [file] "plan"  {file: "plan.pdf"}
    note (formatted): "so"
  [jump] "See the\\nsketches"  {link: [sketches]}

Also here: 1 relationship ("needs", review to build)`);
});

test('every topic of a file is there once', () => {
  const books = [...['xmind-2026', 'xmind-8', 'xmind-zen'].flatMap(name => { try { return [openXmind(fixture(name))]; } catch { return []; } }), bookOf(everything('#ffffff'))];
  expect(books.length).toBeGreaterThan(2);
  for (const workbook of books) {
    for (const [i] of workbook.sheets.entries()) {
      const names = namesIn(workbook, i);
      const topics = listTopics(workbook).filter(({ sheetIndex }) => sheetIndex === i);
      expect(namesShown(outline(workbook, { limit: 1e9 }, i)).toSorted()).toEqual(topics.map(({ key }) => names.nameOf(key)).toSorted());
    }
  }
});

test('what a topic can hold', () => {
  const text = outline(bookOf(everything('#ffffff')));
  for (const part of ['equation: "E = mc^2"', 'markers: my-own', '{task: done}', 'labels: "one", "two"', '[folded] "folded"  {folded}', '[image] "image"  {picture}', '"two\\nlines", a to markers', 'the boundary "Box" to sum']) expect(text).toContain(part);
  expect(text).toContain('3 pictures');
});

test('topics without a sound id go by their place', () => {
  const root = t('root', 'root', {}, { title: 'none' }, t('twice', 'one'), t('r.0', 'like a place'), t('a]\n[b', 'odd'), t('fine', 'fine'), t('x'.repeat(101), 'long'), { id: 7, title: 'number' } as never);
  const workbook = bookOf({ rootTopic: root }, { rootTopic: t('other', 'other', {}, t('twice', 'two')) });
  expect(namesShown(outline(workbook))).toEqual(['root', 'r.0', 'r.1', 'r.2', 'r.3', 'fine', 'r.5', 'r.6']);
  const names = namesIn(workbook, 0);
  expect(names.placeOf('fine')).toEqual({ sheetIndex: 0, key: 'r.4' });
  expect(names.placeOf('other')).toEqual({ sheetIndex: 1, key: 'r' });
  expect(names.placeOf('r.0')).toEqual({ sheetIndex: 0, key: 'r.0' });
  for (const name of ['twice', 'r.9', 'gone', '', 'a]\n[b']) expect(names.placeOf(name)).toBeNull();
});

test('a name leads back to its topic, whatever the ids', async () => {
  const id = fc.constantFrom(undefined, 'a', 'b', 'c', 'r', 'r.0', 'r.1', 'f0', 'r.0.s0', '[', '', ' ');
  const { tree } = fc.letrec<{ tree: Topic }>(tie => ({
    tree: fc.tuple(id, fc.array(tie('tree'), { maxLength: 4, depthIdentifier: 'n' }), fc.array(tie('tree'), { maxLength: 1, depthIdentifier: 'n' })).map(([id, attached, callout]): Topic => ({ ...(id !== undefined && { id }), title: 'x', children: { attached, callout } })),
  }));
  await fc.assert(fc.property(tree, tree, (one, two) => {
    const workbook = bookOf({ rootTopic: one }, { rootTopic: two });
    for (const [i] of workbook.sheets.entries()) {
      const names = namesIn(workbook, i);
      const keys = listTopics(workbook).filter(({ sheetIndex }) => sheetIndex === i).map(({ key }) => key);
      expect(keys.map(key => names.placeOf(names.nameOf(key)))).toEqual(keys.map(key => ({ sheetIndex: i, key })));
    }
  }), { numRuns: 200 });
});

test('texts cannot pass for the outline', () => {
  const workbook = bookOf({ rootTopic: t('root', 'x"\n[1] "fake', { labels: ['a\n[2] "fake'], notes: { plain: { content: 'n'.repeat(100_000) } }, markers: [{ markerId: 'x}\n[3] "' }] }, t('a', 'a\u2028[4] "fake\u0085', { notes: { plain: { content: 'n'.repeat(100_000) } } })) });
  const text = outline(workbook);
  expect(namesShown(text)).toEqual(['root', 'a']);
  expect(text.split(/[\n\r\u2028\u2029\u0085]/)).toHaveLength(6);
  expect(text.length).toBeLessThan(40_000);
  expect(text).toMatch(/note: "n{2000}" \(98,000 more characters, read this topic alone to see more\)/);
  expect(outline(workbook, { key: 'r.0' })).toMatch(/note: "n{10000,}" \([\d,]+ more characters\)/);
});

/** Reads a sheet the way an agent would: follows each hint until nothing is left out. */
function readAll(workbook: Workbook, limit: number): Set<string> {
  const names = namesIn(workbook, 0);
  const seen = new Set<string>();
  const open: { key: string; after?: string }[] = [{ key: 'r' }];
  let rounds = 0;
  for (const { key, after } of open) {
    if (rounds++ > 5000) throw new Error('This leads nowhere.');
    const text = outline(workbook, { key, limit, ...(after !== undefined && { after }) });
    expect(text.length).toBeLessThanOrEqual(limit);
    for (const name of namesShown(text)) seen.add(name);
    for (const line of text.split('\n')) {
      const more = /\[([^\]]+)\] .*topics? beneath, read this topic/.exec(line)?.[1];
      const next = /read on with after: "([^"]+)"/.exec(line)?.[1];
      if (more !== undefined) open.push({ key: names.placeOf(more)!.key });
      if (next !== undefined) open.push({ key, after: names.placeOf(next)!.key });
    }
  }
  return seen;
}

test('large maps are read in parts, and no part is too long', () => {
  const wide = t('root', 'root', {}, ...Array.from({ length: 5000 }, (_, i) => t(`w${i}`, `Topic number ${i}`, {}, ...(i % 1000 === 0 ? [t(`v${i}`, 'beneath')] : []))));
  let deep = t('d60', 'the end');
  for (let i = 59; i > 0; i--) deep = t(`d${i}`, 'x'.repeat(1000), {}, deep, t(`e${i}`, 'x'.repeat(1000)));
  const first = outline(bookOf({ rootTopic: wide }));
  expect(first.length).toBeGreaterThan(30_000);
  expect(first).toMatch(/\(\+[\d,]+ more topics here, read on with after: "w\d+"\)/);
  for (const [rootTopic, limit] of [[wide, 40_000], [deep, 20_000]] as const) {
    expect(readAll(bookOf({ rootTopic }), limit).size).toBe(listTopics(bookOf({ rootTopic })).length);
  }
});

test('the deepest levels go first, and each topic says how many are beneath it', () => {
  const root = t('root', 'root', {}, ...['a', 'b'].map(id => t(id, id, {}, ...Array.from({ length: 30 }, (_, i) => t(`${id}${i}`, 'x'.repeat(40), {}, t(`${id}${i}-`, 'y'.repeat(200)))))));
  const text = outline(bookOf({ rootTopic: root }), { limit: 1000 });
  expect(namesShown(text)).toEqual(['root', 'a', 'b']);
  expect(text).toContain('[a] "a"  (+60 topics beneath, read this topic to see them)');
  expect(namesShown(outline(bookOf({ rootTopic: root }), { limit: 10_000 }))).toHaveLength(63);
});

test('days are those of the time zone', () => {
  for (const timeZone of ['UTC', 'Asia/Jakarta', 'America/New_York']) {
    process.env.TZ = timeZone;
    const { sheet } = setTask({ rootTopic: t('root', 'root') }, ['r'], () => ({ kind: 'plan', start: '2027-03-14', due: '2027-11-07', progress: 0 }))!;
    expect(topicAt(sheet, 'r')!.extensions![0]!.content).toMatchObject({ start: new Date(2027, 2, 14).getTime() });
    expect(outline(bookOf(sheet), { timeZone })).toContain('{task: 2027-03-14 to 2027-11-07}');
  }
});

test('finding a text', () => {
  const root = t('root', 'Über uns', {}, t('a', 'nothing', { notes: { plain: { content: 'mehr u\u0308ber\nuns' } } }, t('b', 'x', { labels: ['ÜBERALL'] })), t('c', 'über über', { labels: ['über'] }));
  const workbook = bookOf({ rootTopic: t('first', 'x') }, { rootTopic: root });
  expect(findText(workbook, ' über ')).toEqual([
    { sheetIndex: 1, name: 'root', title: 'Über uns', above: [], where: 'title' },
    { sheetIndex: 1, name: 'a', title: 'nothing', above: ['Über uns'], where: 'note' },
    { sheetIndex: 1, name: 'b', title: 'x', above: ['Über uns', 'nothing'], where: 'label' },
    { sheetIndex: 1, name: 'c', title: 'über über', above: ['Über uns'], where: 'title' },
  ]);
  expect(findText(workbook, '  ')).toEqual([]);
});
