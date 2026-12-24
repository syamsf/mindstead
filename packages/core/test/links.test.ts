import { expect, test } from 'vitest';
import type { Topic, Workbook } from '../src/index.ts';
import { linkToTopic, setLink, unfoldTo } from '../src/edit/links.ts';
import { cleanAddress, linkOf, listTopics, placeOf } from '../src/topic/links.ts';
import { topicAt } from '../src/topic/path.ts';
import { deepFreeze } from './helpers.ts';

const workbook = (...roots: Topic[]): Workbook => deepFreeze({ sheets: roots.map((rootTopic, i) => ({ id: `s${i}`, rootTopic })), entries: {} });
const t = (id: string | undefined, title: string, ...attached: Topic[]): Topic => ({ ...(id && { id }), title, ...(attached.length > 0 && { children: { attached } }) });

test.each([
  ['example.com/a b', 'https://example.com/a%20b'],
  ['  http://example.com ', 'http://example.com'],
  ['HTTPS://Example.com/?q=1#x', 'HTTPS://Example.com/?q=1#x'],
  ['//example.com', 'https://example.com'],
  ['localhost:8080/x', 'https://localhost:8080/x'],
  ['nas', 'https://nas'],
  ['bücher.example/ü', 'https://bücher.example/ü'],
  ['[::1]:80/x', 'https://[::1]:80/x'],
  ['me@example.com', 'mailto:me@example.com'],
  ['mailto:me@example.com?subject=a b', 'mailto:me@example.com?subject=a%20b'],
  ['tel:+49 123', 'tel:+49%20123'],
])('%j is a link to %s', (typed, address) => {
  expect(cleanAddress(typed)).toBe(address);
});

test.each(['', '  ', 'java\nscript:alert(1)', ' javascript:alert(1)', '\u0001javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', 'C:\\x', 'xmind:#1', 'xap:resources/a', 'blob:x', 'https:', 'https://', 'http:/x', 'mailto:', 'some words', 'https://a b/'])(
  '%j is no link that can be used',
  typed => expect(cleanAddress(typed)).toBeNull(),
);

test('tells the kinds of links apart', () => {
  const link = (href: unknown) => linkOf({ href } as Topic);
  expect(link('https://example.com')).toEqual({ kind: 'web', address: 'https://example.com' });
  expect(link('www.example.com')).toEqual({ kind: 'web', address: 'https://www.example.com' });
  expect(link('xmind:#abc')).toEqual({ kind: 'topic', id: 'abc' });
  expect(link('file:///C:/a%20b.txt')).toEqual({ kind: 'file', address: 'file:///C:/a%20b.txt' });
  expect(link('java\tscript:alert(1)')).toEqual({ kind: 'other', address: 'java\tscript:alert(1)' });
  for (const none of ['xap:resources/a.pdf', '', '  ', undefined, 5, null]) expect(link(none)).toBeNull();
});

test('finds topics on every sheet', () => {
  const map = workbook(t('r', 'root', t('a', 'a', t('b', 'b'))), { ...t('q', 'other'), children: { detached: [t('f', 'f', t('g', 'g'))] } });
  expect(placeOf(map, 'b')).toEqual({ sheetIndex: 0, key: 'r.0.0' });
  expect(placeOf(map, 'g')).toEqual({ sheetIndex: 1, key: 'f0.0' });
  expect(placeOf(map, 's1')).toEqual({ sheetIndex: 1, key: 'r' }); // a whole sheet
  expect(placeOf(map, 'gone')).toBeNull();
  expect(listTopics(map).map(({ sheetIndex, key, title, parent }) => [sheetIndex, key, title, parent])).toEqual([
    [0, 'r', 'root', null],
    [0, 'r.0', 'a', 'root'],
    [0, 'r.0.0', 'b', 'a'],
    [1, 'r', 'other', null],
    [1, 'f0', 'f', null],
    [1, 'f0.0', 'g', 'f'],
  ]);
});

test('sets and removes links', () => {
  const sheet = workbook(t('r', 'root', t('a', 'a'), { ...t('b', 'b'), href: 'https://b' })).sheets[0]!;
  const set = setLink(sheet, ['r.0', 'r.1'], 'https://b')!.sheet;
  expect([topicAt(set, 'r.0')!.href, topicAt(set, 'r.1')]).toEqual(['https://b', topicAt(sheet, 'r.1')]);
  expect(topicAt(setLink(set, ['r.0'], null)!.sheet, 'r.0')).toEqual({ id: 'a', title: 'a' });
  expect(setLink(sheet, ['r.0'], null)).toBeNull();
  expect(setLink(sheet, ['r.1'], 'https://b')).toBeNull();
});

test('links to a topic, which gets an id if it has none', () => {
  const map = workbook(t('r', 'root', t('a', 'a')), t('q', 'other', t(undefined, 'nameless'), t('n', 'named')));
  const named = linkToTopic(map, 0, ['r.0'], { sheetIndex: 1, key: 'r.1' })!;
  expect(topicAt(named.sheets[0]!, 'r.0')!.href).toBe('xmind:#n');
  expect(named.sheets[1]).toBe(map.sheets[1]);
  const nameless = linkToTopic(map, 0, ['r.0'], { sheetIndex: 1, key: 'r.0' })!;
  const link = linkOf(topicAt(nameless.sheets[0]!, 'r.0')!) as { id: string };
  expect(placeOf(nameless, link.id)).toEqual({ sheetIndex: 1, key: 'r.0' });
  const same = workbook(t('r', 'root', t('a', 'a'), t(undefined, 'b')));
  const within = linkToTopic(same, 0, ['r.0'], { sheetIndex: 0, key: 'r.1' })!;
  expect(placeOf(within, (linkOf(topicAt(within.sheets[0]!, 'r.0')!) as { id: string }).id)).toEqual({ sheetIndex: 0, key: 'r.1' });
  expect(linkToTopic(map, 0, ['r.0'], { sheetIndex: 1, key: 'r.9' })).toBeNull();
});

test('unfolds everything above a topic, but not the topic itself', () => {
  const folded = (topic: Topic): Topic => ({ ...topic, branch: 'folded' });
  const sheet = workbook(t('r', 'root', folded(t('a', 'a', folded(t('b', 'b', folded(t('c', 'c', t('d', 'd'))))))))).sheets[0]!;
  const { sheet: open, selection } = unfoldTo(sheet, 'r.0.0.0')!;
  expect(['r.0', 'r.0.0', 'r.0.0.0'].map(key => topicAt(open, key)!.branch)).toEqual([undefined, undefined, 'folded']);
  expect(selection).toEqual(['r.0.0.0']);
  expect(unfoldTo(sheet, 'r.0')).toBeNull();
});

test('an address can name a person, but hold no password', () => {
  expect(cleanAddress('https://user@host/')).toBe('https://user@host/');
  expect(cleanAddress('http://first.last%40x@host:8080/a?b')).toBe('http://first.last%40x@host:8080/a?b');
  for (const address of ['https://user:secret@host/', 'https://:secret@host/', 'https://@host/', 'https://a@b@host/', 'https://a\\@host/', 'https://user@', 'https://user@/x']) expect(cleanAddress(address), address).toBeNull();
});
