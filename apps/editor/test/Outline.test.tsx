import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openXmind, type Topic } from '@mindmap/core';
import { beforeEach, expect, test, vi } from 'vitest';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import type { FakeServer } from './fakeServer.ts';
import { openFile, openMap, selected, t, titles, topic } from './helpers.tsx';

const user = userEvent.setup();
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string) => user.click(button(name));
const lines = () => [...document.querySelectorAll<HTMLElement>('.outline [data-key]')];
const nameOf = (line: Element) => line.querySelector('.line-title')!.textContent;
/** Every line, with two spaces for each level. */
const outline = () => lines().map(line => '  '.repeat(Number(line.getAttribute('aria-level')) - 1) + nameOf(line));
const line = (title: string) => lines().find(each => nameOf(each) === title)!;
const chosen = () => lines().filter(each => each.getAttribute('aria-selected') === 'true').map(nameOf);
const field = () => screen.getByLabelText<HTMLTextAreaElement>('Topic text');
const MAP = t('root', t('a', t('a1'), t('a2')), t('b'));
const saved = (server: FakeServer) => openXmind([...server.maps.values()][0]!.bytes).sheets;

beforeEach(() => localStorage.clear());

async function openOutline(rootTopic: Topic = MAP) {
  const server = await openMap(rootTopic);
  await click('Outline');
  return server;
}
async function openSheets(...sheets: object[]) {
  const server = openFile('map.xmind', buildXmind(sheets));
  await screen.findByRole('tree');
  return server;
}

test('shows the topics of the map as lines, and leads back to the map', async () => {
  await openOutline();
  expect(outline()).toEqual(['root', '  a', '    a1', '    a2', '  b']);
  expect(document.querySelector('.map')).toBeNull();
  expect([button('Map').getAttribute('aria-pressed'), button('Outline').getAttribute('aria-pressed')]).toEqual(['false', 'true']);
  await click('Map');
  expect(document.querySelector('.outline')).toBeNull();
  expect(titles()).toEqual(['root', 'a', 'a1', 'a2', 'b']);
});

test('both views show every edit, and share what can be undone', async () => {
  await openMap(MAP);
  fireEvent.pointerDown(topic('b'), { isPrimary: true, button: 0, buttons: 1, pointerId: 1 });
  fireEvent.pointerUp(topic('b'), { isPrimary: true, button: 0, pointerId: 1 });
  await user.keyboard('{F2}{Control>}a{/Control}new{Enter}');
  await click('Outline');
  expect([outline().at(-1), chosen()]).toEqual(['  new', ['new']]);
  await user.keyboard('{Control>}z{/Control}');
  expect(outline().at(-1)).toBe('  b');
  await click('Map');
  expect(titles()).toContain('b');
  expect(selected()).toEqual(['b']);
});

test('a click selects, Ctrl adds, and keys go from line to line', async () => {
  await openOutline();
  await user.click(line('a1'));
  expect(chosen()).toEqual(['a1']);
  await user.keyboard('{ArrowDown}{ArrowDown}');
  expect(chosen()).toEqual(['b']);
  await user.keyboard('{Control>}');
  await user.click(line('a'));
  await user.keyboard('{/Control}');
  expect(chosen()).toEqual(['a', 'b']);
  await user.keyboard('{Escape}');
  expect(chosen()).toEqual([]);
  await user.keyboard('{ArrowDown}');
  expect(chosen()).toEqual(['root']);
});

test('collapses in both views', async () => {
  const server = await openOutline();
  await user.click(within(line('a')).getByRole('button', { name: 'Collapse' }));
  expect(outline()).toEqual(['root', '  a', '  b']);
  expect(line('a')).toHaveTextContent('2');
  await user.keyboard('{ArrowRight}');
  expect(outline()).toHaveLength(5);
  await user.keyboard('{ArrowLeft}');
  await click('Map');
  expect(titles()).toEqual(['root', 'a', 'b']);
  await waitFor(() => expect(saved(server)[0]!.rootTopic.children!.attached![0]!.branch).toBe('folded'), { timeout: 3000 });
});

