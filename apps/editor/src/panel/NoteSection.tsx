import { plainNote, setNote, showNote } from '@mindmap/core';
import { useMemo, type Ref } from 'react';
import { NoteField } from '../notes/NoteField.tsx';
import { readNote } from '../notes/read.ts';
import type { SectionProps } from '../Panel.tsx';
import { Section } from './Section.tsx';

interface Props extends SectionProps {
  field: Ref<{ focus: () => void }>;
}

/** Needs a React key made of the selected topics, so that a note being typed stays with its topic. */
export function NoteSection({ nodes, onEdit, field }: Props) {
  const only = nodes.length === 1 ? nodes[0]! : null;
  const notes = only?.topic.notes;
  const { blocks, isSimplified } = useMemo(() => readNote(notes), [notes]);
  const noted = nodes.filter(({ topic }) => plainNote(topic) !== '');
  if (!only && noted.length === 0) return null;
  return (
    <Section title="Note" id="note">
      {only && (
        <>
          {isSimplified && <p className="quiet wrapping">This note has pictures or formatting that cannot be shown here. They are lost if you change it.</p>}
          <NoteField ref={field} blocks={blocks} onChange={(changed, merge) => onEdit(sheet => setNote(sheet, only.key, changed), merge)} />
        </>
      )}
      {noted.length > 0 && (
        <label className="check">
          <input
            type="checkbox"
            checked={noted.every(({ topic }) => topic.notesDisplay === 'block')}
            onChange={event => {
              const isShown = event.target.checked;
              onEdit(sheet => showNote(sheet, noted.map(({ key }) => key), isShown));
            }}
          />
          Show on the map
        </label>
      )}
    </Section>
  );
}
