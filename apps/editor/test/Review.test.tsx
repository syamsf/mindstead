import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, test, vi } from 'vitest';
import type { Topic } from '@mindmap/core';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import { fileOf, openFile, openMap, selected, t, titles, topic } from './helpers.tsx';

Element.prototype.scrollIntoView = () => {}; // jsdom has none
const user = userEvent.setup();
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string) => user.click(button(name));
const bar = () => document.querySelector('.review')!;
const says = () => bar().querySelector('[role="status"]')!.textContent;
const names = () => [...bar().querySelectorAll('button')].map(each => each.textContent);
const node = (key: string) => document.querySelector<SVGGElement>(`[data-key="${key}"]`)!;
const next = () => document.querySelector('.outlined')?.closest('[data-key]')?.getAttribute('data-key') ?? null;
const viewNow = () => document.querySelector('[role="tree"]')!.getAttribute('transform');
const press = (keys: string) => user.keyboard(keys);
const saves = (server: { calls: string[] }) => server.calls.filter(call => call.startsWith('save'));
/** With the topics that have no title on the map at the moment left out. */
const open = () => titles().filter(Boolean);
const MAP = t('root', t('a', t('a1'), t('a2')), t('b'), t('c'));

async function openSheet(sheet: object) {
  const server = openFile('map.xmind', buildXmind([{ title: 'S', ...sheet }]));
  await screen.findByRole('tree');
  return server;
}

test('goes through everything beneath the center with the keyboard', async () => {
  const server = await openMap(MAP);
  await click('Review');
  expect([open(), says(), next(), names()]).toEqual([['root'], '1 of 5', 'r.0', ['Show', 'Fit', 'End review']]);
  await press('{Enter}{Backspace}');
  expect([open(), next()]).toEqual([['root'], 'r.0']); // not before it is shown
  await press(' ');
  expect([open(), next(), names()]).toEqual([['root', 'a'], 'r.0', ['Knew it', 'Missed it', 'Fit', 'End review']]);
  await press('{Enter}');
  expect([open(), says(), next()]).toEqual([['root', 'a'], '2 of 5', 'r.0.0']);
  await press(' {Backspace} {Enter} {Enter} {Enter}');
  expect([open(), says(), next()]).toEqual([['root', 'a', 'a1', 'a2', 'b', 'c'], '4 of 5 known', null]);
  expect(names()).toEqual(['Repeat the 1 missed', 'Start again', 'Fit', 'Close']);
  await click('Repeat the 1 missed');
  expect([open(), says(), next()]).toEqual([['root', 'a', 'a2', 'b', 'c'], '1 of 1', 'r.0.0']);
  await press(' {Enter}');
  expect([says(), names()]).toEqual(['5 of 5 known', ['Start again', 'Fit', 'Close']]);
  await click('Start again');
  expect([open(), says()]).toEqual([['root'], '1 of 5']);
  await press('{Escape}');
  expect(document.querySelector('.review')).toBeNull();
  expect([titles(), selected(), saves(server)]).toEqual([['root', 'a', 'a1', 'a2', 'b', 'c'], ['root'], []]);
  await press('{ArrowRight}'); // the map has the keyboard again
  expect(selected()).toEqual(['a']);
});

test('goes with the buttons too, and a key pressed on one of them is for that button', async () => {
  await openMap(MAP);
  await click('Review');
  await click('Show');
  await click('Missed it');
  await click('Show');
  await click('Knew it');
  expect(says()).toBe('3 of 5');
  act(() => button('Fit').focus());
  await press('{Enter} ');
  expect([says(), names()[0]]).toEqual(['3 of 5', 'Show']);
  act(() => button('Show').focus());
  await press(' ');
  expect(names()[0]).toBe('Knew it');
  act(() => button('Missed it').focus());
  await press('{Enter}');
  expect([says(), names()[0]]).toEqual(['4 of 5', 'Show']);
});

test('a key that is held down answers once, and shortcuts of the browser are left alone', async () => {
  await openMap(MAP);
  await click('Review');
  const field = screen.getByLabelText('Topic text');
  fireEvent.keyDown(field, { key: ' ' });
  fireEvent.keyDown(field, { key: 'Enter' });
  for (let i = 0; i < 5; i++) fireEvent.keyDown(field, { key: ' ', repeat: true });
  expect([says(), names()[0]]).toEqual(['2 of 5', 'Show']);
  expect(fireEvent.keyDown(field, { key: 'f', ctrlKey: true })).toBe(true);
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(fireEvent.keyDown(field, { key: 'r', ctrlKey: true })).toBe(true);
  fireEvent.keyDown(field, { key: ' ', ctrlKey: true });
  fireEvent.keyDown(field, { key: 'Enter', altKey: true });
  expect([says(), names()[0]]).toEqual(['2 of 5', 'Show']);
});

