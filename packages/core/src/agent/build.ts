import { newId } from '../edit/id.ts';
import type { Day } from '../topic/content.ts';
import { canonicalMarker, isSingleMarker, MARKER_GROUPS, markerGroup } from '../topic/markers.ts';
import { isTopicKey } from '../topic/path.ts';
import { titleOf } from '../topic/tree.ts';
import type { Topic } from '../xmind/types.ts';
import { AgentError } from './error.ts';
import { counted, quoted } from './outline.ts';

/** Either `done`, or days and progress. Progress is from 0 to 100. Null takes a day away. */
export interface AgentTask {
  done?: boolean;
  start?: Day | null;
  due?: Day | null;
  progress?: number;
}

/** What a topic is to have. Null takes it away. */
export interface Contents {
  title?: string;
  note?: string | null;
  /** The complete list, as is that of markers. */
  labels?: string[] | null;
  markers?: string[] | null;
  task?: AgentTask | null;
  /** A web address, or a topic by its name or ref. */
  link?: string | null;
  color?: string | null;
  folded?: boolean;
}

export interface NewTopic extends Contents {
  /** 1 for the outermost. Each topic is beneath the last one before it with a lower level. */
  level: number;
  title: string;
  /** A word by which later changes name it. */
  ref?: string;
}

const MAX_LEVELS = 50;
const MAX_TOPICS = 5_000;

export interface Built {
  topics: Topic[];
  /** The id of each topic of the list. */
  ids: string[];
  /** From a ref to the id. */
  refs: Map<string, string>;
}

/** New topics with titles only, each with an id. The list is checked as a whole, except for links. */
export function buildTopics(list: NewTopic[]): Built {
  if (list.length === 0) throw new AgentError('There has to be at least one topic.');
  if (list.length > MAX_TOPICS) throw new AgentError(`These are ${counted(list.length, 'topic')}. At most ${counted(MAX_TOPICS, 'topic')} can be added at once.`);
  const top: Topic[] = [];
  const refs = new Map<string, string>();
  /** The last topic of each level so far, the outermost first. */
  const open: Topic[] = [];
  const ids = list.map(({ level, title, ref, ...contents }, i) => {
    const topic: Topic = { id: newId(), title };
    explained(`Topic ${i + 1} (${shortTitle(title)})`, () => {
      const deepest = Math.min(open.length + 1, MAX_LEVELS);
      if (!Number.isInteger(level) || level < 1) throw new AgentError('its level has to be a whole number from 1.');
      if (level > MAX_LEVELS) throw new AgentError(`at most ${MAX_LEVELS} levels can be added at once.`);
      if (level > deepest) throw new AgentError(i === 0 ? 'the first topic has to be at level 1.' : `level ${level} is too deep. After the topic before it, it can be level ${deepest} at most.`);
      if (ref !== undefined) {
        if (ref.trim() === '' || isTopicKey(ref)) throw new AgentError(`${quoted(ref)} cannot be a ref. Use a word of your own.`);
        if (refs.has(ref)) throw new AgentError(`the ref ${quoted(ref)} is there twice.`);
        refs.set(ref, topic.id!);
      }
      checkContents(contents);
      if (contents.folded && !((list[i + 1]?.level ?? 0) > level)) throw new AgentError('it cannot be folded, because there is nothing beneath it.');
    });
    open.length = level - 1;
    const parent = open.at(-1);
    if (parent) ((parent.children ??= {}).attached ??= []).push(topic);
    else top.push(topic);
    open.push(topic);
    return topic.id!;
  });
  return { topics: top, ids, refs };
}

/** Says what is wrong with these contents by themselves. `present` are the markers a topic has already, which can stay. */
export function checkContents({ labels, markers, task, color }: Contents, present: string[] = []): void {
  if (labels?.some(label => label.trim() === '')) throw new AgentError('a label cannot be empty.');
  const kept = new Set(present.map(canonicalMarker));
  const single = new Map<string, string>();
  for (const id of new Set(markers?.map(canonicalMarker))) {
    if (!kept.has(id) && !KNOWN.has(id)) throw new AgentError(`there is no marker ${quoted(id)}. ${similarMarkers(id)}`);
    if (!isSingleMarker(id)) continue;
    const other = single.get(markerGroup(id));
    if (other !== undefined && !(kept.has(id) && kept.has(other))) throw new AgentError(`a topic can have only one of the markers ${other} and ${id}.`);
    single.set(markerGroup(id), id);
  }
  if (typeof color === 'string' && !/^#[0-9a-f]{6}$/i.test(color)) throw new AgentError(`${quoted(color)} is not a color of the form #RRGGBB.`);
  if (task) checkTask(task);
}

function checkTask({ done, start, due, progress }: AgentTask): void {
  const isPlan = [start, due, progress].some(part => part !== undefined);
  if (isPlan === (done !== undefined)) throw new AgentError('a task needs either "done", or at least one of "start", "due" and "progress".');
  for (const day of [start, due]) if (typeof day === 'string' && !isDay(day)) throw new AgentError(`${quoted(day)} is not a day of the form 2027-03-15.`);
  if (progress !== undefined && !(progress >= 0 && progress <= 100)) throw new AgentError('the progress of a task is from 0 to 100.');
  checkOrder(start ?? null, due ?? null);
}

export function checkOrder(start: Day | null, due: Day | null): void {
  if (start !== null && due !== null && start > due) throw new AgentError(`the task cannot start when it is over: ${start} is after ${due}.`);
}

function isDay(text: string): boolean {
  if (!/^\d{4}-\d\d-\d\d$/.test(text) || text < '0001') return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

const KNOWN = new Set(MARKER_GROUPS.flatMap(({ markers }) => markers.map(({ id }) => id)));

function similarMarkers(id: string): string {
  const group = MARKER_GROUPS.toSorted((a, b) => b.id.length - a.id.length).find(each => id.toLowerCase().startsWith(each.id));
  if (group) return `Those of this kind are ${group.markers.map(marker => marker.id).join(', ')}.`;
  return `Each kind has several, and these are one of each: ${MARKER_GROUPS.map(({ markers }) => markers[0]!.id).join(', ')}.`;
}

/** Says where it was if an agent asked for something that is not possible. */
export function explained<T>(where: string, act: () => T): T {
  try {
    return act();
  } catch (error) {
    if (error instanceof AgentError) throw new AgentError(`${where}: ${error.message}`);
    throw error;
  }
}

/** For messages. */
export const shortTitle = (title: string) => quoted(title.length > 60 ? `${title.slice(0, 60)}…` : title);
export const titleFor = (topic: Topic | undefined) => shortTitle(titleOf(topic));
