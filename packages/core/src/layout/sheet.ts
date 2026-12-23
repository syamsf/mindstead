import { attached, detached } from '../topic/tree.ts';
import { isObject, objectsIn } from '../xmind/guards.ts';
import { topicAt } from '../topic/path.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { centeredBox, ColumnLayout, visibleChildren, type Box, type SizeOf } from './tree.ts';

export interface SheetLayout {
  boxes: Map<Topic, Box>;
  /** Structure classes in the file that are drawn as something simpler. */
  unsupported: string[];
  /** Topics in a column where later siblings are drawn above earlier ones. */
  reversed: Set<Topic>;
}

export const UNBALANCED = 'org.xmind.ui.map.unbalanced';
const FLOATING_GAP = 40;
const FARTHEST = 1e6;

const CENTRAL_LAYOUTS = new Set([
  'org.xmind.ui.logic.right',
  'org.xmind.ui.logic.left',
  'org.xmind.ui.map',
  'org.xmind.ui.map.balanced',
  'org.xmind.ui.map.clockwise',
  'org.xmind.ui.map.anticlockwise',
  UNBALANCED,
]);

/** With another `root`, that topic is in the center, with everything beneath it to the right. */
export function layoutSheet(sheet: Sheet, sizeOf: SizeOf, root = 'r'): SheetLayout {
  if (root !== 'r') return layoutBranch(topicAt(sheet, root)!, sizeOf);
  const central = sheet.rootTopic;
  const structure = centralStructure(sheet);
  const columns = new ColumnLayout(sizeOf);
  const boxes = new Map<Topic, Box>();

  const centralBox = centeredBox({ x: 0, y: 0 }, sizeOf(central), 'right', 0);
  boxes.set(central, centralBox);
  const { right, left, reversed } = splitSides(central, structure, topics => columns.columnHeight(topics, 0));
  columns.placeColumn(right, centralBox, 'right', boxes);
  columns.placeColumn(left, centralBox, 'left', boxes);

  for (const topic of detached(central)) {
    const size = sizeOf(topic);
    const center = positionOf(topic) ?? { x: 0, y: lowestEdge(boxes, sizeOf) + FLOATING_GAP + size.h / 2 };
    const box = centeredBox(center, size, center.x < 0 ? 'left' : 'right', 1);
    boxes.set(topic, box);
    columns.placeColumn(visibleChildren(topic), box, box.side, boxes);
  }
  return { boxes, unsupported: unsupportedStructures(central, structure, boxes), reversed: new Set(reversed) };
}

function layoutBranch(topic: Topic, sizeOf: SizeOf): SheetLayout {
  const box = centeredBox({ x: 0, y: 0 }, sizeOf(topic), 'right', 0);
  const boxes = new Map([[topic, box]]);
  new ColumnLayout(sizeOf).placeColumn(attached(topic), box, 'right', boxes);
  return { boxes, unsupported: unsupportedStructures(topic, undefined, boxes), reversed: new Set() };
}

export function centralStructure(sheet: Sheet): string | undefined {
  const own = sheet.rootTopic.structureClass;
  if (typeof own === 'string') return own;
  const skeleton = objectsIn(sheet.extensions).find(e => e.provider === 'org.xmind.ui.skeleton.structure.style');
  const inherited = isObject(skeleton?.content) ? skeleton.content.centralTopic : undefined;
  return typeof inherited === 'string' ? inherited : undefined;
}

/** Main topics for each side, each listed top to bottom, and those of a side that runs against the file order. */
function splitSides(
  central: Topic,
  structure: string | undefined,
  heightOf: (topics: Topic[]) => number,
): { right: Topic[]; left: Topic[]; reversed: Topic[] } {
  const topics = visibleChildren(central);
  switch (structure) {
    case 'org.xmind.ui.logic.right':
      return { right: topics, left: [], reversed: [] };
    case 'org.xmind.ui.logic.left':
      return { right: [], left: topics, reversed: [] };
  }

  const count = (structure === UNBALANCED ? rightNumber(central, topics.length) : null) ?? balancedCount(topics, heightOf);
  const first = topics.slice(0, count);
  const rest = topics.slice(count);
  switch (structure) {
    case 'org.xmind.ui.map.clockwise':
      return { right: first, left: rest.toReversed(), reversed: rest };
    case 'org.xmind.ui.map.anticlockwise':
      return { right: rest.toReversed(), left: first, reversed: rest };
    default:
      return { right: first, left: rest, reversed: [] };
  }
}

/** How many topics to put on the first side so both sides are as close in height as possible. */
function balancedCount(topics: Topic[], heightOf: (topics: Topic[]) => number): number {
  let best = 0;
  let smallest = Infinity;
  for (let count = 0; count <= topics.length; count++) {
    const difference = Math.abs(heightOf(topics.slice(0, count)) - heightOf(topics.slice(count)));
    if (difference <= smallest) {
      smallest = difference;
      best = count;
    }
  }
  return best;
}

function rightNumber(central: Topic, max: number): number | null {
  const extension = objectsIn(central.extensions).find(e => e.provider === UNBALANCED);
  const setting = objectsIn(extension?.content).find(item => item.name === 'right-number');
  const value = setting === undefined ? NaN : Number(setting.content);
  return Number.isInteger(value) && value >= 0 && value <= max ? value : null;
}

function positionOf(topic: Topic): { x: number; y: number } | null {
  const position: unknown = topic.position;
  if (!isObject(position)) return null;
  const { x, y } = position;
  return isUsable(x) && isUsable(y) ? { x, y } : null;
}

function isUsable(coordinate: unknown): coordinate is number {
  return typeof coordinate === 'number' && Math.abs(coordinate) <= FARTHEST; // also false for NaN
}

function lowestEdge(boxes: Map<Topic, Box>, sizeOf: SizeOf): number {
  let lowest = 0;
  for (const [topic, box] of boxes) lowest = Math.max(lowest, box.y + box.h + (sizeOf(topic).below ?? 0));
  return lowest;
}

function unsupportedStructures(central: Topic, structure: string | undefined, boxes: Map<Topic, Box>): string[] {
  const found = new Set<string>();
  if (structure !== undefined && !CENTRAL_LAYOUTS.has(structure)) found.add(structure);
  for (const topic of boxes.keys()) {
    const own = topic.structureClass;
    if (topic !== central && typeof own === 'string' && !/^org\.xmind\.ui\.(map|logic)(\.|$)/.test(own)) found.add(own);
  }
  return [...found];
}
