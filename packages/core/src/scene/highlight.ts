import { labelsOf, markersOf, taskOf } from '../topic/content.ts';
import { canonicalMarker, MARKER_GROUPS } from '../topic/markers.ts';
import { childrenOf, parentKey } from '../topic/path.ts';
import { allTopics } from '../topic/tree.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import type { Scene } from './build.ts';
import type { Drawn } from './draw.ts';

/** Something that topics can be highlighted by. */
export type Trait = `label:${string}` | `marker:${string}` | 'task:todo' | 'task:doing' | 'task:done';

/** The opacity of topics that are not highlighted, and of the lines leading to them. */
export const FADED = 0.2;

function traitsOf(topic: Topic): Trait[] {
  const task = taskOf(topic);
  const progress = task?.kind === 'check' ? Number(task.isDone) : task?.progress;
  const state: Trait[] = progress === undefined ? [] : [progress === 0 ? 'task:todo' : progress === 1 ? 'task:done' : 'task:doing'];
  const markers = new Set(markersOf(topic).map(canonicalMarker));
  return [...state, ...[...markers].map(id => `marker:${id}` as const), ...labelsOf(topic).map(label => `label:${label}` as const)];
}

const FIRST: Trait[] = [
  'task:todo',
  'task:doing',
  'task:done',
  ...MARKER_GROUPS.flatMap(({ markers }) => markers.map(({ id }) => `marker:${id}` as const)),
];

/** All that the topics of this sheet, or of the branch at `root`, have, and how many have it: tasks, then markers in the order of the picker, then labels by name. */
export function traitsOn(sheet: Sheet, root = 'r'): { trait: Trait; count: number }[] {
  const counts = new Map<Trait, number>();
  for (const trait of allTopics(sheet, root).flatMap(traitsOf)) counts.set(trait, (counts.get(trait) ?? 0) + 1);
  const known = FIRST.filter(trait => counts.has(trait));
  const others = [...counts.keys()].filter(trait => !known.includes(trait));
  const [markers, labels] = [others.filter(trait => trait.startsWith('marker:')), others.filter(trait => trait.startsWith('label:'))];
  const byName = (a: string, b: string) => a.localeCompare(b, 'en');
  return [...known, ...markers.sort(byName), ...labels.sort(byName)].map(trait => ({ trait, count: counts.get(trait)! }));
}

export interface Highlight {
  /** Keys of the topics that have none of the chosen traits, and of the groups and relationships that belong to them. */
  faded: Set<string>;
  /** Keys of collapsed topics that hide one with a chosen trait. */
  holding: Set<string>;
}

export function highlight(scene: Scene, traits: Trait[]): Highlight | null {
  if (traits.length === 0) return null;
  const chosen = new Set(traits);
  const matches = (topic: Topic) => traitsOf(topic).some(trait => chosen.has(trait));
  const result: Highlight = { faded: new Set(), holding: new Set() };
  for (const { key, topic, hiddenCount } of scene.nodes) {
    if (!matches(topic)) result.faded.add(key);
    if (hiddenCount > 0 && beneath(topic).some(matches)) result.holding.add(key);
  }
  // Everything that a topic with a match is beneath.
  const around = new Set<string>();
  for (const { key } of scene.nodes) {
    if (result.faded.has(key)) continue;
    for (let at: string | null = key; at !== null && !around.has(at); at = parentKey(at)) around.add(at);
  }
  for (const { key, members, leadsTo } of scene.groups) {
    const hasMatch = members.some(member => around.has(member)) || (leadsTo !== null && !result.faded.has(leadsTo));
    if (!hasMatch) result.faded.add(key);
  }
  // The axis leads on to all that come later.
  const isPastLast = new Map<string, boolean>();
  for (const { key, to } of scene.edges.toReversed()) {
    if (!key.startsWith('axis:')) continue;
    const parent = parentKey(to)!;
    const isFaded = result.faded.has(to) && (isPastLast.get(parent) ?? true);
    isPastLast.set(parent, isFaded);
    if (isFaded) result.faded.add(key);
  }
  for (const { key, from, to } of scene.relationships) if (result.faded.has(from) || result.faded.has(to)) result.faded.add(key);
  return result;
}

/** These shapes of what has this key, faded if it is. */
export function fade(highlight: Highlight | null, key: string, shapes: Drawn[]): Drawn[] {
  return shapes.length > 0 && highlight?.faded.has(key) ? [{ tag: 'g', attributes: { opacity: FADED }, children: shapes }] : shapes;
}

/** What a collapsed topic hides. */
function beneath(topic: Topic): Topic[] {
  const found = childrenOf(topic).flatMap(child => (child.list === 'callout' ? [] : [child.topic]));
  for (const child of found) found.push(...childrenOf(child).map(each => each.topic)); // the list grows while it is walked
  return found;
}
