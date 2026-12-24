import type { Place } from '../edit/arrange.ts';
import type { Rect, Scene, SceneNode } from '../scene/build.ts';
import { goesWith } from '../topic/groups.ts';
import { canMove, indexIn, isWithin, listOf, parentKey, rawChildren } from '../topic/path.ts';
import { SLANT } from './line.ts';
import { isAcross, isUpward } from './navigate.ts';

interface Point {
  x: number;
  y: number;
}

/** Where dragged topics would land, and how to show it. */
export interface Drop {
  to: Place;
  /** The key of the topic they would go beneath. */
  into?: string;
  /** A line between two topics, or at the end of a row or column. It is upright where topics are side by side. */
  line?: { x1: number; y1: number; x2: number; y2: number };
}

/** Topics dropped farther than this from the map become floating. */
const TREE_REACH = 300;
/** A floating topic only takes what is dropped close to it. */
const FLOATING_REACH = 60;
/** How far beside a branch still counts as level with it. */
const BRANCH_MARGIN = 15;
const LINE_GAP = 4;

/** For a pointer at `point` that has moved by `moved`. Null where a drop would change nothing. */
export function dropAt(scene: Scene, dragged: string[], point: Point, moved: Point): Drop | null {
  const moving = dragged.filter(canMove);
  if (moving.length === 0 || moving.includes(scene.root)) return null;
  const drop = dropFor(scene, moving, point, moved);
  const topicAt = (key: string) => scene.nodes.find(node => node.key === key)?.topic;
  return drop && 'parent' in drop.to && goesWith(moving, drop.to.parent, topicAt) ? null : drop;
}

function dropFor(scene: Scene, dragged: string[], point: Point, moved: Point): Drop | null {
  const isWhole = scene.root === 'r';
  const isTop = ({ key }: SceneNode) => key === scene.root || parentKey(key) === null;
  const isDragged = (node: SceneNode) => dragged.some(key => isWithin(node.key, key));
  const hit = scene.nodes.filter(node => distanceTo(node.box, point) === 0);
  const own = hit.find(isDragged);
  if (own) {
    // Still above where it was: a floating topic is being nudged, and one in the tree stays there.
    return isWhole && own.key.startsWith('f') ? floatingAt(scene, dragged.filter(key => /^f\d+$/.test(key)), moved) : null;
  }
  if (hit[0]) return dropOnto(hit[0]);

  const staying = scene.nodes.filter(node => !isDragged(node));
  const extents = extentsOf(staying);
  const areas = extentsOf(scene.nodes); // with the dragged topics, whose old place still belongs to the map
  const childrenOf = ({ key }: SceneNode) => staying.filter(node => parentKey(node.key) === key && listOf(node.key) === 'attached');
  const root = nearestBy(staying.filter(isTop), ({ key }) => {
    const distance = distanceTo(areas.get(key)!, point);
    return distance <= (key === scene.root ? TREE_REACH : FLOATING_REACH) ? distance : Infinity;
  });
  if (!root) return isWhole ? floatingAt(scene, dragged, moved) : null; // nothing floats around a branch
  if (root.kind === 'floating' && !isTowardsTopics(root, childrenOf(root).length > 0, false)) return dropInto(root);

  /** Only next to ordinary subtopics is there a place for another one. */
  function dropOnto(node: SceneNode): Drop {
    if (isTop(node) || node.kind === 'summary') return dropInto(node);
    const parent = parentKey(node.key);
    if (listOf(node.key) !== 'attached') return dropInto(scene.nodes.find(({ key }) => key === parent)!);
    const { box } = node;
    const above = scene.nodes.find(({ key }) => key === parent)!;
    const isBesideOthers = isAcross(above);
    const share = isBesideOthers ? (point.x - box.x) / box.w : (point.y - box.y) / box.h; // 0 at the start, 1 at the end
    if (share >= 0.25 && share <= 0.75) return dropInto(node);
    return dropBeside(node, above, share < 0.5);
  }

  /** Whether the point is where the subtopics of this topic are, or would be if it has none. */
  function isTowardsTopics(node: SceneNode, hasTopics: boolean, isBesideOthers: boolean): boolean {
    const { x, y, w, h, side, flow, isUp } = node.box;
    const isOutward = side === 'right' ? point.x > x + w : point.x < x;
    const [isAbove, isBeneath] = [point.y < y, point.y > y + h];
    if (hasTopics) {
      if (flow !== 'row' && flow !== 'list' && flow !== 'twigs') return isOutward;
      const isLevel = !isBesideOthers && isOutward && !isAbove && !isBeneath;
      return isLevel || (isUpward(node) ? isAbove : isBeneath);
    }
    if (!isBesideOthers) return isOutward;
    return flow === 'twigs' ? (isUp ? isBeneath : isAbove) : isBeneath;
  }

  /** The place in the tree beneath `parent` for a point that is on none of its topics. */
  function dropBeneath(parent: SceneNode): Drop {
    const { flow } = parent.box;
    const isBesideOthers = isAcross(parent);
    let siblings = childrenOf(parent);
    if (parent.kind === 'central' && flow === 'beside') {
      const side = point.x < parent.box.x + parent.box.w / 2 ? 'left' : 'right';
      // On a side that never had topics, those of the other side decide.
      if (scene.nodes.some(node => parentKey(node.key) === parent.key && listOf(node.key) === 'attached' && node.box.side === side)) siblings = siblings.filter(({ box }) => box.side === side);
    }
    /** Along the siblings. On a line, others can be above or beneath, so that both directions count. */
    function distanceFrom({ key }: SceneNode): number {
      const area = extents.get(key)!;
      if (flow === 'axis' || flow === 'ribs') return distanceTo(area, point);
      return distanceTo(isBesideOthers ? { ...area, y: point.y, h: 0 } : { ...area, x: point.x, w: 0 }, point);
    }
    const summary = staying.find(
      node => node.kind === 'summary' && parentKey(node.key) === parent.key && isTowardsTopics(node, !isBesideOthers && childrenOf(node).length > 0, isBesideOthers) && distanceFrom(node) <= BRANCH_MARGIN,
    );
    if (summary) return dropBeneath(summary);
    const nearest = nearestBy(siblings, distanceFrom);
    if (!nearest) return dropInto(parent);
    const hasTopics = childrenOf(nearest).length > 0;
    if (isTowardsTopics(nearest, hasTopics, isBesideOthers) && distanceFrom(nearest) <= BRANCH_MARGIN) return dropBeneath(nearest);
    const { x, y, w, h, side, joint } = nearest.box;
    // Between the axis and the end of a rib, the rib is what is passed.
    const across = flow === 'ribs' && joint ? joint.x + Math.abs(point.y - joint.y) * SLANT * (side === 'right' ? 1 : -1) : x + w / 2;
    return dropBeside(nearest, parent, isBesideOthers ? point.x < across : point.y < y + h / 2);
  }
  return dropBeneath(root);
}

