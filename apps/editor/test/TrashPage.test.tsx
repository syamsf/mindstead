import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import { ServerError } from '../src/server.ts';
import { fakeServer, type FakeServer } from './fakeServer.ts';
import { startWith, t, titles } from './helpers.tsx';

const user = userEvent.setup();
const map = (title: string) => buildXmind([{ title: 'S', rootTopic: t(title) }]);

async function open(files: string[], deleted: string[]): Promise<FakeServer> {
  const server = fakeServer(Object.fromEntries(files.map(path => [path, map(path)])));
  for (const path of deleted) await server.trash(path);
  startWith(server, { page: 'trash' });
  await screen.findByRole('heading', { name: 'Trash' });
  await waitFor(() => expect(screen.queryByText('Looking into the trash…')).toBeNull());
  return server;
}
const lines = () => screen.queryAllByRole('listitem').map(line => [line.querySelector('.trashed-name')!.textContent, line.querySelector('.quiet')!.textContent]);
const line = (name: string) => within(screen.getAllByRole('listitem').find(each => each.querySelector('.trashed-name')!.textContent === name)!);
const button = (name: string) => screen.getByRole('button', { name });
const question = (name: string | RegExp) => screen.getByRole('dialog', { name });
async function deleteForGood(name: string) {
  await user.click(line(name).getByRole('button', { name: `Options for ${name}` }));
  await user.click(screen.getByRole('menuitem', { name: 'Delete for good' }));
}

test('lists what was deleted, the newest first', async () => {
  await open(['Work/Plan.xmind', 'Old/a.xmind', 'Old/b.xmind', 'One/c.xmind', 'Top.xmind'], ['Work/Plan.xmind', 'Old', 'One', 'Top.xmind']);
  expect(lines()).toEqual([
    ['Top', expect.stringMatching(/^Deleted: Today, \d\d:\d\d$/)],
    ['One', expect.stringMatching(/^Folder with 1 map · Deleted: Today/)],
    ['Old', expect.stringMatching(/^Folder with 2 maps · Deleted: Today/)],
    ['Plan', expect.stringMatching(/^From Work · Deleted: Today/)],
  ]);
  expect(document.title).toBe('Trash');
});

