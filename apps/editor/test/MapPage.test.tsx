import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openXmind, saveXmind, type Workbook } from '@mindmap/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import type { Draft } from '../src/drafts.ts';
import { fakeDrafts } from './fakeDrafts.ts';
import { fakeServer } from './fakeServer.ts';
import { startWith, t, titles, topic } from './helpers.tsx';

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const path = 'Work/Plan.xmind';
const mapOf = (...names: string[]): Workbook => ({ sheets: [{ title: 'S', rootTopic: t('root', ...names.map(name => t(name))) }], entries: {} });
const bytesOf = (...names: string[]) => saveXmind(mapOf(...names));
const draftOf = (base: string, changed: number, ...names: string[]): Draft => ({ id: names.join(), path, base, workbook: mapOf(...names), sent: [], changed });

async function setUp(drafts = fakeDrafts(), server = fakeServer({ [path]: bytesOf('a') })) {
  const user = userEvent.setup({ advanceTimers: ms => void vi.advanceTimersByTime(ms) });
  startWith(server, { page: 'map', path }, drafts);
  await screen.findByRole('tree');
  const onServer = (at = path) => {
    const { bytes } = server.maps.get(at)!;
    return openXmind(bytes).sheets[0]!.rootTopic.children!.attached!.map(child => child.title);
  };
  return { user, server, drafts, onServer };
}
const status = () => document.querySelector('.save-state')!.textContent;
const pause = (ms = 1100) => act(() => vi.advanceTimersByTimeAsync(ms));
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const comeBack = async () => {
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  await pause(300);
};

test('saves by itself and says so', async () => {
  const { user, onServer } = await setUp();
  expect(status()).toBe('Saved');
  await user.click(topic('a'));
  await user.keyboard('new{Enter}');
  expect(status()).toBe('Saving…');
  await pause();
  expect(status()).toBe('Saved');
  expect(onServer()).toEqual(['new']);
});

test('saves a half-typed title, and the old one after Escape', async () => {
  const { user, server, onServer } = await setUp();
  await user.click(topic('a'));
  await user.keyboard('hal');
  await pause();
  expect(onServer()).toEqual(['hal']);
  await user.keyboard('f');
  await pause();
  expect(onServer()).toEqual(['half']);
  const saves = () => server.calls.filter(call => call.startsWith('save')).length;
  const before = saves();
  await user.keyboard('{Enter}');
  await pause();
  expect([onServer(), saves(), status()]).toEqual([['half'], before, 'Saved']); // the same map again
  await user.keyboard('other');
  await pause();
  await user.keyboard('{Escape}');
  await pause();
  expect(onServer()).toEqual(['half']);
  await user.keyboard('{Control>}z{/Control}');
  await pause();
  expect(onServer()).toEqual(['a']); // typing was one step, not one for each save
});

test('says when the server is away and when it refuses', async () => {
  const { user, server, onServer } = await setUp();
  server.trouble = 'offline';
  await user.keyboard('{Tab}');
  await pause();
  expect(status()).toBe('Offline. Your changes are kept in this browser.');
  server.trouble = 'refused';
  await pause(2000);
  expect(status()).toBe('Not saved. Trying again.');
  server.trouble = null;
  await pause(30_000);
  expect(status()).toBe('Saved');
  expect(onServer()).toEqual(['a', 'Main topic 2']);
});

test('asks before the tab closes only while something would be lost', async () => {
  const leavingIsStopped = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const { user, server, drafts } = await setUp();
  expect(leavingIsStopped()).toBe(false);
  server.trouble = 'offline';
  await user.keyboard('{Tab}');
  await pause();
  expect(leavingIsStopped()).toBe(false); // it is in the draft
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  drafts.isBroken = true;
  await user.keyboard('{Tab}');
  await pause();
  expect(leavingIsStopped()).toBe(true);
});

test('conflict: loads the newer version', async () => {
  const { user, server, drafts, onServer } = await setUp();
  server.put(path, bytesOf('theirs'));
  await user.keyboard('{Tab}');
  await pause();
  expect(screen.getByRole('dialog', { name: 'This map was changed somewhere else' })).toBeVisible();
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.getByRole('dialog')).toHaveFocus(); // and none of its buttons
  fireEvent.click(screen.getByRole('button', { name: /^Load the newer version/ }));
  expect([...drafts.stored.keys()]).toHaveLength(1); // that was only the first of two steps
  click('Back');
  fireEvent.click(screen.getByRole('button', { name: /^Load the newer version/ }));
  click('Drop my changes');
  await waitFor(() => expect(titles()).toEqual(['root', 'theirs']));
  expect([status(), onServer(), drafts.stored.size]).toEqual(['Saved', ['theirs'], 0]);
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.keyboard('{Tab}');
  await pause();
  expect(onServer()).toEqual(['theirs', 'Main topic 2']);
});

