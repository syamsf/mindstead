import { layoutSheet } from '../layout/sheet.ts';
import { visibleChildren, type Box } from '../layout/tree.ts';
import { resolveStyle, sheetBackground, type TopicStyle } from '../style/resolve.ts';
import { measureTopic, type MeasureText, type Rect, type TopicSize } from '../text/measure.ts';
import { rawChildren } from '../topic/path.ts';
import { attached, contentFlags, countDescendants, detached, isFolded, type ContentFlag, type TopicKind } from '../topic/tree.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { BADGE_LINE, badgeBox } from './draw.ts';
import { edgePath } from './edge.ts';

export type { Rect };

export interface SceneNode {
  /** Where the topic is in the file, see topic/path.ts. */
  key: string;
  topic: Topic;
  kind: TopicKind;
  box: Box;
  size: TopicSize;
  style: TopicStyle;
  flags: ContentFlag[];
  hasSubtopics: boolean;
  /** How many topics are hidden beneath this one because it is collapsed. */
  hiddenCount: number;
  /** Whether later siblings are drawn above earlier ones, as on the left of a clockwise map. */
  reversed: boolean;
}

export interface SceneEdge {
  key: string;
  d: string;
  color: string;
  width: number;
}

/** Everything needed to draw one sheet, with no further decisions about position or style. */
export interface Scene {
  background: string;
  nodes: SceneNode[];
  edges: SceneEdge[];
  bounds: Rect;
  unsupported: string[];
}

interface Draft extends Omit<SceneNode, 'box' | 'reversed'> {
  parent: Draft | null;
}

export function buildScene(sheet: Sheet, measure: MeasureText): Scene {
  const drafts = new Map<Topic, Draft>();

  function add(topic: Topic, key: string, kind: TopicKind, parent: Draft | null, styleParent: Draft | null, mainIndex: number): Draft {
    const style = resolveStyle(topic, {
      sheet,
      parent: styleParent?.style ?? null,
      parentKind: styleParent?.kind ?? null,
      kind,
      mainIndex,
    });
    const flags = contentFlags(topic, sheet);
    const size = measureTopic(topic, kind, style, flags.length, measure);
    const hiddenCount = isFolded(topic) ? countDescendants(topic) : 0;
    const draft: Draft = { key, topic, kind, size, style, flags, hasSubtopics: attached(topic).length > 0, hiddenCount, parent };
    drafts.set(topic, draft);
    const positions = positionsOf(topic, 'attached');
    for (const [i, child] of visibleChildren(topic).entries()) {
      const isMain = kind === 'central';
      const position = positions.get(child)!;
      add(child, `${key}.${position}`, isMain ? 'main' : 'sub', draft, draft, isMain ? i : mainIndex);
    }
    return draft;
  }

  const central = add(sheet.rootTopic, 'r', 'central', null, null, 0);
  const floating = positionsOf(sheet.rootTopic, 'detached');
  for (const topic of detached(sheet.rootTopic)) add(topic, `f${floating.get(topic)}`, 'floating', null, central, 0);

  const { boxes, unsupported, reversed } = layoutSheet(sheet, topic => drafts.get(topic)!.size);
  const nodes = new Map<Draft, SceneNode>();
  for (const draft of drafts.values()) {
    const { parent: _parent, ...node } = draft;
    nodes.set(draft, { ...node, box: boxes.get(draft.topic)!, reversed: reversed.has(draft.topic) });
  }

  const edges: SceneEdge[] = [];
  for (const [draft, to] of nodes) {
    if (!draft.parent) continue;
    const from = nodes.get(draft.parent)!;
    edges.push({ key: to.key, d: edgePath(from, to), color: to.style.incomingColor, width: from.style.lineWidth });
  }

  const all = [...nodes.values()];
  return { background: sheetBackground(sheet), nodes: all, edges, bounds: boundsOf(all), unsupported };
}

/** Each child's position in the file's own list, which may also hold entries that are not topics. */
function positionsOf(topic: Topic, kind: 'attached' | 'detached'): Map<unknown, number> {
  return new Map(rawChildren(topic, kind).map((child, i) => [child, i]));
}

function boundsOf(nodes: SceneNode[]): Rect {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  function include({ x, y, w, h }: Rect, border: number) {
    left = Math.min(left, x - border / 2);
    top = Math.min(top, y - border / 2);
    right = Math.max(right, x + w + border / 2);
    bottom = Math.max(bottom, y + h + border / 2);
  }
  for (const node of nodes) {
    include(node.box, node.style.borderWidth);
    if (node.hiddenCount > 0) include(badgeBox(node), BADGE_LINE);
    for (const { rect } of node.size.labels) include({ ...rect, x: node.box.x + rect.x, y: node.box.y + rect.y }, 1);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}
