import type { SceneNode } from './build.ts';

interface Point {
  x: number;
  y: number;
}

/** A straight line (one point), or a curve with one or two control points before its end. */
type Segment = Point[];

const CORNER_RADIUS = 10;
/** How far lines reach into the central topic, so that no gap shows at its rounded corners. */
const OVERLAP = 4;

/** SVG path for the line from a topic to one of its subtopics. */
export function edgePath(from: SceneNode, to: SceneNode): string {
  const isCentral = from.kind === 'central';
  const start = isCentral ? centerOf(from) : { x: outerX(from, to), y: joinY(from) };
  const end = { x: to.box.side === 'right' ? to.box.x : to.box.x + to.box.w, y: joinY(to) };
  const segments = segmentsBetween(start, end, from);
  return isCentral ? write(...leaving(from, start, segments)) : write(start, segments);
}

function segmentsBetween(start: Point, end: Point, { style }: SceneNode): Segment[] {
  const midX = (start.x + end.x) / 2;
  const [turn, corner] = [{ x: midX, y: start.y }, { x: midX, y: end.y }];
  switch (style.lineShape) {
    case 'straight':
      return [[end]];
    case 'elbow':
      return [[turn], [corner], [end]];
    case 'roundedElbow': {
      const [dx, dy] = [end.x - midX, end.y - start.y];
      const radius = Math.min(CORNER_RADIUS, Math.abs(dx), Math.abs(dy));
      const before = { x: midX, y: end.y - Math.sign(dy) * radius };
      const after = { x: midX + Math.sign(dx) * radius, y: end.y };
      return [[turn], [before], [corner, after], [end]];
    }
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
