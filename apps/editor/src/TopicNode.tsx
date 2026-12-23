import { drawBadge, drawCollapse, drawTopic, FADED, ICON_SIZE, type SceneNode } from '@mindmap/core';
import { memo, type ReactNode } from 'react';
import { Shapes } from './Shapes.tsx';

const SELECTION_GAP = 3;

interface Props {
  node: SceneNode;
  background: string;
  isSelected: boolean;
  /** Being dragged, so shown faintly at its old place. */
  isFaded: boolean;
  /** Not among the highlighted topics. */
  isDimmed: boolean;
  /** Collapsed, with a highlighted topic beneath. */
  isHolding: boolean;
  onFold: (key: string, isFolded: boolean) => void;
  onTick: (key: string) => void;
}

/** Every edit builds a new scene, but only topics that look different are drawn again. */
export const TopicNode = memo(function TopicNode({ node, background, isSelected, isFaded, isDimmed, isHolding, onFold, onTick }: Props) {
  const { box, hiddenCount } = node;
  const check = node.size.icons.find(icon => icon.kind === 'check');
  return (
    <g data-key={node.key} role="treeitem" aria-selected={isSelected} className={isFaded ? 'faded' : undefined}>
      <Dimmed when={isDimmed}>
        <Shapes shapes={drawTopic(node, { background })} />
      </Dimmed>
      {check && (
        <rect
          role="checkbox"
          aria-label="Done"
          aria-checked={check.id === 'done'}
          className="tick"
          x={box.x + check.x - 2}
          y={box.y + check.y - 2}
          width={ICON_SIZE + 4}
          height={ICON_SIZE + 4}
          onClick={() => onTick(node.key)}
        />
      )}
      {isSelected && (
        <rect
          className="selection"
          x={box.x - SELECTION_GAP}
          y={box.y - SELECTION_GAP}
          width={box.w + 2 * SELECTION_GAP}
          height={box.h + 2 * SELECTION_GAP}
          rx={8 + SELECTION_GAP}
        />
      )}
      {(hiddenCount > 0 || (isSelected && node.hasSubtopics && node.kind !== 'central')) && (
        <Dimmed when={isDimmed && !isHolding && !isSelected}>
          <FoldButton node={node} background={background} isHolding={isHolding} onFold={onFold} />
        </Dimmed>
      )}
    </g>
  );
}, looksTheSame);

function Dimmed({ when, children }: { when: boolean; children: ReactNode }) {
  return when ? <g opacity={FADED}>{children}</g> : children;
}

function looksTheSame(a: Props, b: Props): boolean {
  if (a.isSelected !== b.isSelected || a.isFaded !== b.isFaded) return false;
  if (a.isDimmed !== b.isDimmed || a.isHolding !== b.isHolding) return false;
  if (a.background !== b.background || a.onFold !== b.onFold || a.onTick !== b.onTick) return false;
  const [p, q] = [a.node, b.node];
  return (
    p.key === q.key &&
    p.kind === q.kind &&
    p.hiddenCount === q.hiddenCount &&
    p.hasSubtopics === q.hasSubtopics &&
    isEqual(p.box, q.box) &&
    isEqual(p.style, q.style) &&
    isEqual(p.flags, q.flags) &&
    isEqual(p.size, q.size)
  );
}

function isEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const [entries, others] = [Object.entries(a), b as Record<string, unknown>];
  return entries.length === Object.keys(b).length && entries.every(([key, value]) => isEqual(value, others[key]));
}

/** Sits on the outer side of a topic, where its subtopics are or would be. */
function FoldButton({ node, background, isHolding, onFold }: Pick<Props, 'node' | 'background' | 'isHolding' | 'onFold'>) {
  const { key, hiddenCount } = node;
  const isFolded = hiddenCount > 0;
  const label = isFolded ? `Show ${hiddenCount} hidden ${hiddenCount === 1 ? 'topic' : 'topics'}` : 'Collapse';
  return (
    <g role="button" aria-label={label} className="fold" onClick={() => onFold(key, !isFolded)}>
      <title>{label}</title>
      <Shapes shapes={isFolded ? drawBadge(node, { background }, isHolding) : drawCollapse(node, { background })} />
    </g>
  );
}