test('puts a map back, and leads to it', async () => {
  const server = await open(['Work/Plan.xmind', 'Top.xmind'], ['Work/Plan.xmind', 'Top.xmind']);
  await user.click(line('Top').getByRole('button', { name: 'Put back' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Top is back.'));
  await user.click(line('Plan').getByRole('button', { name: 'Put back' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Plan is back in Work.'));
  expect([...server.maps.keys()].sort()).toEqual(['Top.xmind', 'Work/Plan.xmind']);
  expect(screen.getByText('The trash is empty.')).toBeVisible();
  await user.click(within(screen.getByRole('status')).getByRole('link', { name: 'Plan' }));
  await screen.findByRole('tree');
  expect([titles(), location.pathname]).toEqual([['Work/Plan.xmind'], '/map/Work/Plan']);
});

test('says under which name something came back, and leads to a folder', async () => {
  const server = await open(['Work/Plan.xmind'], ['Work']);
  server.put('Work/New.xmind', map('new'));
  await user.click(line('Work').getByRole('button', { name: 'Put back' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Work is back as Work 2.'));
  await user.click(screen.getByRole('link', { name: 'Work 2' }));
  expect(await screen.findByRole('link', { name: /Plan/ })).toBeVisible();
  expect(location.pathname).toBe('/folder/Work%202');
});

test('deletes one for good, but asks first', async () => {
  const server = await open(['a.xmind', 'Old/b.xmind', 'Old/c.xmind'], ['a.xmind', 'Old']);
  await deleteForGood('Old');
  expect(question('Delete Old for good?')).toHaveTextContent('The folder and the 2 maps in it cannot be brought back after that, nor can their earlier versions.');
  await user.click(button('Cancel'));
  expect(server.bin).toHaveLength(2);
  await deleteForGood('a');
  expect(question('Delete a for good?')).toHaveTextContent('The map cannot be brought back after that, nor can its earlier versions.');
  await user.click(button('Delete for good'));
  await waitFor(() => expect(lines().map(([name]) => name)).toEqual(['Old']));
  expect(server.bin.map(({ path }) => path)).toEqual(['Old']);
});

test('empties the trash of what was listed, and leaves what came later', async () => {
  const server = await open(['a.xmind', 'b.xmind', 'late.xmind'], ['a.xmind', 'b.xmind']);
  await user.click(button('Empty trash'));
  expect(question('Empty the trash?')).toHaveTextContent('2 maps and folders cannot be brought back after that, nor can their earlier versions: b, a');
  await server.trash('late.xmind');
  await user.click(within(question('Empty the trash?')).getByRole('button', { name: 'Delete for good' }));
  await waitFor(() => expect(lines().map(([name]) => name)).toEqual(['late']));
  expect(server.calls.filter(call => call.startsWith('delete'))).toEqual(['delete for good t5, t4']);
});

test('the question stays what it was when the list is loaded again', async () => {
  const server = await open(['a.xmind', 'b.xmind', 'late.xmind'], ['a.xmind', 'b.xmind']);
  const comeBack = async () => {
    const before = server.calls.length;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(lines()).toHaveLength(server.bin.length));
    expect(server.calls.length).toBeGreaterThan(before);
  };
  await user.click(button('Empty trash'));
  await server.trash('late.xmind');
  await comeBack();
  expect(question('Empty the trash?')).toHaveTextContent('2 maps and folders cannot be brought back after that, nor can their earlier versions: b, a');
  await user.click(button('Cancel'));
  await deleteForGood('a');
  await comeBack();
  await user.click(within(question('Delete a for good?')).getByRole('button', { name: 'Delete for good' }));
  await waitFor(() => expect(lines().map(([name]) => name)).toEqual(['late', 'b']));
});

test('names at most ten when emptying', async () => {
  const paths = Array.from({ length: 13 }, (_, i) => `m${i}.xmind`);
  await open(paths, paths);
  await user.click(button('Empty trash'));
  expect(question('Empty the trash?')).toHaveTextContent('m12, m11, m10, m9, m8, m7, m6, m5, m4, m3 and 3 more');
});

test('an empty trash says so', async () => {
  await open(['a.xmind'], []);
  expect(screen.getByText('The trash is empty.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Empty trash' })).toBeNull();
});

test('says what went wrong, and shows the trash as it is', async () => {
  const server = await open(['Work/Plan.xmind', 'b.xmind'], ['Work/Plan.xmind', 'b.xmind']);
  const { putBack } = server;
  server.putBack = async () => Promise.reject(new ServerError('exists'));
  await user.click(line('Plan').getByRole('button', { name: 'Put back' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Plan stays in the trash, because there is a file where the folder Work has to be.');
  server.putBack = putBack;
  server.bin = server.bin.filter(({ path }) => path === 'b.xmind'); // put back by another device
  await user.click(line('Plan').getByRole('button', { name: 'Put back' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Plan is no longer there.'));
  await waitFor(() => expect(lines().map(([name]) => name)).toEqual(['b']));
});

test('can be tried again when the server was away', async () => {
  const server = fakeServer();
  server.trouble = 'offline';
  startWith(server, { page: 'trash' });
  expect(await screen.findByRole('alert')).toHaveTextContent('The server cannot be reached.');
  server.trouble = null;
  await user.click(button('Try again'));
  expect(await screen.findByText('The trash is empty.')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('asks to sign in again, also in the middle of deleting', async () => {
  const server = await open(['a.xmind'], ['a.xmind']);
  await deleteForGood('a');
  server.trouble = 'signed-out';
  await user.click(button('Delete for good'));
  await user.type(await screen.findByLabelText('Password'), 'right{Enter}');
  await waitFor(() => expect(lines().map(([name]) => name)).toEqual(['a']));
});

test('the pages lead to each other', async () => {
  await open([], []);
  const links = () => within(screen.getByRole('navigation', { name: 'Pages' })).getAllByRole('link').map(({ textContent }) => textContent);
  expect(links()).toEqual(['Maps', 'Due']);
  await user.click(screen.getByRole('link', { name: 'Due' }));
  await screen.findByRole('heading', { name: 'Due' });
  expect(links()).toEqual(['Maps', 'Trash']);
  await user.click(screen.getByRole('link', { name: 'Maps' }));
  await screen.findByRole('heading', { name: 'Maps' });
  expect(links()).toEqual(['Due', 'Trash']);
  await user.click(screen.getByRole('link', { name: 'Trash' }));
  expect(await screen.findByRole('heading', { name: 'Trash' })).toBeVisible();
  act(() => history.back());
  expect(await screen.findByRole('heading', { name: 'Maps' })).toBeVisible();
});
