import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

/** What several topics have in common, or undefined if they differ. */
export function common<T>(values: T[]): T | undefined {
  return values.every(value => value === values[0]) ? values[0] : undefined;
}

let visits = 0;
/** A mark for changes that belong together as one step to undo, see `record` in the core. */
const newMark = () => `field ${++visits}`;

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className="section-head">
        <h2 id={id}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <span className="row-label">{label}</span>
      <div className="row-fields">{children}</div>
    </div>
  );
}

interface ColorFieldProps {
  label: string;
  /** Undefined if the selected topics differ, and null if they have none. */
  value: string | null | undefined;
  onChange: (color: string, merge: string) => void;
  onDone: () => void;
}

/** While its picker is open, every color passed over is shown, and all of them are one step to undo. */
export function ColorField({ label, value, onChange, onDone }: ColorFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  /** From when the picker was opened. It can still report a color after another topic was selected. */
  const visit = useRef<{ onChange: ColorFieldProps['onChange']; merge: string }>(null);
  const start = () => (visit.current = { onChange, merge: newMark() });

  const done = useRef(onDone);
  useLayoutEffect(() => void (done.current = onDone));
  useEffect(() => {
    const element = input.current!;
    // React's onChange is the browser's input event. This one means that the picker was closed.
    const onClose = () => document.activeElement === element && done.current();
    element.addEventListener('change', onClose);
    return () => element.removeEventListener('change', onClose);
  }, []);

  return (
    <input
      ref={input}
      type="color"
      aria-label={label}
      title={value === undefined ? `${label}: mixed` : label}
      data-empty={value == null}
      value={value ?? '#ffffff'}
      onClick={start}
      onChange={event => {
        const { onChange: change, merge } = visit.current ?? start();
        change(event.target.value, merge);
      }}
    />
  );
}

interface SelectFieldProps<T> {
  label: string;
  /** Undefined if the selected topics differ. */
  value: T | undefined;
  options: { value: T; name: string }[];
  /** Shown for a value that is none of the options. */
  nameOf?: (value: T) => string;
  onChange: (value: T) => void;
}

export function SelectField<T extends string | number>({ label, value, options, nameOf = String, onChange }: SelectFieldProps<T>) {
  const isListed = options.some(option => option.value === value);
  return (
    <select
      aria-label={label}
      title={label}
      value={value ?? ''}
      onChange={event => {
        const chosen = options.find(option => String(option.value) === event.target.value);
        if (chosen) onChange(chosen.value);
      }}
    >
      {!isListed && (
        <option value={value ?? ''} disabled hidden>
          {value === undefined ? 'Mixed' : nameOf(value)}
        </option>
      )}
      {options.map(option => (
        <option key={option.value} value={option.value}>
          {option.name}
        </option>
      ))}
    </select>
  );
}

/**
 * Text that is being entered. It is handed over when the field is left in any way, also when
 * the field disappears because another topic was selected. Escape gives it up.
 */
export function useDraft(commit: (text: string) => unknown) {
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<string | null>(null);
  const latest = useRef(commit);
  useLayoutEffect(() => void (latest.current = commit));

  function change(text: string | null) {
    pending.current = text;
    setDraft(text);
  }
  function finish() {
    const text = pending.current;
    change(null);
    if (text !== null) latest.current(text);
  }
  useLayoutEffect(
    () => () => {
      const text = pending.current;
      pending.current = null;
      if (text !== null) latest.current(text);
    },
    [],
  );
  function onKeyDown({ key }: KeyboardEvent) {
    if (key === 'Enter') finish();
    if (key === 'Escape') change(null);
  }
  return { draft, change, finish, onKeyDown };
}

/** A whole number from 0 to 100. */
export function PercentField({ label, value, onChange }: { label: string; value: number | undefined; onChange: (value: number) => void }) {
  const { draft, change, finish, onKeyDown } = useDraft(text => {
    const number = Number(text);
    if (text.trim() !== '' && Number.isFinite(number)) onChange(Math.min(100, Math.max(0, Math.round(number))));
  });
  return (
    <input
      type="number"
      aria-label={label}
      min={0}
      max={100}
      step={5}
      placeholder={value === undefined ? 'Mixed' : undefined}
      value={draft ?? value ?? ''}
      onChange={event => change(event.target.value)}
      onBlur={finish}
      onKeyDown={onKeyDown}
    />
  );
}

interface DateFieldProps {
  label: string;
  /** Undefined if the selected topics differ. */
  value: string | null | undefined;
  onChange: (day: string | null) => void;
}

/**
 * While a date is typed, the browser reports a complete one after nearly every digit: "2027-03-02" on the way
 * to "2027-03-25", or a year of "0002". So it is taken when the field is left. A day chosen in the calendar
 * is taken at once, but not those passed on the way there with the arrow keys.
 */
export function DateField({ label, value, onChange }: DateFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const isTyped = useRef(true);
  const { draft, change, finish, onKeyDown } = useDraft(day => {
    // Half a date also counts as empty, but is no wish to remove the date.
    if (day === '') return input.current?.validity.badInput === false && onChange(null);
    if (Number(day.split('-')[0]) >= 1000) onChange(day);
  });
  useEffect(() => {
    const element = input.current!;
    // React's onChange is the browser's input event. This one means that a day was chosen, or a digit typed.
    const onChosen = () => !isTyped.current && finish();
    element.addEventListener('change', onChosen);
    return () => element.removeEventListener('change', onChosen);
  }, []);
  return (
    <input
      ref={element => {
        if (element) input.current = element; // it is still asked when the field has gone
      }}
      type="date"
      aria-label={label}
      title={value === undefined ? `${label}: mixed` : label}
      max="9999-12-31"
      value={draft ?? value ?? ''}
      onPointerDown={event => (isTyped.current = event.pointerType !== 'mouse')}
      onChange={event => change(event.target.value)}
      onBlur={finish}
      onKeyDown={event => {
        isTyped.current = true;
        onKeyDown(event);
      }}
    />
  );
}
