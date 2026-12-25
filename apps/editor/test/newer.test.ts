import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { sharingFiles, watch } from '../src/newer.ts';

let visibility: DocumentVisibilityState = 'visible';
beforeEach(() => {
  vi.useFakeTimers();
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const show = (state: DocumentVisibilityState) => {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
};

test('asks every 3 seconds, and only while the page is in view', async () => {
  const ask = vi.fn(async () => true);
  const stop = watch(ask);
  await wait(9000);
  expect(ask).toHaveBeenCalledTimes(3);
  show('hidden');
  await wait(60_000);
  expect(ask).toHaveBeenCalledTimes(3);
  show('visible');
  expect(ask).toHaveBeenCalledTimes(4); // at once
  await wait(3000);
  expect(ask).toHaveBeenCalledTimes(5);
  stop();
  show('visible');
  window.dispatchEvent(new Event('online'));
  await wait(60_000);
  expect(ask).toHaveBeenCalledTimes(5);
});

test('waits longer and longer for an answer, and asks at once when the connection is back', async () => {
  let isReached = false;
  const times: number[] = [];
  const begin = Date.now();
  const stop = watch(async () => {
    times.push((Date.now() - begin) / 1000);
    return isReached;
  });
  await wait(112_000);
  expect(times).toEqual([3, 9, 21, 51, 81, 111]);
  isReached = true;
  window.dispatchEvent(new Event('online'));
  await wait(3000);
  expect(times.slice(6)).toEqual([112, 115]);
  stop();
});

test('never asks twice at once', async () => {
  let answer = (_: boolean) => {};
  const ask = vi.fn(() => new Promise<boolean>(resolve => (answer = resolve)));
  const stop = watch(ask);
  await wait(3000);
  await wait(20_000);
  show('visible');
  window.dispatchEvent(new Event('online'));
  expect(ask).toHaveBeenCalledTimes(1);
  answer(true);
  await wait(3000);
  expect(ask).toHaveBeenCalledTimes(2);
  stop();
});

test('files that did not change stay the same objects', () => {
  const before = { sheets: [], entries: { a: new Uint8Array([1, 2]), b: new Uint8Array([3]) } };
  const same = sharingFiles({ sheets: [], entries: { a: new Uint8Array([1, 2]), b: new Uint8Array([3]) } }, before);
  expect(same.entries).toBe(before.entries);
  const other = sharingFiles({ sheets: [], entries: { a: new Uint8Array([1, 2]), b: new Uint8Array([4]), constructor: new Uint8Array([5]) } }, before);
  expect(other.entries.a).toBe(before.entries.a);
  expect([...other.entries.b!, ...other.entries.constructor as unknown as Uint8Array]).toEqual([4, 5]);
  expect(Object.keys(sharingFiles({ sheets: [], entries: { a: new Uint8Array([1, 2]) } }, before).entries)).toEqual(['a']);
});
