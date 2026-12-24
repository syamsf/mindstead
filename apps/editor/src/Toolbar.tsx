import type { Command } from './keyboard.ts';

interface Props {
  canUndo: boolean;
  canRedo: boolean;
  canBound: boolean;
  canSum: boolean;
  onCommand: (command: Command) => void;
}

export function Toolbar({ canUndo, canRedo, canBound, canSum, onCommand }: Props) {
  const button = (label: string, command: Command, keys: string, isEnabled = true) => (
    <button type="button" title={`${label} (${keys})`} disabled={!isEnabled} onClick={() => onCommand(command)}>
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
      {button('Boundary', 'boundary', 'Ctrl+Shift+B', canBound)}
      {button('Summary', 'summary', 'Ctrl+]', canSum)}
    </div>
  );
}
