import { chmodSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import { openXmind, saveXmind, updateOf } from '@mindmap/core';
import { buildXmind, fixture } from '../../../packages/core/test/helpers.ts';
import { openStore, StoreError } from '../src/store.ts';
import { mapOf, temporaryFolder } from './helpers.ts';

async function setUp(files: Record<string, Uint8Array | string> = {}) {
  const root = temporaryFolder();
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  const clock = { now: new Date('2026-12-23T10:00:00Z') };
  const store = await openStore(root, () => clock.now);
  const titleIn = (path: string) => openXmind(new Uint8Array(readFileSync(join(root, path)))).sheets[0]!.rootTopic.title;
  const filesIn = (path: string) => (existsSync(join(root, path)) ? readdirSync(join(root, path)).sort() : []);
  const leftovers = () => readdirSync(root, { recursive: true }).filter(name => String(name).endsWith('.mindmap-tmp'));
  return { root, clock, store, titleIn, filesIn, leftovers };
}
const code = (expected: string) => expect.objectContaining({ code: expected });
const paths = (list: { path: string }[]) => list.map(map => map.path).sort();

test('lists maps and folders, and nothing else', async () => {
  const { root, store } = await setUp({
    'Plan.xmind': mapOf('a'),
    'Work/Deep/OLD.XMIND': mapOf('b'),
    'Work/notes.txt': 'x',
    '.hidden.xmind': mapOf('c'),
    '.git/x.xmind': mapOf('d'),
    'outside.txt': 'x',
  });
  mkdirSync(join(root, 'Empty'));
  symlinkSync(join(root, 'Work'), join(root, 'Linked'));
  symlinkSync(join(root, 'Plan.xmind'), join(root, 'Linked.xmind'));
  utimesSync(join(root, 'Plan.xmind'), 1000, 1000);
  const { folders, maps } = await store.list();
  expect(folders.sort()).toEqual(['Empty', 'Work', 'Work/Deep']);
  expect(paths(maps)).toEqual(['Plan.xmind', 'Work/Deep/OLD.XMIND']);
  expect(maps.find(map => map.path === 'Plan.xmind')).toEqual({ path: 'Plan.xmind', modified: 1_000_000, size: mapOf('a').length });
});

test('a file added by hand appears', async () => {
  const { root, store } = await setUp();
  writeFileSync(join(root, 'New.xmind'), mapOf('a'));
  expect(paths((await store.list()).maps)).toEqual(['New.xmind']);
});

test('reads and saves', async () => {
  const { root, store, titleIn, leftovers } = await setUp({ 'Work/Plan.xmind': mapOf('one') });
  chmodSync(join(root, 'Work/Plan.xmind'), 0o640);
  const { bytes, version } = await store.read('Work/Plan.xmind');
  expect(bytes).toEqual(mapOf('one'));
  const next = await store.save('Work/Plan.xmind', mapOf('two'), version);
  expect(next).not.toBe(version);
  expect(titleIn('Work/Plan.xmind')).toBe('two');
  expect((await store.read('Work/Plan.xmind')).version).toBe(next);
  expect(statSync(join(root, 'Work/Plan.xmind')).mode & 0o777).toBe(0o640);
  expect(leftovers()).toEqual([]);
});

test('an update changes only what is in it', async () => {
  const film = new Uint8Array(50_000).fill(7);
  const { root, store, leftovers, filesIn } = await setUp({ 'Plan.xmind': buildXmind([{ rootTopic: { title: 'one' } }], { 'resources/film.bin': film }) });
  const { bytes, version } = await store.read('Plan.xmind');
  const saved = openXmind(bytes);
  const next = { sheets: [{ rootTopic: { title: 'two' } }], entries: { ...saved.entries, new: new Uint8Array([1]) } };
  const update = updateOf(next, saved)!;
  const newVersion = await store.update('Plan.xmind', update, version);
  expect(openXmind(new Uint8Array(readFileSync(join(root, 'Plan.xmind'))))).toEqual(next);
  expect((await store.read('Plan.xmind')).version).toBe(newVersion);
  expect(filesIn('.mindmap/versions/Plan.xmind')).toHaveLength(1);
  await expect(store.update('Plan.xmind', update, version)).rejects.toEqual(code('conflict'));
  await expect(store.update('No.xmind', update, version)).rejects.toEqual(code('missing'));
  await expect(store.update('Plan.xmind', saveXmind(next), newVersion)).rejects.toEqual(code('not-a-map'));
  await expect(store.update('Plan.xmind', update.subarray(0, -1), newVersion)).rejects.toEqual(code('not-a-map'));
  expect((await store.read('Plan.xmind')).version).toBe(newVersion);
  expect(leftovers()).toEqual([]);
});

test('a version depends on the contents only', async () => {
  const { root, store } = await setUp({ 'Plan.xmind': mapOf('one') });
  const { version } = await store.read('Plan.xmind');
  utimesSync(join(root, 'Plan.xmind'), 5, 5);
  expect((await store.read('Plan.xmind')).version).toBe(version);
});

test('never overwrites a file that changed or brings back one that is gone', async () => {
  const { root, store, titleIn, filesIn, leftovers } = await setUp({ 'Plan.xmind': mapOf('one') });
  const { version } = await store.read('Plan.xmind');
  writeFileSync(join(root, 'Plan.xmind'), mapOf('other'));
  await expect(store.save('Plan.xmind', mapOf('mine'), version)).rejects.toEqual(code('conflict'));
  expect(titleIn('Plan.xmind')).toBe('other');
  unlinkSync(join(root, 'Plan.xmind'));
  await expect(store.save('Plan.xmind', mapOf('mine'), version)).rejects.toEqual(code('missing'));
  expect(filesIn('.')).toEqual(['.mindmap']);
  expect(leftovers()).toEqual([]);
});

test('never replaces a map with something else', async () => {
  const { store, titleIn } = await setUp({ 'Plan.xmind': mapOf('one') });
  const { version } = await store.read('Plan.xmind');
  for (const bytes of [new Uint8Array(), new Uint8Array([1, 2, 3]), mapOf('two').subarray(0, -30), fixture('xmind-8')]) {
    await expect(store.save('Plan.xmind', bytes, version)).rejects.toEqual(code('not-a-map'));
    await expect(store.create('Other.xmind', bytes)).rejects.toEqual(code('not-a-map'));
  }
  expect(titleIn('Plan.xmind')).toBe('one');
});

test('of two saves at once, one is a conflict', async () => {
  const { store } = await setUp({ 'Plan.xmind': mapOf('one') });
  const { version } = await store.read('Plan.xmind');
  const results = await Promise.allSettled(['a', 'b'].map(title => store.save('Plan.xmind', mapOf(title), version)));
  expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(results.find(result => result.status === 'rejected')!.reason).toEqual(code('conflict'));
});

test('keeps an earlier version at most once an hour', async () => {
  const { store, clock, filesIn, titleIn } = await setUp({ 'Plan.xmind': mapOf('0') });
  const start = clock.now.getTime();
  let { version } = await store.read('Plan.xmind');
  for (const [i, minutes] of [0, 30, 61, 200].entries()) {
    clock.now = new Date(start + minutes * 60_000);
    version = await store.save('Plan.xmind', mapOf(String(i + 1)), version);
  }
  const copies = filesIn('.mindmap/versions/Plan.xmind');
  expect(copies.map(name => titleIn(`.mindmap/versions/Plan.xmind/${name}`))).toEqual(['0', '2', '3']);
  expect(copies[0]).toBe('2026-12-23T10-00-00.000Z.xmind');
});

test('keeps one for each hour of a day, and then one for each day', async () => {
  const { store, clock, filesIn, titleIn } = await setUp({ 'Plan.xmind': mapOf('0') });
  let { version } = await store.read('Plan.xmind');
  for (let i = 1; i <= 50; i++) {
    clock.now = new Date(clock.now.getTime() + 3_600_000);
    version = await store.save('Plan.xmind', mapOf(String(i)), version);
  }
  // The copy made at 12:00 on 25 December is version 49, and the last one on the 23rd is version 12.
  const copies = filesIn('.mindmap/versions/Plan.xmind');
  expect(copies.map(name => titleIn(`.mindmap/versions/Plan.xmind/${name}`))).toEqual(['12', ...Array.from({ length: 24 }, (_, i) => String(i + 26))]);
});

test('a taken name gets a number', async () => {
  const { store, titleIn } = await setUp();
  const made = [];
  for (const title of ['a', 'b', 'c']) made.push((await store.create('Plan.xmind', mapOf(title))).path);
  expect(made).toEqual(['Plan.xmind', 'Plan 2.xmind', 'Plan 3.xmind']);
  expect(titleIn('Plan 2.xmind')).toBe('b');
  expect([await store.duplicate('Plan 2.xmind'), await store.duplicate('Plan 2.xmind')]).toEqual(['Plan 2 copy.xmind', 'Plan 2 copy 2.xmind']);
  expect(titleIn('Plan 2 copy 2.xmind')).toBe('b');
});

test('many maps made at once all get a name', async () => {
  const { store } = await setUp();
  const made = await Promise.all(Array.from({ length: 20 }, (_, i) => store.create('Plan.xmind', mapOf(String(i)))));
  expect(new Set(made.map(map => map.path)).size).toBe(20);
  expect((await store.list()).maps).toHaveLength(20);
  expect((await store.read(made[7]!.path)).version).toBe(made[7]!.version);
});

test('makes folders', async () => {
  const { store } = await setUp();
  await store.createFolder('Work');
  await store.createFolder('Work/Deep');
  expect((await store.list()).folders.sort()).toEqual(['Work', 'Work/Deep']);
  await expect(store.createFolder('Work')).rejects.toEqual(code('exists'));
  await expect(store.createFolder('No/Deep')).rejects.toEqual(code('missing'));
  await expect(store.createFolder('Work.xmind')).rejects.toEqual(code('bad-path'));
  await expect(store.create('No/Plan.xmind', mapOf('a'))).rejects.toEqual(code('missing'));
});

test('moves and renames maps, with their earlier versions', async () => {
  const { store, clock, filesIn, titleIn } = await setUp({ 'Plan.xmind': mapOf('one'), 'Taken.xmind': mapOf('t') });
  await store.save('Plan.xmind', mapOf('two'), (await store.read('Plan.xmind')).version);
  await store.save('Taken.xmind', mapOf('t2'), (await store.read('Taken.xmind')).version);
  await store.createFolder('Work');
  await expect(store.move('Plan.xmind', 'Taken.xmind')).rejects.toEqual(code('exists'));
  await expect(store.move('Plan.xmind', 'Plan.txt')).rejects.toEqual(code('bad-path'));
  await expect(store.move('Plan.xmind', 'No/Plan.xmind')).rejects.toEqual(code('missing'));
  await expect(store.move('Gone.xmind', 'x.xmind')).rejects.toEqual(code('missing'));
  await store.move('Plan.xmind', 'Work/plan.xmind');
  expect(titleIn('Work/plan.xmind')).toBe('two');
  expect(filesIn('.mindmap/versions/Work/plan.xmind')).toHaveLength(1);
  await store.move('Work/plan.xmind', 'Work/Plan.xmind');
  expect(filesIn('.mindmap/versions/Work/Plan.xmind')).toHaveLength(1);

  // The versions of a map that once had this name are kept too.
  await store.trash('Taken.xmind');
  clock.now = new Date(clock.now.getTime() + 60_000);
  await store.create('Taken.xmind', mapOf('again'));
  await store.move('Taken.xmind', 'Work/Plan 2.xmind');
  await store.move('Work/Plan.xmind', 'Taken.xmind');
  expect(titleIn('Taken.xmind')).toBe('two');
});

test('joins the earlier versions of two maps that had the same name', async () => {
  const { root, store, clock, filesIn } = await setUp({ 'A.xmind': mapOf('a'), 'B.xmind': mapOf('b') });
  await store.save('A.xmind', mapOf('a2'), (await store.read('A.xmind')).version);
  clock.now = new Date(clock.now.getTime() + 60_000);
  await store.save('B.xmind', mapOf('b2'), (await store.read('B.xmind')).version);
  unlinkSync(join(root, 'B.xmind')); // by another program
  await store.move('A.xmind', 'B.xmind');
  expect(filesIn('.mindmap/versions/B.xmind')).toHaveLength(2);
  expect(filesIn('.mindmap/versions/A.xmind')).toEqual([]);
});

test('moves folders with everything in them', async () => {
  const { store, titleIn, filesIn } = await setUp({ 'Work/Deep/Plan.xmind': mapOf('one'), 'Home/x.txt': 'x' });
  await store.save('Work/Deep/Plan.xmind', mapOf('two'), (await store.read('Work/Deep/Plan.xmind')).version);
  await expect(store.move('Work', 'Work/Deep/Work')).rejects.toEqual(code('bad-path'));
  await expect(store.move('Work', 'Home')).rejects.toEqual(code('exists'));
  await expect(store.move('Work', 'Work.xmind')).rejects.toEqual(code('bad-path'));
  await store.move('Work', 'Home/Job');
  expect(titleIn('Home/Job/Deep/Plan.xmind')).toBe('two');
  expect(filesIn('.mindmap/versions/Home/Job/Deep/Plan.xmind')).toHaveLength(1);
});

test('deleting moves to the trash, twice if needed', async () => {
  const { store, titleIn, filesIn } = await setUp({ 'Work/Plan.xmind': mapOf('one') });
  await store.trash('Work/Plan.xmind');
  await store.create('Work/Plan.xmind', mapOf('two'));
  await store.trash('Work');
  expect(await store.list()).toEqual({ folders: [], maps: [] });
  const times = filesIn('.mindmap/trash');
  expect(times).toEqual(['2026-12-23T10-00-00.000Z', '2026-12-23T10-00-00.000Z 2']);
  expect(times.map(time => titleIn(`.mindmap/trash/${time}/Work/Plan.xmind`))).toEqual(['one', 'two']);
});

test('nothing outside the folder can be reached', async () => {
  const { root, store } = await setUp({ 'Plan.xmind': mapOf('one'), '.mindmap/x.xmind': mapOf('x') });
  const outside = temporaryFolder();
  writeFileSync(join(outside, 'x.xmind'), mapOf('secret'));
  symlinkSync(outside, join(root, 'Linked'));
  symlinkSync(join(outside, 'x.xmind'), join(root, 'Linked.xmind'));
  const escape = join('..', outside.split('/').at(-1)!, 'x.xmind');
  const bad = ['../x.xmind', escape, '/etc/x.xmind', join(outside, 'x.xmind'), 'a/../../x.xmind', '.mindmap/x.xmind', 'Linked/x.xmind', 'Linked.xmind'];
  const refused = expect.objectContaining({ code: expect.stringMatching(/^(bad-path|missing|exists)$/) });
  for (const path of bad) {
    for (const attempt of [
      () => store.read(path),
      () => store.save(path, mapOf('evil'), 'x'),
      () => store.duplicate(path),
      () => store.move(path, 'Mine.xmind'),
      () => store.move('Plan.xmind', path),
      () => store.trash(path),
      () => store.thumbnail(path),
      () => store.createFolder(path.replace('.xmind', '')),
    ]) {
      await expect(attempt()).rejects.toEqual(refused);
    }
    if (path !== 'Linked.xmind') await expect(store.create(path, mapOf('evil'))).rejects.toEqual(refused);
  }
  await store.create('Linked.xmind', mapOf('beside'));
  expect(readdirSync(outside)).toEqual(['x.xmind']);
  expect(readFileSync(join(outside, 'x.xmind'))).toEqual(Buffer.from(mapOf('secret')));
});

test('a failed save leaves everything as it was', async () => {
  const { root, store, titleIn, leftovers } = await setUp({ 'Work/Plan.xmind': mapOf('one') });
  const { version } = await store.read('Work/Plan.xmind');
  chmodSync(join(root, 'Work'), 0o555);
  try {
    const error = await store.save('Work/Plan.xmind', mapOf('two'), version).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(StoreError);
  } finally {
    chmodSync(join(root, 'Work'), 0o755);
  }
  // Fails after the new file was already written.
  chmodSync(join(root, '.mindmap'), 0o555);
  try {
    await expect(store.save('Work/Plan.xmind', mapOf('two'), version)).rejects.toThrow();
  } finally {
    chmodSync(join(root, '.mindmap'), 0o755);
  }
  expect(titleIn('Work/Plan.xmind')).toBe('one');
  expect(leftovers()).toEqual([]);
  await store.save('Work/Plan.xmind', mapOf('two'), version); // and the store goes on working
});

test('removes what a crash left behind, and nothing else', async () => {
  const { root } = await setUp({ 'Work/.0123456789abcdef.mindmap-tmp': 'half', 'Work/mine.mindmap-tmp': 'keep' });
  expect(readdirSync(join(root, 'Work'))).toEqual(['mine.mindmap-tmp']);
});

test('says at the start when the folder cannot be used', async () => {
  const root = temporaryFolder();
  await expect(openStore(join(root, 'none'))).rejects.toThrow();
  chmodSync(root, 0o555);
  await expect(openStore(root)).rejects.toThrow();
});

test('draws pictures', async () => {
  const { store } = await setUp({ 'Plan.xmind': mapOf('one'), 'old.xmind': fixture('xmind-8'), 'bad.xmind': 'x' });
  expect(await store.thumbnail('Plan.xmind')).toContain('>one</tspan>');
  await expect(store.thumbnail('old.xmind')).rejects.toEqual(code('not-a-map'));
  await expect(store.thumbnail('bad.xmind')).rejects.toEqual(code('not-a-map'));
});

test('a file that cannot be read can still be fetched, renamed and deleted', async () => {
  const { store } = await setUp({ 'old.xmind': fixture('xmind-8') });
  expect((await store.read('old.xmind')).bytes).toEqual(fixture('xmind-8'));
  await store.move('old.xmind', 'older.xmind');
  expect(await store.duplicate('older.xmind')).toBe('older copy.xmind');
  await store.trash('older.xmind');
});

test('drawing pictures does not hold up anything else', async () => {
  const many = { rootTopic: { title: 'root', children: { attached: Array.from({ length: 4000 }, (_, i) => ({ title: `Topic ${i}` })) } } };
  const { store } = await setUp({ 'Big.xmind': buildXmind([many]) });
  await store.thumbnail('Big.xmind');
  const start = performance.now();
  let last = start;
  let longestGap = 0;
  let isDrawing = true;
  const tick = () => {
    const now = performance.now();
    longestGap = Math.max(longestGap, now - last);
    last = now;
    if (isDrawing) setImmediate(tick);
  };
  tick();
  await Promise.all([1, 2, 3].map(() => store.thumbnail('Big.xmind')));
  isDrawing = false;
  expect(longestGap).toBeLessThan((performance.now() - start) / 6); // one of them takes a third
});

test('pictures that nobody waits for any more are not drawn', async () => {
  const { store } = await setUp({ 'Plan.xmind': mapOf('one') });
  expect(await store.thumbnail('Plan.xmind', () => false)).toBeNull();
  expect(await store.thumbnail('Plan.xmind', () => true)).toContain('>one</tspan>');
});

test('one folder that cannot be entered does not hide the rest', async () => {
  const { root, store } = await setUp({ 'Plan.xmind': mapOf('a'), 'Locked/x.xmind': mapOf('b') });
  chmodSync(join(root, 'Locked'), 0o444);
  expect(paths((await store.list()).maps)).toEqual(['Plan.xmind']);
  chmodSync(join(root, 'Locked'), 0o755);
});

test('a new map does not inherit the safety copies of a deleted one', async () => {
  const { clock, store, filesIn } = await setUp({ 'Work/Plan.xmind': mapOf('old') });
  const change = async (title: string) => store.save('Work/Plan.xmind', mapOf(title), (await store.read('Work/Plan.xmind')).version);
  await change('old 2');
  await store.trash('Work/Plan.xmind');
  expect(filesIn('.mindmap/trash/2026-12-23T10-00-00.000Z/.versions/Work/Plan.xmind')).toHaveLength(1);
  clock.now = new Date('2026-12-23T10:20:00Z');
  await store.create('Work/Plan.xmind', mapOf('new'));
  await change('new 2');
  expect(filesIn('.mindmap/versions/Work/Plan.xmind')).toEqual(['2026-12-23T10-20-00.000Z.xmind']);
  await store.trash('Work');
  expect(filesIn('.mindmap/versions')).toEqual([]);
});

test('a map with the longest name can be duplicated, and a longer name is refused as such', async () => {
  const longest = `${'a'.repeat(249)}.xmind`;
  const { store } = await setUp({ [longest]: mapOf('a') });
  const copies = [await store.duplicate(longest), await store.duplicate(longest)];
  expect(copies).toEqual([`${'a'.repeat(244)} copy.xmind`, `${'a'.repeat(242)} copy 2.xmind`]);
  expect((await store.create(longest, mapOf('b'))).path).toBe(`${'a'.repeat(247)} 2.xmind`);
  await expect(store.create(`a${longest}`, mapOf('b'))).rejects.toEqual(code('too-long'));
  await expect(store.move(longest, `a${longest}`)).rejects.toEqual(code('too-long'));
  await expect(store.createFolder('a'.repeat(256))).rejects.toEqual(code('too-long'));
});

const COPIES = '.mindmap/versions/Plan.xmind/agents';
const to = (title: string) => () => ({ bytes: mapOf(title), result: title });

test('a change by an agent keeps a copy each time, the last 20', async () => {
  const { store, clock, filesIn, titleIn, leftovers } = await setUp({ 'Plan.xmind': mapOf('0') });
  let { version } = await store.read('Plan.xmind');
  version = await store.save('Plan.xmind', mapOf('1'), version);
  for (let i = 2; i <= 26; i++) {
    if (i % 3 === 0) clock.now = new Date(clock.now.getTime() + 1000); // the others are in the same millisecond
    const changed = await store.change('Plan.xmind', version, to(String(i)));
    expect(changed.result).toBe(String(i));
    expect(changed.version).toBe((await store.read('Plan.xmind')).version);
    version = changed.version;
  }
  expect(titleIn('Plan.xmind')).toBe('26');
  expect(filesIn(COPIES).map(name => titleIn(`${COPIES}/${name}`))).toEqual(Array.from({ length: 20 }, (_, i) => String(i + 6)));
  expect(filesIn('.mindmap/versions/Plan.xmind')).toEqual(['2026-12-23T10-00-00.000Z.xmind', 'agents']);
  expect(leftovers()).toEqual([]);
});

test('a change by an agent that is not possible changes nothing', async () => {
  const { root, store, titleIn, filesIn, leftovers } = await setUp({ 'Plan.xmind': mapOf('one') });
  const { version } = await store.read('Plan.xmind');
  let calls = 0;
  await expect(store.change('Plan.xmind', 'old', () => ({ bytes: mapOf('x'), result: calls++ }))).rejects.toEqual(code('conflict'));
  expect(calls).toBe(0);
  await expect(store.change('Plan.xmind', version, () => { throw new Error('no'); })).rejects.toThrow('no');
  await expect(store.change('Plan.xmind', version, () => ({ bytes: new Uint8Array([1]), result: 0 }))).rejects.toEqual(code('not-a-map'));
  await expect(store.change('Gone.xmind', version, to('x'))).rejects.toEqual(code('missing'));
  expect(filesIn(COPIES)).toEqual([]);

  const [one, two] = await Promise.allSettled([store.change('Plan.xmind', version, to('two')), store.change('Plan.xmind', version, to('three'))]);
  expect([one!.status, two!.status]).toEqual(['fulfilled', 'rejected']);
  expect((two as PromiseRejectedResult).reason).toEqual(code('conflict'));

  const next = (await store.read('Plan.xmind')).version;
  chmodSync(join(root, COPIES), 0o555);
  try {
    await expect(store.change('Plan.xmind', next, to('four'))).rejects.toThrow();
  } finally {
    chmodSync(join(root, COPIES), 0o755);
  }
  expect(titleIn('Plan.xmind')).toBe('two');
  expect(leftovers()).toEqual([]);
});

test('nothing is written if a change makes no difference', async () => {
  const { store, filesIn } = await setUp({ 'Plan.xmind': mapOf('one') });
  const { version } = await store.read('Plan.xmind');
  expect(await store.change('Plan.xmind', version, bytes => ({ bytes, result: 1 }))).toEqual({ version, result: 1 });
  expect(filesIn(COPIES)).toEqual([]);
});

test('copies made for agents go along', async () => {
  const { store, filesIn } = await setUp({ 'Plan.xmind': mapOf('one') });
  await store.change('Plan.xmind', (await store.read('Plan.xmind')).version, to('two'));
  await store.move('Plan.xmind', 'New.xmind');
  expect(filesIn('.mindmap/versions/New.xmind/agents')).toHaveLength(1);
  await store.trash('New.xmind');
  expect(filesIn('.mindmap/trash/2026-12-23T10-00-00.000Z/.versions/New.xmind/agents')).toHaveLength(1);
});

test('the version of a file that is still the same is remembered', async () => {
  const { root, store } = await setUp({ 'Plan.xmind': mapOf('one'), 'b.xmind': mapOf('two') });
  const { version } = await store.read('Plan.xmind');
  const size = mapOf('one').length;
  expect(await store.versionOf('Plan.xmind')).toEqual({ version, size });
  // Just after a file was written, another change could have the same time, so nothing is remembered yet.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 10_000 });
  await store.versionOf('Plan.xmind');
  const spy = vi.spyOn(fs, 'readFile');
  syncBuiltinESMExports();
  onTestFinished(() => {
    vi.useRealTimers();
    spy.mockRestore();
    syncBuiltinESMExports();
  });
  for (let i = 0; i < 100; i++) expect((await store.versionOf('Plan.xmind')).version).toBe(version);
  expect(spy).not.toHaveBeenCalled();
  await store.read('Plan.xmind');
  expect(spy).toHaveBeenCalledOnce();

  // Another program puts something of the same size there, with the same time.
  const { mtime } = statSync(join(root, 'Plan.xmind'));
  writeFileSync(join(root, 'Plan.xmind'), mapOf('two'));
  utimesSync(join(root, 'Plan.xmind'), mtime, mtime);
  expect(mapOf('two').length).toBe(size);
  expect(await store.versionOf('Plan.xmind')).toEqual({ version: (await store.read('b.xmind')).version, size });
  await expect(store.versionOf('Gone.xmind')).rejects.toEqual(code('missing'));
  await store.trash('Plan.xmind');
  await expect(store.versionOf('Plan.xmind')).rejects.toEqual(code('missing'));
});

test('a change by the owner goes on from whatever is there', async () => {
  const { store, clock, filesIn, titleIn, leftovers } = await setUp({ 'Plan.xmind': mapOf('0') });
  const first = (await store.read('Plan.xmind')).version;
  const seen: string[] = [];
  const add = (letter: string) => (bytes: Uint8Array, version: string) => {
    seen.push(version);
    const before = openXmind(bytes).sheets[0]!.rootTopic.title!;
    return { bytes: mapOf(before + letter), result: before };
  };
  const [one, two] = await Promise.all([store.amend('Plan.xmind', add('a')), store.amend('Plan.xmind', add('b'))]);
  expect([one.result, two.result, titleIn('Plan.xmind')]).toEqual(['0', '0a', '0ab']);
  expect(seen).toEqual([first, one.version]);
  expect(two.version).toBe((await store.read('Plan.xmind')).version);
  // The copies are those of any other save: one an hour, and none for agents.
  expect(filesIn('.mindmap/versions/Plan.xmind')).toEqual(['2026-12-23T10-00-00.000Z.xmind']);
  clock.now = new Date(clock.now.getTime() + 3_600_000);
  await store.amend('Plan.xmind', add('c'));
  expect(filesIn('.mindmap/versions/Plan.xmind')).toHaveLength(2);

  const { version } = await store.read('Plan.xmind');
  expect(await store.amend('Plan.xmind', bytes => ({ bytes, result: 1 }))).toEqual({ version, result: 1 });
  await expect(store.amend('Plan.xmind', () => { throw new Error('no'); })).rejects.toThrow('no');
  await expect(store.amend('Plan.xmind', () => ({ bytes: new Uint8Array([1]), result: 0 }))).rejects.toEqual(code('not-a-map'));
  await expect(store.amend('Gone.xmind', add('x'))).rejects.toEqual(code('missing'));
  expect([(await store.read('Plan.xmind')).version, leftovers()]).toEqual([version, []]);
});

const VERSIONS = '.mindmap/versions/Plan.xmind';

test('lists the earlier versions, newest first', async () => {
  const { root, store, clock } = await setUp({ 'Plan.xmind': mapOf('0') });
  let { version } = await store.read('Plan.xmind');
  expect(await store.versions('Plan.xmind')).toEqual([]);
  version = await store.save('Plan.xmind', mapOf('1'), version);
  clock.now = new Date('2026-12-23T10:05:00Z');
  ({ version } = await store.change('Plan.xmind', version, to('2')));
  clock.now = new Date('2026-12-23T12:00:00Z');
  await store.save('Plan.xmind', mapOf('3'), version);
  for (const name of ['mine.xmind', '2026-12-23T10-00-00.000Z copy.xmind', '2026-99-23T10-00-00.000Z.xmind', '2026-12-23T10-00-00.000Z.txt']) writeFileSync(join(root, VERSIONS, name), 'x');
  mkdirSync(join(root, VERSIONS, '2026-12-20T10-00-00.000Z.xmind'));
  symlinkSync(join(root, 'Plan.xmind'), join(root, VERSIONS, '2026-12-21T10-00-00.000Z.xmind'));
  const listed = await store.versions('Plan.xmind');
  expect(listed).toEqual([
    { name: '2026-12-23T12-00-00.000Z.xmind', time: Date.parse('2026-12-23T12:00:00Z'), size: mapOf('2').length, isByAgent: false },
    { name: 'agents/2026-12-23T10-05-00.000Z.xmind', time: Date.parse('2026-12-23T10:05:00Z'), size: mapOf('1').length, isByAgent: true },
    { name: '2026-12-23T10-00-00.000Z.xmind', time: Date.parse('2026-12-23T10:00:00Z'), size: mapOf('0').length, isByAgent: false },
  ]);
  expect(await store.readVersion('Plan.xmind', listed[1]!.name)).toEqual(mapOf('1'));
  await store.move('Plan.xmind', 'New.xmind');
  expect(await store.versions('New.xmind')).toEqual(listed);
  expect(await store.readVersion('New.xmind', listed[2]!.name)).toEqual(mapOf('0'));
  await expect(store.versions('Plan.xmind')).rejects.toEqual(code('missing'));
});

test('never deletes earlier versions that it did not name', async () => {
  const { root, store, clock, filesIn } = await setUp({ 'Plan.xmind': mapOf('0'), [`${VERSIONS}/2020 mine.xmind`]: mapOf('x'), [`${VERSIONS}/agents/2020 mine.xmind`]: mapOf('x') });
  let { version } = await store.read('Plan.xmind');
  for (let i = 1; i <= 40; i++) {
    clock.now = new Date(clock.now.getTime() + 86_400_000);
    ({ version } = await store.change('Plan.xmind', await store.save('Plan.xmind', mapOf(`${i}`), version), to(`${i} by an agent`)));
  }
  expect(filesIn(VERSIONS)).toContain('2020 mine.xmind');
  expect(filesIn(COPIES)).toContain('2020 mine.xmind');
  expect(filesIn(COPIES)).toHaveLength(21);
  expect(readdirSync(join(root, VERSIONS)).length).toBeLessThan(36);
});

test('restores a version, and keeps what was there', async () => {
  const { store, clock, titleIn, leftovers } = await setUp({ 'Plan.xmind': mapOf('old') });
  const first = (await store.read('Plan.xmind')).version;
  const second = await store.save('Plan.xmind', mapOf('new'), first);
  clock.now = new Date(clock.now.getTime() + 60_000);
  const { name } = (await store.versions('Plan.xmind'))[0]!;
  await expect(store.restore('Plan.xmind', name, first)).rejects.toEqual(code('conflict'));
  expect(await store.versions('Plan.xmind')).toHaveLength(1);
  const restored = await store.restore('Plan.xmind', name, second);
  expect(restored).toBe((await store.read('Plan.xmind')).version);
  expect(titleIn('Plan.xmind')).toBe('old');
  const kept = await store.versions('Plan.xmind');
  expect(kept.map(each => titleIn(`${VERSIONS}/${each.name}`))).toEqual(['new', 'old']);
  // In the same millisecond, back again and once more.
  const back = await store.restore('Plan.xmind', kept[0]!.name, restored);
  await store.restore('Plan.xmind', kept[1]!.name, back);
  expect((await store.versions('Plan.xmind')).map(each => titleIn(`${VERSIONS}/${each.name}`))).toEqual(['new', 'old', 'new', 'old']);
  expect(leftovers()).toEqual([]);
});

test('restores the version of an agent, but nothing that is not a map', async () => {
  const { root, store } = await setUp({ 'Plan.xmind': mapOf('mine') });
  let { version } = await store.change('Plan.xmind', (await store.read('Plan.xmind')).version, to('by an agent'));
  const { name } = (await store.versions('Plan.xmind'))[0]!;
  version = await store.restore('Plan.xmind', name, version);
  expect((await store.read('Plan.xmind')).bytes).toEqual(mapOf('mine'));
  writeFileSync(join(root, VERSIONS, name), 'cut off');
  await expect(store.restore('Plan.xmind', name, version)).rejects.toEqual(code('not-a-map'));
  await expect(store.copyVersion('Plan.xmind', name, 'New.xmind')).rejects.toEqual(code('not-a-map'));
  expect((await store.read('Plan.xmind')).version).toBe(version);
});

test('makes a version a map of its own', async () => {
  const { store, titleIn } = await setUp({ 'Plan.xmind': mapOf('old'), 'Old plan.xmind': mapOf('x') });
  await store.save('Plan.xmind', mapOf('new'), (await store.read('Plan.xmind')).version);
  const { name } = (await store.versions('Plan.xmind'))[0]!;
  expect(await store.copyVersion('Plan.xmind', name, 'Old plan.xmind')).toBe('Old plan 2.xmind');
  expect([titleIn('Old plan 2.xmind'), titleIn('Plan.xmind')]).toEqual(['old', 'new']);
  await expect(store.copyVersion('Plan.xmind', name, '../x.xmind')).rejects.toEqual(code('bad-path'));
});

test('the name of a version leads to nothing else', async () => {
  const { root, store } = await setUp({ 'Plan.xmind': mapOf('a'), 'Other.xmind': mapOf('secret'), 'Work/Plan.xmind': mapOf('b') });
  const { version } = await store.read('Plan.xmind');
  await store.save('Plan.xmind', mapOf('c'), version);
  await store.save('Other.xmind', mapOf('d'), (await store.read('Other.xmind')).version);
  const now = '2026-12-23T10-00-00.000Z.xmind';
  symlinkSync(join(root, 'Other.xmind'), join(root, VERSIONS, '2026-12-21T10-00-00.000Z.xmind'));
  symlinkSync(join(root, '.mindmap/versions/Other.xmind'), join(root, VERSIONS, 'agents'));
  symlinkSync(join(root, '.mindmap/versions/Other.xmind'), join(root, '.mindmap/versions/Work'));
  const wrong = [`../Other.xmind/${now}`, '../../../Other.xmind', '/etc/passwd', `agents/../${now}`, `./${now}`, `agents//${now}`, `other/${now}`, 'agents', '', '.', `${now}/`, `${now}\n`, 'Plan.xmind'];
  const gone = ['2026-12-21T10-00-00.000Z.xmind', '2026-12-22T10-00-00.000Z.xmind', `agents/${now}`];
  const at = (await store.read('Plan.xmind')).version;
  for (const [names, expected] of [[wrong, 'bad-path'], [gone, 'missing']] as const)
    for (const name of names) {
      await expect(store.readVersion('Plan.xmind', name), name).rejects.toEqual(code(expected));
      await expect(store.restore('Plan.xmind', name, at), name).rejects.toEqual(code(expected));
      await expect(store.copyVersion('Plan.xmind', name, 'New.xmind'), name).rejects.toEqual(code(expected));
    }
  await expect(store.versions('../Plan.xmind')).rejects.toEqual(code('bad-path'));
  await expect(store.versions('Work')).rejects.toEqual(code('bad-path'));
  await expect(store.readVersion('.mindmap/versions/Plan.xmind', now)).rejects.toEqual(code('bad-path'));
  expect((await store.versions('Plan.xmind')).map(each => each.name)).toEqual([now]);
  expect(await store.versions('Work/Plan.xmind')).toEqual([]);
});

test('a version that cannot be deleted does not keep a map from being saved', async () => {
  const { root, store, clock } = await setUp({ 'Plan.xmind': mapOf('0') });
  let { version } = await store.read('Plan.xmind');
  for (let i = 1; i <= 40; i++) {
    clock.now = new Date(clock.now.getTime() + 3_600_000);
    if (i === 24) vi.spyOn(console, 'error').mockImplementation(() => {});
    if (i === 24) {
      const { unlink } = fs;
      vi.spyOn(fs, 'unlink').mockImplementation(async place => {
        if (String(place).includes('versions') && !String(place).endsWith('.mindmap-tmp')) throw Object.assign(new Error('No'), { code: 'EACCES' });
        return unlink(place);
      });
      syncBuiltinESMExports();
      onTestFinished(() => {
        vi.restoreAllMocks();
        syncBuiltinESMExports();
      });
    }
    version = await store.save('Plan.xmind', mapOf(String(i)), version);
  }
  expect((await store.read('Plan.xmind')).bytes).toEqual(mapOf('40'));
  expect(readdirSync(join(root, VERSIONS))).toHaveLength(40);
  expect(console.error).toHaveBeenCalled();
});

const NOW = '2026-12-23T10-00-00.000Z';
const TIME = Date.parse('2026-12-23T10:00:00Z');

test('a deleted map comes back with its history', async () => {
  const { root, clock, store, titleIn, filesIn } = await setUp({ 'Work/Plan.xmind': mapOf('one'), 'Work/Other.xmind': mapOf('other') });
  await store.save('Work/Plan.xmind', mapOf('two'), (await store.read('Work/Plan.xmind')).version);
  await store.change('Work/Plan.xmind', (await store.read('Work/Plan.xmind')).version, () => ({ bytes: mapOf('three'), result: 0 }));
  const versions = await store.versions('Work/Plan.xmind');
  expect(versions).toHaveLength(2);
  const before = readFileSync(join(root, 'Work/Plan.xmind'));
  clock.now = new Date(TIME + 5000);
  await store.trash('Work/Plan.xmind');
  expect(await store.trashed()).toEqual([{ name: '2026-12-23T10-00-05.000Z', path: 'Work/Plan.xmind', isMap: true, time: TIME + 5000, mapCount: 1 }]);
  expect(await store.putBack('2026-12-23T10-00-05.000Z')).toBe('Work/Plan.xmind');
  expect(readFileSync(join(root, 'Work/Plan.xmind'))).toEqual(before);
  expect(titleIn('Work/Plan.xmind')).toBe('three');
  expect(await store.versions('Work/Plan.xmind')).toEqual(versions);
  expect([await store.trashed(), filesIn('.mindmap/trash')]).toEqual([[], []]);
  await expect(store.putBack('2026-12-23T10-00-05.000Z')).rejects.toEqual(code('missing'));
});

test('a deleted folder comes back with everything in it', async () => {
  const { root, clock, store, filesIn } = await setUp({ 'Work/Old/Plan.xmind': mapOf('one'), 'Work/Old/Deep/B.XMIND': mapOf('b'), 'Work/Old/notes.txt': 'x', 'Work/Plan.xmind': mapOf('other') });
  await store.save('Work/Old/Plan.xmind', mapOf('two'), (await store.read('Work/Old/Plan.xmind')).version);
  await store.trash('Work/Old');
  clock.now = new Date(TIME + 1000);
  await store.trash('Work');
  expect(await store.trashed()).toMatchObject([
    { path: 'Work', isMap: false, mapCount: 1 },
    { path: 'Work/Old', isMap: false, mapCount: 2 },
  ]);
  expect(await store.putBack(NOW)).toBe('Work/Old'); // and makes 'Work' again
  expect(paths((await store.list()).maps)).toEqual(['Work/Old/Deep/B.XMIND', 'Work/Old/Plan.xmind']);
  expect(readFileSync(join(root, 'Work/Old/notes.txt'), 'utf8')).toBe('x');
  expect(await store.versions('Work/Old/Plan.xmind')).toHaveLength(1);
  expect(await store.putBack('2026-12-23T10-00-01.000Z')).toBe('Work 2'); // not mixed with the one that is there
  expect(paths((await store.list()).maps)).toEqual(['Work 2/Plan.xmind', 'Work/Old/Deep/B.XMIND', 'Work/Old/Plan.xmind']);
  expect(filesIn('.mindmap/trash')).toEqual([]);
});

test('nothing is replaced by what comes back', async () => {
  const { store, titleIn, filesIn } = await setUp({ 'Plan.xmind': mapOf('old') });
  await store.save('Plan.xmind', mapOf('old 2'), (await store.read('Plan.xmind')).version);
  await store.trash('Plan.xmind');
  await store.create('Plan.xmind', mapOf('new'));
  expect(await store.putBack(NOW)).toBe('Plan 2.xmind');
  expect([titleIn('Plan.xmind'), titleIn('Plan 2.xmind')]).toEqual(['new', 'old 2']);
  expect([await store.versions('Plan.xmind'), filesIn('.mindmap/versions/Plan 2.xmind')]).toEqual([[], [`${NOW}.xmind`]]);
});

test('an empty folder is put back over nothing, and beside one that is there', async () => {
  const { root, store } = await setUp();
  await store.createFolder('Empty');
  await store.trash('Empty');
  mkdirSync(join(root, 'Empty'));
  expect(await store.trashed()).toMatchObject([{ path: 'Empty', isMap: false, mapCount: 0 }]);
  expect(await store.putBack(NOW)).toBe('Empty 2');
});

test('what was deleted before there was a record is found as well', async () => {
  const trash = '.mindmap/trash';
  const { root, store } = await setUp({
    [`${trash}/2026-12-01T10-00-00.000Z/Work/Plan.xmind`]: mapOf('one'),
    [`${trash}/2026-12-01T10-00-00.000Z/.versions/Work/Plan.xmind/2026-11-01T10-00-00.000Z.xmind`]: mapOf('zero'),
    [`${trash}/2026-12-02T10-00-00.000Z/Work/Deep/A.xmind`]: mapOf('a'),
    [`${trash}/2026-12-02T10-00-00.000Z/Work/Deep/B.xmind`]: mapOf('b'),
    [`${trash}/2026-12-03T10-00-00.000Z/.deleted.json`]: '{"path":"../../../../etc"}',
    [`${trash}/2026-12-03T10-00-00.000Z/C.xmind`]: mapOf('c'),
    [`${trash}/2026-12-04T10-00-00.000Z/.deleted.json`]: '{"path":"Gone.xmind"}', // a crash before the map was moved
    [`${trash}/2026-12-05T10-00-00.000Z/.deleted.json`]: 'no json',
    [`${trash}/mine/D.xmind`]: mapOf('d'),
  });
  mkdirSync(join(root, trash, '2026-12-06T10-00-00.000Z'));
  symlinkSync(join(root, trash, 'mine'), join(root, trash, '2026-12-07T10-00-00.000Z'));
  expect((await store.trashed()).map(({ path, isMap, mapCount }) => [path, isMap, mapCount])).toEqual([
    ['C.xmind', true, 1],
    ['Work/Deep', false, 2],
    ['Work/Plan.xmind', true, 1],
  ]);
  expect(await store.putBack('2026-12-01T10-00-00.000Z')).toBe('Work/Plan.xmind');
  expect(await store.versions('Work/Plan.xmind')).toHaveLength(1);
  for (const name of ['2026-12-04T10-00-00.000Z', '2026-12-06T10-00-00.000Z', '2026-12-07T10-00-00.000Z']) await expect(store.putBack(name)).rejects.toEqual(code('missing'));
});

test('two deleted in the same moment are two entries, the later one first', async () => {
  const { store } = await setUp({ 'a.xmind': mapOf('a'), 'b.xmind': mapOf('b') });
  await store.trash('a.xmind');
  await store.trash('b.xmind');
  expect((await store.trashed()).map(({ name, path, time }) => [name, path, time])).toEqual([
    [`${NOW} 2`, 'b.xmind', TIME],
    [NOW, 'a.xmind', TIME],
  ]);
});

test('a file where a folder has to be keeps it in the trash', async () => {
  const { root, store } = await setUp({ 'Work/Plan.xmind': mapOf('one') });
  const outside = temporaryFolder();
  await store.trash('Work/Plan.xmind');
  await store.trash('Work');
  writeFileSync(join(root, 'Work'), 'a file');
  await expect(store.putBack(NOW)).rejects.toEqual(code('exists'));
  unlinkSync(join(root, 'Work'));
  symlinkSync(outside, join(root, 'Work'));
  await expect(store.putBack(NOW)).rejects.toEqual(code('exists'));
  expect(readdirSync(outside)).toEqual([]);
  expect((await store.trashed()).map(({ path }) => path)).toEqual(['Work', 'Work/Plan.xmind']);
});

test('deletes for good what is named, and nothing else', async () => {
  const { root, store, filesIn } = await setUp({ 'a.xmind': mapOf('a'), 'b/b.xmind': mapOf('b'), 'c.xmind': mapOf('c'), 'stays.xmind': mapOf('d') });
  const outside = temporaryFolder();
  writeFileSync(join(outside, 'x.xmind'), mapOf('x'));
  for (const path of ['a.xmind', 'b', 'c.xmind']) await store.trash(path);
  symlinkSync(outside, join(root, '.mindmap/trash/2026-12-01T10-00-00.000Z'));
  for (const name of ['..', '', '.', 'x/../..', '../versions', NOW + '/..', '/etc', `${NOW} 1`, `${NOW} 02`, 'mine', '2026-12-01T10-00-00.000Z']) {
    await expect(store.deleteForGood([`${NOW} 2`, name]), name).rejects.toEqual(code('bad-path'));
    await expect(store.putBack(name), name).rejects.toEqual(expect.objectContaining({ code: expect.stringMatching(/^(bad-path|missing)$/) }));
  }
  expect(await store.trashed()).toHaveLength(3); // not even the good one
  await store.deleteForGood([NOW, `${NOW} 2`, '2020-01-01T10-00-00.000Z']);
  expect(filesIn('.mindmap/trash')).toEqual(['2026-12-01T10-00-00.000Z', `${NOW} 3`]);
  expect([readdirSync(outside), paths((await store.list()).maps)]).toEqual([['x.xmind'], ['stays.xmind']]);
});

test('a map that was back already when the server stopped is not in the trash too', async () => {
  const { root, store, filesIn } = await setUp({ 'Plan.xmind': mapOf('one') });
  await store.save('Plan.xmind', mapOf('two'), (await store.read('Plan.xmind')).version);
  await store.trash('Plan.xmind');
  writeFileSync(join(root, 'Plan.xmind'), mapOf('new'));
  linkSync(join(root, '.mindmap/trash', NOW, 'Plan.xmind'), join(root, 'Plan 2.xmind')); // where it stopped
  const again = await openStore(root);
  expect(await again.trashed()).toEqual([]);
  expect(await again.versions('Plan 2.xmind')).toHaveLength(1);
  expect(filesIn('.mindmap/trash')).toEqual([]);
  expect(paths((await again.list()).maps)).toEqual(['Plan 2.xmind', 'Plan.xmind']);
});
