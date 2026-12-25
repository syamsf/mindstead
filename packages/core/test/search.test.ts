import { expect, test } from 'vitest';
import { findIn, textsOf, topicAt, wordsOf, type Topic, type Workbook } from '../src/index.ts';

const t = (id: string, title: string, more: Topic = {}, ...attached: Topic[]): Topic => ({ id, title, ...more, ...(attached.length > 0 && { children: { attached, ...more.children } }) });
const book = (...roots: Topic[]): Workbook => ({ sheets: roots.map(rootTopic => ({ rootTopic })), entries: {} });
const note = (content: string): Topic => ({ notes: { plain: { content } } });
const find = (workbook: Workbook, query: string) => findIn(textsOf(workbook), query);
const names = (workbook: Workbook, query: string) => find(workbook, query).map(({ name }) => name);

test('finds words in any order, whatever the capitals and accents', () => {
  const map = book(t('r', 'Trip', {}, t('a', 'Hotel near Berlin Hbf'), t('b', '\u00dcber'), t('c', 'u\u0308ber uns')));
  expect(names(map, 'hbf  BERLIN')).toEqual(['a']);
  expect(names(map, 'uber')).toEqual(['b', 'c']);
  expect(names(map, '\u00dcBER')).toEqual(['b', 'c']);
  expect(names(map, 'U\u0308ber')).toEqual(['b', 'c']);
  expect(names(map, 'berlin paris')).toEqual([]);
});

test('all words have to be in the same topic', () => {
  expect(names(book(t('r', 'Hotel', {}, t('a', 'Berlin'))), 'hotel berlin')).toEqual([]);
});

test('says where the words are', () => {
  const labels = { labels: ['cheap', 'BERLIN mitte'] };
  const map = book(t('r', 'root', {}, t('a', 'Hotel Berlin', labels), t('b', 'Hotel', labels), t('c', 'Hotel', { ...labels, ...note('Two\nnights\nin Rome') })));
  const where = (query: string) => find(map, query).map(({ name, where, excerpt }) => [name, where, excerpt]);
  expect(where('berlin')).toEqual([['a', 'title', null], ['b', 'label', 'BERLIN mitte'], ['c', 'label', 'BERLIN mitte']]);
  expect(where('hotel berlin')).toEqual([['a', 'title', null], ['b', 'label', 'BERLIN mitte'], ['c', 'label', 'BERLIN mitte']]);
  expect(where('hotel rome')).toEqual([['c', 'note', 'Two nights in Rome']]);
  expect(where('rome berlin')).toEqual([['c', 'note', 'Two nights in Rome']]);
});

test.each(['x', 'e\u0301', '\uac00', '\ud83d\ude80'])('cuts notes around the first word, in a note full of %s', letter => {
  const many = letter.repeat(500_000);
  const excerpt = find(book(t('r', 'root', note(`${many} moved\n\nto Berl\u00edn in May ${many}`))), 'berlin')[0]!.excerpt!;
  expect(excerpt.length).toBeLessThanOrEqual(90);
  expect(excerpt).toMatch(/^\u2026.*moved to Berl\u00edn in May.*\u2026$/u);
  expect(excerpt.isWellFormed()).toBe(true);
});

test('sees every topic, also collapsed and floating ones, summaries and callouts', () => {
  const root = t('r2', 'second', { children: { detached: [t('f', 'floating', {}, t('g', 'needle 1'))], summary: [t('s', 'needle 2')], callout: [t('c', 'needle 3')] } }, t('a', 'a', { branch: 'folded' }, t('b', 'needle 4')));
  const found = find(book(t('r1', 'first'), root), 'needle');
  expect(found.map(({ sheetIndex, title, above }) => [sheetIndex, title, above])).toEqual([
    [1, 'needle 4', ['second', 'a']],
    [1, 'needle 2', ['second']],
    [1, 'needle 3', ['second']],
    [1, 'needle 1', ['floating']],
  ]);
  for (const { sheetIndex, key, title } of found) expect(topicAt([{ rootTopic: {} }, { rootTopic: root }][sheetIndex]!, key)!.title).toBe(title);
});

test('odd files and odd questions', () => {
  const map = book({ title: 7, children: { attached: [null, t('same', 'one x'), t('same', 'two x'), { id: 'r.9', title: 'three x' }, { title: 'four x', labels: 'x', notes: 'x' }] } } as unknown as Topic);
  expect(names(map, 'x')).toEqual(['r.1', 'r.2', 'r.3', 'r.4']);
  for (const query of ['', '  ', '\u0301', '\n']) expect([wordsOf(query), find(map, query)]).toEqual([[], []]);
  expect(find(map, '.*')).toEqual([]);
});

test('a very deep map is read quickly', () => {
  let topic: Topic = { title: 'the end' };
  for (let i = 0; i < 5000; i++) topic = { title: `level ${i}`, children: { attached: [topic] } };
  const start = performance.now();
  const [found] = find(book(topic), 'the end');
  expect(performance.now() - start).toBeLessThan(1000);
  expect(found!.above).toHaveLength(5000);
});
