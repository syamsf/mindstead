import { isObject, objectsIn } from '../xmind/guards.ts';
import type { Topic } from '../xmind/types.ts';

export const TASK_PROVIDER = 'org.xmind.ui.task';
export const EQUATION_PROVIDER = 'org.xmind.ui.mathJax';
export const DAY_MS = 86_400_000;

/** A calendar day such as '2027-03-15'. In files, days are moments in local time, as XMind writes them. */
export type Day = string;

export type Task =
  | { kind: 'check'; isDone: boolean }
  /** `progress` is from 0 to 1. */
  | { kind: 'plan'; progress: number; start: Day | null; due: Day | null };

export function labelsOf(topic: Topic): string[] {
  const labels: unknown = topic.labels;
  if (!Array.isArray(labels)) return [];
  return [...new Set(labels.filter((label): label is string => typeof label === 'string' && label.trim() !== ''))];
}

/** Marker ids such as 'priority-1', in the order of the file. */
export function markersOf(topic: Topic): string[] {
  const ids = objectsIn(topic.markers).map(marker => marker.markerId);
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && id !== ''))];
}

export interface TopicImage {
  /** The file in the zip, such as 'resources/a.png', or null if it is somewhere else. */
  name: string | null;
  /** The size on the map as the file has it. */
  width: number | null;
  height: number | null;
  isEquation: boolean;
}

export function imageOf(topic: Topic): TopicImage | null {
  const { image } = topic;
  if (!isObject(image)) return null;
  const size = (value: unknown) => (typeof value === 'number' && value >= 1 && value <= 4000 ? value : null);
  const name = typeof image.src === 'string' ? resourceIn(image.src) : null;
  return { name, width: size(image.width), height: size(image.height), isEquation: image.isMathJaxImage === true };
}

/** 'xap:resources/a.png' -> 'resources/a.png' */
export function resourceIn(address: string): string | null {
  return address.startsWith('xap:') ? address.slice(4) : null;
}

/** The LaTeX of the equation on a topic, or null if it has none. */
export function equationOf(topic: Topic): string | null {
  const content = objectsIn(topic.extensions).find(({ provider }) => provider === EQUATION_PROVIDER)?.content;
  const latex = isObject(content) ? content.content : content;
  return typeof latex === 'string' && latex.trim() !== '' ? latex : null;
}

/** The text of a note, without empty lines at its end. */
export function plainNote({ notes }: Topic): string {
  if (!isObject(notes)) return '';
  const { plain, html } = notes;
  if (isObject(plain) && typeof plain.content === 'string') return plain.content.trimEnd().replace(/\r\n?/g, '\n');
  const paragraphs = isObject(html) && isObject(html.content) ? objectsIn(html.content.paragraphs) : [];
  const lines = paragraphs.map(({ spans }) => objectsIn(spans).map(({ text }) => (typeof text === 'string' ? text : '')).join(''));
  return lines.join('\n').trimEnd();
}

/** The note, if it is shown on the map. Otherwise only an icon stands for it. */
export function shownNote(topic: Topic): string {
  return topic.notesDisplay === 'block' ? plainNote(topic) : '';
}

/** A task as the file has it, with moments in milliseconds. Whoever reads it turns them into days. */
export interface TaskContent {
  status?: string;
  start?: number;
  due?: number;
  duration?: number;
  progress?: number;
}

export function taskContentOf(topic: Topic): TaskContent | null {
  const content = objectsIn(topic.extensions).find(extension => extension.provider === TASK_PROVIDER)?.content;
  if (!isObject(content)) return null;
  const { status } = content;
  const numbers = (['start', 'due', 'duration', 'progress'] as const).filter(field => typeof content[field] === 'number');
  return { ...(typeof status === 'string' && { status }), ...Object.fromEntries(numbers.map(field => [field, content[field]])) };
}

export function taskOf(topic: Topic): Task | null {
  const content = taskContentOf(topic);
  return content && taskIn(content);
}

export function taskIn({ status, start, due, duration, progress }: TaskContent): Task | null {
  let [first, last] = [dayAt(start), dayAt(due)];
  const days = typeof duration === 'number' ? Math.max(1, Math.round(duration / DAY_MS)) : NaN;
  // One end can be missing, for example in maps from XMind's command line.
  if (first === null && last !== null) first = shiftDay(last, 1 - days);
  else if (last === null && first !== null) last = shiftDay(first, days - 1);

  if (first === null && last === null && typeof progress !== 'number') {
    return status === 'todo' || status === 'done' ? { kind: 'check', isDone: status === 'done' } : null;
  }
  const done = typeof progress === 'number' && progress > 0 ? Math.min(1, progress) : 0;
  return { kind: 'plan', progress: done, start: first, due: last };
}

/** How many days a task takes, with both the first and the last one. */
export function dayCount(start: Day, due: Day): number {
  return (utcOf(due) - utcOf(start)) / DAY_MS + 1;
}

/** The local day at a moment in milliseconds. */
export function dayAt(time: unknown): Day | null {
  if (typeof time !== 'number') return null;
  const date = new Date(time);
  return dayFrom(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The moment a day starts in local time, which is not always midnight where clocks change. */
export function startOf(day: Day): number {
  const [year, month, date] = partsOf(day);
  const start = new Date(2000, 0, 1);
  start.setFullYear(year, month - 1, date); // unlike the constructor, this takes years below 100 as they are
  return start.getTime();
}

/** The last second of a day in local time. */
export function endOf(day: Day): number {
  return new Date(startOf(day)).setHours(23, 59, 59, 0);
}

export function shiftDay(day: Day, days: number): Day | null {
  const date = new Date(utcOf(day) + days * DAY_MS);
  return dayFrom(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function dayFrom(year: number, month: number, date: number): Day | null {
  if (!(year >= 1 && year <= 9999)) return null; // also for dates that are not valid
  return [String(year).padStart(4, '0'), String(month + 1).padStart(2, '0'), String(date).padStart(2, '0')].join('-');
}

/** A moment on this day that is the same everywhere, for calculating with days. */
function utcOf(day: Day): number {
  const [year, month, date] = partsOf(day);
  return new Date(0).setUTCFullYear(year, month - 1, date);
}

function partsOf(day: Day): [number, number, number] {
  return day.split('-').map(Number) as [number, number, number];
}
