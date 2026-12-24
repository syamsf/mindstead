import type { Rect } from '../text/measure.ts';
import { boundariesOf, masterBoundariesOf, straysOf, summariesOf } from '../topic/groups.ts';
import { childrenOf, rawChildren, topicAt } from '../topic/path.ts';
import type { Structure } from '../topic/structure.ts';
import { attached, isFolded } from '../topic/tree.ts';
import { objectsIn } from '../xmind/guards.ts';
import type { Topic } from '../xmind/types.ts';
import { distanceFor, isOutside, listBeneath, rowBeneath, type Beneath, type Flow, type Members, type Point } from './below.ts';
import { ribsBeneath, timelineBeneath, twigsBeneath, type OnLine } from './line.ts';
import { BOUNDARY_PADDING, BRACKET, stack, TITLE_INSET, type Block, type Column, type Placed } from './groups.ts';

export type Side = 'left' | 'right';

/** x and y are the top left corner. The central topic's center is at 0,0. */
export interface Box extends Rect {
  side: Side;
  depth: number;
  /** Where its subtopics are, or would be. */
  flow: Flow;
  /** Whether they are above it. */
  isUp: boolean;
  /** Whether it gets wider on both sides, and not only outward. */
  isCentered: boolean;
  /** Where the line to it has to be before other topics are in the way, see `Spot`. */
  joint: Point | null;
}

/** `below` is room to keep free under the box, and `badge` is the width of what shows that it is collapsed. */
export type SizeOf = (topic: Topic) => { w: number; h: number; below?: number; badge?: number };

/** Between a topic and the badge or button beside or beneath it. */
export const BADGE = { gap: 2, height: 18 };

/** The size of the title of a topic's boundary, or null if it has none. */
export type TitleSizeOf = (topic: Topic, boundary: number) => { w: number; h: number } | null;

/** A boundary, or the bracket of a summary. */
export interface GroupBox {
  kind: 'boundary' | 'summary';
  /** The topic whose list it is in, and its position there. */
  owner: Topic;
  index: number;
  rect: Rect;
  title: Rect | null;
  side: Side;
  /** Where a bracket points. */
  faces: Side | 'down';
}

export interface Layout {
  boxes: Map<Topic, Box>;
  /** Those further back come first. */
  groups: GroupBox[];
  /** Where each callout points. */
  tips: Map<Topic, Point>;
}

/** What a callout's pointer needs, and its distance to what it points at. */
export const POINTER = { height: 6, gap: 4 };
/** A callout goes this much higher if that keeps it clear of the topic's subtopics. */
const MAX_RAISE = 40;
const CLEARANCE = 4;
/** How close a pointer comes to the corner of its callout. */
const FROM_CORNER = 14;

const LEVEL_GAP = { central: 64, other: 27 };
export const SIBLING_GAP = { central: 24, other: 10 };

export function visibleChildren(topic: Topic): Topic[] {
  return isFolded(topic) ? [] : childrenInTree(topic);
}

/** The subtopics that lines lead to. */
export function childrenInTree(topic: Topic): Topic[] {
  return [...attached(topic), ...straysOf(topic).map(stray => stray.topic)];
}

function centeredBox(center: Point, { w, h }: { w: number; h: number }, depth: number): Box {
  return { x: center.x - w / 2, y: center.y - h / 2, w, h, side: 'right', depth, flow: 'beside', isUp: false, isCentered: true, joint: null };
}

const FLOWS: Record<Structure['arrangement'], Flow> = { beside: 'beside', org: 'row', tree: 'list', timeline: 'axis', fishbone: 'ribs', twigs: 'twigs' };

/** Topics beside a parent, and the groups around them. */
export interface Branches extends Members {
  column: Column;
  /** Whether some of them have topics that reach back beneath them, which lines have to go around. */
  isReaching: boolean;
}

