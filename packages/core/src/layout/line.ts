import type { Topic } from '../xmind/types.ts';
import { lyingGroups, placeLying, placeStanding, type Beneath, type Members, type Size, type Spot } from './below.ts';
import { stack, TITLE_INSET, type Block, type Group, type Placed } from './groups.ts';

/** How far a rib of a fishbone leads outward with every step away from the axis. Ribs stand at 60°. */
export const SLANT = 1 / Math.tan(Math.PI / 3);

/** On a timeline, topics are on the axis itself, and what hangs from them is above or beneath. */
type Level = 'above' | 'axis' | 'beneath';
interface Span {
  from: number;
  to: number;
}

/** A topic on the line with everything around it, measured from its joint, outward, and from the axis. */
interface Item extends Span {
  up: number;
  down: number;
  /**
   * What it covers on each level, measured along lines with the slant of the ribs, so that others can be
   * close to it wherever there is room. Null if nothing else may be beside it on any level.
   */
  levels: Partial<Record<Level, Span>> | null;
}

/** What is known of a topic that goes on a line. */
export interface OnLine {
  size: Size;
  /** With everything. */
  whole: Block;
  /** Without its subtopics. */
  own: Block;
  /** Null if its subtopics are not in one of the places that this line has for them. */
  beneath: Beneath | null;
  /** Whether something is around it that nothing else may be in. */
  isSolid: boolean;
  isUp: boolean;
  /** Whether it has subtopics that are shown, and whether those are where the axis would go on. */
  hasTopics: boolean;
  isOutward: boolean;
}

interface Line {
  joints: number[];
  groups: Placed[];
  end: number;
  up: number;
  down: number;
}

const GAP = 24;
/** From the head to the first topic. */
const FIRST_GAP = { timeline: { central: 64, other: 40 }, fishbone: { central: 24, other: 16 } };
const RIB_STEP = 32;
/** Between the axis and what is on a rib. */
const AXIS_GAP = 14;
const LEAST_RIB = 40;

/** Places items along an axis, each as close to the start as those before it allow. */
export function alongLine(items: Item[], groups: Group[], start: number, step: number): Line {
  const free: Record<Level, number> = { above: -Infinity, axis: -Infinity, beneath: -Infinity };
  let [solidEnd, farthest, last] = [start, start, -Infinity];
  const line: Line = { joints: [], groups: [], end: start, up: 0, down: 0 };
  const placed = new Map<Group, Placed>();

  for (const { from, to } of runsOf(items.length, groups)) {
    const run = items.slice(from, to + 1);
    const inRun = groups.filter(group => group.from >= from && group.to <= to);
    const [item] = run as [Item];
    if (item.levels && inRun.length === 0) {
      const spans = Object.entries(item.levels) as [Level, Span][];
      const joint = Math.max(last + step, solidEnd + GAP - item.from, ...spans.map(([level, span]) => free[level] + GAP - span.from));
      for (const [level, span] of spans) free[level] = joint + span.to;
      line.joints.push(joint);
      line.up = Math.max(line.up, item.up);
      line.down = Math.max(line.down, item.down);
      farthest = Math.max(farthest, joint + item.to);
      last = joint;
      continue;
    }
    // Nothing else is above or beneath these.
    const blocks = run.map((each): Block => ({ above: -each.from, below: each.to, inner: each.up, outer: each.down }));
    const row = stack(blocks, inRun.map(group => ({ ...group, from: group.from - from, to: group.to - from })), GAP, true);
    const base = Math.max(farthest + GAP, last + step - row.middles[0]!);
    line.joints.push(...row.middles.map(middle => base + middle));
    for (const [i, group] of inRun.entries()) {
      const { left, right, top, bottom } = row.groups[i]!;
      placed.set(group, { left, right, top: base + top, bottom: base + bottom });
    }
    line.up = Math.max(line.up, row.inner);
    line.down = Math.max(line.down, row.outer);
    solidEnd = farthest = base + row.height;
    last = line.joints.at(-1)!;
  }
  return { ...line, groups: groups.map(group => placed.get(group)!), end: farthest };
}

/** Topics that have to stay together because groups are around them. All others are on their own. */
function runsOf(count: number, groups: Group[]): Span[] {
  const runs: Span[] = [];
  for (let from = 0; from < count; from = runs.at(-1)!.to + 1) {
    let to = from;
    for (let i = from; i <= to; i++) to = Math.max(to, ...groups.filter(group => group.from === i).map(group => group.to));
    runs.push({ from, to });
  }
  return runs;
}

