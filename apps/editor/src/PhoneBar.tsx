/** What the bar has instead while a line of the outline is being typed. */
export interface TypingButtons {
  onOut: () => void;
  onIn: () => void;
  onUp: () => void;
  onDown: () => void;
  onDone: () => void;
  canOut: boolean;
  canIn: boolean;
  canUp: boolean;
  canDown: boolean;
}

interface Props {
  /** Adds a topic, whose title can be typed at once. */
  onAdd: (command: 'after' | 'child') => void;
  onEdit: () => void;
  onDelete: () => void;
  onOptions: () => void;
  canDelete: boolean;
  typing?: TypingButtons;
}

/** What fingers need most, for the selected topic, or else for the one in the center. */
export function PhoneBar({ onAdd, onEdit, onDelete, onOptions, canDelete, typing }: Props) {
  const button = (label: string, action: () => void, isEnabled = true) => (
    <button type="button" disabled={!isEnabled} onClick={action}>
      {label}
    </button>
  );
  if (typing)
    return (
      <div role="toolbar" aria-label="Topic" className="phone-bar">
        {button('Out', typing.onOut, typing.canOut)}
        {button('In', typing.onIn, typing.canIn)}
        {button('Up', typing.onUp, typing.canUp)}
        {button('Down', typing.onDown, typing.canDown)}
        {button('Done', typing.onDone)}
      </div>
    );
  return (
    <div role="toolbar" aria-label="Topic" className="phone-bar">
      {button('Edit', onEdit)}
      {button('+Topic', () => onAdd('after'))}
      {button('+Sub', () => onAdd('child'))}
      {button('Delete', onDelete, canDelete)}
      {button('Options', onOptions)}
    </div>
  );
}
