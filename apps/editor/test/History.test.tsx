import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openXmind, saveXmind, type Topic, type Workbook } from '@mindmap/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Route } from '../src/route.ts';
import { fakeDrafts } from './fakeDrafts.ts';
import { fakeServer } from './fakeServer.ts';
import { startWith, t } from './helpers.tsx';

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.innerWidth = 1500;
});

const path = 'Work/Garden.xmind';
/** In the time zone of this device. */
const THEN = new Date(2026, 11, 3, 14, 5).getTime();
const EARLIER = new Date(2025, 0, 31, 9, 0).getTime();
const TITLE = '3 Dec 2026, 14:05';
/** A topic whose id is its title. */
const i = (title: string, ...attached: Topic[]): Topic => ({ ...t(title, ...attached), id: title });
const mapOf = (...topics: Topic[]): Workbook => ({ sheets: [{ id: 's', title: 'S', rootTopic: i('Garden', ...topics) }], entries: {} });
const bytesOf = (...topics: Topic[]) => saveXmind(mapOf(...topics));

async function setUp({ now = [i('a')], then = [i('a'), i('b', i('c'))], route = {} }: { now?: Topic[]; then?: Topic[] | null; route?: Partial<Route> } = {}) {
  const user = userEvent.setup({ advanceTimers: ms => void vi.advanceTimersByTime(ms) });
  const server = fakeServer({ [path]: bytesOf(...now) });
  const name = then ? server.keep(path, bytesOf(...then), THEN) : '';
  startWith(server, { page: 'map', path, ...route } as Route, fakeDrafts());
  await waitFor(() => expect(document.querySelector('.save-state')).not.toBeNull());
  const onServer = () => openXmind(server.maps.get(path)!.bytes).sheets[0]!.rootTopic.children?.attached?.map(({ title }) => title) ?? [];
  return { user, server, name, onServer };
}
type User = Awaited<ReturnType<typeof setUp>>['user'];
const pause = (ms = 1100) => act(() => vi.advanceTimersByTimeAsync(ms));
const dialog = () => screen.getByRole('dialog', { name: /^History of|^An earlier version|^\d+ \w+ \d+, \d\d:\d\d$/ });
const noDialog = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
const LIST = 'History of Garden';
const seeDialog = (name: string) => screen.findByRole('dialog', { name });
const undo = () => fireEvent.click(document.querySelector('[title^="Undo"]')!);
const inside = () => within(dialog());
const press = (user: User, name: string | RegExp) => user.click(inside().getByRole('button', { name }));
const status = () => document.querySelector('.save-state')!.textContent;
/** The topics of the open map, not those of the version over it. */
const titles = () => [...document.querySelectorAll('.workspace [data-key]')].filter(node => !node.closest('dialog')).map(node => node.querySelector('text')?.textContent);
const oldTopics = () => [...dialog().querySelectorAll('[data-key]')].map(node => node.querySelector('text, .line-title')?.textContent);
/** Each group with its lines. */
const changes = () => {
  const groups = within(inside().getByRole('region', { name: 'Changes' })).queryAllByRole('list');
  return Object.fromEntries(groups.map(list => [document.getElementById(list.getAttribute('aria-labelledby')!)!.textContent, within(list).getAllByRole('listitem').map(line => line.querySelector('.change-title')!.textContent)]));
};
async function openList(user: User) {
  await user.click(screen.getByRole('button', { name: 'History' }));
  await seeDialog(LIST);
}
async function openVersion(user: User) {
  await openList(user);
  await user.click(await inside().findByRole('link', { name: new RegExp(TITLE) }));
  await inside().findByRole('region', { name: 'Changes' });
}

test('lists the earlier versions, the newest first', async () => {
  const { user, server } = await setUp();
  server.keep(path, bytesOf(), EARLIER, true);
  await openList(user);
  const lines = (await inside().findAllByRole('listitem')).map(line => line.textContent);
  expect(lines).toEqual([TITLE, '31 Jan 2025, 09:00Before a change by an agent']);
  expect(location.search).toBe('?history');
});

test('says that there is no earlier version yet', async () => {
  const { user } = await setUp({ then: null });
  await openList(user);
  expect(await inside().findByText('No earlier versions yet. The first is kept when you change the map again after an hour.')).toBeVisible();
});

test('the list can be tried again when the server was away', async () => {
  const { user, server } = await setUp();
  server.trouble = 'offline';
  await openList(user);
  expect(await inside().findByRole('alert')).toHaveTextContent('The server cannot be reached.');
  server.trouble = null;
  await press(user, 'Try again');
  expect(await inside().findByRole('link', { name: TITLE })).toBeVisible();
});

