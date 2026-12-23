import type { Scene, SceneNode } from '../scene/build.ts';
import { parentKey } from '../topic/path.ts';

export type Direction = 'up' | 'down' | 'left' | 'right';

/** The topic an arrow key leads to from the one at `key`, or null if there is none that way. */
export function neighbor(scene: Scene, key: string, direction: Direction): string | null {
  const from = scene.nodes.find(node => node.key === key);
  if (!from) return null;
  const next =
    direction === 'up' || direction === 'down'
      ? alongColumn(scene, from, direction)
      : alongBranch(scene, from, direction);
  return (next ?? closest(scene, from, direction))?.key ?? null;
}

const centerX = ({ box }: SceneNode) => box.x + box.w / 2;
const centerY = ({ box }: SceneNode) => box.y + box.h / 2;

function smallest(nodes: SceneNode[], measure: (node: SceneNode) => number): SceneNode | undefined {
  return nodes.reduce<SceneNode | undefined>((best, node) => (best && measure(best) <= measure(node) ? best : node), undefined);
}

/** Towards the center is the parent, away from it the subtopic closest in height. */
function alongBranch(scene: Scene, from: SceneNode, direction: 'left' | 'right'): SceneNode | undefined {
  if (from.kind !== 'central' && from.box.side !== direction) {
    const parent = parentKey(from.key);
    return scene.nodes.find(node => node.key === parent);
  }
  const children = scene.nodes.filter(node => parentKey(node.key) === from.key && node.box.side === direction);
  return smallest(children, node => Math.abs(centerY(node) - centerY(from)));
}

/** The next topic in the same column, whoever its parent is. */
function alongColumn(scene: Scene, from: SceneNode, direction: 'up' | 'down'): SceneNode | undefined {
  const rootOf = (node: SceneNode) => node.key.split('.')[0];
  const sign = direction === 'down' ? 1 : -1;
  const distance = (node: SceneNode) => (centerY(node) - centerY(from)) * sign;
  const column = scene.nodes.filter(
    node => node.box.depth === from.box.depth && node.box.side === from.box.side && rootOf(node) === rootOf(from),
  );
  return smallest(column.filter(node => distance(node) > 0), distance);
}

/** The closest topic that lies more in this direction than to either side of it. */
function closest(scene: Scene, from: SceneNode, direction: Direction): SceneNode | undefined {
  const isVertical = direction === 'up' || direction === 'down';
  const sign = direction === 'down' || direction === 'right' ? 1 : -1;
  function offset(node: SceneNode): { along: number; across: number } {
    const [dx, dy] = [centerX(node) - centerX(from), centerY(node) - centerY(from)];
    return isVertical ? { along: dy * sign, across: Math.abs(dx) } : { along: dx * sign, across: Math.abs(dy) };
  }
  const ahead = scene.nodes.filter(node => {
    const { along, across } = offset(node);
    return along > 0 && across <= along;
  });
  return smallest(ahead, node => Math.hypot(offset(node).along, offset(node).across));
}