test('shows what a topic has', async () => {
  const task = (content: object) => ({ extensions: [{ provider: 'org.xmind.ui.task', content }] });
  const due = new Date(2027, 2, 12).getTime();
  const server = await openOutline(
    t('root',
      { ...t('todo'), ...task({ status: 'todo' }) } as Topic,
      { ...t('plan'), ...task({ start: due, due, progress: 0.4 }) } as Topic,
      { ...t('rich'), labels: ['cheap'], markers: [{ markerId: 'priority-1' }], notes: { plain: { content: 'A note' } }, href: 'https://example.com/' },
      { ...t('told'), notes: { plain: { content: 'In view' } }, notesDisplay: 'block' },
    ),
  );
  expect(line('plan')).toHaveTextContent('40%');
  expect(line('plan')).toHaveTextContent('12 Mar 2027');
  expect(line('rich')).toHaveTextContent('cheap');
  expect(line('told')).toHaveTextContent('In view');
  expect(line('rich').querySelector('title')?.textContent).toBe('Priority 1');
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  await user.click(within(line('rich')).getByRole('button', { name: 'Open https://example.com/' }));
  expect(open).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener,noreferrer');
  await user.click(within(line('rich')).getByRole('button', { name: 'Open the note' }));
  expect(chosen()).toEqual(['rich']);
  expect(document.activeElement).toHaveClass('note-field');
  const box = within(line('todo')).getByRole('checkbox');
  expect(box).toHaveAttribute('aria-checked', 'false');
  await user.click(box);
  expect(within(line('todo')).getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
  await waitFor(() => expect(JSON.stringify(saved(server)[0]!.rootTopic.children!.attached![0]!.extensions)).toContain('"done"'), { timeout: 3000 });
});

test('finding goes to a line, also in a collapsed branch', async () => {
  const root = t('root', { ...t('a', t('needle')), branch: 'folded' }, t('b'));
  await openOutline(root);
  expect(outline()).toEqual(['root', '  a', '  b']);
  await user.keyboard('{Control>}f{/Control}needle{Enter}');
  expect(outline()).toEqual(['root', '  a', '    needle', '  b']);
  expect(chosen()).toEqual(['needle']);
  expect(line('needle')).toHaveClass('found');
});

test('one branch alone and another sheet have lines of their own', async () => {
  await openSheets({ title: 'One', rootTopic: MAP }, { title: 'Two', rootTopic: { ...t('second'), children: { detached: [t('idea')] } } });
  await click('Outline');
  await user.click(line('a'));
  await click('Show branch only');
  expect(outline()).toEqual(['a', '  a1', '  a2']);
  await user.click(screen.getAllByRole('button', { name: 'Show whole map' })[0]!);
  expect(outline()).toHaveLength(5);
  await user.click(screen.getByRole('tab', { name: 'Two' }));
  expect(outline()).toEqual(['second', 'idea']);
});

test('what is only on the map can neither be selected nor made', async () => {
  const boundaries = [{ id: 'x', range: '(0,0)', title: 'Group' }];
  await openMap({ ...MAP, boundaries } as Topic);
  const frame = document.querySelector('[data-part] .part-tab')!;
  fireEvent.pointerDown(frame, { isPrimary: true, button: 0, buttons: 1, pointerId: 1 });
  fireEvent.pointerUp(frame, { isPrimary: true, button: 0, pointerId: 1 });
  expect(screen.getByRole('button', { name: 'Remove' })).toBeVisible();
  await click('Outline');
  expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  await user.click(line('b'));
  expect([button('Boundary').disabled, button('Relationship').disabled, button('Summary').disabled]).toEqual([true, true, false]);
  await user.keyboard('{Control>}{Shift>}b{/Shift}{/Control}');
  await click('Map');
  expect(document.querySelectorAll('[data-part]')).toHaveLength(1);
});

test('a review is on the map, and leads back to the outline', async () => {
  await openOutline();
  await click('Review');
  expect(document.querySelector('.map')).not.toBeNull();
  await user.keyboard(' {Enter}');
  expect(document.querySelector('.review')).toHaveTextContent('2 of 4');
  await user.keyboard('{Escape}');
  expect(outline()).toHaveLength(5);
  await user.keyboard('{ArrowDown}'); // the outline has the keyboard again
  expect(chosen()).toEqual(['a']);
});

test('each device remembers the view, if it can', async () => {
  await openOutline();
  expect(localStorage.getItem('view')).toBe('outline');
  document.body.innerHTML = '';
  await openMap(MAP);
  expect(outline()).toHaveLength(5);
  const refuse = () => { throw new Error('No storage'); };
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
  await click('Map');
  expect(document.querySelector('.map')).not.toBeNull();
  vi.restoreAllMocks();
});

test('a title is edited with F2, a double click, or by typing', async () => {
  const server = await openOutline();
  await user.dblClick(line('a1'));
  expect(field().value).toBe('a1');
  await user.keyboard(' more');
  await user.click(line('b'));
  expect(outline()).toContain('    a1 more');
  expect(chosen()).toEqual(['b']);
  await user.keyboard('x');
  act(() => field().blur());
  expect(outline().at(-1)).toBe('  x');
  await waitFor(() => expect(saved(server)[0]!.rootTopic.children!.attached![1]!.title).toBe('x'), { timeout: 3000 });
});

test('files go to the line they are dropped on', async () => {
  await openOutline();
  const dataTransfer = { types: ['Files'], files: [new File(['hello'], 'list.txt')], dropEffect: '' };
  fireEvent.dragOver(line('b'), { dataTransfer });
  expect(line('b')).toHaveClass('target');
  fireEvent.drop(line('b'), { dataTransfer });
  expect(await screen.findByRole('button', { name: 'Save the file list.txt' })).toBeVisible();
  expect(outline().at(-1)).toBe('    list.txt');
});
