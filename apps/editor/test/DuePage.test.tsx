import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openXmind, type Topic } from '@mindmap/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import { fakeServer, type FakeServer } from './fakeServer.ts';
import { startWith, t } from './helpers.tsx';

const user = userEvent.setup({ advanceTimers: ms => vi.advanceTimersByTime(ms) });
beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(2027, 2, 10, 12) }));
afterEach(() => void vi.useRealTimers());

const at = (day: number) => new Date(2027, 2, day, 9).getTime();
const task = (title: string, content: object, id?: string): Topic => ({ title, ...(id && { id }), extensions: [{ provider: 'org.xmind.ui.task', content }] });
const mapWith = (...topics: Topic[]) => buildXmind([{ title: 'S', rootTopic: t('Center', ...topics) }]);
const contents = (server: FakeServer, path = 'Plan.xmind') => openXmind(server.maps.get(path)!.bytes).sheets[0]!.rootTopic.children!.attached!.map(topic => topic.extensions?.[0]?.content);

async function open(files: Record<string, Uint8Array>) {
  const server = fakeServer(files);
  startWith(server, { page: 'due' });
  await waitFor(() => expect(screen.queryByText('Looking into the maps…')).toBeNull());
  return server;
}
const groups = () => screen.queryAllByRole('heading', { level: 2 }).map(heading => heading.textContent);
const lines = () => screen.queryAllByRole('listitem').map(line => within(line).getByRole('link').textContent);
const box = (title: string) => screen.getByRole<HTMLInputElement>('checkbox', { name: title });
const isStruck = (title: string) => box(title).closest('li')!.classList.contains('done');
const sent = (server: FakeServer) => server.calls.filter(call => call.startsWith('tick'));
const settle = () => act(() => vi.advanceTimersByTimeAsync(20));
const comeBack = async () => {
  fireEvent(document, new Event('visibilitychange'));
  await settle();
};

test('shows the groups in their order, with the later ones collapsed', async () => {
  await open({
    'Work/Offers.xmind': mapWith(
      t('Müller', task('Send the offer', { due: at(3), progress: 0.4 }, 'offer')),
      task('Soon', { due: at(12) }),
      task('Far', { due: at(30) }),
      task('Next year', { due: new Date(2028, 0, 2).getTime() }),
      task('Some day', { status: 'todo' }),
      task('Done', { status: 'done' }),
    ),
    'House.xmind': mapWith(task('Call the plumber', { start: at(8) })),
  });
  expect(document.title).toBe('Due');
  expect(groups()).toEqual(['Late (1)', 'Today (1)', 'Next 7 days (1)', 'Later (2)', 'Without a date (1)']);
  expect(lines()).toEqual(['Send the offer', 'Call the plumber', 'Soon']);
  const [first, second] = screen.getAllByRole('listitem');
  expect(first).toHaveTextContent('Send the offer40%3 MarWork/Offers › Center › Müller');
  expect(second).toHaveTextContent('Call the plumberfrom 8 MarHouse › Center');
  expect(screen.getByRole('link', { name: 'Send the offer' })).toHaveAttribute('href', '/map/Work/Offers?topic=offer');
  expect(screen.getByRole('link', { name: 'Soon' })).toHaveAttribute('href', '/map/Work/Offers?topic=r.1&sheet=1');
  await user.click(screen.getByRole('button', { name: 'Later (2)' }));
  expect(lines()).toEqual(['Send the offer', 'Call the plumber', 'Soon', 'Far', 'Next year']);
  expect(screen.getAllByRole('listitem').at(-1)).toHaveTextContent('2 Jan 2028');
  await user.click(screen.getByRole('link', { name: 'Maps' }));
  expect(location.pathname).toBe('/');
});

