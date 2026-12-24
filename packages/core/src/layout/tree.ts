import type { Rect } from '../text/measure.ts';
import { boundariesOf, masterBoundariesOf, straysOf, summariesOf } from '../topic/groups.ts';
import { childrenOf, rawChildren, topicAt } from '../topic/path.ts';
import { attached, isFolded } from '../topic/tree.ts';
import { objectsIn } from '../xmind/guards.ts';
import type { Topic } from '../xmind/types.ts';
import { BOUNDARY_PADDING, BRACKET, stack, TITLE_INSET, type Block, type Column, type Group, type Placed } from './groups.ts';

export type Side = 'left' | 'right';

/** x and y are the top left corner. The central topic's center is at 0,0. */
export interface Box extends Rect {
  side: Side;
  depth: number;
}

/** `below` is room to keep free under the box, and `beside` on its outer side. */
export type SizeOf = (topic: Topic) => { w: number; h: number; below?: number; beside?: number };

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
}

export interface Layout {
  boxes: Map<Topic, Box>;
  /** Those further back come first. */
  groups: GroupBox[];
  /** Where each callout points. */
  tips: Map<Topic, { x: number; y: number }>;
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
/** What stays free between a topic and the boundaries around its subtopics. */
const LEAST_GAP = 17;

export function visibleChildren(topic: Topic): Topic[] {
  return isFolded(topic) ? [] : childrenInTree(topic);
}

/** The subtopics that lines lead to. */
export function childrenInTree(topic: Topic): Topic[] {
  return [...attached(topic), ...straysOf(topic).map(stray => stray.topic)];
}

export function centeredBox(center: { x: number; y: number }, size: { w: number; h: number }, side: Side, depth: number): Box {
  return { x: center.x - size.w / 2, y: center.y - size.h / 2, w: size.w, h: size.h, side, depth };
}

/** Topics beside a parent, and the groups around them. */
export interface Branches {
  topics: Topic[];
  column: Column;
  groups: { group: Group; index: number; topic: Topic | null }[];
}

/** Everything around one topic, measured from the middle of its box and from its inner edge. */
interface Plan extends Block {
  callouts: { topic: Topic; plan: Plan; middle: number; tip: number }[];
  /** From where on there is room for what is beneath. */
  start: number;
  branches: Branches | null;
  masters: { index: number; place: Placed; title: { w: number; h: number } | null }[];
}

/** A topic that is to be placed, see `place`. */
interface Waiting {
  topic: Topic;
  edge: number;
  middle: number;
  side: Side;
  depth: number;
}

/** Lays out columns of topics growing to one side. It remembers what it measured, so reuse one per sheet. */
export class ColumnLayout {
  private readonly sizeOf: SizeOf;
  private readonly titleSizeOf: TitleSizeOf;
  private readonly plans = new Map<Topic, Plan>();
  private waiting: Waiting[] = [];

  constructor(sizeOf: SizeOf, titleSizeOf: TitleSizeOf) {
    this.sizeOf = sizeOf;
    this.titleSizeOf = titleSizeOf;
  }

  /** The height of each main topic with everything beneath it. */
  heightsOf(topics: Topic[]): number[] {
    return topics.map(topic => {
      const { above, below } = this.planOf(topic, 1);
      return above + below;
    });
  }

