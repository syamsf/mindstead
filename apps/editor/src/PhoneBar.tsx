interface Props {
  /** Adds a topic, whose title can be typed at once. */
  onAdd: (command: 'after' | 'child') => void;
  onEdit: () => void;
  onDelete: () => void;
  onOptions: () => void;
  canDelete: boolean;
}

/** What fingers need most, for the selected topic, or else for the one in the center. */
export function PhoneBar({ onAdd, onEdit, onDelete, onOptions, canDelete }: Props) {
  const button = (label: string, action: () => void, isEnabled = true) => (
    <button type="button" disabled={!isEnabled} onClick={action}>
      {label}
    </button>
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
