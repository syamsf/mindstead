import { attachmentOf } from '../edit/images.ts';
import { parseColor } from '../style/color.ts';
import { propertiesOf } from '../style/resolve.ts';
import { themeOf } from '../style/themes.ts';
import { unified } from '../text/runs.ts';
import { equationOf, imageOf, labelsOf, markersOf, plainNote, taskOf } from '../topic/content.ts';
import { boundariesOf, keysIn, masterBoundariesOf, ownerOf, partOf, relationshipsOf, summariesOf } from '../topic/groups.ts';
import { linkOf, placeOf } from '../topic/links.ts';
import { childrenOf, isWithin, parentKey, rawChildren, topicAt } from '../topic/path.ts';
import { layoutAt, ownClass } from '../topic/structure.ts';
import { contentFlags, isFolded, titleOf } from '../topic/tree.ts';
import { isObject, objectsIn } from '../xmind/guards.ts';
import type { Sheet, Topic, Workbook } from '../xmind/types.ts';
import { AgentError } from './error.ts';
import { namesIn, type Names } from './names.ts';

export interface OutlineOptions {
  /** The topic to start from. Without it, the whole sheet. */
  key?: string;
  /** Leaves out what is right beneath that topic up to this one, to read on in a long list. */
  after?: string;
  /** The most letters. */
  limit?: number;
  /** What days are given in, only to say so. */
  timeZone: string;
}

const LIMIT = 40_000;
/** How much of a long text is given, and how much if that is still too much. */
const TEXT_LIMITS = [2000, 200, 20];
const MOST_LISTED = 50;
const TITLE_IN_PASSING = 100;

interface Entry {
  key: string;
  depth: number;
  /** What comes before the name, such as 'callout: '. */
  sign: string;
  /** Without what is in front of each line. The first one is the topic, the second one its note. */
  lines: string[];
  /** Counts everything beneath it. */
  beneath: number;
}

/** A sheet, or one branch of it, as text for an agent. Every topic is one line, with one more if it has a note. */
export function outlineOf(workbook: Workbook, sheetIndex: number, { key = 'r', after, limit = LIMIT, timeZone }: OutlineOptions): string {
  const sheet = workbook.sheets[sheetIndex]!;
  const names = namesIn(workbook, sheetIndex);
  const [own, ...others] = entriesIn(sheet, key);
  if (!own) throw new AgentError('There is no such topic.');
  const describe = (entry: Entry, mostLetters: number, textLimits: number[]) => {
    for (const textLimit of textLimits) {
      entry.lines = linesFor(workbook, sheetIndex, names, entry, textLimit, entry === own);
      if (lengthOf(entry) <= mostLetters) break;
    }
  };
  describe(own, limit / 2, [Math.round(limit / 4), ...TEXT_LIMITS]);

  const path = titlesAbove(sheet, key);
  const head = [
    `layout: ${layoutAt(sheet, 'r')?.name}   theme: ${themeOf(sheet) ?? 'another one'}   time zone: ${timeZone}`,
    ...(path.length > 0 ? [`in: ${path.join(' > ')}`] : []),
    '',
  ];
  const alsoHere = groupsIn(sheet, key, names);
  const tail = alsoHere === '' ? [] : ['', alsoHere];
  const space = limit - [...head, ...tail].reduce((sum, line) => sum + line.length + 1, 0) - lengthOf(own) - 200; // for the hint at the end, and the heading of floating topics

  const wanted = after === undefined ? others : followingIn(others, after);
  for (const entry of wanted) describe(entry, limit / 4, TEXT_LIMITS);

  const { shown, more } = fitting(wanted, space);
  const lines = [...head];
  let isFloating = false;
  for (const entry of [own, ...shown]) {
    if (entry.key.startsWith('f') && key === 'r' && !isFloating) {
      lines.push('Floating:');
      isFloating = true;
    }
    lines.push(...written(entry));
  }
  if (more > 0) {
    const last = shown.findLast(({ depth }) => depth === 1);
    lines.push(`  (+${counted(more, 'more topic')} here, read on with after: ${quoted(names.nameOf(last!.key))})`);
  }
  return [...lines, ...tail].join('\n');
}

