import { ownBackground, setBackground, sheetBackground } from '@mindmap/core';
import type { SectionProps } from '../Panel.tsx';
import { ColorField } from './fields.tsx';
import { Section } from './Section.tsx';

/** What belongs to the sheet and not to a topic. */
export function SheetSection({ sheet, onEdit, onDone }: Pick<SectionProps, 'sheet' | 'onEdit' | 'onDone'>) {
  return (
    <Section title="Background" id="background">
      <div className="swatches">
        <ColorField label="Background color" value={sheetBackground(sheet)} onChange={(color, merge) => onEdit(current => setBackground(current, color), merge)} onDone={onDone} />
        <button type="button" className="small" aria-pressed={ownBackground(sheet) === null} onClick={() => onEdit(current => setBackground(current, null))}>
          Theme’s
        </button>
      </div>
    </Section>
  );
}
