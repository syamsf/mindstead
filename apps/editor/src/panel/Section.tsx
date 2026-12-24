import { useId, useSyncExternalStore, type ReactNode } from 'react';

const STORED = 'sections';

/** Few topics have what is in these. */
const FOLDED_AT_FIRST = ['equation'];

/** The ids of the sections that are folded. Browsers can refuse to remember them. */
let folded: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();

function readFolded(): ReadonlySet<string> {
  if (folded) return folded;
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORED) ?? 'null');
    folded = new Set(Array.isArray(stored) ? stored : FOLDED_AT_FIRST);
  } catch {
    folded = new Set(FOLDED_AT_FIRST);
  }
  return folded;
}

export function foldSection(id: string, isFolded: boolean): void {
  const next = new Set(readFolded());
  if (isFolded) next.add(id);
  else next.delete(id);
  folded = next;
  try {
    localStorage.setItem(STORED, JSON.stringify([...next]));
  } catch {
    // it opens as usual next time
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) folded = null; // another tab may have changed it
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

interface Props {
  title: string;
  /** For remembering whether it is folded. */
  id: string;
  action?: ReactNode;
  children: ReactNode;
}

export function Section({ title, id, action, children }: Props) {
  const name = useId();
  const isFolded = useSyncExternalStore(subscribe, readFolded).has(id);
  return (
    <section aria-labelledby={name}>
      <div className="section-head">
        <h2>
          <button type="button" aria-label={`${title} section`} aria-expanded={!isFolded} onClick={() => foldSection(id, !isFolded)}>
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path d={isFolded ? 'M3.500 2 6.500 5 3.500 8' : 'M2 3.500 5 6.500 8 3.500'} fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            <span id={name}>{title}</span>
          </button>
        </h2>
        {!isFolded && action}
      </div>
      {!isFolded && children}
    </section>
  );
}
