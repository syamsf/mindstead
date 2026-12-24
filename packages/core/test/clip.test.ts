import { strFromU8, strToU8 } from 'fflate';
import { expect, test } from 'vitest';
import { openXmind, type Sheet, type Topic, type Workbook } from '../src/index.ts';
import { copyTopics, pasteTopics, readTopics, topicsToText, withNewIds } from '../src/edit/clip.ts';
import { rawChildren, topicAt } from '../src/topic/path.ts';
import { deepFreeze, fixture } from './helpers.ts';

const bytes = (text: string) => strToU8(text);
const manifestOf = (wb: Workbook) => JSON.parse(strFromU8(wb.entries['manifest.json']!));
const workbook = (rootTopic: Topic, entries: Workbook['entries'] = {}, relationships?: unknown[]): Workbook =>
  deepFreeze({
    sheets: [{ rootTopic, ...(relationships && { relationships }) }],
    entries: { 'manifest.json': bytes('{"file-entries":{"content.json":{}},"other":1}'), ...entries },
  });
const outline = (topic: Topic): string => {
  const children = rawChildren(topic).map(child => outline(child as Topic));
  return `${topic.title}${children.length > 0 ? `(${children.join(' ')})` : ''}`;
};

test('pastes copies under a topic', () => {
  const wb = workbook({
    title: 'root',
    children: {
      attached: [{ id: 'a', title: 'a', children: { attached: [{ id: 'a0', title: 'a0' }] } }, { id: 'b', title: 'b', branch: 'folded', children: { attached: [{ title: 'b0' }] } }],
      detached: [{ id: 'f', title: 'f', position: { x: 1, y: 1 } }],
    },
  });
  const clip = copyTopics(wb, 0, ['f0', 'r.0.0', 'r.0']);
  expect(clip.topics.map(t => t.title)).toEqual(['a', 'f']);
  const pasted = pasteTopics(wb, 0, 'r.1', clip)!;
  const sheet = pasted.workbook.sheets[0]!;
  expect(outline(sheet.rootTopic)).toBe('root(a(a0) b(b0 a(a0) f))');
  expect(pasted.selection).toEqual(['r.1.1', 'r.1.2']);
  expect(pasted.missing).toEqual([]);
  expect(topicAt(sheet, 'r.1')).not.toHaveProperty('branch');
  expect(topicAt(sheet, 'r.1.2')).not.toHaveProperty('position');
  expect(topicAt(sheet, 'r.1.1')!.id).not.toBe('a');
  expect(topicAt(sheet, 'r.0')).toBe(topicAt(wb.sheets[0]!, 'r.0'));
  expect(pasteTopics(wb, 0, 'r.7', clip)).toBeNull();
  expect(pasteTopics(wb, 0, 'r', { topics: [], relationships: [], resources: {} })).toBeNull();
});

test('the central topic is copied without what only a center can have', () => {
  const wb = workbook({ title: 'root', class: 'topic', structureClass: 'org.xmind.ui.map.clockwise', children: { attached: [{ title: 'a' }], detached: [{ title: 'f' }] } });
  expect(copyTopics(wb, 0, ['r']).topics).toEqual([{ title: 'root', children: { attached: [{ title: 'a' }] } }]);
});

test('copies get new ids, and references inside the copy follow', () => {
  const topic = {
    id: 'a',
    title: 'a',
    href: 'xmind:#b',
    style: { id: 'style', properties: {} },
    labels: ['b'],
    summaries: [{ id: 's', range: '(0,0)', topicId: 't' }],
    boundaries: [{ id: 'n', range: 'master' }],
    children: { attached: [{ id: 'b', title: 'b', href: 'xmind:#elsewhere' }], summary: [{ id: 't', title: 't' }] },
  };
  const source = deepFreeze({ topics: [topic], relationships: [{ id: 'r', end1Id: 'a', end2Id: 'b' }] });
  const copy = withNewIds(source);
  const [a] = copy.topics as [typeof topic];
  const b = a.children.attached[0]!;
  const ids = [a.id, b.id, a.children.summary[0]!.id, a.summaries[0]!.id, a.boundaries[0]!.id, copy.relationships[0]!.id];
  expect(new Set(ids).size).toBe(6);
  for (const id of ids) expect(id).toMatch(/^[0-9a-f-]{36}$/);
  expect(a.href).toBe(`xmind:#${b.id}`);
  expect(b.href).toBe('xmind:#elsewhere');
  expect(a.summaries[0]!.topicId).toBe(a.children.summary[0]!.id);
  expect(copy.relationships[0]).toMatchObject({ end1Id: a.id, end2Id: b.id });
  expect(a.style.id).toBe('style');
  expect([a.title, b.title, a.labels]).toEqual(['a', 'b', ['b']]);
});

