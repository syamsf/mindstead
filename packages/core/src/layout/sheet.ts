import { summariesOf } from '../topic/groups.ts';
import { detached } from '../topic/tree.ts';
import { isObject, objectsIn } from '../xmind/guards.ts';
import { rawChildren, topicAt } from '../topic/path.ts';
import { structuresIn, wanted, type LayoutName, type Structure } from '../topic/structure.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { childrenInTree, SIBLING_GAP, TopicLayout, visibleChildren, type Layout, type Side, type SizeOf, type TitleSizeOf } from './tree.ts';

export interface Substitute {
  wanted: string;
  shown: LayoutName;
}

export interface SheetLayout extends Layout {
  /** Structure classes in the file that are drawn as something else. */
  unsupported: Substitute[];
  /** Topics in a column where later siblings are drawn above earlier ones. */
  reversed: Set<Topic>;
}

export const UNBALANCED = 'org.xmind.ui.map.unbalanced';
const FLOATING_GAP = 40;
const FARTHEST = 1e6;
/** Heights that differ less than this are the same. */
const ROUNDING = 1e-6;

/** With another `root`, that topic is in the center, with everything beneath it to the right or below. */
export function layoutSheet(sheet: Sheet, sizeOf: SizeOf, root = 'r', titleSizeOf: TitleSizeOf = () => null): SheetLayout {
  const start = topicAt(sheet, root)!;
  const structures = structuresIn(sheet, root);
  const topics = new TopicLayout(sizeOf, titleSizeOf, structures, root === 'r' ? null : start);
  const layout: Layout = { boxes: new Map(), groups: [], tips: new Map() };
  const { arrangement, side } = structures.get(start)!;
  let reversed: Topic[] = [];

  if (arrangement !== 'beside') {
    const half = sizeOf(start).w / 2;
    topics.place(start, side === 'left' ? half : -half, 0, side ?? 'right', 0, layout);
  } else if (root === 'r') {
    const sides = splitSides(start, wanted(sheet, start, 'central'), main => topics.heightsOf(main));
    const sideOf = summarySides(start, sides.right);
    const branchesOn = (on: Side) => topics.branchesOf(start, sides[on], 0, on, summary => sideOf(summary) === on);
    topics.placeCentral(start, { x: 0, y: 0 }, { right: branchesOn('right'), left: branchesOn('left') }, 0, layout);
    reversed = sides.reversed;
  } else {
    topics.placeCentral(start, { x: 0, y: 0 }, { right: topics.branchesOf(start, childrenInTree(start), 0, 'right') }, 0, layout);
  }

  for (const topic of root === 'r' ? detached(start) : []) {
    const size = sizeOf(topic);
    const center = positionOf(topic) ?? { x: 0, y: lowestEdge(layout, sizeOf) + FLOATING_GAP + size.h / 2 };
    const isLeft = center.x < 0;
    topics.place(topic, center.x + (isLeft ? size.w / 2 : -size.w / 2), center.y, isLeft ? 'left' : 'right', 1, layout);
  }
  // Beneath the axis of a fishbone, a topic is at the bottom and its first subtopic is the lowest.
  const lower = [...layout.boxes].filter(([, { flow, isUp }]) => flow === 'twigs' && !isUp).flatMap(([topic]) => childrenInTree(topic));
  return { ...layout, unsupported: unsupportedStructures(structures, layout), reversed: new Set([...reversed, ...lower]) };
}

/** Where each summary's topic goes: to the side that has most of what it sums up. */
function summarySides(central: Topic, right: Topic[]): (summary: number) => Side {
  const isRight = new Set<unknown>(right);
  const sides = new Map(
    summariesOf(central).map(({ index, from, to }): [number, Side] => {
      const members = rawChildren(central).slice(from, to + 1).filter(isObject);
      return [index, members.filter(member => isRight.has(member)).length * 2 >= members.length ? 'right' : 'left'];
    }),
  );
  return summary => sides.get(summary)!;
}

/** Main topics for each side, each listed top to bottom, and those of a side that runs against the file order. */
function splitSides(
  central: Topic,
  structure: string | null,
  heightsOf: (topics: Topic[]) => number[],
): { right: Topic[]; left: Topic[]; reversed: Topic[] } {
  const topics = visibleChildren(central);
  switch (structure) {
    case 'org.xmind.ui.logic.right':
      return { right: topics, left: [], reversed: [] };
    case 'org.xmind.ui.logic.left':
      return { right: [], left: topics, reversed: [] };
  }

  const count = (structure === UNBALANCED ? rightNumber(central, topics.length) : null) ?? balancedCount(heightsOf(topics));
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
function balancedCount(heights: number[]): number {
  const withGaps = (sum: number, count: number) => sum + Math.max(0, count - 1) * SIBLING_GAP.central;
  let [first, rest] = [0, heights.reduce((sum, height) => sum + height, 0)];
  let best = 0;
  let smallest = Infinity;
  for (let count = 0; count <= heights.length; count++) {
    const difference = Math.abs(withGaps(first, count) - withGaps(rest, heights.length - count));
    if (difference <= smallest + ROUNDING) {
      smallest = difference;
      best = count;
    }
    first += heights[count] ?? 0;
    rest -= heights[count] ?? 0;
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

function lowestEdge({ boxes, groups }: Layout, sizeOf: SizeOf): number {
  let lowest = Math.max(0, ...groups.map(({ rect }) => rect.y + rect.h));
  for (const [topic, box] of boxes) lowest = Math.max(lowest, box.y + box.h + (sizeOf(topic).below ?? 0));
  return lowest;
}

function unsupportedStructures(structures: Map<Topic, Structure>, { boxes }: Layout): Substitute[] {
  const found = new Map<string, LayoutName>();
  for (const topic of boxes.keys()) {
    const { instead, name } = structures.get(topic)!;
    if (instead !== null) found.set(instead, name);
  }
  return [...found].map(([wanted, shown]) => ({ wanted, shown }));
}
