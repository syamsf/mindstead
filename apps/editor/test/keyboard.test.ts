import { expect, test } from 'vitest';
import { commandFor, type Command } from '../src/keyboard.ts';

const press = (keys: string) => {
  const parts = keys.split(' ');
  const has = (name: string) => parts.includes(name);
  return { key: parts.at(-1)!, ctrlKey: has('Ctrl'), metaKey: has('Cmd'), shiftKey: has('Shift'), altKey: has('Alt') };
};

const TABLE: [string, Command][] = [
  ['Tab', 'child'],
  ['Enter', 'after'],
  ['Shift Enter', 'before'],
  ['Ctrl Enter', 'parent'],
  ['F2', 'edit'],
  ['ArrowUp', 'up'],
  ['ArrowDown', 'down'],
  ['ArrowLeft', 'left'],
  ['ArrowRight', 'right'],
  ['Alt ArrowUp', 'shiftUp'],
  ['Alt ArrowDown', 'shiftDown'],
  ['Alt ArrowLeft', 'shiftLeft'],
  ['Alt ArrowRight', 'shiftRight'],
  ['Delete', 'delete'],
  ['Backspace', 'delete'],
  ['Ctrl /', 'fold'],
  ['Ctrl Shift B', 'boundary'],
  ['Ctrl ]', 'summary'],
  ['Ctrl Shift L', 'relate'],
  ['Ctrl z', 'undo'],
  ['Ctrl Shift Z', 'redo'],
  ['Ctrl y', 'redo'],
  ['Ctrl a', 'selectAll'],
  ['Escape', 'clear'],
];

test.each(TABLE)('%s means %s', (keys, command) => {
  expect(commandFor(press(keys), false)).toBe(command);
  expect(commandFor(press(keys.replace('Ctrl', 'Cmd')), true)).toBe(command);
});

test('other keys are left alone', () => {
  for (const keys of ['a', 'z', '/', 'Shift Tab', 'Ctrl c', 'Ctrl v', 'Ctrl x', 'Alt Enter', 'Shift ArrowUp', 'Ctrl Alt z', 'Process', 'Dead', ' ']) {
    expect(commandFor(press(keys), false), keys).toBeNull();
  }
  expect(commandFor(press('Cmd z'), false)).toBeNull();
  expect(commandFor(press('Ctrl z'), true)).toBeNull();
});
