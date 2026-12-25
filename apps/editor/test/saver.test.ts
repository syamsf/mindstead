import { openXmind, saveXmind, type Workbook } from '@mindmap/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import type { Draft } from '../src/drafts.ts';
import { createSaver, type SaveState } from '../src/saver.ts';
import { ServerError } from '../src/server.ts';
import { fakeDrafts } from './fakeDrafts.ts';
import { fakeServer } from './fakeServer.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const bytesOf = (title: string) => buildXmind([{ rootTopic: { title } }]);
const mapOf = (title: string): Workbook => ({ sheets: [{ rootTopic: { title } }], entries: {} });
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function setUp(server = fakeServer({ 'Work/Plan.xmind': bytesOf('one') }), drafts = fakeDrafts()) {
  const path = 'Work/Plan.xmind';
  const open = (draft?: Draft) => {
    const states: SaveState[] = [];
    const { bytes, version } = server.maps.get(path)!;
    const workbook = openXmind(bytes);
    const saver = createSaver({ server, drafts, path, version, workbook, draft, onState: state => states.push(state) });
    return { saver, states, workbook, version };
  };
  const onServer = (at = path) => openXmind(server.maps.get(at)!.bytes).sheets[0]!.rootTopic.title;
  const saves = () => server.calls.filter(call => call.startsWith('save')).length;
  return { server, drafts, path, onServer, saves, open, ...open() };
}

test('saves one second after the last change', async () => {
  const { saver, onServer, states, drafts, saves } = setUp();
  saver.change(mapOf('two'));
  await wait(900);
  saver.change(mapOf('three'));
  await wait(900);
  expect(saves()).toBe(0);
  expect([...drafts.stored.values()].map(draft => draft.workbook)).toEqual([mapOf('three')]); // kept at once
  await wait(100);
  expect(onServer()).toBe('three');
  expect(saves()).toBe(1);
  expect(states).toEqual(['saving', 'saved']);
  expect(drafts.stored.size).toBe(0);
});

test('saves at least every 10 seconds while changes keep coming', async () => {
  const { saver, onServer } = setUp();
  for (let i = 0; i <= 25; i++) {
    saver.change(mapOf(String(i)));
    await wait(400);
  }
  expect(Number(onServer())).toBeGreaterThanOrEqual(24);
});

test('going back to what is saved needs no save', async () => {
  const { saver, workbook, states, drafts, saves } = setUp();
  saver.change(mapOf('two'));
  await wait(500);
  saver.change(workbook);
  await wait(5000);
  expect(saves()).toBe(0);
  expect(states).toEqual(['saving', 'saved']);
  expect(drafts.stored.size).toBe(0);
});

test('changes made during a save are saved after it, never at the same time', async () => {
  const { server, saver, onServer, drafts, saves, states } = setUp();
  let running = 0;
  server.beforeSave = async () => {
    expect(++running).toBe(1);
    await new Promise(resolve => setTimeout(resolve, 3000));
    running--;
  };
  saver.change(mapOf('two'));
  await wait(2000);
  saver.change(mapOf('three'));
  await wait(1000);
  expect([...drafts.stored.values()][0]!.workbook).toEqual(mapOf('three'));
  await wait(6000);
  expect([onServer(), saves(), drafts.stored.size]).toEqual(['three', 2, 0]);
  expect(states).toEqual(['saving', 'saved']);
});

test('undo during a save ends with the undone map on the server', async () => {
  const { server, saver, workbook, onServer, states } = setUp();
  server.beforeSave = () => new Promise(resolve => setTimeout(resolve, 3000));
  saver.change(mapOf('two'));
  await wait(2000);
  saver.change(workbook);
  await wait(10_000);
  expect(onServer()).toBe('one');
  expect(states.at(-1)).toBe('saved');
});

test('offline: keeps the draft, tries again more and more slowly, and saves when it can', async () => {
  const { server, saver, onServer, states, drafts, open } = setUp();
  server.trouble = 'offline';
  saver.change(mapOf('two'));
  await wait(1000);
  expect(states).toEqual(['saving', 'offline']);
  expect(saver.isSafe()).toBe(true);
  const tries = () => server.calls.length;
  for (const pause of [2000, 4000, 8000, 15_000, 30_000, 30_000]) {
    const before = tries();
    await wait(pause - 1);
    expect(tries()).toBe(before);
    await wait(1);
    expect(tries()).toBe(before + 1);
  }
  saver.change(mapOf('three'));
  await wait(0);
  expect([...drafts.stored.values()][0]!.workbook).toEqual(mapOf('three'));
  server.trouble = null;
  window.dispatchEvent(new Event('online'));
  await wait(0);
  await wait(0);
  expect(onServer()).toBe('three');
  await wait(1000);
  expect(states).toEqual(['saving', 'offline', 'saved']);
  expect(open().saver.isSafe()).toBe(true);
});

