import { layoutSheet } from '../layout/sheet.ts';
import type { Box } from '../layout/tree.ts';
import { sheetBackground, type TopicStyle } from '../style/resolve.ts';
import { styledTopics } from '../style/tree.ts';
import { measureTopic, type MeasureText, type Rect, type TopicSize } from '../text/measure.ts';
import { attached, contentFlags, countDescendants, isFolded, type ContentFlag, type TopicKind } from '../topic/tree.ts';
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

export function buildScene(sheet: Sheet, measure: MeasureText): Scene {
  const topics = styledTopics(sheet).map(styled => {
    const { topic, kind, style } = styled;
    const flags = contentFlags(topic, sheet);
    const hiddenCount = isFolded(topic) ? countDescendants(topic) : 0;
    return { ...styled, flags, hiddenCount, size: measureTopic(topic, kind, style, flags.length, measure) };
  });
  const sizes = new Map(topics.map(({ topic, size }) => [topic, size]));
  const { boxes, unsupported, reversed } = layoutSheet(sheet, topic => sizes.get(topic)!);

  const nodes = new Map<string, SceneNode>();
  const edges: SceneEdge[] = [];
  for (const { parentKey, ...topic } of topics) {
    const node: SceneNode = {
      ...topic,
      box: boxes.get(topic.topic)!,
      hasSubtopics: attached(topic.topic).length > 0,
      reversed: reversed.has(topic.topic),
    };
    nodes.set(node.key, node);
    const parent = parentKey === null ? undefined : nodes.get(parentKey);
    if (parent) edges.push({ key: node.key, d: edgePath(parent, node), color: node.style.incomingColor, width: parent.style.lineWidth });
  }

  const all = [...nodes.values()];
  return { background: sheetBackground(sheet), nodes: all, edges, bounds: boundsOf(all), unsupported };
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