/** Everything around one topic, measured from the middle of its box and from its inner edge. */
interface Plan extends Block {
  callouts: { topic: Topic; plan: Plan; middle: number; tip: number }[];
  /** From where on there is room for what is beneath. */
  start: number;
  branches: Branches | null;
  /** Its subtopics if they are not beside it. */
  beneath: Beneath | null;
  /** Without its subtopics and the boundaries around everything. */
  own: Block;
  masters: { index: number; place: Placed; title: { w: number; h: number } | null }[];
}

/** A topic that is to be placed, see `place`. */
interface Waiting {
  topic: Topic;
  edge: number;
  middle: number;
  side: Side;
  depth: number;
  joint?: Point | null;
  lift?: number;
  isCentered?: boolean;
}

/**
 * Lays out topics with everything beneath them. It remembers what it measured, so reuse one per sheet.
 * `start` is the topic everything starts from, which shows its subtopics even when it is collapsed.
 */
export class TopicLayout {
  private readonly sizeOf: SizeOf;
  private readonly titleSizeOf: TitleSizeOf;
  private readonly structures: Map<Topic, Structure>;
  private readonly start: Topic | null;
  /** On the left everything is mirrored, but rows still read from left to right. */
  private readonly plans = { left: new Map<Topic, Plan>(), right: new Map<Topic, Plan>() };
  /** Topics on a line whose own subtopics are above them, or that are above the axis of a fishbone themselves. */
  private readonly up = new Set<Topic>();
  private waiting: Waiting[] = [];

  constructor(sizeOf: SizeOf, titleSizeOf: TitleSizeOf, structures: Map<Topic, Structure>, start: Topic | null = null) {
    this.sizeOf = sizeOf;
    this.titleSizeOf = titleSizeOf;
    this.structures = structures;
    this.start = start;
  }

  private flowOf(topic: Topic): Flow {
    return FLOWS[this.structures.get(topic)!.arrangement];
  }

  private childrenShown(topic: Topic): Topic[] {
    return topic === this.start ? childrenInTree(topic) : visibleChildren(topic);
  }

  /** The height of each main topic with everything beneath it. */
  heightsOf(topics: Topic[]): number[] {
    return topics.map(topic => {
      const { above, below } = this.planOf(topic, 1, 'right');
      return above + below;
    });
  }

  /** `topics` are some or all subtopics of `parent`, from top to bottom. `isHere` says whether a summary's topic is on their side. */
  branchesOf(parent: Topic, topics: Topic[], parentDepth: number, side: Side, isHere?: (summary: number) => boolean): Branches {
    const members = this.membersOf(parent, topics, parentDepth, side, isHere);
    const column = stack(members.blocks, members.groups.map(({ group }) => group), gapFor(SIBLING_GAP, parentDepth));
    return { ...members, column, isReaching: topics.some(topic => (this.planOf(topic, parentDepth + 1, side).beneath?.inner ?? 0) > 0) };
  }

  private membersOf(parent: Topic, topics: Topic[], parentDepth: number, side: Side, isHere: (summary: number) => boolean = () => true): Members {
    const positions = new Map(topics.map((topic, i) => [topic as unknown, i]));
    const entries = rawChildren(parent);
    const within = ({ from, to }: { from: number; to: number }) => {
      const found = entries.slice(from, to + 1).flatMap(entry => positions.get(entry) ?? []);
      return found.length > 0 ? { from: Math.min(...found), to: Math.max(...found) } : null;
    };
    const groups: Members['groups'] = [];
    for (const { index, ...range } of boundariesOf(parent)) {
      const here = within(range);
      if (here) groups.push({ index, topic: null, group: { kind: 'boundary', ...here, title: this.titleSizeOf(parent, index), topic: null } });
    }
    for (const { index, key, ...range } of summariesOf(parent)) {
      const here = within(range);
      const topic = isHere(index) ? topicAt({ rootTopic: parent }, `r.${key}`)! : null;
      if (here) groups.push({ index, topic, group: { kind: 'summary', ...here, title: null, topic: topic && this.planOf(topic, parentDepth + 1, side) } });
    }
    return { topics, groups, blocks: topics.map(topic => this.planOf(topic, parentDepth + 1, side)) };
  }

