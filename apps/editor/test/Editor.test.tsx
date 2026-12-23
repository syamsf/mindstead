import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { openXmind } from '@mindmap/core';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import * as files from '../src/files.ts';
import { openFile, openMap, selected, t, titles, topic } from './helpers.tsx';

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

test('a saved copy contains the edits', async () => {
  const user = userEvent.setup();
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  await openMap(t('root'));
  await user.keyboard('{Tab}');
  await user.click(button('Save a copy'));
  const [bytes, name] = download.mock.calls[0]!;
  expect(name).toBe('map copy.xmind');
  expect(openXmind(bytes).sheets[0]!.rootTopic.children!.attached![0]!.title).toBe('Main topic 1');
});

const leavingIsStopped = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

test('asks before unsaved changes are lost', async () => {
  const user = userEvent.setup();
  vi.spyOn(files, 'download').mockImplementation(() => {});
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const other = buildXmind([{ rootTopic: t('other') }]);
  await openMap(t('root'));
  expect(leavingIsStopped()).toBe(false);

  await user.keyboard('{Tab}');
  expect(leavingIsStopped()).toBe(true);
  await openFile('other.xmind', other);
  expect(confirm).toHaveBeenCalledWith('Open other.xmind? Your changes to map have not been saved.');
  expect(titles()).toEqual(['root', 'Main topic 1']);

  await user.click(button('Save a copy'));
  expect(leavingIsStopped()).toBe(false);
  await user.click(button('Undo'));
  expect(leavingIsStopped()).toBe(true);
  confirm.mockReturnValue(true);
  await openFile('other.xmind', other);
  await waitFor(() => expect(titles()).toEqual(['other']));
  expect(leavingIsStopped()).toBe(false);
});

test('of two files opened quickly, the last one is shown', async () => {
  await openMap(t('root'));
  const waiting: (() => void)[] = [];
  vi.spyOn(files, 'readFile').mockImplementation(async file => {
    await new Promise<void>(resolve => waiting.push(resolve));
    return new Uint8Array(await file.arrayBuffer());
  });
  const drop = (title: string) =>
    fireEvent.drop(screen.getByRole('main'), {
      dataTransfer: { files: [new File([new Uint8Array(buildXmind([{ rootTopic: t(title) }]))], `${title}.xmind`)] },
    });
  drop('first');
  drop('second');
  waiting[1]!();
  await waitFor(() => expect(titles()).toEqual(['second']));
  await act(async () => {
    waiting[0]!();
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  expect(titles()).toEqual(['second']);
});

test('a title still being typed counts as an unsaved change', async () => {
  const user = userEvent.setup();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  await openMap(t('root', t('a')));
  await user.click(topic('a'));
  await user.keyboard('{F2}');
  expect(leavingIsStopped()).toBe(false);
  await user.keyboard('long title');
  expect(leavingIsStopped()).toBe(true);
  const file = new File([new Uint8Array(buildXmind([{ rootTopic: t('other') }]))], 'other.xmind');
  fireEvent.drop(screen.getByRole('main'), { dataTransfer: { files: [file] } });
  expect(confirm).toHaveBeenCalledOnce();
  await user.keyboard('{Enter}');
  expect(titles()).toEqual(['root', 'along title']);
});

test('asks again when something is changed while the next file loads', async () => {
  const user = userEvent.setup();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  await openMap(t('root'));
  const other = new File([new Uint8Array(buildXmind([{ rootTopic: t('other') }]))], 'other.xmind');
  let arrive = () => {};
  vi.spyOn(files, 'readFile').mockImplementation(async file => {
    await new Promise<void>(resolve => (arrive = resolve));
    return new Uint8Array(await file.arrayBuffer());
  });
  const drop = () => fireEvent.drop(screen.getByRole('main'), { dataTransfer: { files: [other] } });
  drop();
  expect(confirm).not.toHaveBeenCalled();
  await user.keyboard('{Tab}');
  arrive();
  await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
  await act(async () => {});
  expect(titles()).toEqual(['root', 'Main topic 1']);

  confirm.mockReturnValue(true);
  drop();
  arrive();
  await waitFor(() => expect(titles()).toEqual(['other']));
  expect(confirm).toHaveBeenCalledTimes(2); // agreed once, and nothing changed since
});
