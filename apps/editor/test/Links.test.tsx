import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openXmind, type Topic } from '@mindmap/core';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import * as files from '../src/files.ts';
import { openFile, openMap, selected, t, titles, topic } from './helpers.tsx';

let opened: ReturnType<typeof vi.spyOn>;
beforeEach(() => void (opened = vi.spyOn(window, 'open').mockReturnValue(null)));
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const panel = () => within(screen.getByRole('complementary', { name: 'Topic options' }));
const field = () => panel().getByLabelText<HTMLInputElement>('Web address');
const icon = (title: string, name: string | RegExp) => within(topic(title) as unknown as HTMLElement).getByRole('button', { name });
const linked = (title: string, href: string): Topic => ({ title, href });
async function openSheets(...roots: Topic[]) {
  openFile('map.xmind', buildXmind(roots.map((rootTopic, i) => ({ id: `s${i}`, title: `Sheet ${i + 1}`, rootTopic }))));
  await screen.findByRole('tree');
  return userEvent.setup();
}
async function saved() {
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  const [bytes] = download.mock.lastCall!;
  download.mockRestore();
  return openXmind(bytes).sheets;
}
const child = async (index: number) => (await saved())[0]!.rootTopic.children!.attached![index]!;

test('an address typed in the panel is completed, opened from the panel or the icon, and removed', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a')));
  await user.click(topic('a'));
  await user.type(field(), 'example.com/a b{Enter}');
  expect(field()).toHaveValue('https://example.com/a%20b');
  await user.click(panel().getByRole('button', { name: 'Open' }));
  expect(opened).toHaveBeenLastCalledWith('https://example.com/a%20b', '_blank', 'noopener,noreferrer');
  await user.click(icon('a', 'Open https://example.com/a%20b'));
  expect(opened).toHaveBeenCalledTimes(2);
  await user.clear(field());
  await user.type(field(), '{Enter}');
  expect(await child(0)).not.toHaveProperty('href');
});

test('an address goes to the topic it was typed for, unless it is unsafe', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a'), t('b')));
  await user.click(topic('a'));
  await user.type(field(), 'example.com');
  await user.click(topic('b'));
  expect(await child(0)).toMatchObject({ href: 'https://example.com' });
  expect(await child(1)).not.toHaveProperty('href');
  await user.type(field(), 'javascript:alert(1)');
  await user.click(topic('a'));
  expect(await child(1)).not.toHaveProperty('href');
  expect(screen.getByText('“javascript:alert(1)” was not kept as a link. Links start with http, https, mailto or tel.')).toBeVisible();
});

test('links that cannot be opened say why, and are never opened', async () => {
  const user = await openSheets(t('root', linked('bad', 'javascript:alert(1)'), linked('file', 'file:///C:/a.txt')));
  await user.click(topic('bad'));
  expect(field()).toHaveValue('javascript:alert(1)');
  expect(panel().getByText('This kind of link cannot be opened here.')).toBeVisible();
  expect(panel().queryByRole('button', { name: 'Open' })).toBeNull();
  await user.click(icon('bad', 'This kind of link cannot be opened here.'));
  await user.click(topic('file'));
  expect(panel().getByText('This file is on a computer and cannot be opened from the browser.')).toBeVisible();
  await user.click(icon('file', /^This file/));
  expect(opened).not.toHaveBeenCalled();
});

test('a link leads to a collapsed topic on another sheet, one step to undo', async () => {
  const user = await openSheets(
    t('root', linked('go', 'xmind:#target'), t('b', t('b0'))),
    t('other', { ...t('folded', { id: 'target', title: 'target' }), branch: 'folded' }),
  );
  await user.click(icon('go', 'Go to “target”'));
  expect(titles()).toEqual(['other', 'folded', 'target']);
  expect(selected()).toEqual(['target']);
  await user.keyboard('{Control>}z{/Control}');
  expect(titles()).toEqual(['root', 'go', 'b', 'b0']);
  await user.keyboard('{Control>}y{/Control}');
  expect(selected()).toEqual(['target']);
});

test('while one branch is shown, a link stays in it if it can', async () => {
  const user = await openSheets(t('root', t('a', linked('near', 'xmind:#x'), linked('far', 'xmind:#y'), { id: 'x', title: 'x' }), { id: 'y', title: 'y' }));
  await user.click(topic('a'));
  await user.click(screen.getByRole('button', { name: 'Show branch only' }));
  await user.click(icon('near', 'Go to “x”'));
  expect(selected()).toEqual(['x']);
  expect(titles()).not.toContain('root');
  await user.click(icon('far', 'Go to “y”'));
  expect(selected()).toEqual(['y']);
  expect(titles()).toContain('root');
});