  private planOf(topic: Topic, depth: number, side: Side): Plan {
    const plans = this.plans[side];
    if (!plans.has(topic)) {
      // Those deepest down come first, so that very deep maps do not need a call within a call for every level.
      const waiting = [{ topic, depth }];
      for (const { topic: above, depth: level } of waiting) {
        const beneath = childrenOf(above).filter(({ list }) => list === 'callout' || above === this.start || !isFolded(above));
        this.chooseSides(above);
        waiting.push(...beneath.map(child => ({ topic: child.topic, depth: level + 1 }))); // the list grows while it is walked
      }
      for (const next of waiting.reverse()) {
        plans.set(next.topic, this.planWith(next.topic, next.depth, side));
      }
    }
    return plans.get(topic)!;
  }

  /** Along a line, topics go to one side and the other in turn. */
  private chooseSides(topic: Topic): void {
    const { arrangement, hang } = this.structures.get(topic)!;
    if (arrangement !== 'timeline' && arrangement !== 'fishbone') return;
    for (const [i, child] of this.childrenShown(topic).entries()) {
      const [flow, hasTopics] = [this.flowOf(child), this.childrenShown(child).length > 0];
      const isBeneathIt = hasTopics && (flow === 'row' || flow === 'list');
      // Where a rib ends beneath a topic, there is no room for a row or a list.
      if (arrangement === 'fishbone' ? i % 2 === 0 && !isBeneathIt : flow === 'list' && hasTopics && (hang === 'both' ? i % 2 === 0 : hang === 'up')) this.up.add(child);
    }
  }

  private onLine(topic: Topic, depth: number, side: Side): OnLine {
    const { above, below, inner, outer, own, beneath, masters } = this.planOf(topic, depth, side);
    const [flow, isUp] = [this.flowOf(topic), this.up.has(topic)];
    const hasTopics = this.childrenShown(topic).length > 0;
    const isOutward = hasTopics && flow !== 'row' && flow !== 'list';
    return { size: this.sizeOf(topic), whole: { above, below, inner, outer }, own, beneath: flow === 'list' || flow === 'twigs' ? beneath : null, isSolid: masters.length > 0, isUp, hasTopics, isOutward };
  }

  /** Whether nothing is right above or beneath a topic. */
  private isPlain(topic: Topic, depth: number, side: Side): boolean {
    const { beneath, callouts, masters } = this.planOf(topic, depth, side);
    return beneath === null && callouts.length === 0 && masters.length === 0 && (this.sizeOf(topic).below ?? 0) === 0;
  }

  private planWith(topic: Topic, depth: number, side: Side): Plan {
    const topics = this.childrenShown(topic);
    const plan = this.flowOf(topic) === 'beside' ? this.planBeside(topic, topics, depth, side) : this.planBeneath(topic, topics, depth, side);
    for (const { index } of masterBoundariesOf(topic)) {
      const title = this.titleSizeOf(topic, index);
      const place = { left: -plan.inner - BOUNDARY_PADDING, right: plan.outer + BOUNDARY_PADDING, top: -plan.above - BOUNDARY_PADDING, bottom: plan.below + BOUNDARY_PADDING };
      plan.masters.unshift({ index, place, title });
      plan.above = -place.top + (title?.h ?? 0);
      plan.below = place.bottom;
      plan.inner = -place.left;
      plan.outer = Math.max(place.right, title ? place.left + TITLE_INSET + title.w : 0);
    }
    return plan;
  }

