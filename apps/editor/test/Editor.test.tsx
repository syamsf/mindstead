import { fireEvent, screen } from '@testing-library/react';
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

test('a key between pressing a topic and dragging it never makes the drag move another one', async () => {
  const user = userEvent.setup();
  const press = (title: string) => fireEvent.pointerDown(topic(title), { isPrimary: true, button: 0, buttons: 1, pointerId: 1, clientX: 50, clientY: 50 });
  const drag = (x: number) => fireEvent.pointerMove(svg, { isPrimary: true, buttons: 1, pointerId: 1, clientX: x, clientY: 50 });
  await openMap(t('root', t('a'), t('b'), t('c')));
  const svg = screen.getByRole('tree').closest('svg')!;
  svg.setPointerCapture = () => {};
  press('a');
  await user.keyboard('{Delete}');
  drag(80);
  expect(document.querySelector('.dragged')).toBeNull(); // it is gone
  fireEvent.pointerUp(svg, { isPrimary: true, pointerId: 1, clientX: 80, clientY: 50 });
  expect([titles(), selected()]).toEqual([['root', 'b', 'c'], ['b']]);

  press('c');
  await user.keyboard('{Alt>}{ArrowUp}{/Alt}'); // now it has the key that b had
  drag(90);
  const held = document.querySelectorAll('.faded text');
  expect([...held].map(text => text.textContent)).toEqual(['c']);
  await user.keyboard('{Escape}');
  expect(titles()).toEqual(['root', 'c', 'b']);

  press('b');
  await user.keyboard('{Delete}');
  fireEvent.pointerUp(svg, { isPrimary: true, pointerId: 1, clientX: 50, clientY: 50 });
  expect(selected()).toEqual(['c']);
});

test('says when only a part of a text was pasted', async () => {
  await openMap(t('root'));
  const text = Array.from({ length: 5_001 }, (_, i) => `${i === 0 ? '' : '\t'}t${i}`).join('\n');
  const clipboardData = (pasted: string) => ({ files: [], getData: (type: string) => (type === 'text/plain' ? pasted : '') });
  fireEvent.paste(screen.getByLabelText('Topic text'), { clipboardData: clipboardData(text) });
  expect(await screen.findByText('Only the first 5,000 topics were pasted.')).toBeVisible();
  fireEvent.paste(screen.getByLabelText('Topic text'), { clipboardData: clipboardData('one') });
  expect(screen.queryByText(/Only the first/)).toBeNull();
}, 30_000);

test('the middle button pastes nothing on the map, whichever event the browser does it after', async () => {
  await openMap(t('root', t('a')));
  // Chrome pastes after mouseup, Firefox after auxclick. Both can be told not to.
  for (const type of ['mouseup', 'auxclick']) {
    const event = new MouseEvent(type, { button: 1, bubbles: true, cancelable: true });
    fireEvent(topic('a'), event);
    expect([type, event.defaultPrevented]).toEqual([type, true]);
  }
});