test('conflict: goes on in a copy', async () => {
  const { user, server, drafts, onServer } = await setUp();
  server.put(path, bytesOf('theirs'));
  await user.keyboard('{Tab}');
  await pause();
  server.trouble = 'offline';
  click('Save mine as a copy');
  expect(await screen.findByRole('alert')).toHaveTextContent('The server cannot be reached.');
  server.trouble = null;
  click('Save mine as a copy');
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Plan (my changes)' })).toBeVisible());
  await screen.findByRole('tree');
  expect(decodeURIComponent(location.pathname)).toBe('/map/Work/Plan (my changes)');
  expect(titles()).toEqual(['root', 'a', 'Main topic 2']);
  expect([onServer(), onServer('Work/Plan (my changes).xmind'), drafts.stored.size]).toEqual([['theirs'], ['a', 'Main topic 2'], 0]);
  await user.keyboard('{Tab}');
  await pause();
  expect(onServer('Work/Plan (my changes).xmind')).toHaveLength(3);
});

test('a map that was deleted can be saved as a copy or left', async () => {
  const { user, server, drafts } = await setUp();
  server.maps.delete(path);
  await user.keyboard('{Tab}');
  await pause();
  expect(screen.getByRole('dialog', { name: 'This map was moved or deleted' })).toBeVisible();
  click('Back to maps');
  expect(await screen.findByRole('button', { name: 'New map' })).toBeVisible();
  expect(server.maps.has(path)).toBe(false);
  await pause();
  expect(screen.getByRole('button', { name: 'Save as a copy' })).toBeVisible();
  expect(drafts.stored.size).toBe(1); // nothing is thrown away
});

test('signed out while editing: signs in over the map and goes on', async () => {
  const { user, server, onServer } = await setUp();
  server.trouble = 'signed-out';
  await user.click(topic('a'));
  await user.keyboard('new');
  await pause();
  const dialog = screen.getByRole('dialog', { name: 'Sign in again' });
  expect(titles()).toEqual(['root', 'new']);
  fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'right' } });
  fireEvent.submit(within(dialog).getByLabelText('Password').closest('form')!);
  await waitFor(() => expect(onServer()).toEqual(['new']));
  await pause();
  expect(status()).toBe('Saved');
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('restores and saves what a closed tab left behind', async () => {
  const server = fakeServer({ [path]: bytesOf('a') });
  const { onServer, drafts } = await setUp(fakeDrafts([draftOf('v1', 5, 'left')]), server);
  expect(titles()).toEqual(['root', 'left']);
  expect(screen.getByRole('status')).toHaveTextContent('Restored changes that had not been saved.');
  await pause(0);
  expect([onServer(), drafts.stored.size]).toEqual([['left'], 0]);
  click('Dismiss');
  expect(screen.queryByRole('status')).toBeNull();
});

test('a draft on an older version is shown with the question', async () => {
  const server = fakeServer({ [path]: bytesOf('a') });
  server.put(path, bytesOf('theirs'));
  const { onServer } = await setUp(fakeDrafts([draftOf('v1', 5, 'left')]), server);
  expect(titles()).toEqual(['root', 'left']);
  await pause(0);
  expect(screen.getByRole('dialog', { name: 'This map was changed somewhere else' })).toBeVisible();
  expect(onServer()).toEqual(['theirs']);
});

test('a draft that is already on the server needs no words', async () => {
  const { drafts } = await setUp(fakeDrafts([draftOf('v0', 5, 'a')]));
  expect(screen.queryByRole('status')).toBeNull();
  await pause(0);
  expect(drafts.stored.size).toBe(0);
});

test('drafts of several closed tabs all survive', async () => {
  const { onServer, drafts } = await setUp(fakeDrafts([draftOf('v1', 5, 'older'), draftOf('v1', 9, 'newer'), { ...draftOf('v1', 7, 'elsewhere'), path: 'Other.xmind' }]));
  await pause(0);
  expect(titles()).toEqual(['root', 'newer']);
  expect([onServer(), onServer('Work/Plan (my changes).xmind')]).toEqual([['newer'], ['older']]);
  expect(screen.getByRole('status')).toHaveTextContent('Changes from another tab are now in the map Plan (my changes).');
  expect([...drafts.stored.keys()]).toEqual(['elsewhere']);
});

