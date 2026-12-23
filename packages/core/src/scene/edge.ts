import type { SceneNode } from './build.ts';

interface Point {
  x: number;
  y: number;
}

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
