import { FLAG_WIDTH, type SceneNode } from '@mindmap/core';
import { memo } from 'react';
import { FlagIcon } from './FlagIcon.tsx';

const BADGE_GAP = 16;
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
  const { box, size, style, flags, hiddenCount } = node;
  const flagsLeft = box.x + box.w - size.padX - flags.length * FLAG_WIDTH;
  const centerY = box.y + box.h / 2;

  const textLeft = box.x + size.padX;
  const textRight = flagsLeft;
  const textX = { left: textLeft, center: (textLeft + textRight) / 2, right: textRight }[style.align];
  const anchor = { left: 'start', center: 'middle', right: 'end' }[style.align];
  const firstBaseline = centerY - (size.lines.length * size.lineHeight) / 2 + size.lineHeight / 2 + style.fontSize * 0.36;

  return (
    <g data-key={node.key} role="treeitem" aria-selected={isSelected} className={isFaded ? 'faded' : undefined}>
      <Outline node={node} background={background} />
      <text
        fontFamily={style.fontFamily}
        fontSize={style.fontSize}
        fontWeight={style.fontWeight}
        fontStyle={style.italic ? 'italic' : undefined}
        textDecoration={style.decoration === 'none' ? undefined : style.decoration}
        fill={style.textColor}
        textAnchor={anchor as 'start' | 'middle' | 'end'}
        style={{ whiteSpace: 'pre' }}
      >
        {size.lines.map((line, i) => (
          <tspan key={i} x={textX} y={firstBaseline + i * size.lineHeight}>
            {line}
          </tspan>
        ))}
      </text>
      {flags.map((flag, i) => (
        <FlagIcon key={flag} flag={flag} x={flagsLeft + i * FLAG_WIDTH + 4} y={centerY - 7} color={style.textColor} />
      ))}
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

function Outline({ node, background }: { node: SceneNode; background: string }) {
  const { box, style, kind } = node;
  // Lines start at the central topic's center, so an unfilled one still has to cover them.
  const fill = style.fill ?? (kind === 'central' ? background : 'none');
  const border = style.borderWidth > 0 ? { stroke: style.borderColor, strokeWidth: style.borderWidth } : {};

  if (style.shape === 'underline') {
    const bottom = box.y + box.h;
    return (
      <>
        {fill !== 'none' && <rect x={box.x} y={box.y} width={box.w} height={box.h} fill={fill} />}
        <path d={`M${box.x} ${bottom}H${box.x + box.w}`} fill="none" {...border} />
      </>
    );
  }
  if (style.shape === 'ellipse') {
    return (
      <ellipse cx={box.x + box.w / 2} cy={box.y + box.h / 2} rx={box.w / 2} ry={box.h / 2} fill={fill} {...border} />
    );
  }
  const radius = style.shape === 'roundedRect' ? 8 : 0;
  return <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={radius} fill={fill} {...border} />;
}

/** Sits on the outer side of a topic, where its subtopics are or would be. */
function FoldButton({ node, background, onFold }: Pick<Props, 'node' | 'background' | 'onFold'>) {
  const { key, box, style, hiddenCount } = node;
  const isFolded = hiddenCount > 0;
  const halfWidth = isFolded ? 14 : 9;
  const x = box.side === 'right' ? box.x + box.w + BADGE_GAP : box.x - BADGE_GAP;
  const y = style.shape === 'underline' ? box.y + box.h : box.y + box.h / 2;
  const label = isFolded ? `Show ${hiddenCount} hidden ${hiddenCount === 1 ? 'topic' : 'topics'}` : 'Collapse';
  return (
    <g role="button" aria-label={label} className="fold" onClick={() => onFold(key, !isFolded)}>
      <title>{label}</title>
      <rect
        x={x - halfWidth}
        y={y - 9}
        width={2 * halfWidth}
        height={18}
        rx={9}
        fill={background}
        stroke={style.lineColor}
        strokeWidth={1.5}
      />
      {isFolded ? (
        <text x={x} y={y + 4} textAnchor="middle" fontFamily='"Inter Variable", system-ui, sans-serif' fontSize={11} fill="#1d2329">
          {`+${hiddenCount}`}
        </text>
      ) : (
        <path d={`M${x - 4} ${y}h8`} stroke="#1d2329" strokeWidth={1.5} />
      )}
    </g>
  );
}
