import type { Point } from '../layout/below.ts';
import { SLANT } from '../layout/line.ts';
import type { SceneNode } from './build.ts';

/** A straight line (one point), or a curve with one or two control points before its end. */
type Segment = Point[];

const CORNER_RADIUS = 10;
/** How far lines reach into the central topic, so that no gap shows at its rounded corners. */
const OVERLAP = 4;

/** SVG path for the line from a topic to one of its subtopics. */
export function edgePath(from: SceneNode, to: SceneNode): string {
  const { joint } = to.box;
  if (joint && from.box.flow === 'row') return fromAbove(from, to, joint);
  if (joint && from.box.flow === 'list') return alongTrunk(from, to, joint);
  if (joint && from.box.flow === 'ribs') return linePath(joint, { x: to.box.x + to.box.w / 2, y: to.box.isUp ? to.box.y + to.box.h : to.box.y });
  if (joint && from.box.flow === 'twigs') return fromRib(from, to, joint);
  const isCentral = from.kind === 'central';
  const start = isCentral ? centerOf(from) : { x: outerX(from, to), y: joinY(from) };
  const end = { x: innerX(to), y: joinY(to) };
  // Where topics reach back beneath others, the line is level with its topic before it comes to them.
  const segments = joint ? [...segmentsBetween(start, { x: joint.x, y: end.y }, from), [end]] : segmentsBetween(start, end, from);
  return isCentral ? write(...leaving(from, start, segments)) : write(start, segments);
}

/** To a topic in a row: across above everything in the row, and down to it. */
function fromAbove(from: SceneNode, to: SceneNode, joint: Point): string {
  const turned = ({ x, y }: Point): Point => ({ x: y, y: x });
  const start = { x: joint.x, y: bottomAt(from, joint.x) };
  const end = { x: to.box.x + to.box.w / 2, y: to.box.y };
  const level = { x: end.x, y: joint.y };
  const turn = (start.y + from.size.below + level.y) / 2;
  const across = segmentsBetween(turned(start), turned(level), from, turn).map(segment => segment.map(turned));
  return write(start, level.y < end.y ? [...across, [end]] : across);
}

/** To a topic along a rib, level with it. */
function fromRib(from: SceneNode, to: SceneNode, joint: Point): string {
  const y = joinY(to);
  const outward = (from.box.side === 'right' ? 1 : -1) * (from.box.isUp ? -1 : 1);
  return linePath({ x: joint.x + outward * (y - joint.y) * SLANT, y }, { x: innerX(to), y });
}

/** The middle of the side where an axis leaves its topic. */
export function farSide({ box: { x, y, w, h, side } }: SceneNode): Point {
  return { x: side === 'right' ? x + w : x, y: y + h / 2 };
}

export const linePath = (from: Point, to: Point): string => write(from, [[to]]);

/** To a topic in a list: down along the line that all of them share, and out to its side. */
function alongTrunk(from: SceneNode, to: SceneNode, joint: Point): string {
  const start = { x: joint.x, y: from.box.isUp ? 2 * centerOf(from).y - bottomAt(from, joint.x) : bottomAt(from, joint.x) };
  const end = { x: innerX(to), y: joinY(to) };
  const { lineShape } = from.style;
  if (lineShape === 'straight' || lineShape === 'elbow') return write(start, [[{ x: joint.x, y: end.y }], [end]]);
  return write(start, [...rounded(start, { x: joint.x, y: end.y }, end), [end]]);
}

/** The lower edge of a topic, which is curved on an ellipse. */
function bottomAt({ box, style }: SceneNode, x: number): number {
  const share = (x - box.x - box.w / 2) / (box.w / 2);
  return box.y + (box.h / 2) * (1 + (style.shape === 'ellipse' ? Math.sqrt(Math.max(0, 1 - share * share)) : 1));
}

/** Almost to a corner, and around it. */
function rounded(from: Point, corner: Point, to: Point): Segment[] {
  const radius = Math.min(CORNER_RADIUS, Math.hypot(corner.x - from.x, corner.y - from.y), Math.hypot(to.x - corner.x, to.y - corner.y));
  const before = { x: corner.x - Math.sign(corner.x - from.x) * radius, y: corner.y - Math.sign(corner.y - from.y) * radius };
  const after = { x: corner.x + Math.sign(to.x - corner.x) * radius, y: corner.y + Math.sign(to.y - corner.y) * radius };
  return [[before], [corner, after]];
}