test.each<[string, () => Promise<unknown>, string[], string[]]>([
  ['the selected topic', () => user.click(topic('a')), ['root', 'a', 'b', 'c'], ['a']],
  ['the center for a topic with nothing beneath it', () => user.click(topic('b')), ['root'], ['root']],
  ['the last of several selected topics', async () => {
    await user.click(topic('b'));
    await user.keyboard('{Shift>}');
    await user.click(topic('a'));
    await user.keyboard('{/Shift}');
  }, ['root', 'a', 'b', 'c'], ['a']],
])('covers what is beneath %s', async (_, choose, left, after) => {
  await openMap(MAP);
  await choose();
  await click('Review');
  expect([open(), selected()]).toEqual([left, []]);
  await press('{Escape}');
  expect(selected()).toEqual(after);
});

test('a boundary, or a branch that is shown alone', async () => {
  await openSheet({ rootTopic: { ...MAP, boundaries: [{ id: 'x', range: '(0,0)', title: 'Group' }] } });
  await user.click(document.querySelector('[data-part] .part-line')!);
  await click('Review');
  expect(open()).toEqual(['root']);
  await press('{Escape}');
  await user.click(topic('a'));
  await click('Show branch only');
  await click('Review');
  expect([open(), says()]).toEqual([['a'], '1 of 2']);
  await press('{Escape}');
  expect([titles(), selected()]).toEqual([['a', 'a1', 'a2'], ['a']]);
});

test('there is nothing to review on a map with only a center', async () => {
  await openMap(t('root'));
  expect(button('Review')).toBeDisabled();
});

test('a click on a covered topic makes it the next one, and nothing else on the map does anything', async () => {
  await openMap(MAP);
  await click('Review');
  await user.click(node('r.1'));
  expect([next(), says()]).toEqual(['r.1', '1 of 5']);
  await press(' {Enter}');
  expect([next(), says()]).toEqual(['r.2', '2 of 5']);
  await user.click(node('r.1'));
  await user.click(node('r'));
  await user.click(document.querySelector('.map')!);
  expect([next(), selected()]).toEqual(['r.2', []]);
  await user.dblClick(node('r.1'));
  await user.dblClick(document.querySelector('.map')!);
  expect([next(), titles().length]).toEqual(['r.2', 6]);

  // Dragging moves the map, wherever it begins.
  for (const target of [node('r.0'), document.querySelector('.map')!]) {
    const before = viewNow();
    await user.pointer([{ keys: '[MouseLeft>]', target, coords: { x: 50, y: 50 } }, { target, coords: { x: 90, y: 70 } }, { keys: '[/MouseLeft]' }]);
    expect(viewNow()).not.toBe(before);
    expect([next(), document.querySelector('.selection-box, .dragged')]).toEqual(['r.2', null]);
  }
});

test('nothing on the page gives away what is covered', async () => {
  const secret = (title: string, more: Topic = {}, ...attached: Topic[]): Topic => ({ ...t(`secret ${title}`, ...attached), ...more });
  const rootTopic = {
    ...t('root', secret('a', { id: 'a', labels: ['secret label'], markers: [{ markerId: 'flag-red' }], notes: { plain: { content: 'secret note' } } }), secret('b', { id: 'b', branch: 'folded' }, secret('c'))),
    href: 'xmind:#a',
    boundaries: [{ id: 'x', range: '(0,0)', title: 'secret group' }],
  };
  await openSheet({ rootTopic, relationships: [{ id: 'l', end1Id: 'a', end2Id: 'b', title: 'secret line' }] });
  await user.click(topic('secret a'));
  await click('Highlight');
  await user.click(screen.getByRole('button', { name: /secret label/, pressed: false }));
  await user.click(topic('secret a'));
  await press('secret typed');
  await user.click(topic('root'));
  expect(document.body.innerHTML).toContain('secret');
  await click('Review');
  expect(document.body.innerHTML).not.toMatch(/secret|flag-red/i);
  expect(screen.getByLabelText<HTMLTextAreaElement>('Topic text').value).toBe('');
  await press(' ');
  expect(open()).toEqual(['root', 'secret typed']);
  await press('{Enter} {Enter} {Enter}');
  expect([says(), open()]).toEqual(['3 of 3 known', ['root', 'secret typed', 'secret b', 'secret c']]);
  expect(document.body.innerHTML).toMatch(/secret group.*secret line/s);
  await press('{Escape}');
  expect(titles()).toEqual(['root', 'secret typed', 'secret b']); // collapsed as it was
});

