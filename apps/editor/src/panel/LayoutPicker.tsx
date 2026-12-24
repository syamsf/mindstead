import { buildScene, layoutAt, setLayout, type LayoutName, type Scene, type Topic } from '@mindmap/core';
import { useRef, type KeyboardEvent } from 'react';
import type { SectionProps } from '../Panel.tsx';
import { common } from './fields.tsx';
import { Section } from './Section.tsx';

interface Choice {
  /** Null is what follows from the topic above. */
  value: LayoutName | null;
  name: string;
}
const ALIKE: Choice[] = [
  { value: 'org', name: 'Org chart' },
  { value: 'tree', name: 'Tree' },
  { value: 'timeline', name: 'Timeline' },
  { value: 'fishbone', name: 'Fishbone' },
];
const OF_MAP: Choice[] = [{ value: 'balanced', name: 'Balanced' }, { value: 'logicRight', name: 'Logic right' }, { value: 'logicLeft', name: 'Logic left' }, ...ALIKE];
/** The side of a branch depends on where it is, so there is only one logic chart. */
const OF_BRANCH: Choice[] = [{ value: null, name: 'Automatic' }, { value: 'logicRight', name: 'Logic chart' }, ...ALIKE];
const COLUMNS = 3;

interface PickerProps {
  /** Undefined if the topics differ. */
  value: LayoutName | null | undefined;
  onChoose: (value: LayoutName | null) => void;
  isBranch: boolean;
}

/** Arrow keys only move the focus, because every choice is a step to undo. */
export function LayoutPicker({ value, onChoose, isBranch }: PickerProps) {
  const grid = useRef<HTMLDivElement>(null);
  const choices = isBranch ? OF_BRANCH : OF_MAP;
  const stop = Math.max(0, choices.findIndex(choice => choice.value === value));

  function onKeyDown(event: KeyboardEvent) {
    const buttons = [...grid.current!.querySelectorAll('button')];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const [step, down] = [{ ArrowRight: 1, ArrowLeft: -1 }[event.key], { ArrowDown: COLUMNS, ArrowUp: -COLUMNS }[event.key]];
    const next = step ? buttons.at((at + step) % buttons.length) : down ? buttons[at + down] : { Home: buttons[0], End: buttons.at(-1) }[event.key];
    if (!step && !down && !next) return;
    event.preventDefault();
    next?.focus();
  }

  return (
    <div ref={grid} role="radiogroup" aria-label="Layout" className="pictures" onKeyDown={onKeyDown}>
      {choices.map((choice, i) => (
        <button key={choice.name} type="button" role="radio" aria-checked={choice.value === value} tabIndex={i === stop ? 0 : -1} onClick={() => onChoose(choice.value)}>
          <Picture layout={choice.value} />
          <span>{choice.name}</span>
        </button>
      ))}
    </div>
  );
}

/** The layout of these topics. The whole map is one of them if 'r' is among the keys. */
export function LayoutSection({ sheet, keys, onLayout }: Pick<SectionProps, 'sheet'> & { keys: string[]; onLayout: (change: Parameters<SectionProps['onEdit']>[0]) => void }) {
  const isBranch = !keys.includes('r');
  const found = keys.map(key => layoutAt(sheet, key)!);
  const shown = found.map(({ name, isOwn }) => {
    if (!isBranch) return name;
    if (!isOwn) return null;
    return name === 'balanced' || name === 'logicLeft' ? 'logicRight' : name;
  });
  const value = common(shown);
  // What is drawn as another layout becomes that one when it is chosen.
  const isSettled = found.every(({ isExact }) => isExact);
  return (
    <Section title="Layout" id="layout">
      <LayoutPicker value={value} isBranch={isBranch} onChoose={name => !(isSettled && name === value) && onLayout(current => setLayout(current, keys, name))} />
    </Section>
  );
}

const sample = (...counts: number[]): Topic => ({ title: 'mm', children: { attached: counts.map(count => ({ title: 'mm', children: { attached: Array(count).fill({ title: 'mm' }) } })) } });
/** The two that would be too wide or too high to recognize have fewer levels or topics. */
const SAMPLES: Partial<Record<LayoutName, Topic>> = { balanced: sample(0, 0, 0, 0, 0, 0), tree: sample(1, 1) };
const drawn = new Map<LayoutName, Scene>();

/** A few topics in this layout. */
function sampleIn(layout: LayoutName): Scene {
  let scene = drawn.get(layout);
  if (!scene) {
    const plain = { rootTopic: SAMPLES[layout] ?? sample(1, 1, 1) };
    const { sheet } = setLayout(plain, ['r'], layout) ?? { sheet: plain };
    drawn.set(layout, (scene = buildScene(sheet, (text, font) => text.length * font.size * 0.8)));
  }
  return scene;
}

function Picture({ layout }: { layout: LayoutName | null }) {
  if (layout === null) {
    return (
      <svg viewBox="0 0 60 38" aria-hidden="true">
        <rect x="2" y="13" width="18" height="12" rx="3" fill="currentColor" />
        <path d="M20 19C30 19 28 7 38 7M20 19H38M20 19C30 19 28 31 38 31" strokeDasharray="3 2.500" />
        <path d="M40 7h16M40 19h16M40 31h16" strokeDasharray="3 2.500" />
      </svg>
    );
  }
  const { nodes, edges, bounds } = sampleIn(layout);
  return (
    <svg viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`} aria-hidden="true">
      {edges.map(({ key, d }) => (
        <path key={key} d={d} />
      ))}
      {nodes.map(({ key, box }) => (
        <rect key={key} x={box.x} y={box.y} width={box.w} height={box.h} rx={8} fill="currentColor" />
      ))}
    </svg>
  );
}
