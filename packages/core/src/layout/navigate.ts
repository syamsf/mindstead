import type { Scene, SceneNode } from '../scene/build.ts';
import { summariesOf } from '../topic/groups.ts';
import { indexIn, listOf, parentKey } from '../topic/path.ts';

export type Direction = 'up' | 'down' | 'left' | 'right';

/** The topic an arrow key leads to from the one at `key`, or null if there is none that way. */
export function neighbor(scene: Scene, key: string, direction: Direction): string | null {
  const from = scene.nodes.find(node => node.key === key);
  if (!from) return null;
  const isVertical = direction === 'up' || direction === 'down';
  const next = isVertical ? (alongCallouts(scene, from, direction) ?? alongColumn(scene, ownerOf(scene, from), direction)) : alongBranch(scene, ownerOf(scene, from), direction);
  return (next ?? closest(scene, from, direction))?.key ?? null;
}

/** The topic a callout is about, and any other topic itself. */
function ownerOf(scene: Scene, node: SceneNode): SceneNode {
  if (node.kind !== 'callout') return node;
  const owner = parentKey(node.key);
  return scene.nodes.find(({ key }) => key === owner) ?? node;
}

/** Up from a topic through its callouts, and back down. */
function alongCallouts(scene: Scene, from: SceneNode, direction: 'up' | 'down'): SceneNode | undefined {
  const isCallout = from.kind === 'callout';
  if (!isCallout && direction === 'down') return undefined;
  const owner = ownerOf(scene, from);
  const callouts = scene.nodes.filter(({ kind, key }) => kind === 'callout' && parentKey(key) === owner.key);
  const at = isCallout ? callouts.indexOf(from) : -1;
  if (direction === 'up') return callouts[at + 1];
  return at === 0 ? owner : callouts[at - 1];
}

const centerX = ({ box }: SceneNode) => box.x + box.w / 2;
const centerY = ({ box }: SceneNode) => box.y + box.h / 2;

function smallest(nodes: SceneNode[], measure: (node: SceneNode) => number): SceneNode | undefined {
  return nodes.reduce<SceneNode | undefined>((best, node) => (best && measure(best) <= measure(node) ? best : node), undefined);
}

/** Towards the center is the parent, away from it the subtopic closest in height. */
function alongBranch(scene: Scene, from: SceneNode, direction: 'left' | 'right'): SceneNode | undefined {
  const byHeight = (nodes: SceneNode[]) => smallest(nodes, node => Math.abs(centerY(node) - centerY(from)));
  if (from.kind === 'summary' && from.box.side !== direction) return byHeight(summedUpBy(scene, from));
  if (from.kind !== 'central' && from.box.side !== direction) {
    const parent = parentKey(from.key);
    return scene.nodes.find(node => node.key === parent);
  }
  const children = scene.nodes.filter(node => parentKey(node.key) === from.key && isInTree(node) && node.box.side === direction);
  return byHeight(children) ?? summaryOf(scene, from);
}

const isInTree = ({ kind }: SceneNode) => kind !== 'summary' && kind !== 'callout';

/** The topics that this summary topic sums up, on its own side of the map. */
function summedUpBy(scene: Scene, { key, box }: SceneNode): SceneNode[] {
  const parent = scene.nodes.find(node => node.key === parentKey(key));
  const summary = parent && summariesOf(parent.topic).find(each => key === `${parent.key}.${each.key}`);
  if (!summary) return [];
  const isMember = (node: SceneNode) => parentKey(node.key) === parent.key && listOf(node.key) === 'attached' && indexIn(node.key) >= summary.from && indexIn(node.key) <= summary.to;
  return scene.nodes.filter(node => isMember(node) && node.box.side === box.side);
}

/** The topic of the smallest summary that this topic, or else one above it, is part of. */
function summaryOf(scene: Scene, { key: start, box }: SceneNode): SceneNode | undefined {
  for (let key = start, above = parentKey(key); above !== null; key = above, above = parentKey(key)) {
    const parent = scene.nodes.find(node => node.key === above);
    if (!parent || listOf(key) !== 'attached') return undefined;
    const summaries = summariesOf(parent.topic).filter(({ from, to }) => from <= indexIn(key) && indexIn(key) <= to);
    for (const summary of summaries.sort((a, b) => a.to - a.from - (b.to - b.from))) {
      const found = scene.nodes.find(node => node.key === `${above}.${summary.key}` && node.box.side === box.side);
      if (found) return found;
    }
  }
  return undefined;
}

/** The next topic in the same column, whoever its parent is. */
function alongColumn(scene: Scene, from: SceneNode, direction: 'up' | 'down'): SceneNode | undefined {
  const rootOf = (node: SceneNode) => node.key.split('.')[0];
  const sign = direction === 'down' ? 1 : -1;
  const distance = (node: SceneNode) => (centerY(node) - centerY(from)) * sign;
  const column = scene.nodes.filter(
    node =>
      node.box.depth === from.box.depth &&
      node.box.side === from.box.side &&
      rootOf(node) === rootOf(from) &&
      node.kind !== 'callout' &&
      (node.kind === 'summary') === (from.kind === 'summary'),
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
