import { attachmentOf, drawBadge, drawCollapse, drawTopic, FADED, flagBox, ICON_SIZE, type ContentFlag, type SceneNode } from '@mindmap/core';
import { memo, type ReactNode } from 'react';
import type { LinkState } from './links.ts';
import { Shapes } from './Shapes.tsx';

const SELECTION_GAP = 3;

interface Props {
  node: SceneNode;
  background: string;
  isSelected: boolean;
  /** One of those that were found, for example. */
  isOutlined: boolean;
  /** Being dragged, so shown faintly at its old place. */
  isFaded: boolean;
  /** Not among the highlighted topics. */
  isDimmed: boolean;
  /** Collapsed, with a highlighted topic beneath. */
  isHolding: boolean;
  /** Without the buttons that change the map or open the panel. */
  isFixed: boolean;
  link: LinkState | null;
  onFold: (key: string, isFolded: boolean) => void;
  onTick: (key: string) => void;
  onFlag: (key: string, flag: ContentFlag) => void;
}

/** Every edit builds a new scene, but only topics that look different are drawn again. Those that are only somewhere else are moved as a whole. */
export const TopicNode = memo(function TopicNode({ isFaded, ...props }: Props) {
  const { node, isSelected } = props;
  const { box, pointer } = node;
  const atOrigin = { ...node, box: { ...box, x: 0, y: 0, joint: null }, pointer: pointer && { x: pointer.x - box.x, y: pointer.y - box.y } };
  return (
    <g data-key={node.key} role="treeitem" aria-selected={isSelected} className={isFaded ? 'faded' : undefined} transform={`translate(${box.x} ${box.y})`}>
      <Content {...props} node={atOrigin} />
    </g>
  );
}, looksTheSame);

type ContentProps = Omit<Props, 'isFaded'>;

const Content = memo(function Content({ node, background, isSelected, isOutlined, isDimmed, isHolding, isFixed, link, onFold, onTick, onFlag }: ContentProps) {
  const { box, hiddenCount } = node;
  const check = node.size.icons.find(icon => icon.kind === 'check');
  return (
    <>
      {/* Without a fill, only the letters could be clicked. */}
      <rect className="hit" x={box.x} y={box.y} width={box.w} height={box.h} />
      <Dimmed when={isDimmed}>
        <Shapes shapes={drawTopic(node, { background })} />
      </Dimmed>
      {check && !isFixed && (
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
      <FlagButton node={node} flag="attachment" label={`Save the file ${attachmentOf(node.topic, {})?.name}`} onFlag={onFlag} />
      {!isFixed && <FlagButton node={node} flag="note" label="Open the note" onFlag={onFlag} />}
      {link && <FlagButton node={node} flag="link" label={link.label} isBroken={link.isBroken} onFlag={onFlag} />}
      {isOutlined && <rect className="outlined" x={box.x - SELECTION_GAP} y={box.y - SELECTION_GAP} width={box.w + 2 * SELECTION_GAP} height={box.h + 2 * SELECTION_GAP} rx={8 + SELECTION_GAP} />}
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
      {(hiddenCount > 0 || (isSelected && node.canFold)) && (
        <Dimmed when={isDimmed && !isHolding && !isSelected}>
          <FoldButton node={node} background={background} isHolding={isHolding} onFold={onFold} />
        </Dimmed>
      )}
    </>
  );
}, looksTheSame);

function Dimmed({ when, children }: { when: boolean; children: ReactNode }) {
  return when ? <g opacity={FADED}>{children}</g> : children;
}

function looksTheSame(a: ContentProps & { isFaded?: boolean }, b: ContentProps & { isFaded?: boolean }): boolean {
  if (a.isSelected !== b.isSelected || a.isOutlined !== b.isOutlined || a.isFaded !== b.isFaded) return false;
  if (a.isDimmed !== b.isDimmed || a.isHolding !== b.isHolding || a.isFixed !== b.isFixed) return false;
  if (!isEqual(a.link, b.link)) return false;
  if (a.background !== b.background || a.onFold !== b.onFold || a.onTick !== b.onTick || a.onFlag !== b.onFlag) return false;
  const [p, q] = [a.node, b.node];
  return (
    p.key === q.key &&
    p.topic.href === q.topic.href &&
    p.topic.title === q.topic.title &&
    p.kind === q.kind &&
    p.hiddenCount === q.hiddenCount &&
    p.canFold === q.canFold &&
    isEqual(p.box, q.box) &&
    isEqual(p.pointer, q.pointer) &&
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

/** Over an icon that does something when it is clicked. */
function FlagButton({ node, flag, label, isBroken = false, onFlag }: Pick<Props, 'node' | 'onFlag'> & { flag: ContentFlag; label: string; isBroken?: boolean }) {
  const place = flagBox(node, flag);
  if (!place) return null;
  const { x, y, w, h } = place;
  return (
    <>
      {isBroken && <path className="broken" d={`M${x} ${y + h}L${x + w} ${y}`} stroke={node.style.textColor} />}
      <rect role="button" aria-label={label} className="tick" x={x - 2} y={y - 2} width={w + 4} height={h + 4} onClick={() => onFlag(node.key, flag)}>
        <title>{label}</title>
      </rect>
    </>
  );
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
