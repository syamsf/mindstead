import { attachmentOf } from '../edit/images.ts';
import { childrenInTree } from '../layout/tree.ts';
import { resolveRelationshipStyle } from '../style/resolve.ts';
import { datesOf } from '../text/measure.ts';
import { equationOf, imageOf, labelsOf, markersOf, plainNote, taskOf } from '../topic/content.ts';
import { boundariesOf, masterBoundariesOf, ownerOf, partOf, relationshipsOf, summariesOf, type Range } from '../topic/groups.ts';
import { markerName } from '../topic/markers.ts';
import { isWithin, rawChildren, topicAt } from '../topic/path.ts';
import { detached, titleOf } from '../topic/tree.ts';
import { isObject, objectsIn } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';

const LINE_END = /\r\n|[\r\n\u2028\u2029]/;
const OPENED_ELSEWHERE = /^(https?|mailto|tel|ftp|file):/i;

/**
 * The topic at `key` as the main heading, those right beneath it as smaller ones, and everything else as lists,
 * also what is collapsed. For the central topic, floating topics follow like main branches.
 */
export function toMarkdown(sheet: Sheet, key: string): string {
  const topic = topicAt(sheet, key);
  if (!topic) return '';
  const branches = [...childrenInTree(topic), ...(key === 'r' ? detached(topic) : [])];
  const relationships = relationshipLines(sheet, key);
  const parts = [
    ...headingOf(topic, '#'),
    groupLines(topic, '').join('\n'), // after the branches, these would seem to belong to the last one
    ...branches.flatMap(branch => [...headingOf(branch, '##'), listOf(branch, '').join('\n')]),
    ...(relationships.length > 0 ? ['## Relationships', relationships.join('\n')] : []),
  ];
  return `${parts.filter(Boolean).join('\n\n')}\n`;
}

