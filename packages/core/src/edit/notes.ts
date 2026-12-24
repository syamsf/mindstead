import { escape } from '../scene/svg.ts';
import { cleanAddress } from '../topic/links.ts';
import { plainNote } from '../topic/content.ts';
import { topicAt } from '../topic/path.ts';
import { isObject } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { changeTopics } from './content.ts';
import type { Edit } from './topics.ts';

export { plainNote };

/** How a piece of text looks. */
export interface Marks {
  bold?: true;
  italic?: true;
  underline?: true;
  strike?: true;
  /** Only addresses that are safe to open. */
  href?: string;
}
export interface Span extends Marks {
  /** Without line ends. */
  text: string;
}
/** One line of a note. Only items of lists have levels. */
export interface Block {
  kind: 'line' | 'bullet' | 'number';
  level: number;
  spans: Span[];
}

/** Changes the note of a topic. One without any text removes it. */
export function setNote(sheet: Sheet, key: string, blocks: Block[]): Edit | null {
  return changeTopics(sheet, [key], topic => {
    const { notes, notesDisplay: _, ...without } = topic;
    if (blocks.every(({ spans }) => spans.every(({ text }) => text.trim() === ''))) return notes === undefined ? topic : without;
    const { plain, html } = writeNote(blocks);
    // `ops` and `html` say the same in older ways, and would now be out of date.
    const { ops: _ops, html: _html, plain: oldPlain, realHTML: old, ...others } = isObject(notes) ? notes : {};
    if (isObject(old) && old.content === html && isObject(oldPlain) && oldPlain.content === plain) return topic;
    return { ...topic, notes: { ...others, plain: { content: plain }, realHTML: { content: html } } };
  });
}

/** Shows notes on the map beneath the titles, or takes them away again. */
export function showNote(sheet: Sheet, keys: string[], isShown: boolean): Edit | null {
  const having = keys.filter(key => plainNote(topicAt(sheet, key) ?? {}) !== '');
  return changeTopics(sheet, isShown ? having : keys, (topic): Topic => {
    if ((topic.notesDisplay === 'block') === isShown) return topic;
    if (isShown) return { ...topic, notesDisplay: 'block' };
    const { notesDisplay: _, ...rest } = topic;
    return rest;
  });
}

/* ---------- writing ---------- */

/** No item is more than one level deeper than the one before it, and lines have no level. */
export function withSoundLevels(blocks: Block[]): Block[] {
  let deepest = 0;
  return blocks.map(block => {
    const level = block.kind === 'line' ? 0 : Math.max(0, Math.min(block.level, deepest));
    deepest = block.kind === 'line' ? 0 : level + 1;
    return level === block.level ? block : { ...block, level };
  });
}

/** The number of each numbered item, and 0 for everything else. */
export function numbersOf(blocks: Block[]): number[] {
  /** How far each level has counted. */
  const counts: number[] = [];
  return blocks.map(({ kind, level }) => {
    if (kind === 'line') counts.length = 0;
    else counts.length = Math.min(counts.length, level + 1);
    if (kind !== 'number') {
      counts[level] = 0;
      return 0;
    }
    return (counts[level] = (counts[level] ?? 0) + 1);
  });
}

/** The note as text and as HTML, for a file or the clipboard. */
export function writeNote(given: Block[]): { plain: string; html: string } {
  const blocks = withSoundLevels(given);
  const numbers = numbersOf(blocks);
  const plain = blocks.map(({ kind, level, spans }, i) => {
    const sign = { line: '', bullet: '• ', number: `${numbers[i]}. ` }[kind];
    return '  '.repeat(level) + sign + spans.map(({ text }) => withoutControls(text)).join('');
  });
  return { plain: plain.join('\n'), html: writeBlocks(blocks) };
}

function writeBlocks(blocks: Block[]): string {
  let html = '';
  /** The lists that are open, each with an open item. */
  const open: string[] = [];
  const closeTo = (depth: number) => {
    while (open.length > depth) html += `</li></${open.pop()}>`;
  };
  for (const { kind, level, spans } of blocks) {
    const text = writeSpans(spans) || '<br>';
    if (kind === 'line') {
      closeTo(0);
      html += `<div>${text}</div>`;
      continue;
    }
    const tag = kind === 'bullet' ? 'ul' : 'ol';
    closeTo(level + 1);
    if (open.length > level && open[level] !== tag) closeTo(level);
    if (open.length > level) html += '</li>';
    else {
      html += `<${tag}>`;
      open.push(tag);
    }
    html += `<li>${text}`;
  }
  closeTo(0);
  return html;
}

const TAGS = [
  ['bold', 'strong'],
  ['italic', 'em'],
  ['underline', 'u'],
  ['strike', 's'],
] as const;

function writeSpans(spans: Span[]): string {
  const full = spans.map(({ text }) => withoutControls(text)).join('');
  let at = 0;
  return spans
    .map(span => {
      let html = '';
      for (const character of withoutControls(span.text)) {
        // HTML joins spaces, and drops them at both ends of a line.
        const isKept = character !== ' ' || (at > 0 && full[at - 1] !== ' ' && at < full.length - 1);
        html += isKept ? character : '\u00a0';
        at += character.length;
      }
      html = escape(html).replaceAll('\u00a0', '&nbsp;');
      if (html === '') return '';
      for (const [mark, tag] of TAGS.toReversed()) if (span[mark]) html = `<${tag}>${html}</${tag}>`;
      const address = span.href === undefined ? null : cleanAddress(span.href);
      return address === null ? html : `<a href="${escape(address)}">${html}</a>`;
    })
    .join('');
}

const withoutControls = (text: string) => text.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, '');
