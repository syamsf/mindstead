import { equationOf } from '@mindmap/core';
import { useLayoutEffect, useRef, useState } from 'react';
import type { SectionProps } from '../Panel.tsx';
import { newMark, useLastChance } from './fields.tsx';
import { Section } from './Section.tsx';

export interface EquationActions {
  /**
   * Draws the equation and puts it on these topics, or removes it if the text is empty.
   * Resolves to what is wrong with it, or null.
   */
  onEquation: (keys: string[], latex: string, merge: string) => Promise<string | null>;
  /** Tells about an equation that was not kept, when the field is no longer there to do it. */
  onProblem: (text: string) => void;
}

/** How long to wait for the next letter before drawing. */
const PAUSE = 300;

/** Needs a React key made of the selected topics, so that a half-typed equation stays with its topic. */
export function EquationSection({ nodes, onEquation, onProblem }: SectionProps & EquationActions) {
  const only = nodes.length === 1 ? nodes[0]! : null;
  const withEquation = nodes.filter(({ topic }) => equationOf(topic) !== null).map(({ key }) => key);
  if (!only && withEquation.length === 0) return null;
  return (
    <Section title="Equation" id="equation">
      {only ? (
        <EquationField
          stored={equationOf(only.topic) ?? ''}
          onCommit={(latex, merge) => onEquation([only.key], latex, merge)}
          onProblem={onProblem}
        />
      ) : (
        <button type="button" className="small" aria-label="Remove equation" onClick={() => void onEquation(withEquation, '', newMark())}>
          Remove
        </button>
      )}
      {only?.size.image && !only.size.image.isEquation && <p className="quiet wrapping">An equation takes the place of the picture.</p>}
    </Section>
  );
}

interface FieldProps {
  stored: string;
  onCommit: (latex: string, merge: string) => Promise<string | null>;
  onProblem: (text: string) => void;
}

function EquationField({ stored, onCommit, onProblem }: FieldProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  /** What is in the field, while that can differ from what is on the map. */
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<{ latex: string; timer: ReturnType<typeof setTimeout> }>(null);
  const merge = useRef<string>(null);
  /** Goes up with every change, so that an answer can tell whether it is still wanted. */
  const turn = useRef(0);
  const isWaiting = useRef(false);
  const latest = useRef({ onCommit, onProblem });
  useLayoutEffect(() => void (latest.current = { onCommit, onProblem }));

  function change(latex: string) {
    clearTimeout(pending.current?.timer);
    pending.current = { latex, timer: setTimeout(() => void commit(), PAUSE) };
    turn.current++; // whatever is on its way is out of date
    setDraft(latex);
  }
  async function commit() {
    if (!pending.current) return;
    const { latex, timer } = pending.current;
    clearTimeout(timer);
    pending.current = null;
    const mine = turn.current;
    isWaiting.current = true;
    merge.current ??= newMark();
    const message = await latest.current.onCommit(latex, merge.current);
    if (mine !== turn.current) return;
    isWaiting.current = false;
    if (!field.current) {
      if (message !== null) latest.current.onProblem(`“${latex}” was not kept as an equation. ${message}`);
      return;
    }
    setError(message);
    if (message === null && document.activeElement !== field.current) setDraft(null);
  }
  function leave() {
    void commit();
    merge.current = null;
    if (error === null && !isWaiting.current) setDraft(null);
  }
  useLastChance(() => void commit());
  const last = useRef(commit);
  useLayoutEffect(() => void (last.current = commit));
  useLayoutEffect(() => () => void last.current(), []);

  return (
    <>
      <textarea
        ref={field}
        className="code"
        aria-label="LaTeX"
        placeholder="LaTeX, such as \frac{a}{b}"
        rows={3}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={error !== null}
        value={draft ?? stored}
        onChange={event => change(event.target.value)}
        onBlur={leave}
      />
      {error !== null && (
        <p className="wrong wrapping" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