  private planBeneath(topic: Topic, topics: Topic[], depth: number, side: Side): Plan {
    const { w, h, below: labels = 0, badge = 0 } = this.sizeOf(topic);
    const [flow, isCentral, isUp] = [this.flowOf(topic), depth === 0, this.up.has(topic)];
    const callouts = this.calloutsOf(topic, depth, h, { half: 0, reach: Infinity }, side);
    const isBadgeBeneath = badge > 0 && (flow === 'row' || flow === 'list');
    const badgeStart = !isBadgeBeneath ? w + BADGE.gap : flow === 'row' ? (w - badge) / 2 : 0;
    const below = labels + (isBadgeBeneath ? BADGE.gap + BADGE.height : 0);
    const own: Block = {
      above: Math.max(h / 2, callouts.height),
      below: h / 2 + below,
      inner: Math.max(0, -badgeStart),
      outer: Math.max(w, badge > 0 ? badgeStart + badge : 0, callouts.width),
    };
    let beneath: Beneath | null = null;
    if (topics.length > 0) {
      const members = this.membersOf(topic, topics, depth, side);
      const parent = { w, h, above: own.above, below };
      const onLine = () => topics.map(child => this.onLine(child, depth + 1, side));
      if (flow === 'row') beneath = rowBeneath(parent, members, this.sizeOf, isCentral, side === 'left');
      else if (flow === 'list') beneath = listBeneath(parent, members, isCentral, isUp);
      else if (flow === 'axis') beneath = timelineBeneath(w, own.outer, members, onLine(), this.sizeOf, isCentral);
      else if (flow === 'ribs') beneath = ribsBeneath(own.outer, members, onLine(), this.sizeOf, isCentral);
      else beneath = twigsBeneath({ w, h, ...own }, members, this.sizeOf, child => this.isPlain(child, depth + 1, side), isUp);
    }
    return {
      above: Math.max(own.above, beneath?.above ?? 0),
      below: Math.max(own.below, beneath?.below ?? 0),
      inner: Math.max(own.inner, beneath?.inner ?? 0),
      outer: Math.max(own.outer, beneath?.outer ?? 0),
      callouts: callouts.callouts,
      start: w,
      branches: null,
      beneath,
      own,
      masters: [],
    };
  }

  private planBeside(topic: Topic, topics: Topic[], depth: number, side: Side): Plan {
    const branches = topics.length > 0 ? this.branchesOf(topic, topics, depth, side) : null;
    const { w, h, below = 0, badge = 0 } = this.sizeOf(topic);
    const half = (branches?.column.height ?? 0) / 2; // subtopics are centered on the box
    const gap = branches ? distanceTo(branches.column, depth) : 0;
    const above = this.calloutsOf(topic, depth, h, { half, reach: w + gap - (branches?.column.inner ?? 0) }, side);
    const start = Math.max(w, above.push);
    return {
      above: Math.max(h / 2, half, above.height),
      below: Math.max(h / 2 + below, half),
      inner: 0,
      outer: Math.max(w + (badge > 0 ? BADGE.gap + badge : 0), above.width, branches ? start + gap + branches.column.outer : 0),
      callouts: above.callouts,
      start,
      branches,
      beneath: null,
      own: { above: Math.max(h / 2, above.height), below: h / 2 + below, inner: 0, outer: Math.max(w + (badge > 0 ? BADGE.gap + badge : 0), above.width) },
      masters: [],
    };
  }

  /** Callouts are above a topic, the first one closest to it. `beneath` is how high its subtopics reach, and where they begin. */
  private calloutsOf(topic: Topic, depth: number, h: number, beneath: { half: number; reach: number }, side: Side) {
    const plans = (objectsIn(topic.children?.callout) as Topic[]).map(callout => ({ topic: callout, plan: this.planOf(callout, depth + 1, side) }));
    const width = Math.max(0, ...plans.map(({ plan }) => plan.inner + plan.outer));
    let [target, bottom, push] = [h / 2, h / 2 + POINTER.gap + POINTER.height, 0];
    if (plans.length > 0 && width + CLEARANCE > beneath.reach && beneath.half + CLEARANCE > bottom) {
      if (beneath.half + CLEARANCE - bottom <= MAX_RAISE) bottom = beneath.half + CLEARANCE;
      else push = width;
    }
    const callouts = plans.map(({ topic: callout, plan }) => {
      const middle = bottom + plan.below;
      const tip = target + POINTER.gap;
      target = middle + this.sizeOf(callout).h / 2;
      bottom = middle + plan.above + POINTER.gap + POINTER.height;
      return { topic: callout, plan, middle: -middle, tip: -tip };
    });
    return { callouts, width, push, height: plans.length > 0 ? bottom - POINTER.gap - POINTER.height : 0 };
  }

