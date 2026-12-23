import { datesOf } from '../text/measure.ts';
import { labelsOf, markersOf, taskOf } from '../topic/content.ts';
import { markerName } from '../topic/markers.ts';
import { topicAt } from '../topic/path.ts';
import { attached, detached } from '../topic/tree.ts';
import { isObject } from '../xmind/guards.ts';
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
  const branches = [...attached(topic), ...(key === 'r' ? detached(topic) : [])];
  const parts = [...headingOf(topic, '#'), ...branches.flatMap(branch => [...headingOf(branch, '##'), listOf(branch, '').join('\n')])];
  return `${parts.filter(Boolean).join('\n\n')}\n`;
}

function headingOf(topic: Topic, level: string): string[] {
  const task = taskOf(topic);
  const state = task?.kind === 'check' ? ` (${task.isDone ? 'done' : 'to do'})` : '';
  const title = titleOf(topic).replace(/(?<=\s)#+$/, '\\$&'); // separate # signs at the end of a heading do not count
  return [`${level} ${title}${detailsOf(topic)}${state}`, noteLines(topic, '').join('\n')];
}

function listOf(topic: Topic, indent: string): string[] {
  return attached(topic).flatMap(child => {
    const task = taskOf(child);
    const box = task?.kind === 'check' ? `[${task.isDone ? 'x' : ' '}] ` : '';
    const inner = `${indent}  `;
    return [`${indent}- ${box}${titleOf(child)}${detailsOf(child)}`, ...noteLines(child, inner), ...listOf(child, inner)];
  });
}

function titleOf(topic: Topic): string {
  const title = typeof topic.title === 'string' ? topic.title.trim() : '';
  const href = typeof topic.href === 'string' && OPENED_ELSEWHERE.test(topic.href) ? topic.href : null;
  const write = (text: string) => text.split(LINE_END).map(line => line.trim()).join('<br>');
  if (href !== null) return `[${write(escapeText(title || href))}](${escapeAddress(href)})`;
  if (title === '') return '&nbsp;'; // an empty item would make the line above it a heading
  // Addresses are links by themselves, but not with backslashes in them.
  const parts = title.split(/(https?:\/\/[^\s<>]+)/);
  return write(parts.map((part, i) => (i % 2 === 1 ? `<${part}>` : i === 0 ? escapeText(part) : escapeInline(part))).join(''));
}

function detailsOf(topic: Topic): string {
  const task = taskOf(topic);
  const dates = task?.kind === 'plan' ? datesOf(task.start, task.due) : null;
  const plan = task?.kind === 'plan' && [dates, `${Math.round(task.progress * 100)}%`].filter(Boolean).join(', ');
  const markers = markersOf(topic).map(id => escapeInline(markerName(id))).join(', ');
  const texts = [...labelsOf(topic).map(codeSpan), markers && `(${markers})`, plan && `(${plan})`];
  return texts.filter(Boolean).map(text => ` ${text}`).join('');
}

/** Labels are shown as code, which needs more backticks around it than there are in it. */
function codeSpan(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  const longest = Math.max(0, ...[...line.matchAll(/`+/g)].map(([ticks]) => ticks.length));
  const fence = '`'.repeat(longest + 1);
  const space = /^`|`$/.test(line) ? ' ' : '';
  return `${fence}${space}${line}${space}${fence}`;
}

function noteLines(topic: Topic, indent: string): string[] {
  const plain = isObject(topic.notes) && isObject(topic.notes.plain) ? topic.notes.plain.content : undefined;
  if (typeof plain !== 'string' || plain.trim() === '') return [];
  const lines = plain.trim().split(LINE_END).map(line => line.trim());
  return lines.map((line, i) => {
    const isBroken = line !== '' && Boolean(lines[i + 1]); // Markdown would join it with the next line
    return `${indent}> ${escapeText(line)}${isBroken ? '\\' : ''}`.trimEnd();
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