type SizeOf = (topic: Topic) => Size;
const pick = (gap: { central: number; other: number }, isCentral: boolean) => (isCentral ? gap.central : gap.other);

/** Subtopics one after the other on an axis. `head` is the width of their topic, and from `start` on there is room. Their own subtopics hang above or beneath it. */
export function timelineBeneath(head: number, start: number, members: Members, topics: OnLine[], sizeOf: SizeOf, isCentral: boolean): Beneath {
  const isHanging = ({ isSolid, hasTopics, beneath }: OnLine) => !isSolid && (beneath !== null || !hasTopics);
  // What hangs begins where no topic on the axis is in the way.
  const boxes = topics.filter(isHanging);
  const [up, down] = [Math.max(0, ...boxes.map(({ own }) => own.above)), Math.max(0, ...boxes.map(({ own }) => own.below))];
  const lifts = topics.map(topic => (topic.beneath && isHanging(topic) ? (topic.isUp ? topic.own.above - up : down - topic.own.below) : 0));

  const items = topics.map((topic, i): Item => {
    const { size, whole, own, beneath, isUp } = topic;
    const half = size.w / 2;
    const item = { from: -whole.inner - half, to: whole.outer - half, up: whole.above, down: whole.below, levels: null };
    if (!isHanging(topic)) return item;
    const hanging = beneath && { from: -beneath.inner - half, to: beneath.outer - half };
    return {
      ...item,
      up: item.up + (isUp ? -lifts[i]! : 0),
      down: item.down + (isUp ? 0 : lifts[i]!),
      levels: { axis: { from: -own.inner - half, to: own.outer - half }, ...(hanging && { [isUp ? 'above' : 'beneath']: hanging }) },
    };
  });
  return fromLine(start, members, items, start + pick(FIRST_GAP.timeline, isCentral) - GAP, 0, sizeOf, (joint, i, joints) => {
    // The axis leads here from the topic before, or from the end of all it has if that is in the way.
    const [before, at] = [topics[i - 1], joints[i - 1]!];
    const from = before ? at - before.size.w / 2 + (before.isOutward ? before.whole.outer : before.size.w) : head;
    return { edge: joint - topics[i]!.size.w / 2, middle: 0, joint: { x: from, y: 0 }, lift: lifts[i]!, isCentered: false };
  });
}

/** Subtopics at the ends of ribs, above and beneath an axis that leaves their topic at `start`. */
export function ribsBeneath(start: number, members: Members, topics: OnLine[], sizeOf: SizeOf, isCentral: boolean): Beneath {
  const ribs = topics.map(({ size, whole, beneath, isSolid, isUp }): Item & { length: number } => {
    const all: Placed = { left: -whole.inner, right: whole.outer, top: -whole.above, bottom: whole.below };
    const parts = (!isSolid && beneath?.parts) || [all];
    // The rib ends in the middle of the edge that faces the axis. From here on, heights are counted from there.
    const towards = ({ top, bottom }: Placed) => (isUp ? bottom : -top) - size.h / 2;
    const away = ({ top, bottom }: Placed) => (isUp ? -top : bottom) + size.h / 2;
    const length = Math.max(LEAST_RIB, ...parts.map(towards).map(reach => reach + AXIS_GAP));
    const end = length * SLANT - size.w / 2;
    const level = {
      from: Math.min(0, ...parts.map(part => end + part.left - (length + away(part)) * SLANT)),
      to: Math.max(0, ...parts.map(part => end + part.right - (length - towards(part)) * SLANT)),
    };
    const reach = length + Math.max(...parts.map(away));
    return {
      length,
      from: Math.min(0, ...parts.map(({ left }) => end + left)),
      to: Math.max(...parts.map(({ right }) => end + right)),
      up: isUp ? reach : 0,
      down: isUp ? 0 : reach,
      levels: { [isUp ? 'above' : 'beneath']: level },
    };
  });
  return fromLine(start, members, ribs, start + pick(FIRST_GAP.fishbone, isCentral) - GAP, RIB_STEP, sizeOf, (joint, i) => {
    const { size, isUp } = topics[i]!;
    const { length } = ribs[i]!;
    return { edge: joint + length * SLANT - size.w / 2, middle: (length + size.h / 2) * (isUp ? -1 : 1), joint: { x: joint, y: 0 }, lift: 0, isCentered: true };
  });
}