test('a title that is being typed is kept first', async () => {
  await openMap(MAP);
  await user.click(topic('a'));
  await press('new');
  await click('Review');
  expect([open(), says()]).toEqual([['root', 'new', 'b', 'c'], '1 of 2']);
});

test('nothing can be changed meanwhile', async () => {
  const task = { extensions: [{ provider: 'org.xmind.ui.task', content: { status: 'todo' } }] };
  const server = await openMap(t('root', { ...t('a', t('a1')), ...task }, { ...t('b', t('b1')), branch: 'folded' }));
  await user.click(topic('a'));
  await click('Review');
  const before = titles();
  await press('x{Tab}{Delete}{F2}{Control>}z{/Control}{Control>}x{/Control}{Control>}a{/Control}{Alt>}{ArrowDown}{/Alt}');
  const field = screen.getByLabelText('Topic text');
  const clipboardData = { getData: () => 'pasted', files: [], types: ['text/plain'], setData: vi.fn(), items: [] };
  for (const act of [fireEvent.paste, fireEvent.cut, fireEvent.copy]) act(field, { clipboardData });
  expect(clipboardData.setData).not.toHaveBeenCalled();
  const dataTransfer = { files: [fileOf('a.txt', new Uint8Array([1]))], types: ['Files'], dropEffect: '' };
  fireEvent.dragOver(node('r.0'), { dataTransfer });
  expect(document.querySelector('.drop-target')).toBeNull();
  fireEvent.drop(node('r.0'), { dataTransfer });
  fireEvent.click(button('Show 1 hidden topic'));
  await user.dblClick(node('r.0'));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect([titles(), says()]).toEqual([before, '1 of 1']);
  await press('{Escape}');
  expect(titles()).toEqual(['root', 'a', 'a1', 'b']);
  expect(node('r.0').querySelector('[role="checkbox"]')).toHaveAttribute('aria-checked', 'false');
  expect(button('Undo')).toBeDisabled();
  expect(saves(server)).toEqual([]);
});

test('links to web pages open from topics that are not covered, and others lead nowhere', async () => {
  const opened = vi.spyOn(window, 'open').mockReturnValue(null);
  await openSheet({ rootTopic: { ...t('root', { ...t('a', t('a1')), href: 'https://example.org' }, { ...t('b', t('b1')), id: 'b', href: 'xmind:#c' }, { ...t('c'), id: 'c' }) } });
  await user.click(topic('a'));
  await click('Review');
  fireEvent.click(button('Open https://example.org'));
  expect(opened).toHaveBeenCalledOnce();
  expect(screen.queryByRole('button', { name: /Go to/ })).toBeNull();
  expect(says()).toBe('1 of 1');
  opened.mockRestore();
});

test('the panel comes back as it was', async () => {
  await openMap(MAP);
  const panel = () => screen.queryByRole('complementary');
  if (!panel()) await click('Panel');
  await click('Review');
  expect([panel(), screen.queryByRole('tab')]).toEqual([null, null]);
  await press('{Escape}');
  expect(panel()).not.toBeNull();
});

test('a dialog that opens meanwhile has the keyboard for itself', async () => {
  const server = await openMap(MAP);
  await click('Review');
  await press(' ');
  server.trouble = 'signed-out';
  fireEvent(document, new Event('visibilitychange'));
  const field = await screen.findByLabelText<HTMLInputElement>('Password');
  act(() => field.focus());
  await press('a bx{Backspace}');
  expect([field.value, says(), names()[0]]).toEqual(['a b', '1 of 5', 'Knew it']);
  await user.clear(field);
  server.trouble = null;
  await press('right{Enter}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect([says(), names()[0]]).toEqual(['1 of 5', 'Knew it']);
  await press('{Enter}');
  expect(says()).toBe('2 of 5');
});

test('a topic has no buttons that would do nothing', async () => {
  const noted = { ...t('a'), notes: { plain: { content: 'more' } }, extensions: [{ provider: 'org.xmind.ui.task', content: { status: 'todo' } }] };
  await openMap(t('root', noted, t('b')));
  const all = () => [screen.queryByRole('button', { name: 'Open the note' }), screen.queryByRole('checkbox', { name: 'Done' })].map(Boolean);
  expect(all()).toEqual([true, true]);
  await click('Review');
  await press(' {Enter}');
  expect([open(), all()]).toEqual([['root', 'a'], [false, false]]);
  await press('{Escape}');
  expect(all()).toEqual([true, true]);
});
