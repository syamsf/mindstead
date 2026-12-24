import type { Place } from '../edit/arrange.ts';
import type { Rect, Scene, SceneNode } from '../scene/build.ts';
import { goesWith } from '../topic/groups.ts';
import { canMove, indexIn, isWithin, listOf, parentKey, rawChildren } from '../topic/path.ts';

interface Point {
  x: number;
  y: number;
}

/** Where dragged topics would land, and how to show it. */
export interface Drop {
  to: Place;
  /** The key of the topic they would go beneath. */
  into?: string;
  /** A line between two topics, or at the end of a column. */
  line?: { x1: number; x2: number; y: number };
}

/** Topics dropped farther than this from the map become floating. */
const TREE_REACH = 300;
/** A floating topic only takes what is dropped close to it. */
const FLOATING_REACH = 60;
/** How far above or below a branch still counts as level with it. */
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
  const root = nearestBy(staying.filter(isTop), ({ key }) => {
    const distance = distanceTo(areas.get(key)!, point);
    return distance <= (key === scene.root ? TREE_REACH : FLOATING_REACH) ? distance : Infinity;
  });
  if (!root) return isWhole ? floatingAt(scene, dragged, moved) : null; // nothing floats around a branch
  if (root.kind === 'floating' && !isPastOuterEdge(root.box, point)) return dropInto(root);

  /** Only next to ordinary subtopics is there a place for another one. */
  function dropOnto(node: SceneNode): Drop {
    if (isTop(node) || node.kind === 'summary') return dropInto(node);
    const parent = parentKey(node.key);
    if (listOf(node.key) !== 'attached') return dropInto(scene.nodes.find(({ key }) => key === parent)!);
    return dropOn(node, point);
  }

  /** The place in the tree beneath `parent` for a point that is on none of its topics. */
  function dropBeneath(parent: SceneNode): Drop {
    const isChild = (node: SceneNode) => parentKey(node.key) === parent.key && listOf(node.key) === 'attached';
    let column = staying.filter(isChild);
    if (parent.kind === 'central') {
      const side = point.x < parent.box.x + parent.box.w / 2 ? 'left' : 'right';
      // On a side that never had topics, those of the other side decide.
      if (scene.nodes.some(node => isChild(node) && node.box.side === side)) column = column.filter(({ box }) => box.side === side);
    }
    const heightFrom = ({ key }: SceneNode) => distanceTo({ ...extents.get(key)!, x: point.x, w: 0 }, point);
    const summary = staying.find(node => node.kind === 'summary' && parentKey(node.key) === parent.key && isPastOuterEdge(node.box, point) && heightFrom(node) <= BRANCH_MARGIN);
    if (summary) return dropBeneath(summary);
    const nearest = nearestBy(column, heightFrom);
    if (!nearest) return dropInto(parent);
    if (isPastOuterEdge(nearest.box, point) && heightFrom(nearest) <= BRANCH_MARGIN) return dropBeneath(nearest);
    return dropBeside(nearest, point.y < nearest.box.y + nearest.box.h / 2 ? 'above' : 'below');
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

function dropOn(node: SceneNode, point: Point): Drop {
  const height = (point.y - node.box.y) / node.box.h; // 0 at the top, 1 at the bottom
  if (height >= 0.25 && height <= 0.75) return dropInto(node);
  return dropBeside(node, height < 0.5 ? 'above' : 'below');
}

function dropInto(node: SceneNode): Drop {
  return { to: { parent: node.key, index: rawChildren(node.topic).length, joins: 'previous' }, into: node.key };
}

function dropBeside({ key, box, size, reversed }: SceneNode, place: 'above' | 'below'): Drop {
  const isAfter = (place === 'below') !== reversed;
  return {
    to: { parent: parentKey(key)!, index: indexIn(key) + (isAfter ? 1 : 0), joins: isAfter ? 'previous' : 'next' },
    line: { x1: box.x, x2: box.x + box.w, y: place === 'above' ? box.y - LINE_GAP : box.y + box.h + size.below + LINE_GAP },
  };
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

function isPastOuterEdge({ x, w, side }: SceneNode['box'], point: Point): boolean {
  return side === 'right' ? point.x > x + w : point.x < x;
}