test('a version shows what was added, changed and deleted since', async () => {
  const { user } = await setUp({
    now: [{ ...i('a'), title: 'A', labels: ['x'] }, i('new', i('n1'), i('n2')), i('c')],
    then: [i('a'), i('b', i('c'), i('d'))],
  });
  await openVersion(user);
  expect(inside().getByRole('heading', { name: TITLE })).toBeVisible();
  expect(changes()).toEqual({ 'Added (1)': ['new'], 'Changed (2)': ['A', 'c'], 'Deleted (1)': ['b'] });
  const line = (title: string) => inside().getByText(title, { selector: '.change-title' }).closest('li')!;
  expect(line('new')).toHaveTextContent('newand 2 beneath itGarden');
  expect(line('A')).toHaveTextContent('AWas “a”LabelsGarden');
  expect(line('c')).toHaveTextContent('cPlaceGarden');
  expect(line('b')).toHaveTextContent('band 1 beneath itGardenPut back');
  expect(oldTopics()).toEqual(['Garden', 'a', 'b', 'c', 'd']);
  const outlined = [...dialog().querySelectorAll('.outlined')].map(mark => mark.closest('[data-key]')!.querySelector('text')!.textContent);
  expect(outlined).toEqual(['a', 'b', 'c', 'd']);
});

test('says when nothing was added, changed or deleted', async () => {
  const { user, server } = await setUp({ now: [i('a'), i('b')], then: [i('a'), i('b')] });
  server.keep(path, bytesOf(i('b'), i('a')), EARLIER);
  await openVersion(user);
  expect(inside().getByText('No topic was added, changed or deleted since then.')).toBeVisible();
  expect(inside().queryByText(/^Only the order/)).toBeNull();
  await press(user, 'All versions');
  await user.click(await inside().findByRole('link', { name: /2025/ }));
  expect(await inside().findByText('Only the order or the look of the sheet differs.')).toBeVisible();
});

test('lists at most 200 changes of each kind', async () => {
  const { user } = await setUp({ now: Array.from({ length: 1234 }, (_, n) => i(`n${n}`)), then: [] });
  await openVersion(user);
  expect(changes()['Added (1,234)']).toHaveLength(200);
  expect(inside().getByText('1,034 more')).toBeVisible();
});

test('puts a deleted topic back, as one step', async () => {
  const { user, onServer } = await setUp();
  await openVersion(user);
  await press(user, 'Put back');
  expect(inside().getByText('No topic was added, changed or deleted since then.')).toBeVisible();
  expect(titles()).toEqual(['Garden', 'a', 'b', 'c']);
  await pause();
  expect(onServer()).toEqual(['a', 'b']);
  fireEvent.click(inside().getByRole('button', { name: 'All versions' }));
  await seeDialog(LIST);
  await press(user, 'Close');
  await noDialog();
  undo();
  expect(titles()).toEqual(['Garden', 'a']);
});

test('puts back what was deleted while only a branch is shown', async () => {
  const { user } = await setUp({ now: [i('a', i('a1'))], then: [i('a', i('a1')), i('b')] });
  await user.click(document.querySelector('.workspace [data-key="r.0"]')!);
  await user.click(screen.getByRole('button', { name: 'Show branch only' }));
  expect(titles()).toEqual(['a', 'a1']);
  await openVersion(user);
  await press(user, 'Put back');
  expect(titles()).toEqual(['Garden', 'a', 'a1', 'b']);
});

test('a deleted sheet can be put back', async () => {
  const user = userEvent.setup({ advanceTimers: ms => void vi.advanceTimersByTime(ms) });
  const [now, costs] = [mapOf(i('a')), { id: 'costs', title: 'Costs', rootTopic: { ...i('Money', i('x')), id: 'm' } }];
  const server = fakeServer({ [path]: saveXmind(now) });
  server.keep(path, saveXmind({ ...now, sheets: [...now.sheets, costs] }), THEN);
  startWith(server, { page: 'map', path }, fakeDrafts());
  await screen.findByRole('tree');
  await openVersion(user);
  expect(changes()).toEqual({ 'Deleted (1)': ['Costs'] });
  expect(inside().getByText('Sheet with 2 topics')).toBeVisible();
  await user.selectOptions(inside().getByRole('combobox', { name: 'Sheet' }), 'Costs');
  expect(oldTopics()).toEqual(['Money', 'x']);
  await press(user, 'Put back');
  expect(screen.getByRole('tab', { name: 'Costs', hidden: true })).toBeInTheDocument();
  expect(titles()).toEqual(['Money', 'x']);
});

