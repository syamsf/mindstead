import { visibleChildren } from '../layout/tree.ts';
import { indexIn, parentKey, rawChildren, topicAt } from '../topic/path.ts';
import { attached, detached, type TopicKind } from '../topic/tree.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { resolveStyle, type StyleContext, type TopicStyle } from './resolve.ts';

export interface StyledTopic {
  key: string;
  topic: Topic;
  kind: TopicKind;
  style: TopicStyle;
  /** Null for the central topic and for floating ones. */
  parentKey: string | null;
}

/** With what its subtopics need to know. */
interface Styled extends StyledTopic {
  mainIndex: number;
}

/** The topic at `root` and everything beneath it, parents first. For the central topic, floating topics follow. */
export function styledTopics(sheet: Sheet, root = 'r', includesHidden = false): StyledTopic[] {
  const found: Styled[] = [];
  function walk(parent: Styled) {
    found.push(parent);
    const { topic } = parent;
    // The topic everything starts from shows its subtopics even when it is collapsed.
    const children = includesHidden || (parent.key === root && root !== 'r') ? attached(topic) : visibleChildren(topic);
    const positions = positionsOf(topic, 'attached');
    for (const [i, child] of children.entries()) walk(childOf(sheet, parent, child, positions.get(child)!, i));
  }
  const start = stylesTo(sheet, root)?.at(-1);
  if (!start) return [];
  walk(start);
  if (root === 'r') {
    const positions = positionsOf(sheet.rootTopic, 'detached');
    for (const topic of detached(sheet.rootTopic)) walk(floating(sheet, start, topic, positions.get(topic)!));
  }
  return found;
}

export function styledAt(sheet: Sheet, key: string): StyledTopic | null {
  return stylesTo(sheet, key)?.at(-1) ?? null;
}

/** What decides a topic's style besides the topic itself. */
export function contextAt(sheet: Sheet, key: string): StyleContext | null {
  const styles = stylesTo(sheet, key);
  const own = styles?.at(-1);
  if (!styles || !own) return null;
  const parent = styles.at(-2) ?? null;
  return { sheet, parent: parent?.style ?? null, parentKind: parent?.kind ?? null, kind: own.kind, mainIndex: own.mainIndex };
}

/** Everything whose style plays a part in that of the topic at `key`, which comes last. */
function stylesTo(sheet: Sheet, key: string): Styled[] | null {
  if (!topicAt(sheet, key)) return null;
  const context: StyleContext = { sheet, parent: null, parentKind: null, kind: 'central', mainIndex: 0 };
  const styles: Styled[] = [
    { key: 'r', topic: sheet.rootTopic, kind: 'central', style: resolveStyle(sheet.rootTopic, context), parentKey: null, mainIndex: 0 },
  ];
  const keys: string[] = [];
  for (let at: string | null = key; at !== null; at = parentKey(at)) keys.unshift(at);
  for (const next of keys) {
    if (next === 'r') continue;
    const [topic, before] = [topicAt(sheet, next)!, styles.at(-1)!];
    if (parentKey(next) === null) styles.push(floating(sheet, before, topic, indexIn(next)));
    else styles.push(childOf(sheet, before, topic, indexIn(next), attached(before.topic).indexOf(topic)));
  }
  return styles;
}

/** `index` counts topics only, while `position` counts every entry in the file's list. */
function childOf(sheet: Sheet, parent: Styled, topic: Topic, position: number, index: number): Styled {
  const isMain = parent.kind === 'central';
  const [kind, mainIndex]: [TopicKind, number] = isMain ? ['main', index] : ['sub', parent.mainIndex];
  const style = resolveStyle(topic, { sheet, parent: parent.style, parentKind: parent.kind, kind, mainIndex });
  return { key: `${parent.key}.${position}`, topic, kind, style, parentKey: parent.key, mainIndex };
}

function floating(sheet: Sheet, central: Styled, topic: Topic, position: number): Styled {
  const style = resolveStyle(topic, { sheet, parent: central.style, parentKind: 'central', kind: 'floating', mainIndex: 0 });
  return { key: `f${position}`, topic, kind: 'floating', style, parentKey: null, mainIndex: 0 };
}

/** Each child's position in the file's own list, which may also hold entries that are not topics. */
function positionsOf(topic: Topic, kind: 'attached' | 'detached'): Map<unknown, number> {
  return new Map(rawChildren(topic, kind).map((child, i) => [child, i]));
}
