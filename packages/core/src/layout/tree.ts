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

export type SizeOf = (topic: Topic) => { w: number; h: number };

const LEVEL_GAP = { central: 64, other: 36 };
const SIBLING_GAP = { central: 24, other: 10 };

export function visibleChildren(topic: Topic): Topic[] {
  return isFolded(topic) ? [] : attached(topic);
}

export function centeredBox(center: { x: number; y: number }, size: { w: number; h: number }, side: Side, depth: number): Box {
  return { x: center.x - size.w / 2, y: center.y - size.h / 2, w: size.w, h: size.h, side, depth };
}

/** Lays out columns of topics growing to one side. Subtree heights are remembered, so reuse one per sheet. */
export class ColumnLayout {
  private readonly sizeOf: SizeOf;
  private readonly heights = new Map<Topic, number>();

  constructor(sizeOf: SizeOf) {
    this.sizeOf = sizeOf;
  }

  /** Height of a column of siblings whose parent is at `parentDepth`, including everything beneath them. */
  columnHeight(topics: Topic[], parentDepth: number): number {
    const gaps = Math.max(0, topics.length - 1) * gapFor(SIBLING_GAP, parentDepth);
    return topics.reduce((sum, topic) => sum + this.subtreeHeight(topic, parentDepth + 1), gaps);
  }

  /** Places `topics` beside `parent`, top to bottom and vertically centered on it, with their subtrees. */
  placeColumn(topics: Topic[], parent: Box, side: Side, boxes: Map<Topic, Box>): void {
    const depth = parent.depth + 1;
    let top = parent.y + parent.h / 2 - this.columnHeight(topics, parent.depth) / 2;
    for (const topic of topics) {
      const height = this.subtreeHeight(topic, depth);
      const size = this.sizeOf(topic);
      const gap = gapFor(LEVEL_GAP, parent.depth);
      const x = side === 'right' ? parent.x + parent.w + gap : parent.x - gap - size.w;
      const box: Box = { x, y: top + (height - size.h) / 2, w: size.w, h: size.h, side, depth };
      boxes.set(topic, box);
      this.placeColumn(visibleChildren(topic), box, side, boxes);
      top += height + gapFor(SIBLING_GAP, parent.depth);
    }
  }

  private subtreeHeight(topic: Topic, depth: number): number {
    let height = this.heights.get(topic);
    if (height === undefined) {
      height = Math.max(this.sizeOf(topic).h, this.columnHeight(visibleChildren(topic), depth));
      this.heights.set(topic, height);
    }
    return height;
  }
}

function gapFor(gap: { central: number; other: number }, parentDepth: number): number {
  return parentDepth === 0 ? gap.central : gap.other;
}
