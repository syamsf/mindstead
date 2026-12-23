import { drawBadge, drawCollapse, drawTopic, type SceneNode } from '@mindmap/core';
import { memo } from 'react';
import { Shapes } from './Shapes.tsx';

const SELECTION_GAP = 3;

interface Props {
  node: SceneNode;
  background: string;
  isSelected: boolean;
  /** Being dragged, so shown faintly at its old place. */
  isFaded: boolean;
  onFold: (key: string, isFolded: boolean) => void;
}

/** Every edit builds a new scene, but only topics that look different are drawn again. */
export const TopicNode = memo(function TopicNode({ node, background, isSelected, isFaded, onFold }: Props) {
  const { box, hiddenCount } = node;
  return (
    <g data-key={node.key} role="treeitem" aria-selected={isSelected} className={isFaded ? 'faded' : undefined}>
      <Shapes shapes={drawTopic(node, { background })} />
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
        <FoldButton node={node} background={background} onFold={onFold} />
      )}
    </g>
  );
}, looksTheSame);

function looksTheSame(a: Props, b: Props): boolean {
  if (a.isSelected !== b.isSelected || a.isFaded !== b.isFaded) return false;
  if (a.background !== b.background || a.onFold !== b.onFold) return false;
  const [p, q] = [a.node, b.node];
  return (
    p.key === q.key &&
    p.kind === q.kind &&
    p.hiddenCount === q.hiddenCount &&
    p.hasSubtopics === q.hasSubtopics &&
    isShallowEqual(p.box, q.box) &&
    isShallowEqual(p.style, q.style) &&
    isShallowEqual(p.flags, q.flags) &&
    isShallowEqual(p.size.lines, q.size.lines) &&
    isShallowEqual({ ...p.size, lines: null }, { ...q.size, lines: null })
  );
}

function isShallowEqual(a: object, b: object): boolean {
  const [entries, others] = [Object.entries(a), b as Record<string, unknown>];
  return entries.length === Object.keys(b).length && entries.every(([key, value]) => value === others[key]);
}

function FoldButton({ node, background, onFold }: Pick<Props, 'node' | 'background' | 'onFold'>) {
  const { key, hiddenCount } = node;
  const isFolded = hiddenCount > 0;
  const label = isFolded ? `Show ${hiddenCount} hidden ${hiddenCount === 1 ? 'topic' : 'topics'}` : 'Collapse';
  return (
    <g role="button" aria-label={label} className="fold" onClick={() => onFold(key, !isFolded)}>
      <title>{label}</title>
      <Shapes shapes={(isFolded ? drawBadge : drawCollapse)(node, { background })} />
    </g>
  );
}