test('a draft of a map that is gone, or cannot be read any more, is still shown', async () => {
  const { drafts } = await setUp(fakeDrafts([draftOf('v1', 5, 'left')]), fakeServer());
  expect(titles()).toEqual(['root', 'left']);
  expect(await screen.findByRole('dialog', { name: 'This map was moved or deleted' })).toBeVisible();
  await pause();
  expect(drafts.stored.size).toBe(1);
  cleanup();

  const broken = await setUp(fakeDrafts([draftOf('v0', 5, 'left')]), fakeServer({ [path]: new Uint8Array([1]) }));
  expect(titles()).toEqual(['root', 'left']);
  expect(await screen.findByRole('dialog', { name: 'This map was changed somewhere else' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /^Load the newer version/ }));
  click('Drop my changes');
  expect(await screen.findByRole('alert')).toBeVisible();
  await pause();
  expect(broken.drafts.stored.size).toBe(1); // nothing is dropped before there is something to load
});

test('coming back to the tab loads what another device saved', async () => {
  const { user, server } = await setUp();
  await comeBack();
  expect(screen.queryByRole('status')).toBeNull();
  server.put(path, bytesOf('theirs'));
  await comeBack();
  expect(titles()).toEqual(['root', 'theirs']);
  expect(screen.getByRole('status')).toHaveTextContent('Updated to the latest version.');
  server.put(path, new Uint8Array([1])); // broken by some other program
  await comeBack();
  expect(titles()).toEqual(['root', 'theirs']);
  server.maps.delete(path);
  await comeBack();
  expect(screen.getByRole('dialog', { name: 'This map was moved or deleted' })).toBeVisible();
});

test('coming back with unsaved changes never drops them', async () => {
  const { user, server } = await setUp();
  await user.keyboard('{Tab}');
  server.put(path, bytesOf('theirs'));
  await comeBack();
  expect(titles()).toEqual(['root', 'a', 'Main topic 2']);
  expect(screen.getByRole('dialog', { name: 'This map was changed somewhere else' })).toBeVisible();
});

test('changes made while a newer version loads are kept', async () => {
  const { user, server } = await setUp();
  server.put(path, bytesOf('theirs'));
  const open = server.open.bind(server);
  server.open = async at => {
    await new Promise(resolve => setTimeout(resolve, 500));
    return open(at);
  };
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  await user.keyboard('{Tab}');
  await pause(700);
  expect(titles()).toEqual(['root', 'a', 'Main topic 2']);
});

test('leaving saves first, but does not wait forever', async () => {
  const { user, onServer, server } = await setUp();
  await user.keyboard('{Tab}');
  click('Maps');
  expect(await screen.findByRole('button', { name: 'New map' })).toBeVisible();
  expect(onServer()).toEqual(['a', 'Main topic 2']);
  expect(location.pathname).toBe('/folder/Work');
});

test('says so when a map cannot be fetched, and tries again', async () => {
  const server = fakeServer({ [path]: buildXmind([{ rootTopic: t('root') }]) });
  server.trouble = 'offline';
  startWith(server, { page: 'map', path });
  expect(await screen.findByRole('alert')).toHaveTextContent('The server cannot be reached.');
  server.trouble = null;
  click('Try again');
  expect(await screen.findByRole('tree')).toBeVisible();
});

test('signs in again while a question is open, and then answers it', async () => {
  const { user, server, onServer } = await setUp();
  server.put(path, bytesOf('theirs'));
  await user.keyboard('{Tab}');
  await pause();
  server.trouble = 'signed-out';
  click('Save mine as a copy');
  const dialog = await screen.findByRole('dialog', { name: 'Sign in again' });
  fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'right' } });
  fireEvent.submit(within(dialog).getByLabelText('Password').closest('form')!);
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Sign in again' })).toBeNull());
  expect(screen.getByRole('dialog', { name: 'This map was changed somewhere else' })).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
  click('Save mine as a copy');
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Plan (my changes)' })).toBeVisible());
  expect(onServer('Work/Plan (my changes).xmind')).toEqual(['a', 'Main topic 2']);
});
