import { layoutSheet, type Substitute } from '../layout/sheet.ts';
import type { Point } from '../layout/below.ts';
import { titleBox, type Box } from '../layout/tree.ts';
import { resolveGroupStyle, resolveRelationshipStyle, sheetBackground, type GroupStyle, type TopicStyle } from '../style/resolve.ts';
import { styledTopics } from '../style/tree.ts';
import { measureGroupTitle, measureTopic, type ImageSizeOf, type MeasureText, type Rect, type TopicSize } from '../text/measure.ts';
import { attached, contentFlags, countHidden, isFolded, titleOf, type ContentFlag, type TopicKind } from '../topic/tree.ts';
import { boundariesOf, keysIn, partOf, relationshipsOf, summariesOf } from '../topic/groups.ts';
import { isObject } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { BADGE_LINE, badgeBox, badgeWidth } from './draw.ts';
import { edgePath, farSide, innerX, linePath } from './edge.ts';
import { placeRelationship, type SceneRelationship } from './relationship.ts';

export type { Rect, SceneRelationship };

export interface SceneNode {
  /** Where the topic is in the file, see topic/path.ts. */
  key: string;
  topic: Topic;
  kind: TopicKind;
  box: Box;
  size: TopicSize;
  style: TopicStyle;
  flags: ContentFlag[];
  /** Whether it has subtopics that can be hidden. Those of the topic in the center cannot. */
  canFold: boolean;
  /** How many topics are hidden beneath this one because it is collapsed. */
  hiddenCount: number;
  /** Whether later siblings are drawn above earlier ones, as on the left of a clockwise map. */
  reversed: boolean;
  /** What a callout points at. Other topics have none. */
  pointer: { x: number; y: number } | null;
}

/** A boundary around topics, or the bracket beside topics that are summed up. */
export interface SceneGroup {
  /** 'boundary:r.0:1' is the second entry of `boundaries` in the topic at r.0. A bracket on both sides of the map is there twice. */
  key: string;
  kind: 'boundary' | 'summary';
  /** The key of the topic that holds it. */
  topic: string;
  rect: Rect;
  title: Rect | null;
  /** The title as shown. */
  text: string;
  style: GroupStyle;
  side: Box['side'];
  /** Where a bracket points. */
  faces: Box['side'] | 'down';
  /** The key of the topic a bracket leads to. */
  leadsTo: string | null;
  /** The keys of the topics it is around, each with everything beneath it. */
  members: string[];
}

export interface SceneEdge {
  /** The key of the topic it leads to, or 'axis:r.0' for the part of an axis that leads to that topic. */
  key: string;
  /** The topic it leads to. */
  to: string;
  d: string;
  color: string;
  width: number;
}

/** Everything needed to draw one sheet or one of its branches, with no further decisions about position or style. */
export interface Scene {
  /** The key of the topic in the center. */
  root: string;
  background: string;
  nodes: SceneNode[];
  edges: SceneEdge[];
  /** Those further back come first. */
  groups: SceneGroup[];
  /** Those with both ends in view. */
  relationships: SceneRelationship[];
  bounds: Rect;
  /** Layouts that are drawn as another one. */
  unsupported: Substitute[];
}

