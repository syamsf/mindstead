import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openXmind } from '@mindmap/core';
import { expect, test } from 'vitest';
import { buildXmind, fixture } from '../../../packages/core/test/helpers.ts';
import { describeTime } from '../src/MapCard.tsx';
import type { FakeServer } from './fakeServer.ts';
import { fileOf, start } from './helpers.tsx';

const user = userEvent.setup();
const map = buildXmind([{ rootTopic: { title: 'root' } }]);
const names = () => screen.queryAllByRole('listitem').map(item => within(item).getByRole('link').textContent);
const cards = () => [...document.querySelectorAll('.card-name')].map(name => name.textContent);
const button = (name: string) => screen.getByRole('button', { name });

async function choose(what: string, item: string) {
  await user.click(await screen.findByRole('button', { name: `Options for ${what}` }));
  await user.click(screen.getByRole('menuitem', { name: item }));
}
async function startWithMaps(...paths: string[]): Promise<FakeServer> {
  const server = start();
  paths.forEach((path, i) => server.put(path, map, new Date(2026, 0, i + 1).getTime()));
  await waitFor(() => expect(names().length).toBeGreaterThan(0));
  return server;
}

test('shows the maps and folders here, last changed first', async () => {
  await startWithMaps('Old.xmind', 'Work/Deep/Far.xmind', 'New.xmind', 'Home/x.xmind');
  expect(names().slice(0, 2)).toEqual(['Home', 'Work']);
  expect(cards()).toEqual(['New', 'Old']);
  expect(screen.getByRole('link', { name: /^New/ })).toHaveAttribute('href', '/map/New');
  expect(document.querySelector('img')).toHaveAttribute('src', expect.stringMatching(/^\/api\/thumbnail\?path=New.xmind&v=\d+-\d+$/));
  await user.click(screen.getByRole('link', { name: 'Work' }));
  expect(location.pathname).toBe('/folder/Work');
  await user.click(screen.getByRole('link', { name: 'Deep' }));
  expect(cards()).toEqual(['Far']);
  await user.click(within(screen.getByRole('navigation')).getByRole('link', { name: 'Maps' }));
  expect(cards()).toEqual(['New', 'Old']);
});

test('shows a card without a picture when there is none', async () => {
  await startWithMaps('Plan.xmind');
  fireEvent.error(document.querySelector('img')!);
  expect(screen.getByText('No preview')).toBeVisible();
});

test('finds maps in every folder, whatever the capitals and accents', async () => {
  await startWithMaps('Café.xmind', 'Work/cafe 2.xmind', 'Tea.xmind');
  await user.type(screen.getByRole('searchbox'), 'CAFE');
  expect(cards()).toEqual(['cafe 2', 'Café']);
  expect(screen.getByText(/Work ·/)).toBeVisible();
  await user.type(screen.getByRole('searchbox'), 'x');
  expect(screen.getByText('No map is called “CAFEx”.')).toBeVisible();
  await user.clear(screen.getByRole('searchbox'));
  expect(cards()).toEqual(['Tea', 'Café']);
});

test('a new map opens at once', async () => {
  const server = start({ 'Plan.xmind': map });
  await user.click(await screen.findByRole('button', { name: 'New map' }));
  await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus());
  await user.keyboard('Plan{Enter}');
  expect(await screen.findByRole('treeitem')).toHaveTextContent('Plan');
  expect(location.pathname).toBe('/map/Plan%202'); // the name was taken
  expect(openXmind(server.maps.get('Plan 2.xmind')!.bytes).sheets[0]!.rootTopic.title).toBe('Plan');
});

