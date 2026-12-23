import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import { openFile, start, t, titles } from './helpers.tsx';

const tabs = () => screen.getAllByRole('tab').map(tab => tab.textContent);
const shown = () => screen.getByRole('tab', { selected: true }).textContent;
const tab = (name: string) => screen.getByRole('tab', { name });
const user = userEvent.setup();
const undo = () => user.keyboard('{Control>}z{/Control}');

async function choose(item: string) {
  await user.click(screen.getByRole('button', { name: 'Sheet options' }));
  await user.click(screen.getByRole('menuitem', { name: item }));
}

beforeEach(async () => {
  start();
  await openFile('map.xmind', buildXmind(['One', 'Two', 'Three'].map((title, i) => ({ id: `s${i}`, title, rootTopic: t(`root ${title}`) }))));
  await waitFor(() => expect(tabs()).toEqual(['One', 'Two', 'Three']));
});

test('adds a sheet after the one shown, and undo returns there', async () => {
  await user.click(screen.getByRole('button', { name: '+ Sheet' }));
  expect(tabs()).toEqual(['One', 'Sheet 1', 'Two', 'Three']);
  expect(shown()).toBe('Sheet 1');
  expect(titles()).toEqual(['Central topic']);
  await undo();
  expect(tabs()).toEqual(['One', 'Two', 'Three']);
  expect(shown()).toBe('One');
});

test('duplicates, moves and deletes from the menu', async () => {
  await user.click(tab('Two'));
  await choose('Duplicate');
  expect(tabs()).toEqual(['One', 'Two', 'Two copy', 'Three']);
  expect(shown()).toBe('Two copy');
  await choose('Move left');
  expect(tabs()).toEqual(['One', 'Two copy', 'Two', 'Three']);
  expect(shown()).toBe('Two copy');
  await choose('Move right');
  await choose('Delete');
  expect(tabs()).toEqual(['One', 'Two', 'Three']);
  expect(shown()).toBe('Three');
  for (const before of [['One', 'Two', 'Two copy', 'Three'], ['One', 'Two copy', 'Two', 'Three'], ['One', 'Two', 'Two copy', 'Three']]) {
    await undo();
    expect(tabs()).toEqual(before);
    expect(shown()).toBe('Two copy');
  }
  await undo();
  expect(tabs()).toEqual(['One', 'Two', 'Three']);
  expect(shown()).toBe('Two');
});

test('items that can do nothing are disabled', async () => {
  const open = () => user.click(screen.getByRole('button', { name: 'Sheet options' }));
  const disabled = () => screen.getAllByRole('menuitem').filter(item => (item as HTMLButtonElement).disabled).map(item => item.textContent);
  await open();
  expect(disabled()).toEqual(['Move left']);
  await user.keyboard('{Escape}');
  await user.click(tab('Three'));
  await open();
  expect(disabled()).toEqual(['Move right']);
  await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
  await choose('Delete');
  await open();
  expect(disabled()).toEqual(['Move left', 'Move right', 'Delete']);
});

test('renames in place', async () => {
  const name = () => screen.getByLabelText<HTMLInputElement>('Sheet name');
  await user.dblClick(tab('Two'));
  expect(name()).toHaveValue('Two');
  await user.keyboard('Second{Enter}');
  expect(tabs()).toEqual(['One', 'Second', 'Three']);
  expect(screen.getByLabelText('Topic text')).toHaveFocus();
  await undo();
  expect(tabs()).toEqual(['One', 'Two', 'Three']);

  await choose('Rename');
  await user.keyboard('Nope{Escape}');
  expect(tabs()).toEqual(['One', 'Two', 'Three']);
  expect(screen.getByLabelText('Topic text')).toHaveFocus();

  await choose('Rename');
  await user.keyboard('By clicking away');
  await user.click(screen.getByRole('tree').closest('svg')!);
  expect(tabs()).toEqual(['One', 'By clicking away', 'Three']);
  expect(screen.getByLabelText('Topic text')).toHaveFocus();
});

test('undo returns to the sheet where the change was made', async () => {
  await user.keyboard('{Tab}');
  expect(titles()).toEqual(['root One', 'Main topic 1']);
  await user.click(tab('Three'));
  await undo();
  expect(shown()).toBe('One');
  expect(titles()).toEqual(['root One']);
});

test('the menu closes on Escape and on a click elsewhere, and gives the focus back', async () => {
  const open = () => user.click(screen.getByRole('button', { name: 'Sheet options' }));
  await open();
  expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('menu')).toBeNull();
  expect(screen.getByLabelText('Topic text')).toHaveFocus();
  await open();
  await user.click(screen.getByRole('tree').closest('svg')!);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(screen.getByLabelText('Topic text')).toHaveFocus();
  await open();
  await open();
  expect(screen.queryByRole('menu')).toBeNull();
});