function headingOf(topic: Topic, level: string): string[] {
  const task = taskOf(topic);
  const state = task?.kind === 'check' ? ` (${task.isDone ? 'done' : 'to do'})` : '';
  const title = writtenTitle(topic).replace(/(?<=\s)#+$/, '\\$&'); // separate # signs at the end of a heading do not count
  return [`${level} ${title}${detailsOf(topic)}${state}`, quotesOf(topic).join('\n')];
}

function listOf(topic: Topic, indent: string): string[] {
  return [...childrenInTree(topic).flatMap(child => itemOf(child, indent)), ...groupLines(topic, indent)];
}

function itemOf(topic: Topic, indent: string, before = ''): string[] {
  const task = taskOf(topic);
  const box = task?.kind === 'check' ? `[${task.isDone ? 'x' : ' '}] ` : '';
  const inner = `${indent}  `;
  return [`${indent}- ${box}${before}${writtenTitle(topic)}${detailsOf(topic)}`, ...quotesOf(topic).map(line => inner + line), ...listOf(topic, inner)];
}

/** The summaries and boundaries of subtopics of this topic. */
function groupLines(topic: Topic, indent: string): string[] {
  const entries = rawChildren(topic);
  const namesIn = ({ from, to }: Range) => entries.slice(from, to + 1).filter(isObject).map(each => nameOf(each as Topic));
  const summaries = summariesOf(topic).flatMap(summary => {
    const names = namesIn(summary);
    const [first, last] = [names[0]!, names.at(-1)!];
    const range = names.length === 1 ? `"${first}"` : `"${first}" to "${last}"`;
    return itemOf(rawChildren(topic, 'summary')[Number(summary.key.slice(1))] as Topic, indent, `*Summary of ${range}:* `);
  });
  const groups = [
    ...boundariesOf(topic).map(boundary => ({ ...boundary, names: namesIn(boundary) })),
    ...masterBoundariesOf(topic).map(boundary => ({ ...boundary, names: [nameOf(topic)] })),
  ].sort((a, b) => a.index - b.index);
  return [...summaries, ...groups.map(({ title, names }) => `${indent}- *${groupName(title)}:* ${names.join(', ')}`)];
}

const groupName = (title: string) => (title.trim() ? `Group "${written(title, ' ', escapeInline)}"` : 'Group');

/** The title of a topic where it is only mentioned. `atStart` says whether it is the first in its line. */
const nameOf = (topic: Topic, atStart = false) => written(titleOf(topic), ' ', atStart ? escapeText : escapeInline) || 'Untitled';

const ARROWS = { none: { none: '\u2014', triangle: '\u2192' }, triangle: { none: '\u2190', triangle: '\u2194' } };

/** Those with both ends at the topic with this key or beneath it. */
function relationshipLines(sheet: Sheet, key: string): string[] {
  const isShown = (end: string | null): end is string => end !== null && (key === 'r' || isWithin(ownerOf(end), key));
  const endAt = (end: string, atStart: boolean) => {
    const part = partOf(end);
    if (part?.kind !== 'boundary') return nameOf(topicAt(sheet, end)!, atStart);
    return groupName(titleOf((topicAt(sheet, part.topic)!.boundaries as Topic[])[part.index]));
  };
  return relationshipsOf(sheet).flatMap(({ index, from, to }) => {
    if (!isShown(from) || !isShown(to)) return [];
    const entry = sheet.relationships![index] as Topic;
    const { start, end } = resolveRelationshipStyle(sheet, entry.style);
    const title = written(titleOf(entry), ' ', escapeInline);
    return [`- ${endAt(from, true)} ${ARROWS[start][end]} ${endAt(to, false)}${title && `: ${title}`}`];
  });
}

function writtenTitle(topic: Topic): string {
  const title = titleOf(topic).trim();
  const href = typeof topic.href === 'string' && OPENED_ELSEWHERE.test(topic.href) ? topic.href : null;
  if (href !== null) return `[${onLines(escapeText(title || href), '<br>')}](${escapeAddress(href)})`;
  if (title !== '') return written(title, '<br>', escapeText);
  return contentsOf(topic).length > 0 ? '' : '&nbsp;'; // an empty item would make the line above it a heading
}

const onLines = (text: string, lineEnd: string) => text.split(LINE_END).map(line => line.trim()).join(lineEnd);

/** Addresses are links by themselves, but not with backslashes in them. */
function written(title: string, lineEnd: string, escapeStart: (text: string) => string): string {
  const parts = title.trim().split(/(https?:\/\/[^\s<>]+)/);
  return onLines(parts.map((part, i) => (i % 2 === 1 ? `<${part}>` : i === 0 ? escapeStart(part) : escapeInline(part))).join(''), lineEnd);
}

/** An equation, a picture and an attached file. */
function contentsOf(topic: Topic): string[] {
  const [equation, image, file] = [equationOf(topic), imageOf(topic), attachmentOf(topic, {})];
  return [
    ...(equation === null ? [] : [`$$${onOneFormulaLine(equation)}$$`]),
    ...(image && !(image.isEquation && equation !== null) ? ['*Image*'] : []),
    ...(file ? [`*File: ${escapeInline(file.name)}*`] : []),
  ];
}

/** Without comments, which would go on to the end of the only line. */
const onOneFormulaLine = (latex: string) => latex.replace(/(?<!\\)((?:\\\\)*)%.*/g, '$1').replace(/\s+/g, ' ').trim();

/** What follows the title, each with a space before it, unless there is no title. */
function detailsOf(topic: Topic): string {
  const task = taskOf(topic);
  const dates = task?.kind === 'plan' ? datesOf(task.start, task.due) : null;
  const plan = task?.kind === 'plan' && [dates, `${Math.round(task.progress * 100)}%`].filter(Boolean).join(', ');
  const markers = markersOf(topic).map(id => escapeInline(markerName(id))).join(', ');
  const texts = [...contentsOf(topic), ...labelsOf(topic).map(codeSpan), markers && `(${markers})`, plan && `(${plan})`].filter(Boolean);
  return (writtenTitle(topic) === '' ? '' : ' ').repeat(Math.min(1, texts.length)) + texts.join(' ');
}

/** Labels are shown as code, which needs more backticks around it than there are in it. */
function codeSpan(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  const longest = Math.max(0, ...[...line.matchAll(/`+/g)].map(([ticks]) => ticks.length));
  const fence = '`'.repeat(longest + 1);
  const space = /^`|`$/.test(line) ? ' ' : '';
  return `${fence}${space}${line}${space}${fence}`;
}

/** The note and the callouts of a topic, as one quote. */
function quotesOf(topic: Topic): string[] {
  const callouts = objectsIn(topic.children?.callout) as Topic[];
  const parts = [noteLines(topic), ...callouts.map(callout => [writtenTitle(callout) + detailsOf(callout), ...quotesOf(callout), ...listOf(callout, '')])];
  const lines = parts.filter(part => part.length > 0).flatMap((part, i) => (i === 0 ? part : ['', ...part]));
  return lines.map(line => `> ${line}`.trimEnd());
}

function noteLines(topic: Topic): string[] {
  const note = plainNote(topic).trim();
  if (note === '') return [];
  const lines = note.split(LINE_END).map(line => line.trim());
  return lines.map((line, i) => {
    const isBroken = line !== '' && Boolean(lines[i + 1]); // Markdown would join it with the next line
    return `${escapeText(line)}${isBroken ? '\\' : ''}`;
  });
}

/** What means something anywhere in a line. */
function escapeInline(text: string): string {
  return text.replace(/[\\`*_[\]<~]|&(?=#?\w+;)/g, '\\$&');
}

/** Also what means something only at the start of a line. */
function escapeText(text: string): string {
  return escapeInline(text)
    .replace(/^(#{1,6}(?=\s|$)|[-+](?=\s|$|-)|>|=+(?=\s*$))/, '\\$1')
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2');
}

function escapeAddress(address: string): string {
  return address.trim().replace(/[\s<>()\\]/g, character => (/[()]/.test(character) ? `%${character.charCodeAt(0).toString(16)}` : encodeURIComponent(character)));
}
