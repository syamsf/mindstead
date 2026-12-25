import type { Command } from './keyboard.ts';

interface Props {
  canUndo: boolean;
  canRedo: boolean;
  canBound: boolean;
  canSum: boolean;
  canRelate: boolean;
  /** Whether the other topic of a relationship is being chosen. */
  isRelating: boolean;
  /** Leaves out what the menu of the header has. */
  isShort: boolean;
  onCommand: (command: Command) => void;
}

export function Toolbar({ canUndo, canRedo, canBound, canSum, canRelate, isRelating, isShort, onCommand }: Props) {
  const button = (label: string, command: Command, keys: string, isEnabled = true, isPressed?: boolean) => (
    <button type="button" aria-pressed={isPressed} title={`${label} (${keys})`} disabled={!isEnabled} onClick={() => onCommand(command)}>
      {label}
    </button>
  );
  return (
    <div role="toolbar" aria-label="Edit" className="tools">
      {button('Undo', 'undo', 'Ctrl+Z', canUndo)}
      {button('Redo', 'redo', 'Ctrl+Shift+Z', canRedo)}
      <span className="divider" />
      {button('Topic', 'after', 'Enter')}
      {button('Subtopic', 'child', 'Tab')}
      {!isShort && button('Relationship', 'relate', 'Ctrl+Shift+L', canRelate, isRelating)}
      {!isShort && button('Boundary', 'boundary', 'Ctrl+Shift+B', canBound)}
      {!isShort && button('Summary', 'summary', 'Ctrl+]', canSum)}
    </div>
  );
}
