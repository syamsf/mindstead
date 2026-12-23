import type { SceneNode } from './build.ts';

interface Point {
  x: number;
  y: number;
}

const CORNER_RADIUS = 10;

/** SVG path for the line from a topic to one of its subtopics. */
export function edgePath(from: SceneNode, to: SceneNode): string {
  const start = from.kind === 'central' ? centerOf(from) : { x: outerX(from, to), y: joinY(from) };
  const end = { x: to.box.side === 'right' ? to.box.x : to.box.x + to.box.w, y: joinY(to) };
  const midX = (start.x + end.x) / 2;
  switch (from.style.lineShape) {
    case 'straight':
      return `M${start.x} ${start.y}L${end.x} ${end.y}`;
    case 'elbow':
      return `M${start.x} ${start.y}H${midX}V${end.y}L${end.x} ${end.y}`;
    case 'roundedElbow': {
      const [dx, dy] = [end.x - midX, end.y - start.y];
      const radius = Math.min(CORNER_RADIUS, Math.abs(dx), Math.abs(dy));
      const cornerX = midX + Math.sign(dx) * radius;
      const cornerY = end.y - Math.sign(dy) * radius;
      return `M${start.x} ${start.y}H${midX}V${cornerY}Q${midX} ${end.y} ${cornerX} ${end.y}H${end.x}`;
    }
    case 'curve':
      return `M${start.x} ${start.y}C${midX} ${start.y} ${midX} ${end.y} ${end.x} ${end.y}`;
  }
}

function centerOf({ box }: SceneNode): Point {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

/** The edge of `from` that faces `to`. */
function outerX(from: SceneNode, to: SceneNode): number {
  return to.box.side === 'right' ? from.box.x + from.box.w : from.box.x;
}

/** Lines meet an underlined topic at its underline, and other shapes at the middle. */
function joinY({ box, style }: SceneNode): number {
  return style.shape === 'underline' ? box.y + box.h : box.y + box.h / 2;
}