test('relationships inside the copied topics come along', () => {
  const root = { title: 'root', children: { attached: [{ id: 'a', children: { attached: [{ id: 'a0' }] } }, { id: 'b' }] } };
  const wb = workbook(root, {}, [{ id: '1', end1Id: 'a', end2Id: 'a0' }, { id: '2', end1Id: 'a', end2Id: 'b' }]);
  const clip = copyTopics(wb, 0, ['r.0']);
  expect(clip.relationships).toEqual([{ id: '1', end1Id: 'a', end2Id: 'a0' }]);
  const { workbook: next } = pasteTopics(wb, 0, 'r.1', clip)!;
  const relationships = next.sheets[0]!.relationships as { end1Id: string; end2Id: string }[];
  expect(relationships).toHaveLength(3);
  expect(relationships[2]).toMatchObject({ end1Id: topicAt(next.sheets[0]!, 'r.1.0')!.id, end2Id: topicAt(next.sheets[0]!, 'r.1.0.0')!.id });
  const plain = pasteTopics(workbook({ title: 'x' }), 0, 'r', copyTopics(wb, 0, ['r.1']))!;
  expect(plain.workbook.sheets[0]).not.toHaveProperty('relationships');
});

const withFiles: Topic = {
  title: 'root',
  children: {
    attached: [
      {
        title: 'a',
        href: 'xap:resources/my file.txt',
        image: { src: 'xap:resources/pic.png' },
        notes: { realHTML: { content: '<p><img src="xap:resources/note.png"></p>' } },
      },
    ],
  },
};
const files = { 'resources/my file.txt': bytes('T'), 'resources/pic.png': bytes('P'), 'resources/note.png': bytes('N') };

test('files travel with the topics that use them', () => {
  const clip = copyTopics(workbook(withFiles, { ...files, 'resources/unused.png': bytes('U') }), 0, ['r.0']);
  expect(clip.resources).toEqual(files);
  const { workbook: next, missing } = pasteTopics(workbook({ title: 'other' }), 0, 'r', clip)!;
  expect(missing).toEqual([]);
  expect(next.entries).toMatchObject(files);
  expect(manifestOf(next)).toEqual({
    'file-entries': { 'content.json': {}, 'resources/my file.txt': {}, 'resources/pic.png': {}, 'resources/note.png': {} },
    other: 1,
  });
});

test('a file name that is taken by another file is changed', () => {
  const clip = copyTopics(workbook(withFiles, files), 0, ['r.0']);
  const { workbook: next } = pasteTopics(workbook({ title: 'other' }, { 'resources/pic.png': bytes('different'), 'resources/note.png': bytes('N') }), 0, 'r', clip)!;
  const pasted = topicAt(next.sheets[0]!, 'r.0')!;
  const name = (pasted.image as { src: string }).src.slice('xap:'.length);
  expect(name).toMatch(/^resources\/[0-9a-f-]{36}\.png$/);
  expect(next.entries[name]).toEqual(bytes('P'));
  expect(next.entries['resources/pic.png']).toEqual(bytes('different'));
  expect(JSON.stringify(pasted.notes)).toContain('xap:resources/note.png');
});

test('says which files are missing', () => {
  const clip = { ...copyTopics(workbook(withFiles, files), 0, ['r.0']), resources: { 'resources/note.png': bytes('N') } };
  const there = workbook({ title: 'other' }, { 'resources/pic.png': bytes('P') });
  expect(pasteTopics(there, 0, 'r', clip)!.missing).toEqual(['resources/my file.txt']);
});

