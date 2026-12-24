import { childrenInTree } from '../layout/tree.ts';
import { childrenOf, indexIn, parentKey, rawChildren, topicAt } from '../topic/path.ts';
import { detached, isFolded, type TopicKind } from '../topic/tree.ts';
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
  const start = stylesTo(sheet, root)?.at(-1);
  if (!start) return found;
  /** Those still to be looked at, the next one last. A list, because topics can be nested deeper than functions can. */
  const open: Styled[] = [];
  if (root === 'r') {
    const positions = new Map(rawChildren(sheet.rootTopic, 'detached').map((child, i) => [child, i]));
    open.push(...detached(sheet.rootTopic).map(topic => floating(sheet, start, topic, positions.get(topic)!)).reverse());
  }
  open.push(start);
  while (open.length > 0) {
    const parent = open.pop()!;
    found.push(parent);
    const { topic } = parent;
    // The topic everything starts from shows its subtopics even when it is collapsed.
    const hidesChildren = !includesHidden && !(parent.key === root && root !== 'r') && isFolded(topic);
    const inTree = new Map(childrenInTree(topic).map((child, i) => [child, i]));
    const [branches, others] = [[] as Styled[], [] as Styled[]];
    for (const { step, list, topic: child } of childrenOf(topic)) {
      if (hidesChildren && list !== 'callout') continue; // callouts belong to the topic itself
      (inTree.has(child) ? branches : others).push(childOf(sheet, parent, child, step, inTree.get(child) ?? null));
    }
    for (const child of [...branches, ...others].reverse()) open.push(child);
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
    else {
      const index = childrenInTree(before.topic).indexOf(topic);
      styles.push(childOf(sheet, before, topic, next.slice(next.lastIndexOf('.') + 1), index === -1 ? null : index));
    }
  }
  return styles;
}

/** `step` is the last part of the key. `index` is the place among the subtopics that lines lead to, or null for other topics. */
function childOf(sheet: Sheet, parent: Styled, topic: Topic, step: string, index: number | null): Styled {
  const kind: TopicKind = index === null ? (step.startsWith('c') ? 'callout' : 'summary') : parent.kind === 'central' ? 'main' : 'sub';
  const mainIndex = kind === 'main' ? index! : parent.mainIndex;
  const style = resolveStyle(topic, { sheet, parent: parent.style, parentKind: parent.kind, kind, mainIndex });
  return { key: `${parent.key}.${step}`, topic, kind, style, parentKey: parent.key, mainIndex };
}

function floating(sheet: Sheet, central: Styled, topic: Topic, position: number): Styled {
  const style = resolveStyle(topic, { sheet, parent: central.style, parentKind: 'central', kind: 'floating', mainIndex: 0 });
  return { key: `f${position}`, topic, kind: 'floating', style, parentKey: null, mainIndex: 0 };
}