/** Those that come after the topic at `after`, which has to be one of the first level, and what is beneath it. */
function followingIn(entries: Entry[], after: string): Entry[] {
  const at = entries.findIndex(({ key, depth }) => key === after && depth === 1);
  if (at === -1) throw new AgentError('The topic to read on after is not right beneath the one to read.');
  return entries.slice(at + 1 + entries[at]!.beneath);
}

/** The topic at `key` and everything beneath it, in the order of the outline. */
function entriesIn(sheet: Sheet, start: string): Entry[] {
  const topic = topicAt(sheet, start);
  if (!topic) return [];
  const found: Entry[] = [];
  const open: { topic: Topic; key: string; depth: number; sign: string }[] = [{ topic, key: start, depth: 0, sign: '' }];
  while (open.length > 0) {
    const { topic, ...entry } = open.pop()!;
    found.push({ ...entry, lines: [], beneath: 0 });
    const ranges = new Map(summariesOf(topic).map(summary => [summary.key, summary]));
    const next = childrenOf(topic).map(({ step, list, topic: child }) => {
      const range = ranges.get(step);
      // The names of its topics are not known here, so they are filled in later.
      const sign = list === 'attached' ? '' : list === 'callout' ? 'callout: ' : range ? `summary of ${range.from}-${range.to}: ` : 'summary: ';
      return { topic: child, key: `${entry.key}.${step}`, depth: entry.depth + 1, sign };
    });
    if (entry.key === 'r') {
      for (const [i, floating] of rawChildren(topic, 'detached').entries()) if (isObject(floating)) next.push({ topic: floating as Topic, key: `f${i}`, depth: 1, sign: '' });
    }
    for (const child of next.toReversed()) open.push(child);
  }
  // Each one follows the topic it is beneath, so from the end, all of its own are counted before it is.
  const above: number[] = [];
  const parents = found.map(({ depth }, i) => {
    above.length = depth;
    above.push(i);
    return depth === 0 ? -1 : above[depth - 1]!;
  });
  for (let i = found.length - 1; i > 0; i--) found[parents[i]!]!.beneath += found[i]!.beneath + 1;
  return found;
}

/**
 * What can be shown within `space` letters. The deepest levels are left out first. If those right beneath the
 * topic are too many already, the first ones are given, and `more` says how many follow.
 */
function fitting(entries: Entry[], space: number): { shown: Entry[]; more: number } {
  const deepest = entries.reduce((most, { depth }) => Math.max(most, depth), 0);
  const lengths = new Array<number>(deepest + 1).fill(0);
  /** How much the hints take if a level is the last one. */
  const hints = new Array<number>(deepest + 1).fill(0);
  for (const entry of entries) {
    lengths[entry.depth]! += lengthOf(entry);
    if (entry.beneath > 0) hints[entry.depth]! += hintFor(entry).length;
  }
  let [last, sum] = [0, 0];
  for (let depth = 1; depth <= deepest; depth++) {
    sum += lengths[depth]!;
    if (sum + (depth < deepest ? hints[depth]! : 0) <= space) last = depth;
  }
  if (last > 0 || entries.length === 0) return { shown: cutAt(entries, last), more: 0 };
  const first = cutAt(entries, 1);
  let [count, used] = [0, 0];
  for (const entry of first) {
    used += lengthOf(entry);
    if (count > 0 && used > space) break;
    count++;
  }
  return { shown: first.slice(0, count), more: first.length - count };
}

const hintFor = ({ beneath }: Entry) => `  (+${counted(beneath, 'topic')} beneath, read this topic to see ${beneath === 1 ? 'it' : 'them'})`;

/** Without everything deeper than `last`, which is said where it is missing. */
function cutAt(entries: Entry[], last: number): Entry[] {
  return entries
    .filter(({ depth }) => depth <= last)
    .map(entry => (entry.depth === last && entry.beneath > 0 ? { ...entry, lines: [entry.lines[0]! + hintFor(entry), ...entry.lines.slice(1)] } : entry));
}