test('refused: says so, and tries again every 30 seconds', async () => {
  const { server, saver, onServer, states } = setUp();
  server.trouble = 'refused';
  saver.change(mapOf('two'));
  await wait(1000);
  expect(states).toEqual(['saving', 'refused']);
  server.trouble = null;
  await wait(29_000);
  expect(onServer()).toBe('one');
  await wait(1000);
  expect([onServer(), states.at(-1)]).toEqual(['two', 'saved']);
});

test('signed out: waits until someone signs in', async () => {
  const { server, saver, onServer, states } = setUp();
  server.trouble = 'signed-out';
  saver.change(mapOf('two'));
  await wait(60_000);
  expect(server.calls).toHaveLength(1);
  expect(states).toEqual(['saving', 'signed-out']);
  saver.change(mapOf('three'));
  server.trouble = null;
  saver.retry();
  await wait(0);
  expect([onServer(), states.at(-1)]).toEqual(['three', 'saved']);
});

test('conflict: never overwrites, and goes on in a copy', async () => {
  const { server, saver, onServer, path, states, drafts, saves } = setUp();
  server.put(path, bytesOf('theirs'));
  saver.change(mapOf('mine'));
  await wait(1000);
  expect(states).toEqual(['saving', 'conflict']);
  saver.change(mapOf('more of mine'));
  await wait(120_000);
  expect([onServer(), saves()]).toEqual(['theirs', 1]);
  expect([...drafts.stored.values()][0]!.workbook).toEqual(mapOf('more of mine'));
  expect(await saver.saveAsCopy()).toBe('Work/Plan (my changes).xmind');
  expect([onServer(), onServer('Work/Plan (my changes).xmind')]).toEqual(['theirs', 'more of mine']);
  expect(drafts.stored.size).toBe(0);
});

test('conflict: a copy that cannot be made loses nothing', async () => {
  const { server, saver, path, drafts } = setUp();
  server.put(path, bytesOf('theirs'));
  saver.change(mapOf('mine'));
  await wait(1000);
  server.trouble = 'offline';
  await expect(saver.saveAsCopy()).rejects.toMatchObject({ problem: 'offline' });
  expect(drafts.stored.size).toBe(1);
  server.trouble = null;
  await saver.saveAsCopy();
  expect(drafts.stored.size).toBe(0);
});

test('conflict: giving up the changes removes the draft', async () => {
  const { server, saver, onServer, path, drafts } = setUp();
  server.put(path, bytesOf('theirs'));
  saver.change(mapOf('mine'));
  await wait(1000);
  await saver.drop();
  await wait(60_000);
  expect([drafts.stored.size, onServer()]).toEqual([0, 'theirs']);
});

test('conflict: a file that cannot be read is not taken for ours', async () => {
  const { server, saver, path, states } = setUp();
  server.put(path, new Uint8Array([1, 2, 3]));
  saver.change(mapOf('mine'));
  await wait(1000);
  expect(states.at(-1)).toBe('conflict');
});

test('missing: does not bring the file back, and a copy goes to the top when the folder is gone', async () => {
  const { server, saver, path, states } = setUp();
  server.maps.delete(path);
  saver.change(mapOf('mine'));
  await wait(60_000);
  expect(states).toEqual(['saving', 'missing']);
  expect(server.maps.size).toBe(0);
  const create = server.create.bind(server);
  server.create = async (to, bytes) => (to.includes('/') ? Promise.reject(await missing()) : create(to, bytes));
  expect(await saver.saveAsCopy()).toBe('Plan (my changes).xmind');
});
const missing = () => fakeServer().open('x').catch((error: Error) => error);

test('a lost answer is no conflict, whatever was changed since', async () => {
  const { server, saver, onServer, states, saves } = setUp();
  server.losesNextAnswer = true;
  saver.change(mapOf('two'));
  await wait(1000);
  expect([onServer(), states.at(-1)]).toEqual(['two', 'offline']);
  saver.change(mapOf('three'));
  await wait(2000);
  expect([onServer(), states.at(-1), saves()]).toEqual(['three', 'saved', 2]);
});

