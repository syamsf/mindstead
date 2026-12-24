import { boundariesOf, masterBoundariesOf, partOf, summariesOf, type Range } from '../topic/groups.ts';
import { indexIn, keyOfId, listOf, outermost, parentKey, rawChildren, replaceTopic, topicAt } from '../topic/path.ts';
import { titleOf } from '../topic/tree.ts';
import { isObject } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { withoutDeadRelationships } from './arrange.ts';
import { LINE_END, onOneLine } from './clip.ts';
import { newId } from './id.ts';
import { propertiesFor, withChanges } from './style.ts';
import { setTitle, type Edit } from './topics.ts';

/** Null means: as the theme says. */
export interface PartPatch {
  color?: string | null;
  width?: number | null;
  dash?: 'solid' | 'dash' | 'dot' | null;
  /** Boundaries only. */
  fill?: string | 'none' | null;
  /** Of its title. */
  textColor?: string | null;
}

/** Puts a boundary around these topics, one for each run of neighbors. Other topics than subtopics get one of their own. */
export function addBoundary(sheet: Sheet, keys: string[]): Edit | null {
  const topics = outermost(keys.filter(key => topicAt(sheet, key)));
  let next = sheet;
  let added: string | null = null;
  function add(key: string, range: string) {
    const boundaries = listIn(topicAt(next, key)!.boundaries);
    added = `boundary:${key}:${boundaries.length}`;
    next = replaceTopic(next, key, topic => ({ ...topic, boundaries: [...boundaries, { id: newId(), range }] }));
  }
  for (const key of topics.filter(isApart)) {
    if (masterBoundariesOf(topicAt(sheet, key)!).length === 0) add(key, 'master');
  }
  for (const { parent, from, to } of runsOf(sheet, topics)) {
    const isThere = boundariesOf(topicAt(sheet, parent)!).some(other => other.from === from && other.to === to);
    if (!isThere) add(parent, `(${from},${to})`);
  }
  return added === null ? null : { sheet: next, selection: [added] };
}

/** Sums up these topics, once for each run of neighbors. */
export function addSummary(sheet: Sheet, keys: string[]): Edit | null {
  let next = sheet;
  const selection: string[] = [];
  for (const { parent: key, from, to } of runsOf(sheet, outermost(keys.filter(each => topicAt(sheet, each))))) {
    const parent = topicAt(next, key)!;
    if (summariesOf(parent).some(other => other.from === from && other.to === to)) continue;
    const topics = rawChildren(parent, 'summary') as Topic[];
    const topic: Topic = { id: newId(), title: 'Summary' };
    const summaries = [...listIn(parent.summaries), { id: newId(), range: `(${from},${to})`, topicId: topic.id }];
    next = replaceTopic(next, key, () => ({ ...parent, summaries, children: { ...parent.children, summary: [...topics, topic] } }));
    selection.push(`${key}.s${topics.length}`);
  }
  return selection.length === 0 ? null : { sheet: next, selection };
}

/** Joins two topics with a line from the first to the second. */
export function relate(sheet: Sheet, from: string, to: string): Edit | null {
  if (from === to || !topicAt(sheet, from) || !topicAt(sheet, to)) return null;
  let next = sheet;
  const [end1Id, end2Id] = [from, to].map(key => {
    const { id } = topicAt(next, key)!;
    // An id that is there twice leads to the first topic with it.
    if (id !== undefined && keyOfId(next, id) === key) return id;
    const own = newId();
    next = replaceTopic(next, key, topic => ({ ...topic, id: own }));
    return own;
  });
  const relationships = listIn(sheet.relationships);
  next = { ...next, relationships: [...relationships, { id: newId(), end1Id, end2Id }] };
  return { sheet: next, selection: [`relationship:${relationships.length}`] };
}

/** Whether a topic is not one of several in a row: the central one, floating ones, summary topics and callouts. */
const isApart = (key: string) => parentKey(key) === null || listOf(key) !== 'attached';