  /** `topics` are some or all subtopics of `parent`, from top to bottom. `isHere` says whether a summary's topic is on their side. */
  branchesOf(parent: Topic, topics: Topic[], parentDepth: number, isHere: (summary: number) => boolean = () => true): Branches {
    const positions = new Map(topics.map((topic, i) => [topic as unknown, i]));
    const entries = rawChildren(parent);
    const within = ({ from, to }: { from: number; to: number }) => {
      const found = entries.slice(from, to + 1).flatMap(entry => positions.get(entry) ?? []);
      return found.length > 0 ? { from: Math.min(...found), to: Math.max(...found) } : null;
    };
    const groups: Branches['groups'] = [];
    for (const { index, ...range } of boundariesOf(parent)) {
      const here = within(range);
      if (here) groups.push({ index, topic: null, group: { kind: 'boundary', ...here, title: this.titleSizeOf(parent, index), topic: null } });
    }
    for (const { index, key, ...range } of summariesOf(parent)) {
      const here = within(range);
      const topic = isHere(index) ? topicAt({ rootTopic: parent }, `r.${key}`)! : null;
      if (here) groups.push({ index, topic, group: { kind: 'summary', ...here, title: null, topic: topic && this.planOf(topic, parentDepth + 1) } });
    }
    const blocks = topics.map(topic => this.planOf(topic, parentDepth + 1));
    return { topics, groups, column: stack(blocks, groups.map(({ group }) => group), gapFor(SIBLING_GAP, parentDepth)) };
  }

  private planOf(topic: Topic, depth: number): Plan {
    if (!this.plans.has(topic)) {
      // Those deepest down come first, so that very deep maps do not need a call within a call for every level.
      const waiting = [{ topic, depth }];
      for (const { topic: above, depth: level } of waiting) {
        const beneath = childrenOf(above).filter(({ list }) => list === 'callout' || !isFolded(above));
        waiting.push(...beneath.map(child => ({ topic: child.topic, depth: level + 1 }))); // the list grows while it is walked
      }
      for (const next of waiting.reverse()) {
        const topics = visibleChildren(next.topic);
        this.plans.set(next.topic, this.planWith(next.topic, next.depth, topics.length > 0 ? this.branchesOf(next.topic, topics, next.depth) : null));
      }
    }
    return this.plans.get(topic)!;
  }