test('a lost answer with nothing changed since needs no second save', async () => {
  const { server, saver, states, saves, drafts } = setUp();
  server.losesNextAnswer = true;
  saver.change(mapOf('two'));
  await wait(3000);
  expect([states.at(-1), saves(), drafts.stored.size]).toEqual(['saved', 1, 0]);
});

test('undone after a lost answer: the undone map ends up on the server', async () => {
  const { server, saver, workbook, onServer, states } = setUp();
  server.losesNextAnswer = true;
  saver.change(mapOf('two'));
  await wait(1000);
  saver.change(workbook);
  await wait(5000);
  expect([onServer(), states.at(-1)]).toEqual(['one', 'saved']);
});

test('two lost answers, of which only the first save arrived', async () => {
  const { server, saver, onServer, states } = setUp();
  server.losesNextAnswer = true;
  saver.change(mapOf('two'));
  await wait(1000);
  server.trouble = 'offline';
  saver.change(mapOf('three'));
  await wait(6000);
  server.trouble = null;
  saver.change(mapOf('four'));
  await wait(10_000);
  expect([onServer(), states.at(-1)]).toEqual(['four', 'saved']);
});

test('a lost answer, then the tab closes: the next one recognizes its own save', async () => {
  const { server, saver, onServer, drafts, open } = setUp();
  server.losesNextAnswer = true;
  saver.change(mapOf('two'));
  await wait(1000);
  saver.change(mapOf('three'));
  saver.stop();
  await wait(100);
  const [draft] = await drafts.claim(() => true);
  expect(draft!.workbook).toEqual(mapOf('three'));
  const { saver: next, states } = open(draft);
  await next.flush();
  expect([onServer(), states, drafts.stored.size]).toEqual(['three', ['saved'], 0]);
});

test('a draft on the current version is sent at once', async () => {
  const { server, saver, version, onServer, open, drafts } = setUp();
  server.trouble = 'offline';
  saver.change(mapOf('two'));
  saver.stop();
  await wait(100);
  server.trouble = null;
  const [draft] = await drafts.claim(() => true);
  expect(draft!.base).toBe(version);
  await open(draft).saver.flush();
  expect([onServer(), drafts.stored.size]).toEqual(['two', 0]);
});

test('a draft on an older version is a conflict', async () => {
  const { server, saver, path, open, onServer, drafts } = setUp();
  server.trouble = 'offline';
  saver.change(mapOf('mine'));
  saver.stop();
  await wait(100);
  server.trouble = null;
  server.put(path, bytesOf('theirs'));
  const { saver: next, states } = open((await drafts.claim(() => true))[0]);
  await next.flush();
  expect([states, onServer(), drafts.stored.size]).toEqual([['conflict'], 'theirs', 1]);
});

test('two tabs with one map: the second one is asked, and keeps its work in a copy', async () => {
  const { saver: first, open, onServer } = setUp();
  const { saver: second, states } = open();
  first.change(mapOf('first'));
  await wait(1000);
  second.change(mapOf('second'));
  await wait(1000);
  expect(states.at(-1)).toBe('conflict');
  const copy = await second.saveAsCopy();
  expect([onServer(), onServer(copy)]).toEqual(['first', 'second']);
});

test('says when closing the page would lose something', async () => {
  const { server, saver, drafts } = setUp();
  expect(saver.isSafe()).toBe(true);
  drafts.isBroken = true;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  saver.change(mapOf('two'));
  expect(saver.isSafe()).toBe(false);
  await wait(1000);
  expect(saver.isSafe()).toBe(true); // on the server
  server.trouble = 'offline';
  saver.change(mapOf('three'));
  await wait(1000);
  expect(saver.isSafe()).toBe(false);
  drafts.isBroken = false;
  await wait(2000);
  expect(saver.isSafe()).toBe(true);
});

test('a browser storage that hangs does not stop saving', async () => {
  const { saver, drafts, onServer } = setUp();
  drafts.put = () => new Promise(() => {});
  saver.change(mapOf('two'));
  await wait(3000);
  expect(onServer()).toBe('two');
});

