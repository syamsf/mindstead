import type { Topic } from '../xmind/types.ts';
import { BRACKET, stack, type Block, type Group, type Placed } from './groups.ts';

/** Where a topic's subtopics are: beside it, in a row or a list beneath it, on an axis, at the ends of ribs, or along the rib it is at the end of. */
export type Flow = 'beside' | 'row' | 'list' | 'axis' | 'ribs' | 'twigs';

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  w: number;
  h: number;
}

/** The subtopics of one topic in the order of the file, and the groups around them. */
export interface Members {
  topics: Topic[];
  blocks: Block[];
  groups: { group: Group; index: number; topic: Topic | null }[];
}

/** A topic to be placed. `edge` is where its box begins, and `middle` is half its height further down. */
export interface Spot {
  topic: Topic;
  edge: number;
  middle: number;
  /**
   * Where the line to it leaves the way it shares, or has to be before other topics are in the way.
   * On a timeline it is where the part of the axis that leads here starts.
   */
  joint: Point | null;
  /** How much further down everything beneath it is. */
  lift: number;
  /** Whether it is centered on something, so that it gets wider on both sides. */
  isCentered: boolean;
}

type Entry = Members['groups'][number];
interface PlacedGroup {
  group: Group;
  index: number;
  place: Placed;
  faces: 'outward' | 'down';
}

/**
 * What is around a topic besides its callouts, measured from the inner edge and the middle of its box.
 * Everything grows to the right here, and is mirrored where the topic is on the left.
 */
export interface Beneath {
  spots: Spot[];
  /** Those further back come first. */
  groups: PlacedGroup[];
  /** What it covers piece by piece, if others can use the room between. */
  parts?: Placed[];
  above: number;
  below: number;
  inner: number;
  outer: number;
}

const ROW_GAP = { central: 32, other: 24 };
const ROW_LEVEL = { central: 64, other: 40 };
const LIST_GAP = { central: 24, other: 10 };
/** Leaves room for the button that collapses a topic. */
const LIST_LEVEL = { central: 24, other: 22 };
const LIST_INDENT = { central: 36, other: 24 };
/** How far in the line goes down that leads to the topics of a list. */
const TRUNK = { central: 18, other: 12 };
/** What stays free between a topic and the boundaries around its subtopics. */
const LEAST_GAP = 17;
/** How far boundaries around the topics of a list reach without touching the line beside them. */
const LIST_INNER = 10;

/** `above` is where everything above the topic ends, from its middle, and `below` is room to keep free beneath its box. */
type Parent = Size & { above: number; below: number };
type SizeOf = (topic: Topic) => Size;

const pick = (gap: { central: number; other: number }, isCentral: boolean) => (isCentral ? gap.central : gap.other);

/** Around everything else is what was added last, see `stack`. */
export const isOutside = (a: { place: Placed }, b: { place: Placed }) => b.place.right - a.place.right || a.place.left - b.place.left;

/** The same block lying on its side, for a row: measured from the middle of its upper edge. */
export function lying(block: Block, { w, h }: Size): Block {
  return { above: block.inner + w / 2, below: block.outer - w / 2, inner: block.above - h / 2, outer: block.below + h / 2 };
}

/** The distance to a line of topics whose boundaries reach back by `inner`. */
export function distanceFor(gap: number, inner: number): number {
  return gap + Math.max(0, inner - (gap - LEAST_GAP));
}

/** The groups of a row, with the positions they have in it. */
export function lyingGroups({ topics, groups }: Members, sizeOf: SizeOf, isMirrored = false): Entry[] {
  const last = topics.length - 1;
  return groups.map(entry => {
    const { from, to, topic, ...group } = entry.group;
    const range = isMirrored ? { from: last - to, to: last - from } : { from, to };
    return { ...entry, group: { ...group, ...range, topic: topic && entry.topic && lying(topic, sizeOf(entry.topic)) } };
  });
}