test('unsafe file names are ignored', () => {
  const clip = {
    topics: [{ title: 'x' }],
    relationships: [],
    resources: Object.fromEntries(['../evil', 'resources/..', 'resources/a/b', 'resources/a\\b', 'content.json', 'resources/'].map(name => [name, bytes('!')])),
  };
  const { workbook: next } = pasteTopics(workbook({ title: 'r' }), 0, 'r', clip)!;
  expect(Object.keys(next.entries)).toEqual(['manifest.json']);
});

test('an unreadable manifest is left alone', () => {
  const clip = copyTopics(workbook(withFiles, files), 0, ['r.0']);
  for (const broken of ['{oops', '[]', '{"file-entries":5}']) {
    const { workbook: next } = pasteTopics(workbook({ title: 'r' }, { 'manifest.json': bytes(broken) }), 0, 'r', clip)!;
    expect(strFromU8(next.entries['manifest.json']!)).toBe(broken);
    expect(next.entries['resources/pic.png']).toBeDefined();
  }
});

test('reads indented text', () => {
  const read = (text: string) => readTopics(text).topics.map(outline).join(' + ');
  expect(read('a\n\tb\n\t\tc\n\td\ne')).toBe('a(b(c) d) + e');
  expect(read('a\n  b\n    c\n  d\r\ne')).toBe('a(b(c) d) + e');
  expect(read('- a\n    * b\n\n    • c d  \n')).toBe('a(b c d)');
  expect(read('a\n\t\t\tb\n\tc')).toBe('a(b c)');
  expect(read('\t\ta\n\t\t\tb\n\tc')).toBe('a(b) + c');
  expect(read('  \n\n')).toBe('');
  expect(read('-5 degrees')).toBe('-5 degrees');
  expect(readTopics('a').topics[0]).toEqual({ id: expect.any(String), title: 'a' });
  expect(readTopics('x\n'.repeat(6000)).topics).toHaveLength(5000);
});

test('writes topics as indented text and reads them back', () => {
  const topics: Topic[] = [{ title: 'a', children: { attached: [{ title: 'two\nlines', children: { attached: [{ title: 'c' }] } }, { title: 'd' }] } }, { title: 'e' }];
  expect(topicsToText(topics)).toBe('a\n\ttwo lines\n\t\tc\n\td\ne');
  expect(readTopics(topicsToText(topics)).topics.map(outline)).toEqual(['a(two lines(c) d)', 'e']);
});

test('copies a real branch between real files', () => {
  const from = openXmind(fixture('xmind-2026'));
  const to = openXmind(fixture('xmind-zen'));
  const { workbook: next, missing } = pasteTopics(to, 1, 'r', copyTopics(from, 0, ['r']))!;
  expect(missing).toEqual([]);
  expect((next.sheets as Sheet[])[0]).toBe(to.sheets[0]);
  expect(Object.keys(next.entries).length).toBeGreaterThan(Object.keys(to.entries).length);
});

test('long runs of spaces do not take long', () => {
  const spaces = ' '.repeat(40_000);
  const start = performance.now();
  expect(readTopics(`a${spaces}b${spaces}`).topics[0]!.title).toBe(`a${spaces}b`);
  expect(topicsToText([{ title: `a${spaces}b` }])).toBe(`a${spaces}b`);
  expect(performance.now() - start).toBeLessThan(200);
});

test('every kind of line end separates topics', () => {
  expect(readTopics('one\nfirst\u2028second\u2029third\r\nfour').topics.map(topic => topic.title)).toEqual(['one', 'first', 'second', 'third', 'four']);
  expect(topicsToText([{ title: 'one \r\n two\u2028three' }])).toBe('one two three');
});

test('text for more than 5,000 topics says that it was cut', () => {
  const lines = (count: number) => Array.from({ length: count }, (_, i) => `t${i}`).join('\n');
  expect(readTopics(`${lines(5_000)}\n \n`)).toMatchObject({ topics: { length: 5_000 }, isCut: false });
  const { topics, isCut } = readTopics(lines(5_001));
  expect([topics.length, isCut]).toEqual([5_000, true]);
  expect(readTopics('x'.repeat(1_000_001)).isCut).toBe(true);
});