test('flush saves right away, and gives up when that is not possible', async () => {
  const { server, saver, onServer, version } = setUp();
  expect(saver.cleanVersion()).toBe(version);
  saver.change(mapOf('two'));
  expect(saver.cleanVersion()).toBeNull();
  await saver.flush();
  expect(onServer()).toBe('two');
  expect(saver.cleanVersion()).toBe(server.maps.get('Work/Plan.xmind')!.version);
  server.trouble = 'offline';
  saver.change(mapOf('three'));
  await saver.flush();
  expect(onServer()).toBe('two');
});

test('after stopping, nothing more is sent', async () => {
  const { server, saver, saves, states, drafts } = setUp();
  server.trouble = 'offline';
  saver.change(mapOf('two'));
  await wait(1000);
  saver.stop();
  const before = [saves(), states.length];
  await wait(120_000);
  window.dispatchEvent(new Event('online'));
  await wait(0);
  expect([saves(), states.length]).toEqual(before);
  expect(await drafts.claim(() => true)).toHaveLength(1);
});

test('a save that arrives after the next try has begun is no conflict', async () => {
  const { server, saver, onServer, states } = setUp();
  const save = server.save.bind(server);
  let isFirst = true;
  let land = async () => {};
  server.save = async (to, bytes, base) => {
    if (isFirst) {
      isFirst = false;
      land = async () => void (await save(to, bytes, base));
      throw new ServerError('offline'); // while the request is still on its way through a slow proxy
    }
    await land();
    land = async () => {};
    return save(to, bytes, base);
  };
  saver.change(mapOf('two'));
  await wait(1000);
  saver.change(mapOf('three'));
  await wait(30_000);
  expect(states).toEqual(['saving', 'offline', 'saving', 'saved']);
  expect(onServer()).toBe('three');
});

test('stopping does not wait for a hanging save, and the next page recognizes it', async () => {
  const { server, saver, drafts, open, onServer } = setUp();
  let arrive = () => {};
  server.beforeSave = () => new Promise<void>(resolve => (arrive = resolve));
  saver.change(mapOf('two'));
  await wait(1000);
  saver.stop();
  const next = drafts.claim(() => true);
  await wait(3000);
  const [draft] = await next;
  expect(draft!.workbook).toEqual(mapOf('two'));
  const { saver: later, states } = open(draft);
  server.beforeSave = async () => {};
  arrive(); // only now
  await wait(5000);
  later.change(mapOf('three'));
  await wait(5000);
  expect([states.includes('conflict'), onServer(), drafts.stored.size]).toEqual([false, 'three', 0]);
});

/* ---------- files inside the map ---------- */

const film = Uint8Array.from({ length: 2_000_000 }, () => Math.floor(Math.random() * 256));
const withFilm = (title: string, entries: Workbook['entries'] = { film }): Workbook => ({ sheets: [{ rootTopic: { title } }], entries });

test('a large file is sent once', async () => {
  const { saver, server } = setUp();
  const [one, two] = [withFilm('one'), withFilm('two')];
  saver.change(one);
  await wait(1000);
  saver.change({ ...two, entries: one.entries });
  await wait(1000);
  expect(server.sizes[0]).toBeGreaterThan(film.length);
  expect(server.sizes[1]).toBeLessThan(5_000);
  expect(openXmind(server.maps.get('Work/Plan.xmind')!.bytes)).toEqual(two);
});

test('a file that was removed, saved and brought back is complete again', async () => {
  const { saver, server } = setUp();
  const note = new Uint8Array([1, 2]);
  for (const entries of [{ film, note }, { note }, { film, note }] as Workbook['entries'][]) {
    saver.change(withFilm(`with ${Object.keys(entries).length}`, entries));
    await wait(1000);
    expect(openXmind(server.maps.get('Work/Plan.xmind')!.bytes).entries).toEqual(entries);
  }
});

test('after a lost answer the server still ends with all files', async () => {
  const { saver, server } = setUp();
  saver.change(withFilm('one'));
  await wait(1000);
  server.losesNextAnswer = true;
  saver.change(withFilm('two', { film, more: new Uint8Array([1]) }));
  await wait(1000);
  saver.change(withFilm('three', { film, more: new Uint8Array([2]) }));
  await wait(5000);
  expect(openXmind(server.maps.get('Work/Plan.xmind')!.bytes)).toEqual(withFilm('three', { film, more: new Uint8Array([2]) }));
});