  private planWith(topic: Topic, depth: number, branches: Branches | null): Plan {
    const { w, h, below = 0, beside = 0 } = this.sizeOf(topic);
    const half = (branches?.column.height ?? 0) / 2; // subtopics are centered on the box
    const gap = branches ? distanceTo(branches.column, depth) : 0;
    const above = this.calloutsOf(topic, depth, h, { half, reach: w + gap - (branches?.column.inner ?? 0) });
    const start = Math.max(w, above.push);
    const plan: Plan = {
      above: Math.max(h / 2, half, above.height),
      below: Math.max(h / 2 + below, half),
      inner: 0,
      outer: Math.max(w + beside, above.width, branches ? start + gap + branches.column.outer : 0),
      callouts: above.callouts,
      start,
      branches,
      masters: [],
    };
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

  /** Callouts are above a topic, the first one closest to it. `beneath` is how high its subtopics reach, and where they begin. */
  private calloutsOf(topic: Topic, depth: number, h: number, beneath: { half: number; reach: number }) {
    const plans = (objectsIn(topic.children?.callout) as Topic[]).map(callout => ({ topic: callout, plan: this.planOf(callout, depth + 1) }));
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

  private placeOne({ topic, edge, middle, side, depth }: Waiting, layout: Layout): void {
    const plan = this.planOf(topic, depth);
    const { w, h } = this.sizeOf(topic);
    const box: Box = { x: side === 'right' ? edge : edge - w, y: middle - h / 2, w, h, side, depth };
    layout.boxes.set(topic, box);
    this.placeMasters(topic, plan, edge, middle, side, layout);
    if (plan.branches) this.placeBranches(topic, plan.branches, edge + (side === 'right' ? plan.start : -plan.start), middle, side, depth, layout);
    for (const { topic: callout, plan: own, middle: at, tip } of plan.callouts) {
      this.placeCallout(callout, edge + (side === 'right' ? own.inner : -own.inner), middle + at, side, depth, layout, { x: box.x + w / 2, y: middle + tip });
    }
  }

  /** Places a topic whose middle is at `center`, with topics on one side or on both. Everything above it is centered too. */
  placeCentral(topic: Topic, center: { x: number; y: number }, sides: Partial<Record<Side, Branches>>, depth: number, layout: Layout): void {
    const { w, h, below = 0 } = this.sizeOf(topic);
    const box = centeredBox(center, { w, h }, 'right', depth);
    layout.boxes.set(topic, box);
    const present = (Object.entries(sides) as [Side, Branches][]).filter(([, { topics }]) => topics.length > 0);
    const reaches = present.map(([, { column }]) => w + 2 * (distanceTo(column, depth) - column.inner));
    const half = Math.max(0, ...present.map(([, { column }]) => column.height / 2));
    const above = this.calloutsOf(topic, depth, h, { half, reach: Math.min(Infinity, ...reaches) });
    const start = Math.max(w, above.push) / 2;

    const area = { top: Math.max(h / 2, half, above.height), bottom: Math.max(h / 2 + below, half), left: Math.max(w, above.width) / 2, right: Math.max(w, above.width) / 2 };
    for (const [side, { column }] of present) area[side] = Math.max(area[side], start + distanceTo(column, depth) + column.outer);
    const masters: GroupBox[] = [];
    for (const { index } of masterBoundariesOf(topic)) {
      const title = this.titleSizeOf(topic, index);
      for (const edge of ['top', 'bottom', 'left', 'right'] as const) area[edge] += BOUNDARY_PADDING;
      const rect = { x: center.x - area.left, y: center.y - area.top, w: area.left + area.right, h: area.top + area.bottom };
      masters.unshift({ kind: 'boundary', owner: topic, index, rect, title: title && titleBox(rect, title, 'right'), side: 'right' });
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
  private placeCallout(topic: Topic, edge: number, middle: number, side: Side, depth: number, layout: Layout, tip: { x: number; y: number }): void {
    const { w } = this.sizeOf(topic);
    const [left, corner] = [side === 'right' ? edge : edge - w, Math.min(FROM_CORNER, w / 2)];
    layout.tips.set(topic, { x: Math.max(left + corner, Math.min(tip.x, left + w - corner)), y: tip.y });
    this.placeSoon({ topic, edge, middle, side, depth: depth + 1 });
  }

  private placeBranches(parent: Topic, { topics, column, groups }: Branches, from: number, middle: number, side: Side, depth: number, layout: Layout): void {
    const sign = side === 'right' ? 1 : -1;
    const line = from + sign * distanceTo(column, depth);
    const top = middle - column.height / 2;
    const placed = groups.map(({ group, index, topic }, i) => ({ group, index, topic, place: column.groups[i]! }));
    // Around everything else is what was added last, see `stack`.
    const isOutside = (a: Placed, b: Placed) => b.right - a.right || a.left - b.left;
    for (const { group, index, topic, place } of placed.toSorted((a, b) => isOutside(a.place, b.place))) {
      const rect = rectOf(place, line, top, side);
      layout.groups.push({ kind: group.kind, owner: parent, index, rect, title: group.title && titleBox(rect, group.title, side), side });
      if (topic && group.topic) {
        const edge = line + sign * (place.right + BRACKET.topicGap + group.topic.inner);
        this.placeSoon({ topic, edge, middle: rect.y + rect.h / 2, side, depth: depth + 1 });
      }
    }
    for (const [i, topic] of topics.entries()) this.placeSoon({ topic, edge: line, middle: top + column.middles[i]!, side, depth: depth + 1 });
  }

  private placeMasters(owner: Topic, { masters }: Plan, edge: number, middle: number, side: Side, layout: Layout): void {
    for (const { index, place, title } of masters) {
      const rect = rectOf(place, edge, middle, side);
      layout.groups.push({ kind: 'boundary', owner, index, rect, title: title && titleBox(rect, title, side), side });
    }
  }
}

/** From a topic to the line where its subtopics begin. */
function distanceTo({ inner }: Column, parentDepth: number): number {
  const gap = gapFor(LEVEL_GAP, parentDepth);
  return gap + Math.max(0, inner - (gap - LEAST_GAP));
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