  /** Places a topic with everything around it. `edge` is where its box begins, on the side of the parent. */
  place(topic: Topic, edge: number, middle: number, side: Side, depth: number, layout: Layout): void {
    this.placeSoon({ topic, edge, middle, side, depth });
    this.placeWaiting(layout);
  }

  private placeSoon(next: Waiting): void {
    this.waiting.push(next);
  }

  /** One after the other, so that very deep maps do not need a call within a call for every level. */
  private placeWaiting(layout: Layout): void {
    for (const next of this.waiting) this.placeOne(next, layout); // the list grows while it is walked
    this.waiting = [];
  }

  private placeOne({ topic, edge, middle, side, depth, joint = null, lift = 0, isCentered = false }: Waiting, layout: Layout): void {
    const plan = this.planOf(topic, depth, side);
    const { w, h } = this.sizeOf(topic);
    const box: Box = { x: side === 'right' ? edge : edge - w, y: middle - h / 2, w, h, side, depth, flow: this.flowOf(topic), isUp: this.up.has(topic), isCentered, joint };
    layout.boxes.set(topic, box);
    this.placeMasters(topic, plan, edge, middle, side, layout);
    if (plan.beneath) this.placeBeneath(topic, plan.beneath, edge, middle + lift, middle, side, depth, layout);
    if (plan.branches) this.placeBranches(topic, plan.branches, edge + (side === 'right' ? plan.start : -plan.start), middle, side, depth, layout);
    for (const { topic: callout, plan: own, middle: at, tip } of plan.callouts) {
      this.placeCallout(callout, edge + (side === 'right' ? own.inner : -own.inner), middle + at, side, depth, layout, { x: box.x + w / 2, y: middle + tip });
    }
  }

  /** Places a topic whose middle is at `center`, with topics on one side or on both. Everything above it is centered too. */
  placeCentral(topic: Topic, center: Point, sides: Partial<Record<Side, Branches>>, depth: number, layout: Layout): void {
    const { w, h, below = 0 } = this.sizeOf(topic);
    const box = centeredBox(center, { w, h }, depth);
    layout.boxes.set(topic, box);
    const present = (Object.entries(sides) as [Side, Branches][]).filter(([, { topics }]) => topics.length > 0);
    const reaches = present.map(([, { column }]) => w + 2 * (distanceTo(column, depth) - column.inner));
    const half = Math.max(0, ...present.map(([, { column }]) => column.height / 2));
    const above = this.calloutsOf(topic, depth, h, { half, reach: Math.min(Infinity, ...reaches) }, 'right');
    const start = Math.max(w, above.push) / 2;

    const area = { top: Math.max(h / 2, half, above.height), bottom: Math.max(h / 2 + below, half), left: Math.max(w, above.width) / 2, right: Math.max(w, above.width) / 2 };
    for (const [side, { column }] of present) area[side] = Math.max(area[side], start + distanceTo(column, depth) + column.outer);
    const masters: GroupBox[] = [];
    for (const { index } of masterBoundariesOf(topic)) {
      const title = this.titleSizeOf(topic, index);
      for (const edge of ['top', 'bottom', 'left', 'right'] as const) area[edge] += BOUNDARY_PADDING;
      const rect = { x: center.x - area.left, y: center.y - area.top, w: area.left + area.right, h: area.top + area.bottom };
      masters.unshift({ kind: 'boundary', owner: topic, index, rect, title: title && titleBox(rect, title, 'right'), side: 'right', faces: 'right' });
      area.top += title?.h ?? 0;
      area.right = Math.max(area.right, (title?.w ?? 0) + TITLE_INSET - area.left);
    }
    layout.groups.push(...masters);
    for (const [side, branches] of present) this.placeBranches(topic, branches, center.x + (side === 'right' ? start : -start), center.y, side, depth, layout);
    for (const { topic: callout, plan, middle, tip } of above.callouts) {
      this.placeCallout(callout, center.x - (plan.outer - plan.inner) / 2, center.y + middle, 'right', depth, layout, { x: center.x, y: center.y + tip });
    }
    this.placeWaiting(layout);
  }