/** Each topic lands where its outline is shown, which also keeps their places among each other. */
function floatingAt(scene: Scene, keys: string[], moved: Point): Drop | null {
  const places = scene.nodes.flatMap(({ key, box }) =>
    keys.includes(key) ? [[key, { x: box.x + box.w / 2 + moved.x, y: box.y + box.h / 2 + moved.y }]] : [],
  );
  return places.length > 0 ? { to: { floating: Object.fromEntries(places) } } : null;
}

function dropInto(node: SceneNode): Drop {
  return { to: { parent: node.key, index: rawChildren(node.topic).length, joins: 'previous' }, into: node.key };
}

/** `isLow` is the side with the smaller coordinates: above, or to the left where topics are side by side. */
function dropBeside({ key, box, size, reversed }: SceneNode, parent: SceneNode, isLow: boolean): Drop {
  const { x, y, w, h, side } = box;
  const isBesideOthers = isAcross(parent);
  // Rows always read from left to right, but lines lead away from their topic.
  const isBackwards = isBesideOthers ? side === 'left' && parent.box.flow !== 'row' : reversed;
  const isAfter = isLow === isBackwards;
  const to: Place = { parent: parentKey(key)!, index: indexIn(key) + (isAfter ? 1 : 0), joins: isAfter ? 'previous' : 'next' };
  if (isBesideOthers) {
    const at = isLow ? x - LINE_GAP : x + w + LINE_GAP;
    return { to, line: { x1: at, y1: y, x2: at, y2: y + h } };
  }
  const at = isLow ? y - LINE_GAP : y + h + size.below + LINE_GAP;
  return { to, line: { x1: x, y1: at, x2: x + w, y2: at } };
}

/** The area each topic covers together with everything beneath it. */
function extentsOf(nodes: SceneNode[]): Map<string, Rect> {
  const extents = new Map<string, Rect>();
  for (const { key, box } of nodes) {
    for (let at: string | null = key; at !== null; at = parentKey(at)) {
      const { x, y, w, h } = extents.get(at) ?? box;
      const [left, top] = [Math.min(x, box.x), Math.min(y, box.y)];
      const [right, bottom] = [Math.max(x + w, box.x + box.w), Math.max(y + h, box.y + box.h)];
      extents.set(at, { x: left, y: top, w: right - left, h: bottom - top });
    }
  }
  return extents;
}

/** The node at the smallest distance, or none if all are at Infinity. */
function nearestBy(nodes: SceneNode[], distanceOf: (node: SceneNode) => number): SceneNode | undefined {
  let nearest: SceneNode | undefined;
  let smallest = Infinity;
  for (const node of nodes) {
    const distance = distanceOf(node);
    if (distance < smallest) [nearest, smallest] = [node, distance];
  }
  return nearest;
}

function distanceTo({ x, y, w, h }: Rect, point: Point): number {
  return Math.hypot(Math.max(x - point.x, 0, point.x - (x + w)), Math.max(y - point.y, 0, point.y - (y + h)));
}
