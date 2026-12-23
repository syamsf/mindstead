import { attached, isFolded } from '../topic/tree.ts';
import type { Topic } from '../xmind/types.ts';

export type Side = 'left' | 'right';

/** x and y are the top left corner. The central topic's center is at 0,0. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  side: Side;
  depth: number;
}

/** `below` is room to keep free under the box. */
export type SizeOf = (topic: Topic) => { w: number; h: number; below?: number };

/** How far a topic reaches above and below the middle of its box, with everything beneath it in the tree. */
interface Extent {
  above: number;
  below: number;
}

const LEVEL_GAP = { central: 64, other: 27 };
const SIBLING_GAP = { central: 24, other: 10 };

export function visibleChildren(topic: Topic): Topic[] {
  return isFolded(topic) ? [] : attached(topic);
}

export function centeredBox(center: { x: number; y: number }, size: { w: number; h: number }, side: Side, depth: number): Box {
  return { x: center.x - size.w / 2, y: center.y - size.h / 2, w: size.w, h: size.h, side, depth };
}

/** Lays out columns of topics growing to one side. Their extents are remembered, so reuse one per sheet. */
export class ColumnLayout {
  private readonly sizeOf: SizeOf;
  private readonly extents = new Map<Topic, Extent>();

  constructor(sizeOf: SizeOf) {
    this.sizeOf = sizeOf;
  }

  /** Height of a column of siblings whose parent is at `parentDepth`, including everything beneath them. */
  columnHeight(topics: Topic[], parentDepth: number): number {
    const gaps = Math.max(0, topics.length - 1) * gapFor(SIBLING_GAP, parentDepth);
    return topics.reduce((sum, topic) => {
      const { above, below } = this.extentOf(topic, parentDepth + 1);
      return sum + above + below;
    }, gaps);
  }

  /** Places `topics` beside `parent`, top to bottom and vertically centered on it, with their subtrees. */
  placeColumn(topics: Topic[], parent: Box, side: Side, boxes: Map<Topic, Box>): void {
    const depth = parent.depth + 1;
    let top = parent.y + parent.h / 2 - this.columnHeight(topics, parent.depth) / 2;
    for (const topic of topics) {
      const { above, below } = this.extentOf(topic, depth);
      const size = this.sizeOf(topic);
      const gap = gapFor(LEVEL_GAP, parent.depth);
      const x = side === 'right' ? parent.x + parent.w + gap : parent.x - gap - size.w;
      const box: Box = { x, y: top + above - size.h / 2, w: size.w, h: size.h, side, depth };
      boxes.set(topic, box);
      this.placeColumn(visibleChildren(topic), box, side, boxes);
      top += above + below + gapFor(SIBLING_GAP, parent.depth);
    }
  }

  private extentOf(topic: Topic, depth: number): Extent {
    let extent = this.extents.get(topic);
    if (!extent) {
      const { h, below = 0 } = this.sizeOf(topic);
      const half = this.columnHeight(visibleChildren(topic), depth) / 2; // subtopics are centered on the box
      extent = { above: Math.max(h / 2, half), below: Math.max(h / 2 + below, half) };
      this.extents.set(topic, extent);
    }
    return extent;
  }
}

function gapFor(gap: { central: number; other: number }, parentDepth: number): number {
  return parentDepth === 0 ? gap.central : gap.other;
}
