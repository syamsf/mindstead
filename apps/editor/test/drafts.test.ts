import { beforeEach, expect, test, vi } from 'vitest';
import { saveXmind, type Workbook } from '@mindmap/core';
import { openDrafts, type Draft } from '../src/drafts.ts';
import { fakeIndexedDB } from './fakeIndexedDB.ts';

let database: ReturnType<typeof fakeIndexedDB>;
/** Another one in each test, because the pages of earlier tests are still open and answer. */
let id = 'x0';
beforeEach(() => {
  vi.stubGlobal('indexedDB', (database = fakeIndexedDB()));
  id = `x${Number(id.slice(1)) + 1}`;
});

const entries = { 'resources/a.png': new Uint8Array([1, 2, 3]) };
const mapOf = (title: string, files: Workbook['entries'] = entries): Workbook => ({ sheets: [{ rootTopic: { title } }], entries: files });
const draft = (title: string, changed: number, own = id): Draft => ({ id: own, path: 'Plan.xmind', base: 'v1', workbook: mapOf(title), sent: [], changed });
const always = () => true;
const titlesOf = (drafts: Draft[]) => drafts.map(({ workbook }) => workbook.sheets[0]!.rootTopic.title);
const withoutId = ({ id: _, ...rest }: Draft) => rest;
/** What a page opened later would find. */
const found = () => openDrafts().claim(always);

test('a draft survives its tab, files included', async () => {
  const tab = openDrafts();
  await tab.put({ ...draft('one', 1), sent: ['x'] });
  tab.release(id);
  expect((await found()).map(withoutId)).toEqual([withoutId({ ...draft('one', 1), sent: ['x'] })]);
});

test('unusual numbers survive too', async () => {
  const tab = openDrafts();
  const workbook = { sheets: [{ rootTopic: { title: 'a', x: JSON.rawJSON('12345678901234567890') } }], entries: {} };
  await tab.put({ ...draft('', 1), workbook });
  tab.release(id);
  expect(saveXmind((await found())[0]!.workbook)).toEqual(saveXmind(workbook));
});

test('files are written once, not with every change', async () => {
  const tab = openDrafts();
  await tab.put(draft('one', 1));
  await tab.put(draft('two', 2));
  expect(database.log).toEqual(['put drafts', 'put files', 'put drafts']);
  await tab.put({ ...draft('three', 3), workbook: mapOf('three', { ...entries, b: new Uint8Array(1) }) });
  expect(database.log.at(-1)).toBe('put files');
});

test('removing leaves a newer draft alone', async () => {
  const tab = openDrafts();
  await tab.put(draft('two', 2));
  await tab.remove(draft('one', 1));
  tab.release(id);
  const page = openDrafts();
  const [claimed] = await page.claim(always);
  expect(claimed!.workbook).toEqual(mapOf('two'));
  await page.remove(claimed!);
  page.release(claimed!.id);
  expect(await found()).toEqual([]);
});

test('drafts of open tabs are left to them, and the rest come newest first', async () => {
  const tab = openDrafts();
  await tab.put(draft('open', 5, 'open'));
  const closed = openDrafts();
  for (const [title, changed] of [['old', 1], ['new', 3], ['middle', 2]] as const) {
    await closed.put(draft(title, changed, title));
    closed.release(title);
  }
  expect(titlesOf(await found())).toEqual(['new', 'middle', 'old']);
  expect(await tab.claim(always)).toEqual([]);
});

test('the next page in the same tab waits until the last one has let go', async () => {
  const tab = openDrafts();
  await tab.put(draft('one', 1));
  let finish = () => {};
  tab.release(id, new Promise<void>(resolve => (finish = resolve)));
  const next = tab.claim(always);
  let isFinished = false;
  setTimeout(() => ((isFinished = true), finish()), 300);
  expect([titlesOf(await next), isFinished]).toEqual([['one'], true]);
});

test('two questions at once both get an answer', async () => {
  const tab = openDrafts();
  await tab.put(draft('open', 1));
  const page = openDrafts();
  expect(await Promise.all([page.claim(always), page.claim(always)])).toEqual([[], []]);
});