/** With another `root`, only that topic and what is beneath it, looking the same as in the whole map. */
export function buildScene(sheet: Sheet, measure: MeasureText, root = 'r', imageSizeOf?: ImageSizeOf): Scene {
  const styles = styledTopics(sheet, root);
  const relationships = relationshipsOf(sheet);
  const cutOff = endsAlone(relationships, new Map(styles.map(({ key, topic }) => [key, topic])));
  const topics = styles.map(styled => {
    const { topic, kind, style } = styled;
    const flags = contentFlags(topic, cutOff.has(styled.key));
    const hiddenCount = styled.key !== root && isFolded(topic) ? countHidden(topic) : 0;
    return { ...styled, flags, hiddenCount, size: measureTopic(topic, kind, style, flags.length, measure, imageSizeOf) };
  });
  const sizes = new Map(topics.map(({ topic, size, hiddenCount }) => [topic, { ...size, badge: hiddenCount > 0 ? badgeWidth(hiddenCount) : 0 }]));
  const looks = new Map<unknown, { style: GroupStyle; title: ReturnType<typeof measureGroupTitle> }>();
  const lookOf = (topic: Topic, kind: 'boundary' | 'summary', index: number) => {
    const entry = ((kind === 'boundary' ? topic.boundaries : topic.summaries) as Pick<Topic, 'title' | 'style'>[])[index]!;
    let look = looks.get(entry);
    if (!look) {
      const style = resolveGroupStyle(sheet, kind, entry.style);
      looks.set(entry, (look = { style, title: kind === 'boundary' ? measureGroupTitle(titleOf(entry), style, measure) : null }));
    }
    return look;
  };
  const layout = layoutSheet(sheet, topic => sizes.get(topic)!, root, (topic, index) => lookOf(topic, 'boundary', index).title);
  const { boxes, unsupported, reversed, tips } = layout;

  const nodes = new Map<string, SceneNode>();
  const edges: SceneEdge[] = [];
  const ends = new Map<string, Point>();
  const sharing = new Map<string, { edge: SceneEdge; way: number }[]>();
  for (const { parentKey, ...topic } of topics) {
    const node: SceneNode = {
      ...topic,
      box: boxes.get(topic.topic)!,
      canFold: topic.key !== root && attached(topic.topic).length > 0,
      reversed: reversed.has(topic.topic),
      pointer: tips.get(topic.topic) ?? null,
    };
    nodes.set(node.key, node);
    const parent = parentKey === null ? undefined : nodes.get(parentKey);
    const isInTree = node.kind !== 'summary' && node.kind !== 'callout'; // those have a bracket or a pointer
    if (!parent || !isInTree) continue;
    if (parent.box.flow === 'axis' || parent.box.flow === 'ribs') {
      // One after the other, each from where the one before ended.
      const isRib = parent.box.flow === 'ribs';
      const from = isRib ? (ends.get(parent.key) ?? farSide(parent)) : node.box.joint!;
      const to = isRib ? node.box.joint! : { x: innerX(node), y: from.y };
      edges.push({ key: `axis:${node.key}`, to: node.key, d: linePath(from, to), color: parent.style.lineColor, width: parent.style.lineWidth });
      ends.set(parent.key, to);
      if (!isRib) continue;
    }
    const edge = { key: node.key, to: node.key, d: edgePath(parent, node), color: node.style.incomingColor, width: parent.style.lineWidth };
    const { box } = node;
    const isRow = parent.box.flow === 'row';
    if (!isRow && parent.box.flow !== 'list') {
      edges.push(edge);
      continue;
    }
    const way = isRow ? Math.abs(box.x + box.w / 2 - box.joint!.x) : box.y - box.joint!.y;
    if (!sharing.has(parent.key)) sharing.set(parent.key, []);
    sharing.get(parent.key)!.push({ edge, way });
  }

  // Where several lines share a way, the first to leave it is in front, so that each part has the color of what is next.
  for (const lines of sharing.values()) edges.push(...lines.sort((a, b) => b.way - a.way).map(({ edge }) => edge));

  const all = [...nodes.values()];
  const keys = new Map(all.map(({ topic, key }) => [topic, key]));
  const groups = layout.groups.map(({ kind, owner, index, rect, title, side, faces }): SceneGroup => {
    const [key, look] = [keys.get(owner)!, lookOf(owner, kind, index)];
    const summary = kind === 'summary' ? summariesOf(owner).find(each => each.index === index) : undefined;
    const leadsTo = summary === undefined ? null : `${key}.${summary.key}`;
    const range = summary ?? boundariesOf(owner).find(each => each.index === index);
    const members = range ? keysIn(key, range) : [key];
    return { key: `${kind}:${key}:${index}`, kind, topic: key, rect, title, text: look.title?.text ?? '', style: look.style, side, faces, leadsTo, members };
  });

  const endAt = (key: string | null) => {
    const node = key === null ? undefined : nodes.get(key);
    const group = groups.find(each => each.kind === 'boundary' && each.key === key);
    return node ? { key: node.key, rect: node.box, side: node.kind === 'central' ? null : node.box.side } : group && { key: group.key, rect: group.rect, side: group.side };
  };
  const lines = relationships.flatMap(({ index, from, to }) => {
    const [start, end] = [endAt(from), endAt(to)];
    const entry = sheet.relationships![index] as Topic;
    if (!start || !end) return [];
    return [placeRelationship(`relationship:${index}`, start, end, bendsOf(entry.controlPoints), titleOf(entry), resolveRelationshipStyle(sheet, entry.style), measure)];
  });
  return { root, background: sheetBackground(sheet), nodes: all, edges, groups, relationships: lines, bounds: boundsOf(all, groups, lines), unsupported };
}

/** The keys of the topics in view from which a relationship leads to something that is not. */
function endsAlone(relationships: ReturnType<typeof relationshipsOf>, shown: Map<string, Topic>): Set<string | null> {
  function isShown(key: string | null): boolean {
    const part = key === null ? null : partOf(key);
    if (part?.kind !== 'boundary') return key !== null && shown.has(key);
    const owner = shown.get(part.topic);
    if (!owner) return false;
    const boundary = boundariesOf(owner).find(({ index }) => index === part.index);
    return !boundary || keysIn(part.topic, boundary).some(each => shown.has(each));
  }
  return new Set(relationships.flatMap(({ from, to }) => (isShown(from) === isShown(to) ? [] : [isShown(from) ? from : to])));
}

/** Bends are kept as `{ '0': { x, y }, '1': { x, y } }`, seen from the center of each end. Other forms are not understood. */
function bendsOf(value: unknown): [Rect | null, Rect | null] {
  const bend = (which: '0' | '1') => {
    const point = isObject(value) ? value[which] : undefined;
    return isObject(point) && Number.isFinite(point.x) && Number.isFinite(point.y) ? (point as unknown as Rect) : null;
  };
  return [bend('0'), bend('1')];
}

/** Where the title of a boundary goes if it is this one, in full. */
export function groupTitleBox({ rect, style, side }: SceneGroup, title: string, measure: MeasureText): Rect {
  return titleBox(rect, measureGroupTitle(title, style, measure, Infinity) ?? measureGroupTitle('M', style, measure)!, side);
}

export function boundsOf(nodes: SceneNode[], groups: SceneGroup[], relationships: SceneRelationship[]): Rect {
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
    if (node.pointer) include({ ...node.pointer, w: 0, h: 0 }, 0);
    for (const { rect } of node.size.labels) include({ ...rect, x: node.box.x + rect.x, y: node.box.y + rect.y }, 1);
  }
  for (const { rect, title, style } of groups) {
    include(rect, style.width);
    if (title) include(title, 0);
  }
  for (const line of relationships) include(line.bounds, 0);
  return { x: left, y: top, w: right - left, h: bottom - top };
}