function fromLine(start: number, members: Members, items: Item[], from: number, step: number, sizeOf: SizeOf, spotAt: (joint: number, i: number, joints: number[]) => Omit<Spot, 'topic'>): Beneath {
  const groups = lyingGroups(members, sizeOf);
  const line = alongLine(items, groups.map(({ group }) => group), from, step);
  const lying = placeLying(groups.map((entry, i) => ({ ...entry, place: line.groups[i]! })), 0, 0, sizeOf);
  return {
    spots: [...members.topics.map((topic, i) => ({ topic, ...spotAt(line.joints[i]!, i, line.joints) })), ...lying.spots],
    groups: lying.groups,
    above: line.up,
    below: line.down,
    inner: 0,
    outer: Math.max(start, line.end),
  };
}

/** What a topic at the end of a rib has: `above` and `below` are its own, without subtopics. */
type RibEnd = Size & { above: number; below: number; outer: number };

const TWIG_GAP = 10;
/** From the rib to a topic on it. */
const TWIG = 16;
const CLEARANCE = 4;

/**
 * The subtopics of a topic at the end of a rib: in a column between it and the axis, along the rib and
 * on the side away from the head. The first is closest to that topic. `isPlain` says whether nothing is right above or beneath such a topic.
 */
export function twigsBeneath(end: RibEnd, members: Members, sizeOf: SizeOf, isPlain: (topic: Topic) => boolean, isUp: boolean): Beneath {
  const [topics, blocks] = isUp ? [members.topics, members.blocks] : [members.topics.toReversed(), members.blocks.toReversed()];
  const last = topics.length - 1;
  const groups = isUp ? members.groups : members.groups.map(entry => ({ ...entry, group: { ...entry.group, from: last - entry.group.to, to: last - entry.group.from } }));
  const heights = stack(blocks, groups.map(({ group }) => group), TWIG_GAP);
  const top = isUp ? end.below + AXIS_GAP : -end.above - AXIS_GAP - heights.height;
  const middles = heights.middles.map(middle => top + middle);
  const ribAt = (y: number) => end.w / 2 - ((isUp ? y : -y) - end.h / 2) * SLANT;
  const edges = blocks.map((block, i) => {
    const { w, h } = sizeOf(topics[i]!);
    const lean = (isUp ? block.above : block.below) * SLANT; // the rib is this much further out at the end of the block
    const distance = isPlain(topics[i]!) ? Math.max((h / 2) * SLANT + CLEARANCE, lean - w + CLEARANCE) : block.inner + lean + CLEARANCE;
    return ribAt(middles[i]!) + Math.max(TWIG, distance);
  });
  const moved = blocks.map((block, i): Block => ({ ...block, inner: block.inner - edges[i]!, outer: block.outer + edges[i]! }));
  const column = stack(moved, groups.map(({ group }) => group), TWIG_GAP);

  const spots = topics.map((topic, i): Spot => ({ topic, edge: edges[i]!, middle: middles[i]!, joint: { x: ribAt(middles[i]!), y: middles[i]! }, lift: 0, isCentered: false }));
  const parts: Placed[] = [
    { left: 0, right: end.outer, top: -end.above, bottom: end.below },
    ...moved.map(({ above, below, inner, outer }, i) => ({ left: -inner, right: outer, top: middles[i]! - above, bottom: middles[i]! + below })),
  ];
  const { spots: others, groups: placed } = placeStanding(groups.map((entry, i) => ({ ...entry, place: column.groups[i]! })), 0, top);
  for (const { group, place } of placed) {
    parts.push({ ...place, top: place.top - (group.title?.h ?? 0), right: Math.max(place.right, group.title ? place.left + TITLE_INSET + group.title.w : -Infinity) });
  }
  for (const [i, { edge, middle }] of others.entries()) {
    const { above, below, inner, outer } = placed.filter(({ group }) => group.topic)[i]!.group.topic!;
    parts.push({ left: edge - inner, right: edge + outer, top: middle - above, bottom: middle + below });
  }
  return {
    spots: [...spots, ...others],
    groups: placed,
    parts,
    above: -Math.min(...parts.map(part => part.top)),
    below: Math.max(...parts.map(part => part.bottom)),
    inner: -Math.min(0, ...parts.map(part => part.left)),
    outer: Math.max(...parts.map(part => part.right)),
  };
}
