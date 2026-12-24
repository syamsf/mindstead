import { useRef, type KeyboardEvent, type ReactNode } from 'react';

interface Props<T> {
  label: string;
  choices: { value: T; name: string }[];
  /** Undefined if none of them is in effect. */
  value: T | undefined;
  onChoose: (value: T) => void;
  picture: (value: T) => ReactNode;
}

const COLUMNS = 3;

/** One choice out of several pictures. Arrow keys only move the focus, because every choice is a step to undo. */
export function Pictures<T extends string | null>({ label, choices, value, onChoose, picture }: Props<T>) {
  const grid = useRef<HTMLDivElement>(null);
  const stop = Math.max(0, choices.findIndex(choice => choice.value === value));

  function onKeyDown(event: KeyboardEvent) {
    const buttons = [...grid.current!.querySelectorAll('button')];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const [step, down] = [{ ArrowRight: 1, ArrowLeft: -1 }[event.key], { ArrowDown: COLUMNS, ArrowUp: -COLUMNS }[event.key]];
    const next = step ? buttons.at((at + step) % buttons.length) : down ? buttons[at + down] : { Home: buttons[0], End: buttons.at(-1) }[event.key];
    if (!step && !down && !next) return;
    event.preventDefault();
    next?.focus();
  }

  return (
    <div ref={grid} role="radiogroup" aria-label={label} className="pictures" onKeyDown={onKeyDown}>
      {choices.map((choice, i) => (
        <button key={choice.name} type="button" role="radio" aria-checked={choice.value === value} tabIndex={i === stop ? 0 : -1} onClick={() => onChoose(choice.value)}>
          {picture(choice.value)}
          <span>{choice.name}</span>
        </button>
      ))}
    </div>
  );
}
