import type { Place } from '../edit/arrange.ts';
import type { Scene, SceneNode } from '../scene/build.ts';
import { indexIn, isWithin, parentKey, rawChildren } from '../topic/path.ts';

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

/** Topics dropped farther than this from any other become floating. */
const REACH = 60;
const LINE_GAP = 4;

/** For a pointer at `point` that has moved by `moved`. Null where a drop would change nothing. */
export function dropAt(scene: Scene, dragged: string[], point: Point, moved: Point): Drop | null {
  if (dragged.length === 0 || dragged.includes('r')) return null;
  const isDragged = (node: SceneNode) => dragged.some(key => isWithin(node.key, key));
  const over = scene.nodes.find(node => distanceTo(node, point) === 0 && isDragged(node));
  if (over) {
    // Still above where it was: a floating topic is being nudged, and one in the tree stays there.
    return over.key.startsWith('f') ? floatingAt(scene, dragged.filter(key => /^f\d+$/.test(key)), moved) : null;
  }
  const targets = scene.nodes.filter(node => !isDragged(node));
  let nearest: SceneNode | undefined;
  let distance = Infinity;
  for (const node of targets) {
    const d = distanceTo(node, point);
    if (d < distance) [nearest, distance] = [node, d];
  }
  if (!nearest || distance > REACH) return floatingAt(scene, dragged, moved);
  const place = placeAt(nearest, point);
  return place === 'into' ? dropInto(nearest) : dropBeside(nearest, place);
}

/** Each topic lands where its outline is shown, which also keeps their places among each other. */
function floatingAt(scene: Scene, keys: string[], moved: Point): Drop | null {
  const places = scene.nodes.flatMap(({ key, box }) =>
    keys.includes(key) ? [[key, { x: box.x + box.w / 2 + moved.x, y: box.y + box.h / 2 + moved.y }]] : [],
  );
  return places.length > 0 ? { to: { floating: Object.fromEntries(places) } } : null;
}

function distanceTo({ box }: SceneNode, { x, y }: Point): number {
  const dx = Math.max(box.x - x, 0, x - (box.x + box.w));
  const dy = Math.max(box.y - y, 0, y - (box.y + box.h));
  return Math.hypot(dx, dy);
}

function placeAt({ box, kind }: SceneNode, { x, y }: Point): 'into' | 'above' | 'below' {
  if (kind === 'central' || kind === 'floating') return 'into';
  const height = (y - box.y) / box.h; // 0 at the top, 1 at the bottom
  const isInside = x >= box.x && x <= box.x + box.w && height >= 0 && height <= 1;
  if (isInside && height >= 0.25 && height <= 0.75) return 'into';
  const isPastOuterEdge = box.side === 'right' ? x > box.x + box.w : x < box.x;
  if (isPastOuterEdge && height >= 0 && height <= 1) return 'into';
  return height < 0.5 ? 'above' : 'below';
}

function dropInto(node: SceneNode): Drop {
  return { to: { parent: node.key, index: rawChildren(node.topic).length, joins: 'previous' }, into: node.key };
}

function dropBeside({ key, box, reversed }: SceneNode, place: 'above' | 'below'): Drop {
  const isAfter = (place === 'below') !== reversed;
  return {
    to: { parent: parentKey(key)!, index: indexIn(key) + (isAfter ? 1 : 0), joins: isAfter ? 'previous' : 'next' },
    line: { x1: box.x, x2: box.x + box.w, y: place === 'above' ? box.y - LINE_GAP : box.y + box.h + LINE_GAP },
  };
}
