import { hasOtherShape, resetStyle, setTopicStyle, type LineShape, type Shape, type StylePatch } from '@mindmap/core';
import type { SectionProps } from '../Panel.tsx';
import { ColorField, common, Row, SelectField } from './fields.tsx';
import { Section } from './Section.tsx';

const SHAPES: { value: Shape | 'other'; name: string }[] = [
  { value: 'roundedRect', name: 'Rounded' },
  { value: 'rect', name: 'Rectangle' },
  { value: 'ellipse', name: 'Ellipse' },
  { value: 'underline', name: 'Underline' },
];
const LINES: { value: LineShape; name: string }[] = [
  { value: 'curve', name: 'Curved' },
  { value: 'straight', name: 'Straight' },
  { value: 'elbow', name: 'Elbow' },
  { value: 'roundedElbow', name: 'Rounded elbow' },
];
const WEIGHTS = [
  { value: 400, name: 'Regular' },
  { value: 500, name: 'Medium' },
  { value: 600, name: 'Semibold' },
  { value: 700, name: 'Bold' },
  { value: 800, name: 'Extra bold' },
];
const numbers = (...values: number[]) => values.map(value => ({ value, name: String(value) }));
const FONT_SIZES = numbers(10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64);
const BORDERS = numbers(0, 1, 2, 3, 4, 6, 8);
const LINE_WIDTHS = numbers(1, 2, 3, 4, 5, 6, 8, 10);
const ALIGNMENTS = [
  { value: 'left', path: 'M2 3h12M2 8h7M2 13h10' },
  { value: 'center', path: 'M2 3h12M4.500 8h7M3 13h10' },
  { value: 'right', path: 'M2 3h12M7 8h7M4 13h10' },
] as const;

export function StyleSection({ nodes, onEdit, onDone }: SectionProps) {
  const keys = nodes.map(node => node.key);
  const styles = nodes.map(node => node.style);
  const set = (patch: StylePatch, merge?: string) => onEdit(current => setTopicStyle(current, keys, patch), merge);
  const shape = common(nodes.map(node => (hasOtherShape(node.topic) ? 'other' : node.style.shape)));
  const fill = common(styles.map(style => style.fill));
  const align = common(styles.map(style => style.align));

  return (
    <Section
      title="Topic style"
      id="style"
      action={
        <button type="button" className="small" onClick={() => onEdit(current => resetStyle(current, keys))}>
          Reset
        </button>
      }
    >
      <Row label="Shape">
        <SelectField label="Shape" value={shape} options={SHAPES} nameOf={() => 'Other'} onChange={value => value !== 'other' && set({ shape: value })} />
      </Row>
      <Row label="Fill">
        <ColorField label="Fill" value={fill} onChange={(color, merge) => set({ fill: color }, merge)} onDone={onDone} />
        <button type="button" className="small" aria-label="No fill" aria-pressed={fill === null} onClick={() => set({ fill: 'none' })}>
          None
        </button>
      </Row>
      <Row label="Border">
        <ColorField label="Border" value={common(styles.map(style => style.borderColor))} onChange={(color, merge) => set({ borderColor: color }, merge)} onDone={onDone} />
        <SelectField label="Border width" value={common(styles.map(style => style.borderWidth))} options={BORDERS} onChange={borderWidth => set({ borderWidth })} />
      </Row>
      <Row label="Text">
        <ColorField label="Text" value={common(styles.map(style => style.textColor))} onChange={(color, merge) => set({ textColor: color }, merge)} onDone={onDone} />
        <SelectField label="Text size" value={common(styles.map(style => style.fontSize))} options={FONT_SIZES} onChange={fontSize => set({ fontSize })} />
        <SelectField label="Text weight" value={common(styles.map(style => style.fontWeight))} options={WEIGHTS} onChange={fontWeight => set({ fontWeight })} />
      </Row>
      <Row label="Align">
        {ALIGNMENTS.map(({ value, path }) => (
          <button key={value} type="button" className="small icon" aria-label={`Align ${value}`} aria-pressed={align === value} onClick={() => set({ align: value })}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d={path} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        ))}
      </Row>
      <Row label="Lines">
        <SelectField label="Line shape" value={common(styles.map(style => style.lineShape))} options={LINES} onChange={lineShape => set({ lineShape })} />
        <SelectField label="Line width" value={common(styles.map(style => style.lineWidth))} options={LINE_WIDTHS} onChange={lineWidth => set({ lineWidth })} />
      </Row>
    </Section>
  );
}