test('a link to a deleted topic says so until the topic is back', async () => {
  const user = await openSheets(t('root', linked('go', 'xmind:#target'), { id: 'target', title: 'target' }));
  await user.click(topic('target'));
  await user.keyboard('{Delete}');
  const broken = icon('go', 'The topic this leads to was deleted.');
  expect(topic('go').querySelector('.broken')).not.toBeNull();
  await user.click(broken);
  expect(selected()).toEqual(['go']); // the neighbor of what was deleted
  await user.click(topic('go'));
  expect(panel().getByText('The topic this leads to was deleted.')).toBeVisible();
  await user.keyboard('{Control>}z{/Control}');
  await user.click(icon('go', 'Go to “target”'));
  expect(selected()).toEqual(['target']);
  expect(topic('go').querySelector('.broken')).toBeNull();
});

test('a topic to link to is found by its text, on any sheet', async () => {
  const user = await openSheets(t('root', t('a')), t('other', t('Größe one'), t('größe two')));
  await user.click(topic('a'));
  await user.click(panel().getByRole('button', { name: 'Choose a topic…' }));
  const list = () => within(screen.getByRole('listbox', { name: 'Topics to link to' }));
  const options = () => list().getAllByRole('option').map(option => option.textContent);
  expect(options()).toHaveLength(4); // all but the topic itself
  const search = screen.getByRole('combobox', { name: 'Find a topic' });
  expect(search).toHaveFocus();
  await user.type(search, 'GRÖSSE');
  expect(list().queryAllByRole('option')).toHaveLength(0);
  expect(screen.getByText('No topic has this text.')).toBeVisible();
  await user.clear(search);
  await user.type(search, 'GRÖß');
  expect(options()).toHaveLength(2);
  await user.clear(search);
  await user.type(search, 'e groß'); // neither accents nor the order make a difference
  expect(options()).toHaveLength(2);
  expect(list().getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true');
  await user.keyboard('{ArrowDown}{Enter}');
  expect(screen.queryByRole('dialog')).toBeNull();
  const [first, second] = await saved();
  const target = second!.rootTopic.children!.attached![1]!;
  expect(target).toMatchObject({ title: 'größe two', id: expect.any(String) });
  expect(first!.rootTopic.children!.attached![0]).toMatchObject({ href: `xmind:#${target.id}` });
  await user.click(panel().getByRole('button', { name: 'Go to “größe two”' }));
  expect(selected()).toEqual(['größe two']);
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect((await saved())[1]!.rootTopic.children!.attached![1]).not.toHaveProperty('id');
});

test('an attached file can be taken off its topic', async () => {
  const user = await openSheets(t('root', linked('a.pdf', 'xap:resources/1.pdf')));
  await user.click(topic('a.pdf'));
  expect(panel().queryByLabelText('Web address')).toBeNull();
  await user.click(panel().getByRole('button', { name: 'Remove file' }));
  expect(await child(0)).not.toHaveProperty('href');
  expect(field()).toBeVisible();
});

test('a half-typed address is kept when the page is hidden or about to close, and typing goes on', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a')));
  await user.click(topic('a'));
  await user.type(field(), 'https://x.yz');
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  visibility.mockRestore();
  expect(icon('a', 'Open https://x.yz')).toBeTruthy();
  await user.keyboard('/a');
  expect(field()).toHaveValue('https://x.yz/a');
  const closing = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(closing);
  expect(closing.defaultPrevented).toBe(true); // it has only just been handed over
  expect(await child(0)).toMatchObject({ href: 'https://x.yz/a' });
});

test('an address that is no link yet is not refused just because the page is hidden', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a')));
  await user.click(topic('a'));
  await user.type(field(), 'javascript:');
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  visibility.mockRestore();
  expect(screen.queryByText(/was not kept as a link/)).toBeNull();
  expect(field()).toHaveValue('javascript:');
});

test('the different links of several topics stay when nothing is entered for them', async () => {
  const user = userEvent.setup();
  await openMap(t('root', linked('a', 'https://a.example'), linked('b', 'https://b.example')));
  await user.click(topic('a'));
  await user.keyboard('{Control>}');
  await user.click(topic('b'));
  await user.keyboard('{/Control}');
  expect(selected()).toEqual(['a', 'b']);
  expect(field()).toHaveAttribute('placeholder', 'Mixed');
  await user.type(field(), 'x{Backspace}{Enter}');
  expect([(await child(0)).href, (await child(1)).href]).toEqual(['https://a.example', 'https://b.example']);
  await user.type(field(), 'c.example{Enter}');
  expect([(await child(0)).href, (await child(1)).href]).toEqual(['https://c.example', 'https://c.example']);
});
