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
const draft = (title: string, changed: number, own = id): Draft => ({ id: own, path: 'Plan.xmind', base: 'v1', workbook: mapOf(title), sent: null, changed });
/** What a page opened later would find. */
const found = () => openDrafts().orphans();

test('a draft survives its tab, files included', async () => {
  const tab = openDrafts();
  await tab.put({ ...draft('one', 1), sent: '[]' });
  tab.release(id);
  expect(await found()).toEqual([{ ...draft('one', 1), sent: '[]' }]);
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
  expect((await page.orphans())[0]!.workbook).toEqual(mapOf('two'));
  await page.remove(draft('two', 2));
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
  const titles = (await found()).map(({ workbook }) => workbook.sheets[0]!.rootTopic.title);
  expect(titles).toEqual(['new', 'middle', 'old']);
  expect((await tab.orphans()).map(other => other.id)).not.toContain('open');
});

test('the next page in the same tab waits until the last one has let go', async () => {
  const tab = openDrafts();
  await tab.put(draft('one', 1));
  let finish = () => {};
  tab.release(id, new Promise<void>(resolve => (finish = resolve)));
  const next = tab.orphans();
  let isFinished = false;
  setTimeout(() => ((isFinished = true), finish()), 300);
  expect([await next, isFinished]).toEqual([[draft('one', 1)], true]);
});

test('two questions at once both get an answer', async () => {
  const tab = openDrafts();
  await tab.put(draft('open', 1));
  const page = openDrafts();
  expect(await Promise.all([page.orphans(), page.orphans()])).toEqual([[], []]);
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
