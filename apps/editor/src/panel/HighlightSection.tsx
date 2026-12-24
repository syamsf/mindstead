import { markerName, type Trait } from '@mindmap/core';
import type { ReactNode } from 'react';
import { MarkerIcon } from './MarkerPicker.tsx';
import { Section } from './Section.tsx';

interface Props {
  /** All that this sheet can be highlighted by. */
  traits: { trait: Trait; count: number }[];
  chosen: Trait[];
  onChoose: (chosen: Trait[]) => void;
}

const TASKS: Partial<Record<Trait, { name: string; text: string }>> = {
  'task:todo': { name: 'Tasks to do', text: 'To do' },
  'task:doing': { name: 'Tasks in progress', text: 'In progress' },
  'task:done': { name: 'Tasks done', text: 'Done' },
};

/** `text` is what the chip shows, and `name` what it is called where nobody sees the picture. */
function describe(trait: Trait): { name: string; text: ReactNode } {
  const task = TASKS[trait];
  if (task) return task;
  const value = trait.slice(trait.indexOf(':') + 1);
  return trait.startsWith('marker:') ? { name: markerName(value), text: <MarkerIcon id={value} /> } : { name: value, text: value };
}

export function HighlightSection({ traits, chosen, onChoose }: Props) {
  const clear = (
    <button type="button" className="small" onClick={() => onChoose([])}>
      Clear
    </button>
  );
  return (
    <Section title="Highlight" id="highlight" action={chosen.length > 0 && clear}>
      {traits.length === 0 && <p className="quiet wrapping">Topics can be highlighted by the labels, markers and tasks they have. This sheet has none yet.</p>}
      <div className="row-fields">
        {traits.map(({ trait, count }) => {
          const { name, text } = describe(trait);
          const isChosen = chosen.includes(trait);
          return (
            <button
              key={trait}
              type="button"
              className="small trait"
              title={name}
              aria-label={`${name}, ${count} ${count === 1 ? 'topic' : 'topics'}`}
              aria-pressed={isChosen}
              onClick={() => onChoose(isChosen ? chosen.filter(other => other !== trait) : [...chosen, trait])}
            >
              <span>{text}</span>
              <span className="quiet">{count}</span>
            </button>
          );
        })}
      </div>
    </Section>
  );
}
