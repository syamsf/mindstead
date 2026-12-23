import { layoutSheet } from '../layout/sheet.ts';
import { visibleChildren, type Box } from '../layout/tree.ts';
import { resolveStyle, sheetBackground, type TopicStyle } from '../style/resolve.ts';
import { measureTopic, type MeasureText, type TopicSize } from '../text/measure.ts';
import { contentFlags, countDescendants, detached, isFolded, type ContentFlag, type TopicKind } from '../topic/tree.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { edgePath } from './edge.ts';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SceneNode {
  /** The topic's path: 'r' is central, 'r.0.2' its first child's third child, 'f1' the second floating topic. */
  key: string;
  topic: Topic;
  kind: TopicKind;
  box: Box;
  size: TopicSize;
  style: TopicStyle;
  flags: ContentFlag[];
  /** How many topics are hidden beneath this one because it is collapsed. */
  hiddenCount: number;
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

interface Draft extends Omit<SceneNode, 'box'> {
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
    const draft: Draft = { key, topic, kind, size, style, flags, hiddenCount, parent };
    drafts.set(topic, draft);
    for (const [i, child] of visibleChildren(topic).entries()) {
      const isMain = kind === 'central';
      add(child, `${key}.${i}`, isMain ? 'main' : 'sub', draft, draft, isMain ? i : mainIndex);
    }
    return draft;
  }

  const central = add(sheet.rootTopic, 'r', 'central', null, null, 0);
  for (const [i, topic] of detached(sheet.rootTopic).entries()) add(topic, `f${i}`, 'floating', null, central, 0);

  const { boxes, unsupported } = layoutSheet(sheet, topic => drafts.get(topic)!.size);
  const nodes = new Map<Draft, SceneNode>();
  for (const draft of drafts.values()) {
    const { parent: _parent, ...node } = draft;
    nodes.set(draft, { ...node, box: boxes.get(draft.topic)! });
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

function boundsOf(nodes: SceneNode[]): Rect {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { box, style } of nodes) {
    const half = style.borderWidth / 2;
    left = Math.min(left, box.x - half);
    top = Math.min(top, box.y - half);
    right = Math.max(right, box.x + box.w + half);
    bottom = Math.max(bottom, box.y + box.h + half);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}
