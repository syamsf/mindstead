import { setBracketStyle, setPartStyle, setPartTitle, titleAt, type Edit, type PartPatch, type SceneGroup, type SceneRelationship, type Sheet } from '@mindmap/core';
import type { SectionProps } from '../Panel.tsx';
import { ColorField, common, Row, SelectField, useDraft } from './fields.tsx';
import { Section } from './Section.tsx';

const WIDTHS = [1, 1.5, 2, 3, 4, 6, 8].map(value => ({ value, name: String(value) }));
const DASHES: { value: 'solid' | 'dash' | 'dot'; name: string }[] = [
  { value: 'solid', name: 'Solid' },
  { value: 'dash', name: 'Dashed' },
  { value: 'dot', name: 'Dotted' },
];

type GroupProps = Pick<SectionProps, 'sheet' | 'onEdit' | 'onDone'>;

/** For the selected boundary or relationship. Needs its key as the React key. */
export function PartSection({ sheet, part, onEdit, onDone, onRemove }: GroupProps & { part: SceneGroup | SceneRelationship; onRemove: () => void }) {
  const { key, style } = part;
  const isBoundary = 'rect' in part;
  const title = titleAt(sheet, key);
  const enter = (text: string) => onEdit(current => setPartTitle(current, key, text));
  const { draft, change, finish, onKeyDown } = useDraft(enter, enter);
  const set = (patch: PartPatch, merge?: string) => onEdit(current => setPartStyle(current, key, patch), merge);
  return (
    <Section
      title={isBoundary ? 'Boundary' : 'Relationship'}
      id="part"
      action={
        <button type="button" className="small" onClick={onRemove}>
          Remove
        </button>
      }
    >
      <Row label="Title">
        <input
          className="wide"
          aria-label="Title"
          autoComplete="off"
          value={draft ?? title}
          onChange={event => change(event.target.value)}
          onBlur={finish}
          onKeyDown={event => {
            if (!event.nativeEvent.isComposing && event.keyCode !== 229) onKeyDown(event);
          }}
        />
      </Row>
      <Row label="Line">
        <ColorField label="Color" value={style.color} onChange={(color, merge) => set({ color }, merge)} onDone={onDone} />
        <SelectField label="Line style" value={style.dash} options={DASHES} onChange={dash => set({ dash })} />
        <SelectField label="Line width" value={style.width} options={WIDTHS} onChange={width => set({ width })} />
      </Row>
      {isBoundary && (
        <Row label="Fill">
          <ColorField label="Fill" value={style.chosenFill} onChange={(fill, merge) => set({ fill }, merge)} onDone={onDone} />
          <button type="button" className="small" aria-label="No fill" aria-pressed={style.fill === null} onClick={() => set({ fill: 'none' })}>
            None
          </button>
        </Row>
      )}
    </Section>
  );
}

/** For the brackets that lead to the selected summary topics. */
export function BracketSection({ groups, onEdit, onDone }: GroupProps & { groups: SceneGroup[] }) {
  const styles = groups.map(({ style }) => style);
  const set = (patch: Pick<PartPatch, 'color' | 'width'>, merge?: string) =>
    onEdit(sheet => inTurn(sheet, groups.map(({ leadsTo }) => leadsTo!), (current, key) => setBracketStyle(current, key, patch)), merge);
  return (
    <Section title="Bracket" id="bracket">
      <Row label="Line">
        <ColorField label="Color" value={common(styles.map(({ color }) => color))} onChange={(color, merge) => set({ color }, merge)} onDone={onDone} />
        <SelectField label="Line width" value={common(styles.map(({ width }) => width))} options={WIDTHS} onChange={width => set({ width })} />
      </Row>
    </Section>
  );
}

/** One edit made of the same one for several keys. */
function inTurn(sheet: Sheet, keys: string[], change: (sheet: Sheet, key: string) => Edit | null): Edit | null {
  const next = keys.reduce((current, key) => change(current, key)?.sheet ?? current, sheet);
  return next === sheet ? null : { sheet: next, selection: keys };
}
