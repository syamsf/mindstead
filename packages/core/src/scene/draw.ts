import { readableOn } from '../style/color.ts';
import { FLAG_WIDTH } from '../text/measure.ts';
import type { ContentFlag } from '../topic/tree.ts';
import type { Rect, Scene, SceneEdge, SceneNode } from './build.ts';
import { joinY } from './edge.ts';

/** One shape of a drawing. Attributes have the names React uses, such as `strokeWidth`. */
export interface Drawn {
  tag: 'rect' | 'ellipse' | 'circle' | 'path' | 'text' | 'tspan' | 'g';
  attributes: Record<string, string | number>;
  text?: string;
  /** Shown while the mouse rests on the shape. */
  hint?: string;
  children?: Drawn[];
}

/** For everything the app writes on a map itself. */
export const APP_FONT = '"Inter Variable", system-ui, sans-serif';
const INK = '#1d2329';
const CORNER = 8;
/** Between a topic and the badge or button beside it. */
const BADGE_GAP = 2;
const BADGE_HEIGHT = 18;
export const BADGE_LINE = 1.5;

/** Original line drawings on a 14 x 14 grid, with what each one means. */
const FLAGS: Record<ContentFlag, { hint: string; path: string }> = {
  note: { hint: 'Has a note', path: 'M2 4h10M2 7h10M2 10h6' },
  label: { hint: 'Has labels', path: 'M2 4h6l4 3-4 3H2z' },
  marker: { hint: 'Has markers', path: 'M3 12V2h7l-2 2.5L10 7H3' },
  task: { hint: 'Is a task', path: 'M2.5 2.5h9v9h-9zM4.5 7l2 2 3-4' },
  link: { hint: 'Has a link', path: 'M6 3H3v8h8V8M8 2.5h3.5V6M11.5 2.5L6.5 7.5' },
  attachment: { hint: 'Has an attached file', path: 'M10 5v5a3 3 0 0 1-6 0V4a2 2 0 0 1 4 0v5.5' },
  image: { hint: 'Has an image', path: 'M2 3h10v8H2zM2 10l3-3 2 2 2-2 3 3M9 5.2v.1' },
  equation: { hint: 'Has an equation', path: 'M2 8l1.5-1L6 12l2-10h4' },
  summary: { hint: 'Has a summary', path: 'M4 2q3 0 3 2.5T10 7Q7 7 7 9.500T4 12' },
  boundary: { hint: 'Has a boundary', path: 'M2 5V2h3M9 2h3v3M12 9v3H9M5 12H2V9' },
  relationship: { hint: 'Is connected to another topic', path: 'M2 10Q7 1 12 8M12 8l-.5-3.500M12 8L8.700 7' },
  callout: { hint: 'Has a callout', path: 'M2 3h10v6H8l-2 3V9H2z' },
  audio: { hint: 'Has an audio note', path: 'M5 6V4a2 2 0 0 1 4 0v2a2 2 0 0 1-4 0M3 6.500a4 4 0 0 0 8 0M7 10.500V13' },
};

/** A topic with everything on it, without the badge beside it. */
export function drawTopic(node: SceneNode, _scene: Pick<Scene, 'background'>): Drawn[] {
  return [...drawOutline(node), ...drawTitle(node), ...drawFlags(node)];
}

export function drawOutline({ box, style }: SceneNode): Drawn[] {
  const { x, y, w, h } = box;
  const fill = style.fill ?? 'none';
  const border: Drawn['attributes'] = style.borderWidth > 0 ? { stroke: style.borderColor, strokeWidth: style.borderWidth } : {};
  const rect: Drawn = { tag: 'rect', attributes: { x, y, width: w, height: h, rx: style.shape === 'roundedRect' ? CORNER : 0, fill } };
  switch (style.shape) {
    case 'underline': {
      const line: Drawn = { tag: 'path', attributes: { d: `M${x} ${y + h}H${x + w}`, fill: 'none', ...border } };
      return style.fill === null ? [line] : [rect, line];
    }
    case 'ellipse':
      return [{ tag: 'ellipse', attributes: { cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2, fill, ...border } }];
    default:
      return [{ ...rect, attributes: { ...rect.attributes, ...border } }];
  }
}