  /** The pointer goes to the middle of the topic beneath, unless that is not beneath the callout. */
  private placeCallout(topic: Topic, edge: number, middle: number, side: Side, depth: number, layout: Layout, tip: Point): void {
    const { w } = this.sizeOf(topic);
    const [left, corner] = [side === 'right' ? edge : edge - w, Math.min(FROM_CORNER, w / 2)];
    layout.tips.set(topic, { x: Math.max(left + corner, Math.min(tip.x, left + w - corner)), y: tip.y });
    this.placeSoon({ topic, edge, middle, side, depth: depth + 1 });
  }

  private placeBranches(parent: Topic, { topics, column, groups, isReaching }: Branches, from: number, middle: number, side: Side, depth: number, layout: Layout): void {
    const sign = side === 'right' ? 1 : -1;
    const line = from + sign * distanceTo(column, depth);
    const top = middle - column.height / 2;
    const placed = groups.map(({ group, index, topic }, i) => ({ group, index, topic, place: column.groups[i]! }));
    for (const { group, index, topic, place } of placed.toSorted(isOutside)) {
      const rect = rectOf(place, line, top, side);
      layout.groups.push({ kind: group.kind, owner: parent, index, rect, title: group.title && titleBox(rect, group.title, side), side, faces: side });
      if (topic && group.topic) {
        const edge = line + sign * (place.right + BRACKET.topicGap + group.topic.inner);
        this.placeSoon({ topic, edge, middle: rect.y + rect.h / 2, side, depth: depth + 1 });
      }
    }
    const level = line - sign * column.inner;
    for (const [i, topic] of topics.entries()) {
      const at = top + column.middles[i]!;
      this.placeSoon({ topic, edge: line, middle: at, side, depth: depth + 1, joint: isReaching ? { x: level, y: at } : null });
    }
  }

  /** `middle` is that of the topic, or further away if what is beneath it is to begin later. `own` is always that of the topic. */
  private placeBeneath(parent: Topic, { spots, groups }: Beneath, edge: number, middle: number, own: number, side: Side, depth: number, layout: Layout): void {
    const sign = side === 'right' ? 1 : -1;
    for (const { group, index, place, faces } of groups) {
      const rect = rectOf(place, edge, middle, side);
      layout.groups.push({ kind: group.kind, owner: parent, index, rect, title: group.title && titleBox(rect, group.title, side), side, faces: faces === 'down' ? 'down' : side });
    }
    for (const { topic, edge: x, middle: y, joint, lift, isCentered } of spots) {
      this.placeSoon({ topic, edge: edge + sign * x, middle: middle + y, side, depth: depth + 1, lift, isCentered, joint: joint && { x: edge + sign * joint.x, y: own + joint.y } });
    }
  }

  private placeMasters(owner: Topic, { masters }: Plan, edge: number, middle: number, side: Side, layout: Layout): void {
    for (const { index, place, title } of masters) {
      const rect = rectOf(place, edge, middle, side);
      layout.groups.push({ kind: 'boundary', owner, index, rect, title: title && titleBox(rect, title, side), side, faces: side });
    }
  }
}

/** From a topic to the line where its subtopics begin. */
function distanceTo({ inner }: Column, parentDepth: number): number {
  return distanceFor(gapFor(LEVEL_GAP, parentDepth), inner);
}

function rectOf({ left, right, top, bottom }: Placed, edge: number, y: number, side: Side): Rect {
  return { x: side === 'right' ? edge + left : edge - right, y: y + top, w: right - left, h: bottom - top };
}

/** Titles are at the left of a boundary, unless they are so wide that they would reach towards the center. */
export function titleBox(rect: Rect, { w, h }: { w: number; h: number }, side: Side): Rect {
  const x = rect.x + TITLE_INSET;
  return { x: side === 'right' ? x : Math.min(x, rect.x + rect.w - TITLE_INSET - w), y: rect.y - h, w, h };
}

function gapFor(gap: { central: number; other: number }, parentDepth: number): number {
  return parentDepth === 0 ? gap.central : gap.other;
}