test('restores the whole map, saves first what is not saved, and can be undone', async () => {
  const { user, server, name, onServer } = await setUp();
  await user.keyboard('{Tab}new{Enter}');
  await openVersion(user);
  await press(user, 'Restore');
  const question = screen.getByRole('dialog', { name: `Restore the version of ${TITLE}?` });
  await user.click(within(question).getByRole('button', { name: 'Cancel' }));
  expect(server.calls.some(call => call.startsWith('restore'))).toBe(false);
  await press(user, 'Restore');
  await user.click(within(screen.getByRole('dialog', { name: /^Restore/ })).getByRole('button', { name: 'Restore' }));
  await noDialog();
  expect(server.calls.filter(call => /^(save|restore)/.test(call))).toEqual([`save ${path}`, `restore ${name} over v2`]);
  expect(openXmind(server.kept.get(path)![0]!.bytes).sheets[0]!.rootTopic.children!.attached!.map(({ title }) => title)).toEqual(['a', 'new']);
  expect([titles(), onServer(), status()]).toEqual([['Garden', 'a', 'b', 'c'], ['a', 'b'], 'Saved']);
  expect(screen.getByText(`Restored the version of ${TITLE}.`)).toBeVisible();
  expect(location.search).toBe('');
  undo();
  expect(titles()).toEqual(['Garden', 'a', 'new']);
  await pause();
  expect([onServer(), status()]).toEqual([['a', 'new'], 'Saved']);
});

test('restores nothing while the server is away', async () => {
  const { user, server } = await setUp();
  await user.keyboard('{Tab}new{Enter}');
  await openVersion(user);
  server.trouble = 'offline';
  await press(user, 'Restore');
  const question = screen.getByRole('dialog', { name: /^Restore/ });
  await user.click(within(question).getByRole('button', { name: 'Restore' }));
  expect(await within(question).findByRole('alert')).toHaveTextContent('The server cannot be reached. Check the connection and try again.');
  expect(server.calls.some(call => call.startsWith('restore'))).toBe(false);
  await user.click(within(question).getByRole('button', { name: 'Cancel' }));
  expect(titles()).toEqual(['Garden', 'a', 'new']);
});

test('changes that cannot be saved lead from Restore to the question about them', async () => {
  const { user, server } = await setUp();
  await openVersion(user);
  await press(user, 'Put back');
  server.put(path, bytesOf(i('theirs')));
  await press(user, 'Restore');
  await user.click(within(screen.getByRole('dialog', { name: /^Restore/ })).getByRole('button', { name: 'Restore' }));
  await waitFor(() => expect(screen.getAllByRole('dialog').map(each => each.querySelector('h2')!.textContent)).toEqual(['This map was changed somewhere else']));
  expect(server.calls.some(call => call.startsWith('restore'))).toBe(false);
});

test('a newer version on the server is shown instead of being replaced by Restore', async () => {
  const { user, server, onServer } = await setUp();
  await openVersion(user);
  server.put(path, bytesOf(i('theirs')));
  await press(user, 'Restore');
  await user.click(within(screen.getByRole('dialog', { name: /^Restore/ })).getByRole('button', { name: 'Restore' }));
  await noDialog();
  expect(screen.getByText('Nothing was restored, because the map was changed somewhere else in the meantime.')).toBeVisible();
  await pause(3100);
  expect([titles(), onServer()]).toEqual([['Garden', 'theirs'], ['theirs']]);
});

test('opens a version as a copy', async () => {
  const { user, server, onServer } = await setUp();
  await openVersion(user);
  await press(user, 'Open as a copy');
  await waitFor(() => expect(decodeURIComponent(location.pathname)).toBe('/map/Work/Garden 2026-12-03 14.05'));
  await noDialog();
  await waitFor(() => expect(titles()).toEqual(['Garden', 'a', 'b', 'c']));
  expect([server.maps.size, onServer()]).toEqual([2, ['a']]);
});

test('going back leads from the version to the list and to the map', async () => {
  const { user } = await setUp();
  await user.keyboard('{Tab}new{Enter}');
  await openVersion(user);
  act(() => history.back());
  await seeDialog(LIST);
  act(() => history.back());
  await noDialog();
  undo();
  expect(titles()).toEqual(['Garden', 'a', 'Main topic 2']);
  act(() => history.forward());
  await seeDialog(LIST);
  fireEvent(dialog(), new Event('cancel', { cancelable: true }));
  await noDialog();
  expect(location.search).toBe('');
});