export function drawTitle({ box, size, style, flags }: SceneNode): Drawn[] {
  const left = box.x + size.padX;
  const right = box.x + box.w - size.padX - flags.length * FLAG_WIDTH;
  const x = { left, center: (left + right) / 2, right }[style.align];
  const first = box.y + box.h / 2 - ((size.lines.length - 1) * size.lineHeight) / 2 + style.fontSize * 0.36;
  return [
    {
      tag: 'text',
      attributes: {
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        ...(style.italic && { fontStyle: 'italic' }),
        ...(style.decoration !== 'none' && { textDecoration: style.decoration }),
        fill: style.textColor,
        textAnchor: { left: 'start', center: 'middle', right: 'end' }[style.align],
        xmlSpace: 'preserve',
      },
      children: size.lines.map((text, i) => ({ tag: 'tspan', attributes: { x, y: first + i * size.lineHeight }, text })),
    },
  ];
}

function drawFlags({ box, size, style, flags }: SceneNode): Drawn[] {
  const left = box.x + box.w - size.padX - flags.length * FLAG_WIDTH;
  const top = box.y + box.h / 2 - 7;
  return flags.map((flag, i): Drawn => ({
    tag: 'g',
    attributes: { transform: `translate(${left + i * FLAG_WIDTH + 4} ${top})`, opacity: 0.75 },
    hint: FLAGS[flag].hint,
    children: [
      { tag: 'rect', attributes: { width: 14, height: 14, fill: 'none', pointerEvents: 'all' } }, // the hint shows between the lines too
      {
        tag: 'path',
        attributes: { d: FLAGS[flag].path, fill: 'none', stroke: style.textColor, strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' },
      },
    ],
  }));
}

/** Where the badge of a topic goes, on its outer side, where its subtopics are or would be. */
export function badgeBox({ box, style, hiddenCount }: Pick<SceneNode, 'box' | 'style' | 'hiddenCount'>): Rect {
  const w = hiddenCount > 0 ? Math.max(28, 8 + 6.5 * `+${hiddenCount}`.length) : BADGE_HEIGHT;
  const x = box.side === 'right' ? box.x + box.w + BADGE_GAP : box.x - BADGE_GAP - w;
  return { x, y: joinY({ box, style }) - BADGE_HEIGHT / 2, w, h: BADGE_HEIGHT };
}

/** "+3" beside a collapsed topic. */
export function drawBadge(node: SceneNode, scene: Pick<Scene, 'background'>, isFilled = false): Drawn[] {
  if (node.hiddenCount === 0) return [];
  const { x, y, w, h } = badgeBox(node);
  const color = node.style.lineColor;
  const text = {
    x: x + w / 2,
    y: y + h / 2 + 4,
    textAnchor: 'middle',
    fontFamily: APP_FONT,
    fontSize: 11,
    fill: isFilled ? readableOn(color) : INK,
  };
  return [
    badgeOutline(node, isFilled ? color : scene.background),
    { tag: 'text', attributes: text, text: `+${node.hiddenCount}` },
  ];
}

/** The button for collapsing a topic. Only the editor shows it. */
export function drawCollapse(node: SceneNode, scene: Pick<Scene, 'background'>): Drawn[] {
  const { x, y, w, h } = badgeBox(node);
  const minus = { d: `M${x + w / 2 - 4} ${y + h / 2}h8`, stroke: INK, strokeWidth: BADGE_LINE };
  return [badgeOutline(node, scene.background), { tag: 'path', attributes: minus }];
}

function badgeOutline(node: SceneNode, fill: string): Drawn {
  const { x, y, w, h } = badgeBox(node);
  return {
    tag: 'rect',
    attributes: { x, y, width: w, height: h, rx: h / 2, fill, stroke: node.style.lineColor, strokeWidth: BADGE_LINE },
  };
}

export function drawEdge({ d, color, width }: SceneEdge): Drawn {
  return { tag: 'path', attributes: { d, stroke: color, strokeWidth: width, fill: 'none' } };
}