/** The line turns at `midX`, which is halfway unless something is in the way. */
function segmentsBetween(start: Point, end: Point, { style }: SceneNode, midX = (start.x + end.x) / 2): Segment[] {
  const [turn, corner] = [{ x: midX, y: start.y }, { x: midX, y: end.y }];
  switch (style.lineShape) {
    case 'straight':
      return [[end]];
    case 'elbow':
      return [[turn], [corner], [end]];
    case 'roundedElbow':
      return [[turn], ...rounded(turn, corner, end), [end]];
    case 'curve':
      return [[turn, corner, end]];
  }
}

/** The same line without the part that the topic at its start covers. */
function leaving(node: SceneNode, start: Point, segments: Segment[]): [Point, Segment[]] {
  const center = centerOf(node);
  const [a, b] = [node.box.w / 2 - OVERLAP, node.box.h / 2 - OVERLAP];
  const isInside = (point: Point) => {
    const [x, y] = [(point.x - center.x) / a, (point.y - center.y) / b];
    return node.style.shape === 'ellipse' ? x * x + y * y < 1 : Math.abs(x) < 1 && Math.abs(y) < 1;
  };
  let from = start;
  for (const [i, segment] of segments.entries()) {
    const end = segment.at(-1)!;
    if (isInside(end)) {
      from = end;
      continue;
    }
    // Every line only ever moves away from the center, so it leaves once.
    let [low, high] = [0, 1];
    for (let step = 0; step < 50; step++) {
      const middle = (low + high) / 2;
      if (isInside(split(from, segment, middle)[0])) low = middle;
      else high = middle;
    }
    const [exit, rest] = split(from, segment, high);
    return [exit, [rest, ...segments.slice(i + 1)]];
  }
  return [start, segments];
}

/** Cuts a segment at `t`, 0 to 1, by de Casteljau's method: the point there, and the segment from there on. */
function split(from: Point, segment: Segment, t: number): [Point, Segment] {
  let points = [from, ...segment];
  const rest: Segment = [];
  while (points.length > 1) {
    rest.unshift(points.at(-1)!);
    points = points.slice(1).map((point, i) => ({
      x: points[i]!.x + (point.x - points[i]!.x) * t,
      y: points[i]!.y + (point.y - points[i]!.y) * t,
    }));
  }
  return [points[0]!, rest];
}

function write(start: Point, segments: Segment[]): string {
  let path = `M${start.x} ${start.y}`;
  let from = start;
  for (const segment of segments) {
    const end = segment.at(-1)!;
    if (segment.length > 1) path += `${segment.length === 2 ? 'Q' : 'C'}${segment.map(({ x, y }) => `${x} ${y}`).join(' ')}`;
    else if (end.x === from.x) path += `V${end.y}`;
    else if (end.y === from.y) path += `H${end.x}`;
    else path += `L${end.x} ${end.y}`;
    from = end;
  }
  return path;
}

function centerOf({ box }: SceneNode): Point {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

/** The edge of a topic that faces its parent. */
export const innerX = ({ box }: SceneNode) => (box.side === 'right' ? box.x : box.x + box.w);

/** The edge of `from` that faces `to`. */
function outerX(from: SceneNode, to: SceneNode): number {
  return to.box.side === 'right' ? from.box.x + from.box.w : from.box.x;
}

/** Whether a planned task is drawn on a card of its own, because the topic has no fill. */
export function isOnCard({ size, style }: Pick<SceneNode, 'size' | 'style'>): boolean {
  return size.card !== null && style.fill === null;
}

/** Lines meet an underlined topic at its underline, and other shapes at the middle. */
export function joinY({ box, size, style }: Pick<SceneNode, 'box' | 'size' | 'style'>): number {
  return style.shape === 'underline' && !isOnCard({ size, style }) ? box.y + box.h : box.y + box.h / 2;
}
