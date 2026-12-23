import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { openXmind, saveXmind, type Workbook } from '@mindmap/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Draft } from '../src/drafts.ts';
import { fakeDrafts } from './fakeDrafts.ts';
import { fakeServer, type FakeServer } from './fakeServer.ts';
import { startWith, t, titles } from './helpers.tsx';

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

const path = 'Work/Plan.xmind';
const copy = 'Work/Plan (my changes).xmind';
const mapOf = (name: string): Workbook => ({ sheets: [{ title: 'S', rootTopic: t('root', t(name)) }], entries: {} });
const bytesOf = (name: string) => saveXmind(mapOf(name));
const draftOf = (name: string, changed = 1, base = 'v1', at = path): Draft => ({ id: name, path: at, base, workbook: mapOf(name), sent: null, changed });
const onServer = (server: FakeServer, at = path) => openXmind(server.maps.get(at)!.bytes).sheets[0]!.rootTopic.children!.attached![0]!.title;
const pause = (ms = 100) => act(() => vi.advanceTimersByTimeAsync(ms));
const list = () => screen.queryByRole('list', { name: 'Changes that are not on the server' });
const rows = () => (list() ? within(list()!).getAllByRole('listitem').map(row => row.querySelector('span')!.textContent) : []);
const comeBack = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));

test('sends what a closed tab left behind, and shows the new state of the map', async () => {
  const server = fakeServer({ [path]: bytesOf('a') });
  const drafts = fakeDrafts([draftOf('left')]);
  startWith(server, undefined, drafts);
  await pause();
  expect([onServer(server), drafts.stored.size, rows()]).toEqual(['left', 0, []]);
  expect(server.calls.at(-1)).toBe('list');
  expect(server.calls.indexOf(`save ${path}`)).toBeLessThan(server.calls.lastIndexOf('list'));
});

test('a conflict is listed, and opening the map asks', async () => {
  const server = fakeServer({ [path]: bytesOf('a') });
  server.put(path, bytesOf('theirs'));
  const drafts = fakeDrafts([draftOf('left')]);
  startWith(server, undefined, drafts);
  await pause();
  expect(rows()).toEqual(['Plan has changes in this browser that are not on the server.']);
  expect([onServer(server), drafts.stored.size]).toEqual(['theirs', 1]);
  fireEvent.click(within(list()!).getByRole('button', { name: 'Open' }));
  await screen.findByRole('tree');
  expect(titles()).toEqual(['root', 'left']);
  expect(await screen.findByRole('dialog', { name: 'This map was changed somewhere else' })).toBeVisible();
});

test('a map that is gone can be saved as a copy', async () => {
  const server = fakeServer({ 'Work/Other.xmind': bytesOf('x') });
  const drafts = fakeDrafts([draftOf('left')]);
  startWith(server, { page: 'home', folder: 'Work' }, drafts);
  await pause();
  expect(rows()).toHaveLength(1);
  server.trouble = 'offline';
  fireEvent.click(screen.getByRole('button', { name: 'Save as a copy' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The server cannot be reached.');
  expect(drafts.stored.size).toBe(1);
  server.trouble = null;
  fireEvent.click(screen.getByRole('button', { name: 'Save as a copy' }));
  await waitFor(() => expect(screen.getByRole('link', { name: /my changes/ })).toBeVisible());
  expect([onServer(server, copy), drafts.stored.size, list()]).toEqual(['left', 0, null]);
});

test('while the server is away it says so, and tries again', async () => {
  const server = fakeServer({ [path]: bytesOf('a') });
  server.trouble = 'offline';
  startWith(server, undefined, fakeDrafts([draftOf('left')]));
  await pause();
  expect(rows()).toEqual(['Plan has changes in this browser that are not on the server. They are sent as soon as it can be reached.']);
  server.trouble = null;
  await pause(2500);
  expect([onServer(server), list()]).toEqual(['left', null]);
});

test('several drafts of one map: the newest is sent, and the next one asks', async () => {
  const server = fakeServer({ [path]: bytesOf('a'), 'B.xmind': bytesOf('b') });
  const drafts = fakeDrafts([draftOf('older', 1), draftOf('newer', 2), draftOf('other', 3, 'v2', 'B.xmind')]);
  startWith(server, undefined, drafts);
  await pause();
  expect([onServer(server), onServer(server, 'B.xmind')]).toEqual(['newer', 'other']);
  expect([rows().length, [...drafts.stored.keys()]]).toEqual([1, ['older']]);
});

test('signed out: the changes are sent after signing in', async () => {
  const server = fakeServer({ [path]: bytesOf('a') });
  server.trouble = 'signed-out';
  startWith(server, undefined, fakeDrafts([draftOf('left')]));
  fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'right' } });
  fireEvent.submit(screen.getByLabelText('Password').closest('form')!);
  await pause();
  expect(onServer(server)).toBe('left');
});

test('coming back to the tab looks again', async () => {
  const server = fakeServer({ [path]: bytesOf('a') });
  const drafts = fakeDrafts();
  startWith(server, undefined, drafts);
  await pause();
  drafts.stored.set('left', draftOf('left')); // another tab was closed
  await comeBack();
  await pause();
  expect([onServer(server), drafts.stored.size]).toEqual(['left', 0]);
});

test('opening the map while its changes are being sent shows them', async () => {
  const server = fakeServer({ [path]: bytesOf('a') });
  let arrive = () => {};
  server.beforeSave = () => new Promise<void>(resolve => (arrive = resolve));
  startWith(server, { page: 'home', folder: 'Work' }, fakeDrafts([draftOf('left')]));
  fireEvent.click(await screen.findByRole('link', { name: /Plan/ }));
  await pause();
  arrive();
  await screen.findByRole('tree');
  expect(titles()).toEqual(['root', 'left']);
  expect(document.querySelector('.save-state')).toHaveTextContent('Saved');
  expect(screen.queryByRole('dialog')).toBeNull();
});
