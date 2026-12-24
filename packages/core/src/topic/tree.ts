import { isObject, objectsIn } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { shownNote } from './content.ts';
import { childrenOf, topicAt } from './path.ts';

export type TopicKind = 'central' | 'main' | 'sub' | 'floating' | 'summary' | 'callout';

/** Contents a topic has that are not drawn in full yet, in display order. */
export type ContentFlag =
  | 'note'
  | 'link'
  | 'attachment'
  | 'relationship'
  | 'audio';

export function attached(topic: Topic): Topic[] {
  return objectsIn(topic.children?.attached) as Topic[];
}

export function detached(topic: Topic): Topic[] {
  return objectsIn(topic.children?.detached) as Topic[];
}

export function isFolded(topic: Topic): boolean {
  return topic.branch === 'folded' && attached(topic).length > 0;
}

/** A file can hold anything as a title. What is not text counts as none. */
export function titleOf(topic: Topic | null | undefined): string {
  return typeof topic?.title === 'string' ? topic.title : '';
}

/** Every topic of the sheet, or of the branch at `root`, also collapsed ones. */
export function allTopics(sheet: Sheet, root = 'r'): Topic[] {
  const start = topicAt(sheet, root);
  if (!start) return [];
  const found = root === 'r' ? [start, ...detached(start)] : [start];
  for (const topic of found) found.push(...childrenOf(topic).map(child => child.topic)); // the list grows while it is walked
  return found;
}

/** How many topics a collapsed topic hides. Its own callouts stay in view. */
export function countHidden(topic: Topic): number {
  const countAll = ({ topic }: { topic: Topic }): number => childrenOf(topic).reduce((sum, child) => sum + countAll(child), 1);
  return childrenOf(topic).reduce((sum, child) => sum + (child.list === 'callout' ? 0 : countAll(child)), 0);
}

export function contentFlags(topic: Topic, sheet: Sheet): ContentFlag[] {
  const href = typeof topic.href === 'string' ? topic.href : '';
  const isAttachment = href.startsWith('xap:');
  const hasExtension = (provider: string) => objectsIn(topic.extensions).some(e => e.provider === provider);
  const isLinked = (end: unknown) => topic.id !== undefined && end === topic.id;

  const present: Record<ContentFlag, boolean> = {
    note: hasNote(topic.notes) && shownNote(topic) === '',
    link: href !== '' && !isAttachment,
    attachment: isAttachment,
    relationship: objectsIn(sheet.relationships).some(r => isLinked(r.end1Id) || isLinked(r.end2Id)),
    audio: hasExtension('org.xmind.ui.audionotes'),
  };
  return (Object.keys(present) as ContentFlag[]).filter(flag => present[flag]);
}

function hasNote(notes: unknown): boolean {
  if (!isObject(notes)) return false;
  return [notes.plain, notes.realHTML, notes.html].some(part => isObject(part) && Boolean(part.content));
}
