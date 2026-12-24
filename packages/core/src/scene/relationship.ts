import type { RelationshipStyle } from '../style/resolve.ts';
import { measureRelationshipTitle, type MeasureText, type Rect } from '../text/measure.ts';
import type { Drawn } from './draw.ts';
import { DASHES } from './groups.ts';
import { fade, type Highlight } from './highlight.ts';

interface Point {
  x: number;
  y: number;
}
/** Start, two control points and end. */
type Curve = [Point, Point, Point, Point];

/** A line between two topics, which can also end on a boundary. */
export interface SceneRelationship {
  /** 'relationship:2' is the third entry of the sheet's `relationships`. */
  key: string;
  /** The keys of what it joins. */
  from: string;
  to: string;
  d: string;
  /** The tips of the line, on the edges of what it joins. The curve ends a little earlier where there is an arrow. */
  start: Point;
  end: Point;
  middle: Point;
  /** One path for each arrow. */
  arrows: string[];
  label: { rect: Rect; lines: string[]; lineHeight: number } | null;
  style: RelationshipStyle;
  /** What the line, its arrows and its title cover. */
  bounds: Rect;
}

interface End {
  key: string;
  rect: Rect;
  /** Which way is outward. The central topic has none. */
  side: 'left' | 'right' | null;
}

const [LEAST_BEND, MOST_BEND] = [40, 160];
/** How far a bend from a file can be away. Larger numbers are no places on a map. */
const MOST_OFFSET = 5_000;
const LABEL_MARGIN = 4;

export function placeRelationship(key: string, from: End, to: End, controls: [Point | null, Point | null], title: string, style: RelationshipStyle, measure: MeasureText): SceneRelationship {
  const [start, c1, c2, end] = curveBetween(from, to, controls);
  const size = 6 + 2 * style.width;
  const tips = [style.start === 'none' ? null : ([start, c1] as const), style.end === 'none' ? null : ([end, c2] as const)];
  const arrows = tips.flatMap(tip => (tip ? [arrowAt(tip[0], tip[1], size)] : []));
  // Lines are cut off straight, and would show on both sides of an arrow's tip.
  const drawn: Curve = [tips[0] ? towards(start, c1, size - 1) : start, c1, c2, tips[1] ? towards(end, c2, size - 1) : end];
  const middle = at(drawn, 0.5);
  const label = labelAt(middle, title, style, measure);
  const covered = [boundsOfCurve(drawn, style.width / 2), ...(arrows.length > 0 ? [start, end].map(({ x, y }) => ({ x: x - size, y: y - size, w: 2 * size, h: 2 * size })) : []), ...(label ? [label.rect] : [])];
  const [left, top] = [Math.min(...covered.map(({ x }) => x)), Math.min(...covered.map(({ y }) => y))];
  const [right, bottom] = [Math.max(...covered.map(({ x, w }) => x + w)), Math.max(...covered.map(({ y, h }) => y + h))];
  const d = `M${drawn[0].x} ${drawn[0].y}C${drawn.slice(1).map(({ x, y }) => `${x} ${y}`).join(' ')}`;
  return { key, from: from.key, to: to.key, d, start, end, middle, arrows, label, style, bounds: { x: left, y: top, w: right - left, h: bottom - top } };
}

function labelAt(middle: Point, title: string, style: RelationshipStyle, measure: MeasureText): SceneRelationship['label'] {
  const size = measureRelationshipTitle(title, style, measure);
  if (!size) return null;
  const { lines, lineHeight } = size;
  const [w, h] = [size.w + 2 * LABEL_MARGIN, size.h + LABEL_MARGIN];
  return { rect: { x: middle.x - w / 2, y: middle.y - h / 2, w, h }, lines, lineHeight };
}

/** Where the title goes if it is this one. */
export function relationshipTitleBox({ middle, style }: SceneRelationship, title: string, measure: MeasureText): Rect {
  return (labelAt(middle, title, style, measure) ?? labelAt(middle, 'MMMM', style, measure)!).rect;
}

const centerOf = ({ x, y, w, h }: Rect): Point => ({ x: x + w / 2, y: y + h / 2 });

/** Leaves each topic at the edge that faces the other one, or outward if one is above the other. */
function curveBetween(from: End, to: End, controls: [Point | null, Point | null]): Curve {
  const [a, b] = [from.rect, to.rect];
  if (from.key === to.key) {
    const [start, end] = [{ x: a.x + a.w, y: a.y + a.h / 2 }, { x: a.x + a.w * 0.75, y: a.y }];
    return [start, { x: start.x + LEAST_BEND * 1.5, y: start.y }, { x: end.x, y: end.y - LEAST_BEND * 1.5 }, end];
  }
  const isRight = b.x >= a.x + a.w;
  const isLeft = b.x + b.w <= a.x;
  const outward = (from.side ?? to.side ?? 'right') === 'right' ? 1 : -1;
  const [signA, signB] = isRight ? [1, -1] : isLeft ? [-1, 1] : [outward, outward];
  const edge = (rect: Rect, sign: number): Point => ({ x: sign > 0 ? rect.x + rect.w : rect.x, y: rect.y + rect.h / 2 });
  const [start, end] = [edge(a, signA), edge(b, signB)];
  const bend = Math.min(MOST_BEND, Math.max(LEAST_BEND, Math.hypot(end.x - start.x, end.y - start.y) / 3));
  const [first, second] = [bent(a, controls[0]), bent(b, controls[1])];
  return [
    first?.edge ?? start,
    first?.control ?? { x: start.x + signA * bend, y: start.y },
    second?.control ?? { x: end.x + signB * bend, y: end.y },
    second?.edge ?? end,
  ];
}

