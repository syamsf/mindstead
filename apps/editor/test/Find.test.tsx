import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { openXmind, type Topic } from '@mindmap/core';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import { openFile, openMap, selected, t, titles, topic } from './helpers.tsx';

const user = userEvent.setup();
const field = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Find in this map' });
const says = () => document.querySelector('.find [role="status"]')!.textContent;
const outlined = () => [...document.querySelectorAll('.outlined')].map(each => each.closest('[data-key]')!.querySelector('text')!.textContent);
const map = () => screen.getByLabelText('Topic text');
const find = async (text: string) => {
  await user.keyboard('{Control>}f{/Control}');
  await user.keyboard(text);
};
async function openSheets(...roots: Topic[]) {
  const server = openFile('map.xmind', buildXmind(roots.map((rootTopic, i) => ({ id: `s${i}`, title: `Sheet ${i + 1}`, rootTopic }))));
  await screen.findByRole('tree');
  return server;
}

test('typing outlines and counts the matches, and changes nothing', async () => {
  const server = await openMap(t('root', t('Caf\u00e9 one'), t('two', t('cafe three')), t('four')));
  await user.click(topic('four'));
  await find('cafe');
  expect(field()).toHaveFocus();
  expect([says(), outlined(), selected()]).toEqual(['2 found', ['Caf\u00e9 one', 'cafe three'], ['four']]);
  await user.keyboard(' x');
  expect([says(), outlined()]).toEqual(['Nothing found', []]);
  await user.clear(field());
  expect(says()).toBe('');
  expect(server.calls.filter(call => call.startsWith('save'))).toEqual([]);
});

test('Enter goes on and Shift+Enter goes back, around the end and to other sheets', async () => {
  await openSheets(t('root', t('x 1'), t('between'), t('x 2')), t('other', t('x 3')));
  await user.click(topic('between'));
  await find('x');
  await user.keyboard('{Enter}');
  expect([says(), selected()]).toEqual(['2 of 3', ['x 2']]);
  await user.keyboard('{Enter}');
  expect([says(), selected(), titles()]).toEqual(['3 of 3', ['x 3'], ['other', 'x 3']]);
  await user.keyboard('{Enter}');
  expect([says(), selected()]).toEqual(['1 of 3', ['x 1']]);
  await user.keyboard('{Shift>}{Enter}{/Shift}');
  expect([says(), selected()]).toEqual(['3 of 3', ['x 3']]);
  await user.click(screen.getByRole('button', { name: 'Previous' }));
  expect(selected()).toEqual(['x 2']);
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(selected()).toEqual(['x 3']);
  expect(field()).toHaveFocus();
});

test('with nothing selected, Enter begins with the sheet in view', async () => {
  await openSheets(t('root', t('x 1')), t('other', t('x 2')));
  await user.click(screen.getByRole('tab', { name: 'Sheet 2' }));
  await find('x{Enter}');
  expect(selected()).toEqual(['x 2']);
});

test('Enter for an input method goes nowhere', async () => {
  await openMap(t('root', t('x')));
  await find('x');
  fireEvent.keyDown(field(), { key: 'Enter', isComposing: true });
  expect(selected()).toEqual([]);
});

test('a match in a collapsed branch is counted, and going there expands it, which can be undone', async () => {
  await openMap(t('root', { ...t('a', t('needle')), branch: 'folded' }));
  await find('needle');
  expect([says(), titles()]).toEqual(['1 found', ['root', 'a']]);
  await user.keyboard('{Enter}');
  expect([titles(), selected()]).toEqual([['root', 'a', 'needle'], ['needle']]);
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(titles()).toEqual(['root', 'a']);
});

test('going to a match outside a branch that is shown alone shows the whole map', async () => {
  await openMap(t('root', t('a', t('x 1')), t('x 2')));
  await user.click(topic('a'));
  await user.click(screen.getByRole('button', { name: 'Show branch only' }));
  await find('x');
  expect(says()).toBe('2 found');
  await user.keyboard('{Enter}');
  expect([selected(), titles()]).toEqual([['x 1'], ['a', 'x 1']]);
  await user.keyboard('{Enter}');
  expect([selected(), titles()]).toEqual([['x 2'], ['root', 'a', 'x 1', 'x 2']]);
});

test('Escape closes the field, and the topic stays selected', async () => {
  await openMap(t('root', t('x 1'), t('x 2')));
  await find('x{Enter}{Escape}');
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(outlined()).toEqual([]);
  expect(map()).toHaveFocus();
  await user.keyboard('{Delete}');
  expect(titles()).toEqual(['root', 'x 2']);
  await user.keyboard('{Control>}f{/Control}');
  expect([field().value, field().selectionStart, field().selectionEnd, says()]).toEqual(['x', 0, 1, '1 of 1']);
});

test('the matches follow what is changed on the map', async () => {
  await openMap(t('root', t('x 1'), t('x 2')));
  await find('x');
  await user.click(topic('x 1'));
  expect(says()).toBe('1 of 2');
  await user.keyboard('{Delete}');
  expect(says()).toMatch(/^1 /);
});

test('the field opens from everywhere, and keeps the title that was being typed', async () => {
  const server = await openMap(t('root', t('a')));
  await user.click(topic('a'));
  await user.keyboard('new');
  await find('new');
  expect([says(), titles()]).toEqual(['1 of 1', ['root', 'new']]);
  await user.keyboard('{Escape}');
  await user.click(screen.getByLabelText('Web address'));
  await user.keyboard('{Control>}f{/Control}');
  expect(field()).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Close' }));
  await user.click(screen.getByRole('button', { name: 'Find' }));
  expect(field()).toHaveFocus();
  await expect.poll(() => openXmind(server.maps.get('map.xmind')!.bytes).sheets[0]!.rootTopic.children!.attached![0]!.title).toBe('new');
  await user.click(screen.getByRole('button', { name: 'Export' }));
  await user.keyboard('{Control>}f{/Control}');
  expect(field()).not.toHaveFocus();
});
