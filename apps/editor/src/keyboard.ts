import type { Direction } from '@mindmap/core';

export type Command =
  | Direction
  | 'child'
  | 'after'
  | 'before'
  | 'parent'
  | 'edit'
  | 'shiftUp'
  | 'shiftDown'
  | 'shiftLeft'
  | 'shiftRight'
  | 'delete'
  | 'fold'
  | 'boundary'
  | 'summary'
  | 'relate'
  | 'undo'
  | 'redo'
  | 'selectAll'
  | 'clear';

type Keys = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

/** Modifiers in the order Mod, Alt, Shift. "Mod" is Cmd on a Mac and Ctrl elsewhere. */
const COMMANDS: Record<string, Command> = {
  Tab: 'child',
  Enter: 'after',
  'Shift+Enter': 'before',
  'Mod+Enter': 'parent',
  F2: 'edit',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  'Alt+ArrowUp': 'shiftUp',
  'Alt+ArrowDown': 'shiftDown',
  'Alt+ArrowLeft': 'shiftLeft',
  'Alt+ArrowRight': 'shiftRight',
  Delete: 'delete',
  Backspace: 'delete',
  'Mod+/': 'fold',
  'Mod+Shift+b': 'boundary',
  'Mod+]': 'summary',
  'Mod+Shift+l': 'relate',
  'Mod+z': 'undo',
  'Mod+Shift+z': 'redo',
  'Mod+y': 'redo',
  'Mod+a': 'selectAll',
  Escape: 'clear',
};

export const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

export function commandFor(event: Keys, isMac: boolean): Command | null {
  const [mod, other] = isMac ? [event.metaKey, event.ctrlKey] : [event.ctrlKey, event.metaKey];
  if (other) return null;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const name = `${mod ? 'Mod+' : ''}${event.altKey ? 'Alt+' : ''}${event.shiftKey ? 'Shift+' : ''}${key}`;
  // On some keyboards "/" itself needs Shift.
  return COMMANDS[name] ?? (name === 'Mod+Shift+/' ? 'fold' : null);
}
