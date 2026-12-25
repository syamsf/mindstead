import { mkdirSync, readdirSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import type { Topic } from '@mindmap/core';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import { createLibrary } from '../src/library.ts';
import { openStore } from '../src/store.ts';
import { temporaryFolder } from './helpers.ts';

const t = (id: string, title: string, more: Topic = {}, ...attached: Topic[]): Topic => ({ id, title, ...more, ...(attached.length > 0 && { children: { attached } }) });
const mapWith = (...roots: Topic[]) => buildXmind(roots.map((rootTopic, i) => ({ title: `S${i + 1}`, rootTopic })));

async function setUp(files: Record<string, Uint8Array | string>) {
  const root = temporaryFolder();
  const put = (path: string, contents: Uint8Array | string, seconds = 1000) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), contents);
    utimesSync(join(root, path), seconds, seconds);
  };
  Object.entries(files).forEach(([path, contents], i) => put(path, contents, 1000 + i));
  const store = await openStore(root);
  const read = vi.fn(store.read);
  const library = createLibrary({ ...store, read });
  const titles = async (query: string) => (await library.search(query)).found.map(({ title }) => title);
  return { root, put, store, read, library, titles };
}

test('finds topics in every map', async () => {
  const { library } = await setUp({ 'Work/Trip.xmind': mapWith(t('r', 'Trip'), t('q', 'Hotels', {}, t('h', 'Near Berlin'))), 'One.xmind': mapWith(t('o', 'x', {}, t('b', 'Berl\u00edn'))) });
  expect(await library.search('BERLIN')).toEqual({
    found: [
      { path: 'One.xmind', sheet: 1, sheetTitle: null, name: 'b', title: 'Berl\u00edn', above: ['x'], where: 'title', excerpt: null },
      { path: 'Work/Trip.xmind', sheet: 2, sheetTitle: 'S2', name: 'h', title: 'Near Berlin', above: ['Hotels'], where: 'title', excerpt: null },
    ],
    skipped: [],
  });
  expect((await library.search('berlin', path => path.startsWith('Work/'))).found).toHaveLength(1);
});

test('titles come first, then labels, then notes, and then the map changed last', async () => {
  const all = (name: string) => mapWith(t('r', name, {}, t('n', `${name} note`, { notes: { plain: { content: 'word' } } }), t('l', `${name} label`, { labels: ['word'] }), t('t', `${name} word`)));
  const { titles } = await setUp({ 'a.xmind': all('old'), 'b.xmind': all('new') });
  expect(await titles('word')).toEqual(['new word', 'old word', 'new label', 'old label', 'new note', 'old note']);
});

test('reads a map once, also for searches at the same time', async () => {
  const { read, titles } = await setUp({ 'a.xmind': mapWith(t('r', 'one')), 'b.xmind': mapWith(t('r', 'two')) });
  await Promise.all([titles('one'), titles('two')]);
  expect(await titles('one')).toEqual(['one']);
  expect(read).toHaveBeenCalledTimes(2);
});

test('finds new text at once, and the old no longer', async () => {
  const { root, put, titles, read } = await setUp({ 'a.xmind': mapWith(t('r', 'before')) });
  expect(await titles('before')).toEqual(['before']);
  for (const word of ['behind', 'beside', 'beyond']) {
    const { size } = statSync(join(root, 'a.xmind'));
    put('a.xmind', mapWith(t('r', word)));
    expect(statSync(join(root, 'a.xmind')).size).toBe(size);
    expect([await titles(word), await titles('before')]).toEqual([[word], []]);
  }
  expect(read).toHaveBeenCalledTimes(4);
});

test('maps that move, go away, or cannot be read', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { root, library, store, titles } = await setUp({ 'a.xmind': mapWith(t('r', 'one')), 'b.xmind': mapWith(t('r', 'one more')), 'Broken.xmind': 'PK nothing', 'Old.xmind': 'no zip' });
  expect((await library.search('one')).skipped.toSorted()).toEqual(['Broken.xmind', 'Old.xmind']);
  expect((await library.search('one')).found).toHaveLength(2);
  renameSync(join(root, 'a.xmind'), join(root, 'c.xmind'));
  expect((await library.search('one')).found.map(({ path }) => path).toSorted()).toEqual(['b.xmind', 'c.xmind']);
  const late = createLibrary({ ...store, list: async () => ({ folders: [], maps: [{ path: 'gone.xmind', modified: 1, size: 1 }] }) });
  expect(await late.search('one')).toEqual({ found: [], skipped: [] });
  for (const name of readdirSync(root)) if (name.endsWith('.xmind')) unlinkSync(join(root, name));
  expect(await titles('one')).toEqual([]);
  expect(log).not.toHaveBeenCalled();
  log.mockRestore();
});

const task = (content: object): Topic => ({ extensions: [{ provider: 'org.xmind.ui.task', content }] });

test('lists the open tasks of every map, wherever the server is', async () => {
  const due = Date.UTC(2027, 2, 14, 17);
  const { library, store, read, put } = await setUp({
    'Work/Trip.xmind': mapWith(t('r', 'Trip'), t('q', 'Hotels', {}, t('h', 'Book', task({ due, progress: 0.4 })), t('i', 'Done', task({ status: 'done' })))),
    'One.xmind': mapWith(t('o', 'x', {}, { title: 'Call', ...task({ status: 'todo' }) })),
    'Broken.xmind': 'PK nothing',
  });
  const versions = [(await store.versionOf('One.xmind')).version, (await store.versionOf('Work/Trip.xmind')).version];
  const answers = [];
  for (const [zone, offset] of [['UTC', 0], ['Asia/Jakarta', -420]] as const) {
    vi.stubEnv('TZ', zone);
    expect(new Date(due).getTimezoneOffset()).toBe(offset);
    answers.push(await library.tasks(), await createLibrary(store).tasks());
  }
  vi.unstubAllEnvs();
  for (const answer of answers) {
    expect(answer).toEqual({
      tasks: [
        { path: 'One.xmind', version: versions[0], sheet: 1, sheetTitle: null, name: 'r.0', title: 'Call', above: ['x'], task: { status: 'todo' } },
        { path: 'Work/Trip.xmind', version: versions[1], sheet: 2, sheetTitle: 'S2', name: 'h', title: 'Book', above: ['Hotels'], task: { due, progress: 0.4 } },
      ],
      skipped: ['Broken.xmind'],
    });
  }
  // What was read for one question is there for the other.
  const before = read.mock.calls.length;
  await library.search('x');
  expect(read).toHaveBeenCalledTimes(before);
  put('One.xmind', mapWith(t('o', 'x')), 2000);
  expect((await library.tasks()).tasks.map(({ title }) => title)).toEqual(['Book']);
});

test('200 maps are searched quickly, and even more so the next time', async () => {
  const topics = (i: number) => Array.from({ length: 100 }, (_, n) => t(`t${n}`, `Topic no${n}x of map${i}x`, { notes: { plain: { content: 'Some words about it. '.repeat(5) } } }));
  const { titles } = await setUp(Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`${i}.xmind`, mapWith(t('r', 'root', {}, ...topics(i)))])));
  const timed = async (query: string) => {
    const start = performance.now();
    expect(await titles(query)).toHaveLength(1);
    return performance.now() - start;
  };
  const times = [await timed('no99x map199x'), await timed('no98x map199x'), await timed('no97x map199x')];
  console.log('searching 200 maps', times.map(Math.round));
  expect(times[0]).toBeLessThan(2000);
  expect(Math.min(times[1]!, times[2]!)).toBeLessThan(200);
});
