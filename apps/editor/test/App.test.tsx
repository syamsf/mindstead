import { act, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { buildXmind, fixture } from '../../../packages/core/test/helpers.ts';
import { fakeServer } from './fakeServer.ts';
import { openFile, start, startWith } from './helpers.tsx';

test('opens a map and switches sheets', async () => {
  openFile('zen.xmind', fixture('xmind-zen'));
  expect(await screen.findByText('Central Topic')).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Map 1' })).toHaveAttribute('aria-selected', 'true');
  await userEvent.click(screen.getByRole('tab', { name: 'Map 2' }));
  expect(screen.getByRole('tab', { name: 'Map 2' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByText('Central Topic')).toBeNull();
});

test('says which layouts are shown as another one', async () => {
  const [up, matrix] = ['org.xmind.ui.org-chart.up', 'org.xmind.ui.spreadsheet'];
  const branches = [{ title: 'a', structureClass: matrix }, { title: 'b', structureClass: 'org.xmind.ui.timeline.vertical' }];
  openFile('f.xmind', buildXmind([
    { title: 'One', rootTopic: { title: 'r', structureClass: up } },
    { title: 'Several', rootTopic: { title: 'r', structureClass: up, children: { attached: branches } } },
    { title: 'None', rootTopic: { title: 'r', structureClass: 'org.xmind.ui.timeline.horizontal' } },
  ]));
  expect(await screen.findByRole('status')).toHaveTextContent(
    'This sheet uses the layout “org chart (up)”, which is shown here as an org chart. The file keeps its own layout until you pick another.',
  );
  await userEvent.click(screen.getByRole('tab', { name: 'Several' }));
  expect(screen.getByRole('status')).toHaveTextContent(
    'This sheet uses layouts that are shown here as others: “org chart (up)” as an org chart, “spreadsheet” as a logic chart and “timeline (vertical)” as a tree. The file keeps its own layouts until you pick others.',
  );
  await userEvent.click(screen.getByRole('tab', { name: 'None' }));
  expect(screen.queryByRole('status')).toBeNull();
});

test('names contents that are not drawn yet, and counts hidden topics', async () => {
  const folded = { title: 'a', branch: 'folded', href: 'https://example.com', children: { attached: [{ title: 'b' }, { title: 'c' }] } };
  openFile('n.xmind', buildXmind([{ rootTopic: { title: 'r', children: { attached: [folded] } } }]));
  expect(await screen.findByText('Has a link')).toBeInTheDocument();
  expect(screen.getByText('+2')).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Sheet 1' })).toBeVisible();
  expect(screen.getByText('4 topics')).toBeVisible();
});

test('titles are shown as text, never as markup', async () => {
  const title = '<img src=x>';
  openFile('x.xmind', buildXmind([{ rootTopic: { title } }]));
  expect(await screen.findByText(title)).toBeVisible();
  expect(document.querySelector('img')).toBeNull();
});

test.each([
  ['old.xmind', fixture('xmind-8'), 'old was made with XMind 8 or earlier, which this app cannot open.'],
  ['bad.xmind', new Uint8Array([1, 2]), 'bad is not an .xmind file.'],
])('explains why %s cannot be opened, and offers the original', async (path, bytes, message) => {
  openFile(path, bytes);
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.getByRole('link', { name: 'Download the original' })).toHaveAttribute('href', `/api/map?path=${path}`);
  await userEvent.click(screen.getByRole('button', { name: 'Back to maps' }));
  expect(await screen.findByRole('link', { name: /old|bad/ })).toBeVisible();
});

test('says when a map is not there', async () => {
  start({}, { page: 'map', path: 'Gone.xmind' });
  expect(await screen.findByRole('alert')).toHaveTextContent('Gone is no longer there.');
  expect(screen.queryByRole('link')).toBeNull();
});

test('asks for the password, then goes on to the same page', async () => {
  const server = fakeServer({ 'Plan.xmind': buildXmind([{ rootTopic: { title: 'hello' } }]) });
  server.trouble = 'signed-out';
  startWith(server, { page: 'map', path: 'Plan.xmind' });
  const field = await screen.findByLabelText('Password');
  expect(field).toHaveFocus();
  await userEvent.type(field, 'wrong{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('That is not the password.');
  await userEvent.keyboard('right{Enter}'); // the wrong one is selected, so this replaces it
  expect(await screen.findByText('hello')).toBeVisible();
});

test('counts down when too many passwords were wrong', async () => {
  const server = fakeServer();
  server.trouble = 'signed-out';
  startWith(server);
  const field = await screen.findByLabelText('Password');
  server.trouble = 'wait';
  vi.useFakeTimers();
  try {
    fireEvent.change(field, { target: { value: 'right' } });
    fireEvent.submit(field.closest('form')!);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('alert')).toHaveTextContent('Too many wrong passwords. Try again in 3 seconds.');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    for (let i = 0; i < 2; i++) await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByRole('alert')).toHaveTextContent('Try again in 1 second.');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  } finally {
    vi.useRealTimers();
  }
});