test('makes folders, and says when a name is taken', async () => {
  await startWithMaps('Work/Plan.xmind');
  await user.click(button('New folder'));
  await user.keyboard('Work{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('The name “Work” is taken here.');
  await user.clear(screen.getByLabelText('Name'));
  await user.type(screen.getByLabelText('Name'), 'Home{Enter}');
  await waitFor(() => expect(names()).toEqual(['Home', 'Work']));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('renames maps and folders', async () => {
  const server = await startWithMaps('Work/Plan.XMIND');
  await choose('Work', 'Rename');
  expect(screen.getByLabelText('Name')).toHaveValue('Work');
  await user.keyboard('Job{Enter}');
  await user.click(await screen.findByRole('link', { name: 'Job' }));
  await choose('Plan', 'Rename');
  await user.keyboard('.x{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('“.x” cannot be used as a name.');
  await user.clear(screen.getByLabelText('Name'));
  await user.keyboard('Idea{Enter}');
  await waitFor(() => expect(cards()).toEqual(['Idea']));
  expect([...server.maps.keys()]).toEqual(['Job/Idea.XMIND']);
});

test('moves maps and folders, but no folder into itself', async () => {
  const server = await startWithMaps('Plan.xmind', 'Work/Deep/x.xmind', 'Home/y.xmind');
  const folders = () => screen.getAllByRole('option').map(option => option.textContent);
  await choose('Work', 'Move');
  expect(folders()).toEqual(['Maps', 'Home']);
  await user.click(button('Cancel'));
  await choose('Plan', 'Move');
  expect(folders()).toEqual(['Maps', 'Home', 'Work', 'Work / Deep']);
  await user.selectOptions(screen.getByLabelText('To folder'), 'Work / Deep');
  await user.click(button('Move'));
  await waitFor(() => expect(cards()).toEqual([]));
  expect(server.maps.has('Work/Deep/Plan.xmind')).toBe(true);
});

test('duplicates', async () => {
  await startWithMaps('Plan.xmind');
  await choose('Plan', 'Duplicate');
  await waitFor(() => expect(cards()).toEqual(['Plan copy', 'Plan']));
});

test('asks before deleting', async () => {
  const server = await startWithMaps('Plan.xmind', 'Work/a.xmind', 'Work/Deep/b.xmind');
  await choose('Plan', 'Delete');
  expect(screen.getByRole('dialog', { name: 'Delete Plan?' })).toHaveTextContent('The map goes to the trash folder on the server');
  await user.click(button('Cancel'));
  expect(server.maps.has('Plan.xmind')).toBe(true);
  await choose('Work', 'Delete');
  expect(screen.getByRole('dialog')).toHaveTextContent('The folder and the 2 maps in it go to the trash');
  await user.click(button('Delete'));
  await waitFor(() => expect(names()).toHaveLength(1));
  expect([...server.maps.keys()]).toEqual(['Plan.xmind']);
});

test('uploads what can be opened, and says why the rest was left out', async () => {
  const server = await startWithMaps('Work/Plan.xmind');
  await user.click(screen.getByRole('link', { name: 'Work' }));
  const files = [fileOf('Plan.xmind', map), fileOf('old.xmind', fixture('xmind-8')), fileOf('Idea.xmind', map)];
  await user.upload(screen.getByLabelText('Upload maps'), files);
  expect(await screen.findByRole('alert')).toHaveTextContent('old.xmind was made with XMind 8 or earlier');
  await waitFor(() => expect(cards().sort()).toEqual(['Idea', 'Plan', 'Plan 2']));
  fireEvent.drop(screen.getByRole('main'), { dataTransfer: { files: [fileOf('Dropped.xmind', map)] } });
  await waitFor(() => expect(server.maps.has('Work/Dropped.xmind')).toBe(true));
});

test('says when the server cannot be reached, and when something is gone', async () => {
  const server = await startWithMaps('Plan.xmind');
  server.maps.clear();
  await choose('Plan', 'Duplicate');
  expect(await screen.findByRole('alert')).toHaveTextContent('Plan is no longer there.');
  server.trouble = 'offline';
  await user.click(button('New folder'));
  await user.keyboard('x{Enter}');
  const dialog = screen.getByRole('dialog');
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('The server cannot be reached.');
});

test('signs out', async () => {
  await startWithMaps('Plan.xmind');
  await user.click(button('More'));
  await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));
  expect(await screen.findByLabelText('Password')).toBeVisible();
  expect(cards()).toEqual([]);
});

test('an empty home page says what to do', async () => {
  start();
  expect(await screen.findByText('No maps here yet. Make a new one, or drop .xmind files here.')).toBeVisible();
});

test('times are easy to read', () => {
  const now = new Date(2026, 11, 23, 15, 0);
  expect(describeTime(new Date(2026, 11, 23, 4, 5).getTime(), now)).toBe('Today, 04:05');
  expect(describeTime(new Date(2026, 11, 22, 23, 59).getTime(), now)).toBe('Yesterday');
  expect(describeTime(new Date(2026, 11, 3).getTime(), now)).toBe('3 Dec 2026');
});

test('a slash in a name is refused, since it would mean a folder', async () => {
  const server = await startWithMaps('Work/x.xmind', 'Plan.xmind');
  await choose('Plan', 'Rename');
  await user.clear(screen.getByLabelText('Name'));
  await user.type(screen.getByLabelText('Name'), 'Work/Plan{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('/');
  expect(server.maps.has('Plan.xmind')).toBe(true);
  await user.click(button('Cancel'));
  await user.click(button('New map'));
  await user.type(screen.getByLabelText('Name'), '9/11 notes{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('/');
  expect(server.maps.size).toBe(2);
});

test('says when a name is too long', async () => {
  await startWithMaps('Plan.xmind');
  await user.click(button('New folder'));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'é'.repeat(128) } });
  await user.type(screen.getByLabelText('Name'), '{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent(/^This name is too long\.$/);
});
