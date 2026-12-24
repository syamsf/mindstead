import type { Scene, SceneNode } from '../scene/build.ts';
import { summariesOf } from '../topic/groups.ts';
import { indexIn, listOf, parentKey } from '../topic/path.ts';

export type Direction = 'up' | 'down' | 'left' | 'right';

/** The topic an arrow key leads to from the one at `key`, or null if there is none that way. */
export function neighbor(scene: Scene, key: string, direction: Direction): string | null {
  const from = scene.nodes.find(node => node.key === key);
  if (!from) return null;
  const isVertical = direction === 'up' || direction === 'down';
  const walk = new Walk(scene);
  const owner = ownerOf(scene, from);
  const next = isVertical ? (alongCallouts(scene, from, direction) ?? walk.vertically(owner, direction)) : walk.sideways(owner, direction);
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

/** Whether the subtopics of a topic are side by side, and not beneath each other. */
export const isAcross = ({ box: { flow } }: SceneNode) => flow === 'row' || flow === 'axis' || flow === 'ribs';
const isOutline = ({ box: { flow } }: SceneNode) => flow === 'list' || flow === 'twigs';
/** Whether the subtopics are above their topic. On the upper ribs of a fishbone they are beneath it, towards the axis. */
export const isUpward = ({ box: { flow, isUp } }: SceneNode) => (flow === 'list' && isUp) || (flow === 'twigs' && !isUp);

/** Finds the way along the lines of a map, whichever layout each topic has. */
class Walk {
  private readonly scene: Scene;
  private readonly nodes: Map<string, SceneNode>;
  private readonly children = new Map<string, SceneNode[]>();

  constructor(scene: Scene) {
    this.scene = scene;
    this.nodes = new Map(scene.nodes.map(node => [node.key, node]));
    for (const node of scene.nodes) {
      const parent = parentKey(node.key);
      if (parent === null || !isInTree(node)) continue;
      const siblings = this.children.get(parent);
      if (siblings) siblings.push(node);
      else this.children.set(parent, [node]);
    }
  }

  private parentOf(node: SceneNode): SceneNode | undefined {
    const parent = parentKey(node.key);
    return parent === null ? undefined : this.nodes.get(parent);
  }

  /** In an outline from top to bottom. */
  private childrenOf(node: SceneNode): SceneNode[] {
    const children = this.children.get(node.key) ?? [];
    return children[0]?.reversed && isOutline(node) ? children.toReversed() : children;
  }

  /** The closest sibling in this direction. */
  private sibling(node: SceneNode, parent: SceneNode, direction: Direction): SceneNode | undefined {
    if (!isInTree(node)) return undefined;
    const siblings = this.childrenOf(parent);
    if (parent.box.flow === 'axis' || parent.box.flow === 'ribs') return siblings[siblings.indexOf(node) + (node.box.side === direction ? 1 : -1)];
    const place = direction === 'up' || direction === 'down' ? centerY : centerX;
    const sign = direction === 'down' || direction === 'right' ? 1 : -1;
    const distance = (other: SceneNode) => (place(other) - place(node)) * sign;
    return smallest(siblings.filter(other => distance(other) > 0 && (isAcross(parent) || other.box.side === node.box.side)), distance);
  }

  /** The last topic of an outline that starts with this one. */
  private lastOf(node: SceneNode): SceneNode {
    let last = node;
    while (isOutline(last) && !isUpward(last) && this.childrenOf(last).length > 0) last = this.childrenOf(last).at(-1)!;
    return last;
  }

  vertically(from: SceneNode, direction: 'up' | 'down'): SceneNode | undefined {
    const isDown = direction === 'down';
    const children = this.childrenOf(from);
    if (children.length > 0) {
      if (isDown && from.box.flow === 'row') return smallest(children, child => Math.abs(centerX(child) - centerX(from)));
      if (isOutline(from) && isUpward(from) !== isDown) return isDown ? children[0] : this.lastOf(children.at(-1)!);
    }
    for (let node = from; ; ) {
      const parent = this.parentOf(node);
      if (!parent) return undefined;
      if (isAcross(parent)) {
        if (node.kind === 'summary' && !isDown) return smallest(summedUpBy(this.scene, node), member => Math.abs(centerX(member) - centerX(node)));
        const summary = isDown ? summaryOf(this.scene, node, 1) : undefined;
        if (summary) return summary;
        if (parent.box.flow !== 'row') return undefined;
        if (!isDown) return parent;
      } else {
        const next = this.sibling(node, parent, direction);
        if (next) return !isDown && isOutline(parent) ? this.lastOf(next) : next;
        if (parent.box.flow === 'beside' || !isInTree(node)) return node === from ? this.inColumn(from, direction) : undefined;
        if (isUpward(parent) === isDown) return parent;
        if (isUpward(parent)) return undefined;
      }
      node = parent; // the last one of an outline, or something beneath a row: go on after all of it
    }
  }

  sideways(from: SceneNode, direction: 'left' | 'right'): SceneNode | undefined {
    const above = this.parentOf(from);
    const isOutward = from.kind === 'central' || from.box.side === direction;
    if (isOutward) {
      const children = this.childrenOf(from);
      const { flow } = from.box;
      if (children.length > 0) {
        if (flow === 'axis' || flow === 'ribs') {
          if (children[0]!.box.side === direction) return children[0];
        } else if (flow === 'beside') {
          const next = smallest(children.filter(({ box }) => box.side === direction), child => Math.abs(centerY(child) - centerY(from)));
          if (next) return next;
        } else if (flow === 'list' && !(above && isAcross(above)) && children[0]!.box.side === direction) return children[0];
      }
      const summary = summaryOf(this.scene, from);
      if (summary) return summary;
    } else if (from.kind === 'summary' && above && !isAcross(above)) {
      return smallest(summedUpBy(this.scene, from), member => Math.abs(centerY(member) - centerY(from)));
    }
    for (let node = from; ; ) {
      const parent = this.parentOf(node);
      if (!parent) return undefined;
      if (isAcross(parent)) {
        const next = this.sibling(node, parent, direction);
        // The next rib can end further back than something on this one. Where ribs lead on to it themselves, there is no need to.
        if (next) return node === from || isAhead(from, next, direction) || !isOutline(node) ? next : undefined;
        if (parent.box.flow !== 'row' && !isOutward) return parent;
        const cousin = parent.box.flow === 'row' && node === from ? this.inRow(from, direction) : undefined;
        if (cousin) return cousin;
      } else if (!isOutward) return parent;
      node = parent;
    }
  }

  /** The next topic in the same column, whoever its parent is. */
  private inColumn(from: SceneNode, direction: 'up' | 'down'): SceneNode | undefined {
    const distance = (node: SceneNode) => (centerY(node) - centerY(from)) * (direction === 'down' ? 1 : -1);
    return smallest(this.level(from).filter(node => node.box.side === from.box.side && distance(node) > 0), distance);
  }

  private inRow(from: SceneNode, direction: 'left' | 'right'): SceneNode | undefined {
    const distance = (node: SceneNode) => (centerX(node) - centerX(from)) * (direction === 'right' ? 1 : -1);
    return smallest(this.level(from).filter(node => distance(node) > 0), distance);
  }

  /** The topics that are as deep as this one, and placed the same way. */
  private level(from: SceneNode): SceneNode[] {
    const rootOf = (node: SceneNode) => node.key.split('.')[0];
    const flowAbove = (node: SceneNode) => this.parentOf(node)?.box.flow;
    return this.scene.nodes.filter(
      node =>
        node.box.depth === from.box.depth &&
        node.kind !== 'callout' &&
        (node.kind === 'summary') === (from.kind === 'summary') &&
        flowAbove(node) === flowAbove(from) &&
        rootOf(node) === rootOf(from),
    );
  }
}

/** Whether at least one side of a topic is further in this direction. */
function isAhead({ box: from }: SceneNode, { box: to }: SceneNode, direction: 'left' | 'right'): boolean {
  return direction === 'right' ? to.x + to.w > from.x + from.w : to.x < from.x;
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

/** The topic of the smallest summary that this topic, or else one of those `levels` above it, is part of. In a row it is beneath, and otherwise beside. */
function summaryOf(scene: Scene, { key: start, box }: SceneNode, levels?: number): SceneNode | undefined {
  let left = levels ?? Infinity;
  for (let key = start, above = parentKey(key); above !== null && left-- > 0; key = above, above = parentKey(key)) {
    const parent = scene.nodes.find(node => node.key === above);
    if (!parent || listOf(key) !== 'attached') return undefined;
    if (levels === undefined && isAcross(parent)) return undefined;
    const summaries = summariesOf(parent.topic).filter(({ from, to }) => from <= indexIn(key) && indexIn(key) <= to);
    for (const summary of summaries.sort((a, b) => a.to - a.from - (b.to - b.from))) {
      const found = scene.nodes.find(node => node.key === `${above}.${summary.key}` && node.box.side === box.side);
      if (found) return found;
    }
  }
  return undefined;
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