test('a draft that cannot be written is an error, and the next one can work', async () => {
  const tab = openDrafts();
  database.isBroken = true;
  await expect(tab.put(draft('one', 1))).rejects.toThrow('No room');
  database.isBroken = false;
  await tab.put(draft('two', 2));
  tab.release(id);
  expect((await found())[0]!.workbook).toEqual(mapOf('two'));
});

test('two tabs that open together do not get the same draft', async () => {
  const closed = openDrafts();
  await closed.put(draft('left', 1));
  closed.release(id);
  const results = await Promise.all([openDrafts().claim(always), openDrafts().claim(always), openDrafts().claim(always)]);
  expect(results.flat()).toHaveLength(1);
  expect(await found()).toEqual([]); // it has an owner now
});

test('what a tab claimed and never changed is found again after it closed', async () => {
  const closed = openDrafts();
  await closed.put(draft('left', 1));
  closed.release(id);
  const page = openDrafts();
  const [claimed] = await page.claim(always);
  page.release(claimed!.id);
  const [again] = await found();
  expect(again!.workbook).toEqual(mapOf('left'));
});

test('a page that is gone by then claims nothing', async () => {
  const closed = openDrafts();
  await closed.put(draft('left', 1));
  closed.release(id);
  const page = openDrafts();
  let isHere = true;
  const claiming = page.claim(() => isHere);
  isHere = false;
  expect(await claiming).toEqual([]);
  expect(titlesOf(await page.claim(always))).toEqual(['left']);
});

test('claims only what belongs to the map', async () => {
  const closed = openDrafts();
  await closed.put(draft('left', 1));
  closed.release(id);
  const page = openDrafts();
  expect(await page.claim(always, 'Other.xmind')).toEqual([]);
  expect(await page.claim(always, 'Plan.xmind')).toHaveLength(1);
});

test('a tab that was asleep when another took its draft keeps its later work and its files', async () => {
  const asleep = openDrafts();
  await asleep.put(draft('before', 1));
  asleep.release(id); // as good as not answering
  const other = openDrafts();
  const [claimed] = await other.claim(always);
  await asleep.put(draft('after', 2));
  await other.remove(claimed!);
  asleep.release(id);
  expect((await found()).map(({ workbook }) => workbook)).toEqual([mapOf('after')]);
});

test('files are written again when they are gone', async () => {
  const tab = openDrafts();
  await tab.put(draft('one', 1));
  const other = openDrafts();
  await other.remove(draft('one', 1));
  await tab.put(draft('two', 2));
  tab.release(id);
  expect((await found())[0]!.workbook.entries).toEqual(entries);
});

test('only the files that changed are written, however large the others are', async () => {
  const tab = openDrafts();
  const large = { ...entries, 'resources/film.mp4': new Uint8Array(20_000_000) };
  await tab.put({ ...draft('one', 1), workbook: mapOf('one', large) });
  expect(database.written).toBeGreaterThan(20_000_000);
  database.written = 0;
  await tab.put({ ...draft('two', 2), workbook: mapOf('two', { ...large }) });
  await tab.put({ ...draft('three', 3), workbook: mapOf('three', { ...large, 'resources/b.svg': new Uint8Array(500) }) });
  expect(database.written).toBe(500);
  const { 'resources/a.png': _, ...without } = large;
  await tab.put({ ...draft('four', 4), workbook: mapOf('four', without) });
  expect(database.written).toBe(500);
  tab.release(id);
  const page = openDrafts();
  const [claimed] = await page.claim(always);
  expect(Object.entries(claimed!.workbook.entries).map(([name, { length }]) => [name, length])).toEqual([['resources/film.mp4', 20_000_000]]);
  await page.remove(claimed!);
  expect(database.count()).toBe(0);
});

test('drafts that an earlier version of the app left are found', async () => {
  await openDrafts().put(draft('new', 1, 'new'));
  const { workbook, ...rest } = draft('old', 2, 'old');
  database.set('drafts', 'old', { ...rest, content: JSON.stringify(workbook.sheets) });
  database.set('files', 'old', entries);
  const page = openDrafts();
  const claimed = await page.claim(always);
  expect(claimed.find(({ id: own }) => own !== 'new')!.workbook).toEqual(mapOf('old'));
});