test('a tick is saved at once, stays in the list, and can be taken back', async () => {
  const server = await open({ 'Plan.xmind': mapWith(task('a', { due: at(3), progress: 0.4, by: 'me' }, 'a'), task('b', { due: at(3) }, 'b')) });
  await user.click(box('a'));
  await settle();
  expect(contents(server)).toEqual([{ due: at(3), progress: 1, by: 'me' }, { due: at(3) }]);
  expect([box('a').checked, isStruck('a'), isStruck('b'), groups()]).toEqual([true, true, false, ['Late (1)']]);
  await comeBack();
  expect([lines(), isStruck('a')]).toEqual([['a', 'b'], true]);
  await user.click(box('a'));
  await settle();
  expect(contents(server)).toEqual([{ due: at(3), progress: 0.4, by: 'me' }, { due: at(3) }]);
  expect([box('a').checked, groups()]).toEqual([false, ['Late (2)']]);
  await user.click(box('a'));
  await user.click(box('b'));
  await settle();
  expect(groups()).toEqual(['Late']);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('ticks go one after another, so that topics known by their place can follow each other', async () => {
  const server = await open({ 'Plan.xmind': mapWith(task('a', { status: 'todo' }), task('b', { status: 'todo' }), task('c', { status: 'todo' })) });
  await user.click(screen.getByRole('button', { name: 'Without a date (3)' }));
  let go!: () => void;
  server.beforeSave = () => new Promise(resolve => (go = resolve));
  fireEvent.click(box('a'));
  fireEvent.click(box('b'));
  fireEvent.click(box('c'));
  fireEvent.click(box('c')); // changed their mind before it was sent
  await settle();
  expect([sent(server).length, isStruck('a'), isStruck('b'), isStruck('c')]).toEqual([1, true, true, false]);
  server.beforeSave = async () => {};
  go();
  await settle();
  expect(sent(server)).toHaveLength(2);
  expect(contents(server)).toEqual([{ status: 'done' }, { status: 'done' }, { status: 'todo' }]);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a task that has changed meanwhile is not ticked, and the list is loaded again', async () => {
  const server = await open({ 'Plan.xmind': mapWith(task('a', { due: at(3) }, 'a'), task('b', { due: at(3) }, 'b')), 'Gone.xmind': mapWith(task('g', { due: at(4) }, 'g')) });
  server.put('Plan.xmind', mapWith(task('a', { due: at(10) }, 'a'), task('b', { due: at(3) }, 'b')));
  await user.click(box('a'));
  await settle();
  expect(screen.getByRole('alert')).toHaveTextContent('This task has changed meanwhile, so nothing was saved. This is the list as it is now.');
  expect([groups(), box('a').checked]).toEqual([['Late (2)', 'Today (1)'], false]);
  expect(contents(server)[0]).toEqual({ due: at(10) });
  await user.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByRole('alert')).toBeNull();

  server.maps.delete('Gone.xmind');
  await user.click(box('g'));
  await settle();
  expect(screen.getByRole('alert')).toHaveTextContent('Gone is no longer there.');
  expect(lines()).toEqual(['b', 'a']);
});

test('says which ticks were not saved because their tasks changed before they were sent', async () => {
  const server = await open({ 'Plan.xmind': mapWith(task('a', { due: at(3) }, 'a'), task('b', { due: at(3) }, 'b'), task('c', { due: at(3) }, 'c')) });
  const changed = (day: number) => server.put('Plan.xmind', mapWith(task('a', { due: at(day) }, 'a'), task('b', { due: at(day) }, 'b'), task('c', { due: at(3) }, 'c')));
  changed(4);
  const tasks = server.tasks;
  let go!: () => void;
  server.tasks = async () => {
    await new Promise<void>(resolve => (go = resolve));
    return tasks();
  };
  await comeBack();
  await user.click(box('a')); // while the list is on its way
  await user.click(box('c'));
  server.tasks = tasks;
  go();
  await settle();
  expect(screen.getByRole('alert')).toHaveTextContent('Changed meanwhile, so not ticked off: a. This is the list as it is now.');
  expect([box('a').checked, box('c').checked]).toEqual([false, true]);
  expect(contents(server)).toEqual([{ due: at(4) }, { due: at(4) }, { due: at(3), progress: 1 }]);

  changed(5);
  fireEvent.click(box('a')); // the first fails, and the second is dropped when the list comes
  fireEvent.click(box('b'));
  await settle();
  expect(screen.getByRole('alert')).toHaveTextContent('Changed meanwhile, so not ticked off: a, b. This is the list as it is now.');
  expect([box('a').checked, box('b').checked]).toEqual([false, false]);
});

test('asks before the page is closed while a tick is not saved yet', async () => {
  const server = await open({ 'Plan.xmind': mapWith(task('a', { due: at(3) }, 'a')) });
  const isAsked = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(isAsked()).toBe(false);
  let go!: () => void;
  server.beforeSave = () => new Promise(resolve => (go = resolve));
  await user.click(box('a'));
  await settle();
  expect(isAsked()).toBe(true);
  go();
  await settle();
  expect(isAsked()).toBe(false);
});

test('what was ticked and then changed elsewhere cannot be taken back', async () => {
  const server = await open({ 'Plan.xmind': mapWith(task('a', { due: at(3) }, 'a')) });
  await user.click(box('a'));
  await settle();
  server.put('Plan.xmind', mapWith(t('something else')));
  await user.click(box('a'));
  await settle();
  expect(screen.getByRole('alert')).toHaveTextContent('has changed meanwhile');
  expect(lines()).toEqual([]);
});

test('without a connection the box goes back, and a lost answer does not make a second change', async () => {
  const server = await open({ 'Plan.xmind': mapWith(task('a', { due: at(3) }, 'a'), task('b', { due: at(3) }, 'b')) });
  server.trouble = 'offline';
  await user.click(box('a'));
  await settle();
  expect([box('a').checked, isStruck('a')]).toEqual([false, false]);
  expect(screen.getByRole('alert')).toHaveTextContent('The server cannot be reached.');
  server.trouble = null;
  server.losesNextAnswer = true;
  await user.click(box('a'));
  await settle();
  expect(contents(server)[0]).toEqual({ due: at(3), progress: 1 });
  expect(lines()).toEqual(['b']);
  expect(sent(server)).toHaveLength(2);
});

test('at midnight the tasks move on', async () => {
  vi.setSystemTime(new Date(2027, 2, 10, 23, 59));
  await open({ 'Plan.xmind': mapWith(task('a', { due: at(10) }), task('b', { due: at(11) })) });
  expect(groups()).toEqual(['Today (1)', 'Next 7 days (1)']);
  await act(() => vi.advanceTimersByTimeAsync(61_000));
  expect(groups()).toEqual(['Late (1)', 'Today (1)']);
  // A computer that slept does not notice.
  vi.setSystemTime(new Date(2027, 2, 12, 8));
  await comeBack();
  expect(groups()).toEqual(['Late (2)']);
});

test('says when there is nothing to do, and which maps it does not know', async () => {
  const server = await open({ 'Plan.xmind': mapWith(t('a')) });
  expect(screen.getByText('Nothing to do. Tasks from all your maps appear here.')).toBeVisible();
  server.put('Work/Old.xmind', new Uint8Array([1, 2]));
  await comeBack();
  expect(screen.getByText('These maps could not be read: Work/Old')).toBeVisible();
});

test('without a connection at the start it can be tried again, and signed out it asks for the password', async () => {
  const server = fakeServer({ 'Plan.xmind': mapWith(task('a', { due: at(3) })) });
  server.trouble = 'offline';
  startWith(server, { page: 'due' });
  expect(await screen.findByRole('alert')).toHaveTextContent('The server cannot be reached.');
  server.trouble = null;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await settle();
  expect([lines(), screen.queryByRole('alert')]).toEqual([['a'], null]);
  server.trouble = 'signed-out';
  await user.click(box('a'));
  await settle();
  expect(screen.getByLabelText('Password')).toBeVisible();
});