const lengthOf = ({ lines, depth }: Entry) => lines.reduce((sum, line, i) => sum + line.length + 1 + (depth + i) * 2, 0);
const written = ({ lines, depth }: Entry) => lines.map((line, i) => '  '.repeat(depth + i) + line);

/* ---------- one topic ---------- */

function linesFor(workbook: Workbook, sheetIndex: number, names: Names, { key, sign }: Entry, most: number, isAlone: boolean): string[] {
  const sheet = workbook.sheets[sheetIndex]!;
  const topic = topicAt(sheet, key)!;
  const text = (value: string) => shortened(value, most, isAlone);
  const facts = factsOf(workbook, sheetIndex, names, key, text);
  const note = plainNote(topic);
  const said = sign.replace(/(\d+)-(\d+)/, (_, from, to) => rangeName(names, parentKey(key)!, Number(from), Number(to)));
  return [
    `${said}[${names.nameOf(key)}] ${text(unified(titleOf(topic)))}${facts.length > 0 ? `  {${facts.join('; ')}}` : ''}`,
    ...(note === '' ? [] : [`note${isFormatted(topic) ? ' (formatted)' : ''}: ${text(note)}`]),
  ];
}

function factsOf(workbook: Workbook, sheetIndex: number, names: Names, key: string, text: (value: string) => string): string[] {
  const topic = topicAt(workbook.sheets[sheetIndex]!, key)!;
  const plain = (value: string) => (/^[\w.,:/?#@!$&'*+=~%-]+$/.test(value) && value.length <= TITLE_IN_PASSING * 2 ? value : text(value));
  const list = (name: string, values: string[], write: (value: string) => string) => {
    if (values.length === 0) return [];
    const others = values.length - MOST_LISTED;
    return [`${name}: ${values.slice(0, MOST_LISTED).map(write).join(', ')}${others > 0 ? ` and ${others} more` : ''}`];
  };
  const [task, link, file, equation, image] = [taskOf(topic), linkOf(topic), attachmentOf(topic, {}), equationOf(topic), imageOf(topic)];
  const color = key === 'r' ? null : parseColor(propertiesOf(topic.style)['line-color']);

  function linkText(): string {
    if (link!.kind !== 'topic') return plain(link!.address);
    const place = placeOf(workbook, link!.id);
    if (!place) return 'a topic that is gone';
    return `[${names.nameOf(place.key, place.sheetIndex)}]${place.sheetIndex === sheetIndex ? '' : ` on sheet ${place.sheetIndex + 1}`}`;
  }
  return [
    ...list('labels', labelsOf(topic), text),
    ...list('markers', markersOf(topic), plain),
    ...(task ? [`task: ${taskText(task)}`] : []),
    ...(link ? [`link: ${linkText()}`] : []),
    ...(file ? [`file: ${text(file.name)}`] : []),
    ...(equation === null ? [] : [`equation: ${text(equation)}`]),
    ...(image && !image.isEquation ? ['picture'] : []),
    ...(contentFlags(topic).includes('audio') ? ['audio note'] : []),
    ...(isFolded(topic) ? ['folded'] : []),
    ...(color === null ? [] : [`color: ${color.toUpperCase()}`]),
    ...(key !== 'r' && ownClass(topic) !== null ? [`layout: ${layoutAt(workbook.sheets[sheetIndex]!, key)!.name}`] : []),
  ];
}

function taskText(task: NonNullable<ReturnType<typeof taskOf>>): string {
  if (task.kind === 'check') return task.isDone ? 'done' : 'to do';
  const { start, due, progress } = task;
  const days = start !== null && due !== null ? `${start} to ${due}` : start !== null ? `from ${start}` : due !== null ? `until ${due}` : null;
  return [days, ...(progress > 0 || days === null ? [`${Math.round(progress * 100)}%`] : [])].filter(part => part !== null).join(', ');
}

/** Whether a note has more than lines of text, which setting it as plain text would lose. */
function isFormatted({ notes }: Topic): boolean {
  if (!isObject(notes)) return false;
  const { realHTML, html } = notes;
  if (isObject(realHTML) && typeof realHTML.content === 'string') return /<(?!\/?(?:div|p|br|html|body|span)\b[^>]*>)/i.test(realHTML.content);
  const paragraphs = isObject(html) && isObject(html.content) ? objectsIn(html.content.paragraphs) : [];
  return paragraphs.some(({ spans }) => objectsIn(spans).some(span => Object.keys(span).some(name => name !== 'text')));
}

/* ---------- what is around topics ---------- */

function groupsIn(sheet: Sheet, start: string, names: Names): string {
  const title = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? `${shortened(unified(value), TITLE_IN_PASSING)}, ` : '');
  const [boundaries, relationships] = [[] as string[], [] as string[]];
  let pictures = 0;
  for (const { key } of entriesIn(sheet, start)) {
    const topic = topicAt(sheet, key)!;
    const image = imageOf(topic);
    if (image && !image.isEquation) pictures++;
    for (const { title: own, from, to } of boundariesOf(topic)) boundaries.push(`${title(own)}around ${rangeName(names, key, from, to)}`);
    for (const { title: own } of masterBoundariesOf(topic)) boundaries.push(`${title(own)}around ${names.nameOf(key)}`);
  }
  const endName = (end: string | null) => {
    const part = end === null ? null : partOf(end);
    if (end === null) return 'nothing';
    if (part?.kind !== 'boundary') return names.nameOf(end);
    const own = titleOf((topicAt(sheet, part.topic)!.boundaries as Topic[])[part.index]);
    return own.trim() === '' ? `a boundary beneath ${names.nameOf(part.topic)}` : `the boundary ${shortened(unified(own), TITLE_IN_PASSING)}`;
  };
  for (const { index, from, to } of relationshipsOf(sheet)) {
    const isHere = [from, to].some(end => end !== null && isWithin(ownerOf(end), start));
    if (start === 'r' || isHere) relationships.push(`${title((sheet.relationships![index] as Topic).title)}${endName(from)} to ${endName(to)}`);
  }
  const part = (list: string[], one: string) => {
    if (list.length === 0) return [];
    const shown = list.slice(0, MOST_LISTED / 5);
    return [`${counted(list.length, one)} (${shown.join('; ')}${list.length > shown.length ? `; and ${list.length - shown.length} more` : ''})`];
  };
  const parts = [...part(boundaries, 'boundary'), ...part(relationships, 'relationship'), ...(pictures > 0 ? [counted(pictures, 'picture')] : [])];
  return parts.length === 0 ? '' : `Also here: ${parts.join(', ')}`;
}

function titlesAbove(sheet: Sheet, key: string): string[] {
  const titles: string[] = [];
  for (let at = parentKey(key); at !== null; at = parentKey(at)) titles.unshift(shortened(unified(titleOf(topicAt(sheet, at))), TITLE_IN_PASSING));
  return titles.length > 10 ? [...titles.slice(0, 3), '…', ...titles.slice(-7)] : titles;
}

/** The first and the last of these subtopics. */
function rangeName(names: Names, parent: string, from: number, to: number): string {
  const keys = keysIn(parent, { from, to });
  const [first, last] = [names.nameOf(keys[0]!), names.nameOf(keys.at(-1)!)];
  return first === last ? first : `${first} to ${last}`;
}

/* ---------- words ---------- */

/** As in JSON, on one line whatever is in it, so that it cannot pass for the outline. */
export const quoted = (text: string) => JSON.stringify(text).replace(/[\u007f-\u009f\u2028\u2029]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);

const PLURALS: Record<string, string> = { boundary: 'boundaries' };
export const counted = (count: number, one: string) => `${count.toLocaleString('en-US')} ${count === 1 ? one : (PLURALS[one] ?? `${one}s`)}`;

function shortened(text: string, most: number, isAlone = false): string {
  if (text.length <= most) return quoted(text);
  const end = /[\ud800-\udbff]/.test(text[most - 1]!) ? most - 1 : most; // not between the halves of a letter
  const hint = most === TITLE_IN_PASSING ? '' : ` (${counted(text.length - end, 'more character')}${isAlone ? '' : ', read this topic alone to see more'})`;
  return `${quoted(text.slice(0, end))}${hint || '…'}`;
}
