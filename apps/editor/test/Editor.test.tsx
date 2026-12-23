import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { openXmind } from '@mindmap/core';
import * as files from '../src/files.ts';
import { openMap, selected, t, titles, topic } from './helpers.tsx';

afterEach(() => vi.restoreAllMocks());

const button = (name: string) => screen.getByRole('button', { name });

test('clicking selects, with Shift or Ctrl adds and removes, on empty canvas clears', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a'), t('b')));
  expect(selected()).toEqual([]);
  await user.click(topic('a'));
  expect(selected()).toEqual(['a']);
  await user.click(topic('b'));
  expect(selected()).toEqual(['b']);
  await user.keyboard('{Shift>}');
  await user.click(topic('a'));
  await user.keyboard('{/Shift}{Control>}');
  expect(selected()).toEqual(['a', 'b']);
  await user.click(topic('b'));
  await user.keyboard('{/Control}');
  expect(selected()).toEqual(['a']);
  await user.click(screen.getByRole('tree').closest('svg')!);
  expect(selected()).toEqual([]);
});

test('adds, undoes and redoes with the keyboard', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a')));
  await user.click(topic('a'));
  await user.keyboard('{Tab}');
  expect(titles()).toEqual(['root', 'a', 'Subtopic 1']);
  expect(selected()).toEqual(['Subtopic 1']);
  await user.keyboard('{Enter}');
  expect(titles()).toEqual(['root', 'a', 'Subtopic 1', 'Subtopic 2']);
  await user.keyboard('{Control>}zz{/Control}');
  expect(titles()).toEqual(['root', 'a']);
  expect(selected()).toEqual(['a']);
  await user.keyboard('{Control>}{Shift>}Z{/Shift}{/Control}');
  expect(selected()).toEqual(['Subtopic 1']);
  await user.keyboard('{Control>}{Enter}{/Control}');
  expect(titles()).toEqual(['root', 'a', 'Subtopic 2', 'Subtopic 1']);
});

test('deletes, collapses and selects everything', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a', t('a0')), t('b')));
  await user.click(topic('a'));
  await user.keyboard('{Control>}/{/Control}');
  expect(titles()).toEqual(['root', 'a', 'b']);
  expect(screen.getByText('+1')).toBeVisible();
  await user.keyboard('{Control>}/{/Control}');
  expect(titles()).toEqual(['root', 'a', 'a0', 'b']);
  await user.keyboard('{Delete}');
  expect(titles()).toEqual(['root', 'b']);
  expect(selected()).toEqual(['b']);
  await user.keyboard('{Control>}a{/Control}');
  expect(selected()).toEqual(['root', 'b']);
  await user.keyboard('{Escape}');
  expect(selected()).toEqual([]);
});

test('Alt and an arrow move a topic the way the arrow points', async () => {
  const user = userEvent.setup();
  await openMap({ ...t('root', t('a'), t('b'), t('c'), t('d')), structureClass: 'org.xmind.ui.map.clockwise' });
  // The left side runs upwards: d is above c.
  await user.click(topic('c'));
  await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
  expect(titles()).toEqual(['root', 'a', 'b', 'd', 'c']);
  expect(selected()).toEqual(['c']);
  await user.click(topic('b'));
  await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
  expect(titles()).toEqual(['root', 'b', 'a', 'd', 'c']);
});

test('arrows move the selection, starting at the center', async () => {
  const user = userEvent.setup();
  await openMap({ ...t('root', t('a'), t('b')), structureClass: 'org.xmind.ui.logic.right' });
  await user.keyboard('{ArrowDown}');
  expect(selected()).toEqual(['root']);
  await user.click(topic('a'));
  await user.keyboard('{ArrowDown}');
  expect(selected()).toEqual(['b']);
  await user.keyboard('{ArrowLeft}');
  expect(selected()).toEqual(['root']);
});

test('the toolbar does the same as the keys', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a')));
  expect(button('Undo')).toBeDisabled();
  expect(button('Redo')).toBeDisabled();
  await user.click(button('Subtopic'));
  expect(titles()).toEqual(['root', 'a', 'Main topic 2']);
  await user.click(button('Topic'));
  expect(titles()).toEqual(['root', 'a', 'Main topic 2', 'Main topic 3']);
  await user.click(button('Undo'));
  await user.click(button('Undo'));
  expect(titles()).toEqual(['root', 'a']);
  expect(button('Undo')).toBeDisabled();
  await user.click(button('Redo'));
  expect(titles()).toEqual(['root', 'a', 'Main topic 2']);
  await user.keyboard('{Tab}'); // the map has the focus again
  expect(titles()).toEqual(['root', 'a', 'Main topic 2', 'Subtopic 1']);
});

test('a download contains the edits', async () => {
  const user = userEvent.setup();
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  await openMap(t('root'));
  await user.keyboard('{Tab}new');
  await user.click(button('Download'));
  const [bytes, name] = download.mock.calls[0]!;
  expect(name).toBe('map.xmind');
  expect(openXmind(bytes).sheets[0]!.rootTopic.children!.attached![0]!.title).toBe('new');
});