test('an address leads straight to a version, over the map', async () => {
  const name = `${new Date(THEN).toISOString().replaceAll(':', '-')}.xmind`;
  const { user } = await setUp({ route: { history: name } as Partial<Route> });
  expect(await seeDialog(TITLE)).toBeVisible();
  expect(titles()).toEqual(['Garden', 'a']);
  await press(user, 'All versions');
  expect(location.search).toBe('?history');
  await press(user, 'Close');
  await noDialog();
});

test('an address of a version that is gone says so', async () => {
  const { user } = await setUp({ route: { history: 'gone.xmind' } as Partial<Route> });
  await seeDialog('An earlier version');
  expect(await screen.findByRole('alert')).toHaveTextContent('This version is no longer there.');
  await press(user, 'All versions');
  expect(await inside().findByRole('link', { name: TITLE })).toBeVisible();
});

test('a version that cannot be read can be downloaded, and the others still work', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { user, server } = await setUp();
  const name = server.keep(path, new Uint8Array([1, 2, 3]), EARLIER);
  await openList(user);
  await user.click(await inside().findByRole('link', { name: /2025/ }));
  expect(await inside().findByRole('alert')).toHaveTextContent('This version is not an .xmind file.');
  expect(inside().getByRole('link', { name: 'Download it' })).toHaveAttribute('href', `/api/version?path=${encodeURIComponent(path)}&name=${encodeURIComponent(name)}`);
  expect(inside().queryByRole('button', { name: 'Restore' })).toBeNull();
  await press(user, 'All versions');
  await user.click(await inside().findByRole('link', { name: TITLE }));
  expect(await inside().findByRole('button', { name: 'Restore' })).toBeEnabled();
});

test('a phone shows the changes first, and the map and the outline in their place', async () => {
  window.innerWidth = 390;
  const { user } = await setUp();
  await user.click(screen.getByRole('button', { name: 'More' }));
  await user.click(screen.getByRole('menuitem', { name: 'History' }));
  await user.click(await inside().findByRole('link', { name: TITLE }));
  await inside().findByRole('region', { name: 'Changes' });
  expect(within(inside().getByRole('group', { name: 'View' })).getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['Changes', 'Map', 'Outline']);
  expect(oldTopics()).toEqual([]);
  await press(user, 'Map');
  expect(inside().queryByRole('region', { name: 'Changes' })).toBeNull();
  expect(oldTopics()).toEqual(['Garden', 'a', 'b', 'c']);
  await press(user, 'Outline');
  expect(inside().getByRole('tree', { name: 'Outline' })).toBeVisible();
  expect(oldTopics()).toEqual(['Garden', 'a', 'b', 'c']);
  expect([...dialog().querySelectorAll('.line.found')].map(line => line.querySelector('.line-title')!.textContent)).toEqual(['b', 'c']);
});

test('opening the history finishes a title that is being typed', async () => {
  const { user } = await setUp({ then: [i('a')] });
  await user.click(document.querySelector('.workspace [data-key="r.0"]')!);
  await user.keyboard('typed');
  await openVersion(user);
  expect(changes()).toEqual({ 'Changed (1)': ['typed'] });
});

test('a session that ended is renewed over the history', async () => {
  const { user, server } = await setUp();
  server.trouble = 'signed-out';
  await openList(user);
  const signIn = await screen.findByRole('dialog', { name: 'Sign in again' });
  await user.type(within(signIn).getByLabelText('Password'), 'right{Enter}');
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Sign in again' })).toBeNull());
  expect(await inside().findByRole('link', { name: TITLE })).toBeVisible();
});

test('the menu of a map on the home page leads to its history', async () => {
  const user = userEvent.setup({ advanceTimers: ms => void vi.advanceTimersByTime(ms) });
  const server = fakeServer({ [path]: bytesOf(i('a')) });
  startWith(server, { page: 'home', folder: 'Work' }, fakeDrafts());
  await user.click(await screen.findByRole('button', { name: 'Options for Garden' }));
  await user.click(screen.getByRole('menuitem', { name: 'History' }));
  await seeDialog(LIST);
  await press(user, 'Close');
  await noDialog();
  expect(location.pathname).toBe('/map/Work/Garden');
  act(() => history.back());
  expect(await screen.findByRole('button', { name: 'New map' })).toBeVisible();
});

test('says when a topic comes back without its files', async () => {
  const { user } = await setUp({ then: [i('a'), { ...i('b'), href: 'xap:resources/plan.pdf' }] });
  await openVersion(user);
  await press(user, 'Put back');
  expect(inside().getByRole('status')).toHaveTextContent('It is back, but without a file that this version did not have either.');
  expect(titles()).toEqual(['Garden', 'a', 'b']);
});
