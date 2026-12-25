import { uniqueIds } from '../agent/names.ts';
import type { Workbook } from '../xmind/types.ts';
import { labelsOf, plainNote } from './content.ts';
import { listTopics, type Place } from './links.ts';

/** What can be found in a topic. */
export interface TopicText extends Place {
  /** What to call the topic, see `Names`. */
  name: string;
  title: string;
  labels: string[];
  note: string;
  /** Where the topic above is in the list. */
  above: number | null;
  /** The same texts, simplified. */
  plain: { title: string; labels: string; note: string };
}

export interface Found extends Place {
  name: string;
  title: string;
  /** The titles of the topics above it, the outermost first. */
  above: string[];
  /** The title if it has all words, or else the label or the note that has some of them. */
  where: 'title' | 'label' | 'note';
  /** That label, or the part of the note around the first word. */
  excerpt: string | null;
}

/** Without capitals and accents, which make no difference. */
export const simplified = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export const wordsOf = (query: string) => simplified(query).split(/\s+/).filter(Boolean);

/** Every topic on every sheet, each followed by what is beneath it. */
export function textsOf(workbook: Workbook): TopicText[] {
  const listed = listTopics(workbook);
  const ids = uniqueIds(listed);
  return listed.map(({ sheetIndex, key, id, title, topic, above }) => {
    const [labels, note] = [labelsOf(topic), plainNote(topic)];
    const plain = { title: simplified(title), labels: simplified(labels.join('\n')), note: simplified(note) };
    return { sheetIndex, key, name: id !== undefined && ids.has(id) ? id : key, title, labels, note, above, plain };
  });
}

/** The topics that have every word of the query, in the order of the map. */
export function findIn(texts: TopicText[], query: string): Found[] {
  const words = wordsOf(query);
  if (words.length === 0) return [];
  return texts.flatMap((text): Found[] => {
    const { sheetIndex, key, name, title, labels, note, plain } = text;
    const missing = words.filter(word => !plain.title.includes(word));
    const missingInLabels = missing.filter(word => !plain.labels.includes(word));
    if (missingInLabels.some(word => !plain.note.includes(word))) return [];
    const where = missing.length === 0 ? 'title' : missingInLabels.length === 0 ? 'label' : 'note';
    const excerpt = where === 'title' ? null : where === 'note' ? excerptOf(note, missingInLabels[0]!, plain.note) : labels.find(label => simplified(label).includes(missing[0]!))!;
    return [{ sheetIndex, key, name, title, above: titlesAbove(texts, text), where, excerpt }];
  });
}

/** From the outermost on. */
export function titlesAbove(texts: { title: string; above: number | null }[], { above }: { above: number | null }): string[] {
  const titles: string[] = [];
  for (let at = above; at !== null; at = texts[at]!.above) titles.push(texts[at]!.title);
  return titles.reverse();
}

const [BEFORE, MOST] = [30, 88];

/** One line of the text around the first place with this word. */
function excerptOf(text: string, word: string, plain: string): string {
  const at = originalPlace(text, word, plain.indexOf(word));
  let start = Math.max(0, at - BEFORE);
  let end = Math.min(text.length, start + MOST);
  // Not in the middle of a letter that has two parts.
  if (isSecondHalf(text, start)) start++;
  if (isSecondHalf(text, end)) end--;
  const line = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${line}${end < text.length ? '…' : ''}`;
}

const isSecondHalf = (text: string, at: number) => /[\udc00-\udfff]/.test(text[at] ?? '') && /[\ud800-\udbff]/.test(text[at - 1] ?? '');

/** Where in the text something is that is at `place` in the simplified text. Letters can have become shorter or longer. */
function originalPlace(text: string, word: string, place: number): number {
  if (simplified(text.slice(0, place)).length === place && simplified(text.slice(place, place + 2 * word.length)).startsWith(word)) return place;
  let [at, passed] = [0, 0];
  for (const letter of text) {
    if (passed >= place && simplified(letter) !== '') break;
    passed += simplified(letter).length;
    at += letter.length;
  }
  return at;
}
