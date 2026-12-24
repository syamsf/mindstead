/** How much room a topic takes with everything beneath it, seen from the middle of the edge that faces its parent. */
export interface Block {
  above: number;
  below: number;
  /** Towards the parent. Only a boundary reaches there. */
  inner: number;
  /** Away from the parent. */
  outer: number;
}

/** A boundary around some of a column's topics, or a bracket beside them. */
export interface Group {
  kind: 'boundary' | 'summary';
  /** Positions in the column, both included. */
  from: number;
  to: number;
  /** The size of a boundary's title, if it has one. */
  title: { w: number; h: number } | null;
  /** The topic that a bracket leads to, unless it is on the other side of the map. */
  topic: Block | null;
}

/** Distances from the line where the topics of a column begin, and from the top of the column. */
export interface Placed {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Column {
  height: number;
  inner: number;
  outer: number;
  /** The middle of each topic's box. */
  middles: number[];
  /** The group's frame or bracket, in the order the groups were given. */
  groups: Placed[];
}

export const BOUNDARY_PADDING = 10;
export const BRACKET = { gap: 8, width: 12, topicGap: 12 };
/** Between the corner of a boundary and its title. */
export const TITLE_INSET = 8;

/**
 * Stacks topics, and makes room for the groups around them. The smallest groups come first, so that
 * larger ones go around them. Of two of the same size, a bracket is outside a boundary.
 *
 * A row is a column lying on its side, so 'above' is to the left there and 'inner' is up. Only the
 * titles of boundaries do not turn: they are still above the frame, which is as wide as they need.
 */
export function stack(blocks: Block[], groups: Group[], gap: number, isRow = false): Column {
  const before = blocks.map(() => 0);
  const after = blocks.map(() => 0);
  const inner = blocks.map(block => block.inner);
  const outer = blocks.map(block => block.outer);
  const placed = new Map<Group, Placed>();
  const size = ({ from, to }: Group) => to - from;

  for (const group of groups.toSorted((a, b) => size(a) - size(b) || Number(a.kind === 'summary') - Number(b.kind === 'summary'))) {
    const { from, to, title, topic } = group;
    const isIn = (_: number, i: number) => i >= from && i <= to;
    const reach = Math.max(...outer.filter(isIn));
    const place = { left: 0, right: 0, top: before[from]!, bottom: after[to]! }; // the last two count from the first and last topic
    const length = () => {
      const members = blocks.slice(from, to + 1).reduce((sum, { above, below }) => sum + above + below, (to - from) * gap);
      return [...before.slice(from, to + 1), ...after.slice(from, to + 1)].reduce((sum, room) => sum + room, members);
    };
    if (group.kind === 'boundary') {
      place.left = -Math.max(...inner.filter(isIn)) - BOUNDARY_PADDING;
      place.right = reach + BOUNDARY_PADDING;
      place.top += BOUNDARY_PADDING;
      place.bottom += BOUNDARY_PADDING;
      const missing = isRow && title ? Math.max(0, title.w + 2 * TITLE_INSET - length() - 2 * BOUNDARY_PADDING) : 0;
      place.top += missing / 2;
      place.bottom += missing / 2;
      before[from] = place.top + (isRow ? 0 : (title?.h ?? 0));
      after[to] = place.bottom;
    } else {
      place.left = reach + BRACKET.gap;
      place.right = place.left + BRACKET.width;
      if (topic) {
        // Whatever else needs room later can only make the bracket taller.
        const half = length() / 2;
        before[from]! += Math.max(0, topic.above - half);
        after[to]! += Math.max(0, topic.below - half);
      }
    }
    const titled = title && !isRow ? place.left + TITLE_INSET + title.w : 0;
    const end = topic ? place.right + BRACKET.topicGap + topic.inner + topic.outer : Math.max(place.right, titled);
    for (let i = from; i <= to; i++) {
      outer[i] = end;
      if (group.kind === 'boundary') inner[i] = -place.left + (isRow ? (title?.h ?? 0) : 0);
    }
    placed.set(group, place);
  }

  let y = 0;
  const tops: number[] = [];
  const bottoms: number[] = [];
  const middles = blocks.map(({ above, below }, i) => {
    const top = y + before[i]!;
    tops.push(top);
    bottoms.push(top + above + below);
    y = top + above + below + after[i]! + gap;
    return top + above;
  });
  return {
    height: blocks.length === 0 ? 0 : y - gap,
    inner: Math.max(0, ...inner),
    outer: Math.max(0, ...outer),
    middles,
    groups: groups.map(group => {
      const { left, right, top, bottom } = placed.get(group)!;
      return { left, right, top: tops[group.from]! - top, bottom: bottoms[group.to]! + bottom };
    }),
  };
}