test('sends the whole file when an update is refused', async () => {
  const server = fakeServer({ 'Work/Plan.xmind': saveXmind(withFilm('one')) });
  server.update = async () => {
    throw new ServerError('refused');
  };
  const { saver, workbook, onServer, states } = setUp(server);
  saver.change({ ...workbook, sheets: withFilm('two').sheets });
  await wait(1000);
  expect(onServer()).toBe('two');
  expect(states).toEqual(['saving', 'saved']);
});

/** Something that takes a while before it changes the map. */
function slow() {
  let done!: () => void;
  const work = new Promise<void>(resolve => (done = resolve));
  return { work, done };
}

test('what is still being made counts as not saved, and is waited for', async () => {
  const { saver, onServer, states } = setUp();
  const { work, done } = slow();
  saver.waitFor(work);
  expect([states, saver.isSafe(), saver.cleanVersion()]).toEqual([['saving'], false, null]);
  let isFlushed = false;
  void saver.flush().then(() => (isFlushed = true));
  await wait(5000);
  expect([isFlushed, states]).toEqual([false, ['saving']]);
  saver.change(mapOf('two'));
  done();
  await wait(0);
  expect([isFlushed, onServer(), saver.isSafe()]).toEqual([true, 'two', true]);
  expect(states).toEqual(['saving', 'saved']);
});

test('a save in between does not say that all is saved, and nothing may come of it', async () => {
  const { saver, onServer, states, version } = setUp();
  const [first, second] = [slow(), slow()];
  saver.waitFor(first.work);
  saver.waitFor(second.work.then(() => Promise.reject(new Error('no'))));
  saver.change(mapOf('two'));
  await wait(1000);
  expect([onServer(), states, saver.isSafe()]).toEqual(['two', ['saving'], false]);
  first.done();
  await wait(0);
  expect(states).toEqual(['saving']);
  second.done();
  await wait(0);
  expect(states).toEqual(['saving', 'saved']);
  expect(saver.cleanVersion()).not.toBe(version);
  expect(saver.isSafe()).toBe(true);
});

test('what is ready only after the map was left is kept as a draft for the next page', async () => {
  const { saver, onServer, drafts } = setUp();
  const { work, done } = slow();
  const isFree = vi.fn();
  saver.waitFor(work);
  saver.stop();
  void drafts.claim(() => true).then(isFree);
  await wait(3000);
  expect(isFree).not.toHaveBeenCalled();
  saver.change(mapOf('two'));
  done();
  await wait(1000);
  expect(onServer()).toBe('one'); // the next page sends it
  expect(isFree.mock.lastCall![0]).toMatchObject([{ workbook: mapOf('two') }]);
});

test('the next page does not wait forever for it', async () => {
  const { saver, drafts } = setUp();
  const isFree = vi.fn();
  saver.waitFor(new Promise(() => {}));
  saver.stop();
  void drafts.claim(() => true).then(isFree);
  await wait(15_000);
  expect(isFree).toHaveBeenCalledWith([]);
});

test('goes on from a newer version without sending it', async () => {
  const { saver, server, path, onServer, saves, states, drafts } = setUp();
  server.put(path, bytesOf('theirs'));
  const theirs = openXmind(server.maps.get(path)!.bytes);
  const { version } = server.maps.get(path)!;
  expect(saver.rebase(theirs, version)).toBe(true);
  expect([saver.cleanVersion(), saver.current()]).toEqual([version, theirs]);
  saver.change(theirs);
  await wait(5000);
  expect([saves(), states, drafts.stored.size]).toEqual([0, [], 0]);
  saver.change(mapOf('mine, on top'));
  await wait(1000);
  expect([onServer(), states.at(-1)]).toEqual(['mine, on top', 'saved']);
});

test('does not go on from a newer version while something here is not saved', async () => {
  const { saver, server, path, states } = setUp();
  server.put(path, bytesOf('theirs'));
  const { version } = server.maps.get(path)!;
  let finish = () => {};
  saver.waitFor(new Promise<void>(resolve => (finish = resolve)));
  expect(saver.rebase(mapOf('theirs'), version)).toBe(false);
  finish();
  await wait(0);
  saver.change(mapOf('mine'));
  expect(saver.rebase(mapOf('theirs'), version)).toBe(false);
  expect(saver.current()).toEqual(mapOf('mine'));
  await wait(1000);
  expect(states.at(-1)).toBe('conflict');
  saver.stop();
  expect(saver.rebase(mapOf('theirs'), version)).toBe(false);
});
