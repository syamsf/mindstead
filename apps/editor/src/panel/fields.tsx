import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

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
 * the field disappears because another topic was selected.
 */
export function useDraft(commit: (text: string) => void) {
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
  return { draft, change, finish };
}

/** A whole number from 0 to 100. */
export function PercentField({ label, value, onChange }: { label: string; value: number | undefined; onChange: (value: number) => void }) {
  const { draft, change, finish } = useDraft(text => {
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
      onKeyDown={event => event.key === 'Enter' && finish()}
    />
  );
}

interface DateFieldProps {
  label: string;
  /** Undefined if the selected topics differ. */
  value: string | null | undefined;
  onChange: (day: string | null, merge: string) => void;
}

/** Takes a date as soon as it is complete. While a year is typed, "0002" and "0020" are complete dates to the browser. */
export function DateField({ label, value, onChange }: DateFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const merge = useRef(newMark());
  return (
    <input
      type="date"
      aria-label={label}
      title={value === undefined ? `${label}: mixed` : label}
      max="9999-12-31"
      value={draft ?? value ?? ''}
      onFocus={() => (merge.current = newMark())}
      onChange={event => {
        const day = event.target.value;
        setDraft(day);
        if (day !== '' && Number(day.split('-')[0]) >= 1000) onChange(day, merge.current);
      }}
      onBlur={event => {
        // Half a date also counts as empty, but is no wish to remove the date.
        if (draft === '' && !event.target.validity.badInput) onChange(null, merge.current);
        setDraft(null);
      }}
    />
  );
}
