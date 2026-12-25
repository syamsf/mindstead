import type { Sheet, Topic } from '../xmind/types.ts';
import { isObject } from '../xmind/guards.ts';
import { summariesOf } from './groups.ts';
import { childrenOf, listOf, rawChildren, topicAt } from './path.ts';
import { attached, countHidden, isFolded } from './tree.ts';

/** A line of the outline. */
export interface OutlineRow {
  key: string;
  topic: Topic;
  /** 0 for the first line. */
  depth: number;
  kind: 'topic' | 'callout' | 'summary' | 'floating';
  /** How many topics are collapsed beneath it. */
  hiddenCount: number;
  canFold: boolean;
}

/**
 * What is in view of a sheet, or of the branch at `root`, from top to bottom: a topic, its callouts, and what is
 * beneath it, with each summary after the topics it is about. Floating topics come last.
 */
export function outlineRows(sheet: Sheet, root = 'r'): OutlineRow[] {
  const rows: OutlineRow[] = [];
  /** Those still to be listed, the next one last. */
  const open: { topic: unknown; key: string; depth: number; isStray: boolean }[] = [];
  const later = (topic: unknown, key: string, depth: number, isStray = false) => open.push({ topic, key, depth, isStray });
  if (root === 'r') rawChildren(sheet.rootTopic, 'detached').forEach((topic, i) => later(topic, `f${i}`, 0));
  open.reverse();
  later(topicAt(sheet, root), root, 0);

  while (open.length > 0) {
    const { topic, key, depth, isStray } = open.pop()!;
    if (!isObject(topic)) continue;
    const isClosed = key !== root && isFolded(topic);
    rows.push({
      key,
      topic,
      depth,
      kind: kindOf(key, isStray),
      hiddenCount: isClosed ? countHidden(topic) : 0,
      canFold: key !== root && attached(topic).length > 0,
    });
    for (const { step, topic: child, isStray: isLoose } of inOrder(topic, isClosed).reverse()) later(child, `${key}.${step}`, depth + 1, isLoose);
  }
  return rows;
}

function kindOf(key: string, isStray: boolean): OutlineRow['kind'] {
  const list = listOf(key);
  if (list === 'callout') return 'callout';
  if (list === 'summary') return isStray ? 'topic' : 'summary'; // the map shows them like ordinary topics too
  return /^f\d+$/.test(key) ? 'floating' : 'topic';
}

function inOrder(topic: Topic, isClosed: boolean): { step: string; topic: Topic; isStray: boolean }[] {
  const children = childrenOf(topic).map(child => ({ ...child, isStray: false }));
  const callouts = children.filter(({ list }) => list === 'callout');
  if (isClosed) return callouts;
  const summaries = children.filter(({ list }) => list === 'summary');
  const subtopics = children.filter(({ list }) => list === 'attached');
  if (summaries.length === 0) return [...callouts, ...subtopics];

  /** The last topic that each of them is about. */
  const ends = new Map(summariesOf(topic).map(({ key, to }) => [key, subtopics.findLast(({ step }) => Number(step) <= to)?.step]));
  const about = (child: { step: string }) => summaries.filter(({ step }) => ends.get(step) === child.step);
  const strays = summaries.filter(({ step }) => !ends.has(step)).map(child => ({ ...child, isStray: true }));
  return [...callouts, ...subtopics.flatMap(child => [child, ...about(child)]), ...strays];
}
