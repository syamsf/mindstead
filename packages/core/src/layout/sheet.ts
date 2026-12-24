import { summariesOf } from '../topic/groups.ts';
import { detached } from '../topic/tree.ts';
import { isObject, objectsIn } from '../xmind/guards.ts';
import { rawChildren, topicAt } from '../topic/path.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { childrenInTree, ColumnLayout, SIBLING_GAP, visibleChildren, type Layout, type Side, type SizeOf, type TitleSizeOf } from './tree.ts';

export interface SheetLayout extends Layout {
  /** Structure classes in the file that are drawn as something simpler. */
  unsupported: string[];
  /** Topics in a column where later siblings are drawn above earlier ones. */
  reversed: Set<Topic>;
}

export const UNBALANCED = 'org.xmind.ui.map.unbalanced';
const FLOATING_GAP = 40;
const FARTHEST = 1e6;
/** Heights that differ less than this are the same. */
const ROUNDING = 1e-6;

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
export function layoutSheet(sheet: Sheet, sizeOf: SizeOf, root = 'r', titleSizeOf: TitleSizeOf = () => null): SheetLayout {
  if (root !== 'r') return layoutBranch(topicAt(sheet, root)!, sizeOf, titleSizeOf);
  const central = sheet.rootTopic;
  const structure = centralStructure(sheet);
  const columns = new ColumnLayout(sizeOf, titleSizeOf);
  const layout = emptyLayout();

  const { right, left, reversed } = splitSides(central, structure, topics => columns.heightsOf(topics));
  const sideOf = summarySides(central, right);
  const branchesOn = (side: Side) => columns.branchesOf(central, side === 'right' ? right : left, 0, summary => sideOf(summary) === side);
  columns.placeCentral(central, { x: 0, y: 0 }, { right: branchesOn('right'), left: branchesOn('left') }, 0, layout);

  for (const topic of detached(central)) {
    const size = sizeOf(topic);
    const center = positionOf(topic) ?? { x: 0, y: lowestEdge(layout, sizeOf) + FLOATING_GAP + size.h / 2 };
    const side = center.x < 0 ? 'left' : 'right';
    columns.place(topic, center.x + (side === 'right' ? -size.w / 2 : size.w / 2), center.y, side, 1, layout);
  }
  return { ...layout, unsupported: unsupportedStructures(central, structure, layout), reversed: new Set(reversed) };
}

const emptyLayout = (): Layout => ({ boxes: new Map(), groups: [], tips: new Map() });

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

function layoutBranch(topic: Topic, sizeOf: SizeOf, titleSizeOf: TitleSizeOf): SheetLayout {
  const columns = new ColumnLayout(sizeOf, titleSizeOf);
  const layout = emptyLayout();
  columns.placeCentral(topic, { x: 0, y: 0 }, { right: columns.branchesOf(topic, childrenInTree(topic), 0) }, 0, layout);
  return { ...layout, unsupported: unsupportedStructures(topic, undefined, layout), reversed: new Set() };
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

function unsupportedStructures(central: Topic, structure: string | undefined, { boxes }: Layout): string[] {
  const found = new Set<string>();
  if (structure !== undefined && !CENTRAL_LAYOUTS.has(structure)) found.add(structure);
  for (const topic of boxes.keys()) {
    const own = topic.structureClass;
    if (topic !== central && typeof own === 'string' && !/^org\.xmind\.ui\.(map|logic)(\.|$)/.test(own)) found.add(own);
  }
  return [...found];
}