/** Turns the groups of a row upright, together with the topics that brackets lead down to. */
export function placeLying(entries: (Entry & { place: Placed })[], left: number, top: number, sizeOf: SizeOf): Pick<Beneath, 'spots' | 'groups'> {
  const sorted = entries.toSorted(isOutside);
  return {
    spots: sorted.flatMap(({ group, topic, place }): Spot[] => {
      if (!topic || !group.topic) return [];
      const { w, h } = sizeOf(topic);
      return [{ topic, edge: left + (place.top + place.bottom) / 2 - w / 2, middle: top + place.right + BRACKET.topicGap + group.topic.inner + h / 2, joint: null, lift: 0, isCentered: true }];
    }),
    groups: sorted.map(({ group, index, place }) => ({
      group,
      index,
      faces: 'down',
      place: { left: left + place.top, right: left + place.bottom, top: top + place.left, bottom: top + place.right },
    })),
  };
}

/** The groups of a column, together with the topics that brackets lead to. */
export function placeStanding(entries: (Entry & { place: Placed })[], left: number, top: number): Pick<Beneath, 'spots' | 'groups'> {
  const sorted = entries.toSorted(isOutside);
  return {
    spots: sorted.flatMap(({ group, topic, place }): Spot[] =>
      topic && group.topic
        ? [{ topic, edge: left + place.right + BRACKET.topicGap + group.topic.inner, middle: top + (place.top + place.bottom) / 2, joint: null, lift: 0, isCentered: false }]
        : [],
    ),
    groups: sorted.map(({ group, index, place }) => ({
      group,
      index,
      faces: 'outward',
      place: { left: left + place.left, right: left + place.right, top: top + place.top, bottom: top + place.bottom },
    })),
  };
}

/** Subtopics side by side. Rows always read from left to right, so on the left of a map they start at the far end. */
export function rowBeneath(parent: Parent, members: Members, sizeOf: SizeOf, isCentral: boolean, isMirrored: boolean): Beneath {
  const topics = isMirrored ? members.topics.toReversed() : members.topics;
  const blocks = members.blocks.map((block, i) => lying(block, sizeOf(members.topics[i]!)));
  const groups = lyingGroups(members, sizeOf, isMirrored);
  const row = stack(isMirrored ? blocks.toReversed() : blocks, groups.map(({ group }) => group), pick(ROW_GAP, isCentral), true);
  const left = parent.w / 2 - (row.middles[0]! + row.middles.at(-1)!) / 2;
  const top = parent.h / 2 + parent.below + distanceFor(pick(ROW_LEVEL, isCentral), row.inner);
  const level = top - row.inner; // nothing of the row is above this

  const spots = topics.map((topic, i): Spot => {
    const { w, h } = sizeOf(topic);
    return { topic, edge: left + row.middles[i]! - w / 2, middle: top + h / 2, joint: { x: parent.w / 2, y: level }, lift: 0, isCentered: true };
  });
  const others = placeLying(groups.map((entry, i) => ({ ...entry, place: row.groups[i]! })), left, top, sizeOf);
  return { spots: [...spots, ...others.spots], groups: others.groups, above: 0, below: top + row.outer, inner: Math.max(0, -left), outer: left + row.height };
}

/** Subtopics beneath each other, a step further in than their topic. With `isUp` they are above it, still in the same order. */
export function listBeneath(parent: Parent, members: Members, isCentral: boolean, isUp = false): Beneath {
  const list = stack(members.blocks, members.groups.map(({ group }) => group), pick(LIST_GAP, isCentral));
  const line = pick(LIST_INDENT, isCentral) + Math.max(0, list.inner - LIST_INNER);
  const gap = pick(LIST_LEVEL, isCentral);
  const top = isUp ? -parent.above - gap - list.height : parent.h / 2 + parent.below + gap;
  const joint = { x: pick(TRUNK, isCentral), y: (isUp ? -1 : 1) * (parent.h / 2) };

  const spots = members.topics.map((topic, i): Spot => ({ topic, edge: line, middle: top + list.middles[i]!, joint, lift: 0, isCentered: false }));
  const others = placeStanding(members.groups.map((entry, i) => ({ ...entry, place: list.groups[i]! })), line, top);
  return { spots: [...spots, ...others.spots], groups: others.groups, above: Math.max(0, -top), below: Math.max(0, top + list.height), inner: 0, outer: line + list.outer };
}