/** The subtopics among these, as ranges of neighbors. The keys are in file order. */
function runsOf(sheet: Sheet, keys: string[]): (Range & { parent: string })[] {
  const runs: (Range & { parent: string })[] = [];
  for (const key of keys.filter(each => !isApart(each))) {
    const [parent, index] = [parentKey(key)!, indexIn(key)];
    // Those of another parent can lie between two subtopics only if they are beneath the first.
    const run = runs.findLast(each => each.parent === parent);
    const isNext = run && !rawChildren(topicAt(sheet, parent)!).slice(run.to + 1, index).some(isObject);
    if (isNext) run.to = index;
    else runs.push({ parent, from: index, to: index });
  }
  return runs;
}

const listIn = (list: unknown): unknown[] => (Array.isArray(list) ? list : []);
type Entry = Record<string, unknown>;

function partAt(sheet: Sheet, key: string): Entry | undefined {
  const part = partOf(key);
  if (!part) return undefined;
  const entry = listIn(part.kind === 'boundary' ? topicAt(sheet, part.topic)?.boundaries : sheet.relationships)[part.index];
  return isObject(entry) ? entry : undefined;
}

/** The title of a topic, a boundary or a relationship. */
export function titleAt(sheet: Sheet, key: string): string {
  return titleOf(partOf(key) ? (partAt(sheet, key) as Topic | undefined) : topicAt(sheet, key));
}

export function setTitleAt(sheet: Sheet, key: string, title: string): Edit | null {
  return (partOf(key) ? setPartTitle : setTitle)(sheet, key, title);
}

/** Changes one boundary or relationship, or takes it out if `change` gives null. Null if there is none, or it stays the same. */
function changePart(sheet: Sheet, key: string, change: (entry: Entry) => Entry | null): Sheet | null {
  const [part, entry] = [partOf(key), partAt(sheet, key)];
  if (!part || !entry) return null;
  const list = listIn(part.kind === 'boundary' ? topicAt(sheet, part.topic)!.boundaries : sheet.relationships);
  const changed = change(entry);
  if (changed === entry) return null;
  const next = changed === null ? list.toSpliced(part.index, 1) : list.with(part.index, changed);
  if (part.kind === 'relationship') return { ...sheet, relationships: next };
  return replaceTopic(sheet, part.topic, ({ boundaries: _, ...topic }) => (next.length > 0 ? { ...topic, boundaries: next } : topic));
}

/** An empty title takes it away. */
export function setPartTitle(sheet: Sheet, part: string, title: string): Edit | null {
  // A boundary has one line for it, and a relationship as many as are needed.
  const inLines = () => title.split(LINE_END).map(line => line.trim()).join('\n').trim();
  const text = partOf(part)?.kind === 'relationship' ? inLines() : onOneLine(title).trim();
  const next = changePart(sheet, part, entry => {
    if (titleOf(entry as Topic) === text) return entry;
    const { title: _, attributedTitle: _styled, ...rest } = entry;
    return text === '' ? rest : { ...rest, title: text };
  });
  return next && { sheet: next, selection: [part] };
}

export function setPartStyle(sheet: Sheet, part: string, patch: PartPatch): Edit | null {
  const next = changePart(sheet, part, entry => styled(entry, patch));
  return next && { sheet: next, selection: [part] };
}

/** Changes the bracket that leads to a summary topic. */
export function setBracketStyle(sheet: Sheet, summaryKey: string, patch: Pick<PartPatch, 'color' | 'width'>): Edit | null {
  const above = parentKey(summaryKey);
  const parent = above === null ? undefined : topicAt(sheet, above);
  const summary = parent && summariesOf(parent).find(({ key }) => `${above}.${key}` === summaryKey);
  if (!summary) return null;
  const summaries = listIn(parent.summaries);
  const old = summaries[summary.index] as Entry;
  const changed = styled(old, patch);
  if (changed === old) return null;
  return { sheet: replaceTopic(sheet, above!, topic => ({ ...topic, summaries: summaries.with(summary.index, changed) })), selection: [summaryKey] };
}

function styled(entry: Entry, { color, width, dash, fill, textColor }: PartPatch): Entry {
  const changes = propertiesFor({ fill, textColor, lineColor: color, lineWidth: width, dash });
  return withChanges(entry as Topic, changes) as Entry;
}

/** Takes away a boundary or relationship. The topics stay, and nothing is selected, so that pressing Delete twice does not delete them. */
export function removePart(sheet: Sheet, part: string): Edit | null {
  const next = changePart(sheet, part, () => null);
  return next && { sheet: withoutDeadRelationships(sheet, next), selection: [] };
}