/** For a bend that counts from the center of a topic: that point, and where the line towards it leaves the topic. */
function bent(rect: Rect, offset: Point | null): { edge: Point; control: Point } | null {
  if (!offset) return null;
  const center = centerOf(rect);
  const limit = (value: number) => Math.min(MOST_OFFSET, Math.max(-MOST_OFFSET, value));
  const [dx, dy] = [limit(offset.x), limit(offset.y)];
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return null;
  // The first edge that is reached decides.
  const share = Math.min(dx === 0 ? Infinity : rect.w / 2 / Math.abs(dx), dy === 0 ? Infinity : rect.h / 2 / Math.abs(dy));
  const reach = Math.max(1, share + LEAST_BEND / distance);
  return {
    edge: { x: center.x + dx * share, y: center.y + dy * share },
    control: { x: center.x + dx * reach, y: center.y + dy * reach },
  };
}

function towards(from: Point, to: Point, distance: number): Point {
  const share = distance / (Math.hypot(to.x - from.x, to.y - from.y) || 1);
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
}

/** A triangle with its tip at `tip`, coming from `from`. */
function arrowAt(tip: Point, from: Point, size: number): string {
  const back = towards(tip, from, size);
  const [across, along] = [(back.x - tip.x) * 0.45, (back.y - tip.y) * 0.45];
  return `M${tip.x} ${tip.y}L${back.x - along} ${back.y + across}L${back.x + along} ${back.y - across}Z`;
}

function at([a, b, c, d]: Curve, t: number): Point {
  const mix = (key: keyof Point) => (1 - t) ** 3 * a[key] + 3 * (1 - t) ** 2 * t * b[key] + 3 * (1 - t) * t ** 2 * c[key] + t ** 3 * d[key];
  return { x: mix('x'), y: mix('y') };
}

function boundsOfCurve(curve: Curve, margin: number): Rect {
  const [x, y] = (['x', 'y'] as const).map(key => {
    const values = [0, 1, ...turns(curve.map(point => point[key]) as [number, number, number, number])].map(t => at(curve, t)[key]);
    return [Math.min(...values) - margin, Math.max(...values) + margin];
  }) as [[number, number], [number, number]];
  return { x: x[0], y: y[0], w: x[1] - x[0], h: y[1] - y[0] };
}

/** Where a curve turns back in one direction: the zeros of its derivative. */
function turns([a, b, c, d]: [number, number, number, number]): number[] {
  const [p, q, r] = [d - a + 3 * (b - c), 2 * (a - 2 * b + c), b - a];
  const root = Math.sqrt(Math.max(0, q * q - 4 * p * r));
  const found = Math.abs(p) < 1e-9 ? [-r / q] : [(-q + root) / (2 * p), (-q - root) / (2 * p)];
  return found.filter(t => t > 0 && t < 1);
}

/** All relationships, which belong above everything else. */
export function drawFront({ relationships, background }: { relationships: SceneRelationship[]; background: string }, highlight: Highlight | null = null, isReadable: (fontSize: number) => boolean = () => true): Drawn[] {
  return relationships.flatMap(line => fade(highlight, line.key, drawRelationship(line, background, isReadable(line.style.fontSize))));
}

function drawRelationship({ d, arrows, label, style }: SceneRelationship, background: string, isReadable: boolean): Drawn[] {
  const { color, width, textColor: fill, fontFamily, fontSize, fontWeight } = style;
  const shapes: Drawn[] = [];
  if (width > 0) {
    const dash = DASHES[style.dash];
    shapes.push({ tag: 'path', attributes: { d, fill: 'none', stroke: color, strokeWidth: width, ...(dash !== null && { strokeDasharray: dash }), ...(style.dash === 'dot' && { strokeLinecap: 'round' }) } });
    shapes.push(...arrows.map((arrow): Drawn => ({ tag: 'path', attributes: { d: arrow, fill: color } })));
  }
  if (!label || !isReadable) return shapes;
  const { rect, lines, lineHeight } = label;
  const x = rect.x + rect.w / 2;
  const first = rect.y + rect.h / 2 - ((lines.length - 1) * lineHeight) / 2 + fontSize * 0.36;
  return [
    ...shapes,
    { tag: 'rect', attributes: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, rx: 3, fill: background } },
    { tag: 'text', attributes: { textAnchor: 'middle', fontFamily, fontSize, fontWeight, fill }, children: lines.map((text, i) => ({ tag: 'tspan', attributes: { x, y: first + i * lineHeight }, text })) },
  ];
}
