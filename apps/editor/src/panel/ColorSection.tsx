import { branchPalette, setBranchColor } from '@mindmap/core';
import type { SectionProps } from '../Panel.tsx';
import { ColorField, common } from './fields.tsx';
import { Section } from './Section.tsx';

export function ColorSection({ sheet, nodes, onEdit, onDone }: SectionProps) {
  const branches = nodes.filter(node => node.kind !== 'central');
  const keys = branches.map(node => node.key);
  const color = common(branches.map(node => node.style.lineColor));
  const set = (chosen: string | null, merge?: string) => onEdit(current => setBranchColor(current, keys, chosen), merge);
  return (
    <Section title="Branch color" id="color">
      <div className="swatches">
        {branchPalette(sheet).map(choice => (
          <button
            key={choice}
            type="button"
            className="swatch"
            aria-label={`Color ${choice}`}
            aria-pressed={color === choice}
            style={{ background: choice }}
            onClick={() => set(choice)}
          />
        ))}
        <ColorField label="Other color" value={color} onChange={set} onDone={onDone} />
      </div>
      <button type="button" className="small" onClick={() => set(null)}>
        Automatic
      </button>
    </Section>
  );
}
