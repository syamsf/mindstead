import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { openMap, selected, t, titles, topic } from './helpers.tsx';

const field = () => screen.getByLabelText<HTMLTextAreaElement>('Topic text');
const undo = '{Control>}z{/Control}';

async function openAndSelect(title: string) {
  const user = userEvent.setup();
  await openMap(t('root', t('a', t('a0')), t('b')));
  await user.click(topic(title));
  return user;
}

test('typing replaces the title, and Enter keeps it', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('new title{Enter}');
  expect(titles()).toEqual(['root', 'new title', 'a0', 'b']);
  expect(selected()).toEqual(['new title']);
  expect(field()).toHaveValue('');
  expect(field()).toHaveFocus();
  await user.keyboard(undo);
  expect(titles()).toEqual(['root', 'a', 'a0', 'b']);
});

test('F2 and a double-click start with the current title', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('{F2}');
  expect(field()).toHaveValue('a');
  await user.keyboard('bc{Tab}');
  expect(titles()).toEqual(['root', 'abc', 'a0', 'b']);
  await user.dblClick(topic('b'));
  expect(field()).toHaveValue('b');
  await user.keyboard('!{Enter}');
  expect(titles()).toEqual(['root', 'abc', 'a0', 'b!']);
});

test('Escape drops what was typed and keeps the selection', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('zzz{Escape}');
  expect(titles()).toEqual(['root', 'a', 'a0', 'b']);
  expect(selected()).toEqual(['a']);
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('clicking elsewhere keeps what was typed', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('one');
  await user.click(topic('b'));
  expect(titles()).toEqual(['root', 'one', 'a0', 'b']);
  expect(selected()).toEqual(['b']);
  await user.keyboard('two');
  await user.click(screen.getByRole('button', { name: 'Subtopic' }));
  expect(titles()).toEqual(['root', 'one', 'a0', 'two', 'Subtopic 1']);
  expect(field()).toHaveFocus();
});

test('switching to another window does not end typing', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('half');
  fireEvent.blur(field()); // the field stays the document's active element
  expect(field()).toHaveValue('half');
  await user.keyboard(' done{Enter}');
  expect(titles()).toContain('half done');
});

test('Shift+Enter adds a line', async () => {
  const user = await openAndSelect('b');
  await user.keyboard('one{Shift>}{Enter}{/Shift}two{Enter}');
  expect([...topic('onetwo').querySelectorAll('text tspan')].map(line => line.textContent)).toEqual(['one', 'two']);
});

test('an unchanged title is not a step to undo, and a title can be emptied', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('{F2}{Enter}');
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await user.keyboard('{F2}{Backspace}{Enter}');
  expect(titles()).toEqual(['root', '', 'a0', 'b']);
});

test('keys act on the map only while no title is being typed', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('xy{ArrowLeft}{Delete}{Enter}');
  expect(titles()).toEqual(['root', 'x', 'a0', 'b']);
  await user.keyboard(' ');
  expect(field()).toHaveValue('');
  await user.keyboard('a b{Enter}');
  expect(titles()).toEqual(['root', 'a b', 'a0', 'b']);
});

test('typing with nothing selected does nothing', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a')));
  await user.keyboard('abc{Enter}');
  expect(titles()).toEqual(['root', 'a', 'Main topic 2']);
});

test('keys pressed for an input method are left to it', async () => {
  await openAndSelect('a');
  fireEvent.compositionStart(field());
  fireEvent.keyDown(field(), { key: 'Enter', isComposing: true });
  fireEvent.keyDown(field(), { key: 'Enter', keyCode: 229 }); // Safari, just after composing
  expect(titles()).toEqual(['root', 'a', 'a0', 'b']);
});
