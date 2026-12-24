import { runStyle, type RunStyle, type TopicStyle } from '../style/resolve.ts';
import { isObject, objectsIn } from '../xmind/guards.ts';
import type { Topic } from '../xmind/types.ts';
import { titleOf } from '../topic/tree.ts';
import { graphemes, LINE_HEIGHT, type MeasureText } from './measure.ts';

/** A part of a title that has one look. */
export interface Run {
  text: string;
  style: RunStyle;
}

export interface RunLine {
  /** `x` counts from the beginning of the line. */
  pieces: (Run & { x: number })[];
  w: number;
  h: number;
}

const MOST_RUNS = 500;

/** The same text with one kind of line break. */
export const unified = (text: string): string => text.replace(/\r\n?/g, '\n');

/** The parts of a title, or null if all of it looks as the topic says. Files can have parts that are left over from another title. */
export function runsOf(topic: Topic, style: TopicStyle): Run[] | null {
  const parts = topic.attributedTitle;
  if (!Array.isArray(parts) || parts.length === 0 || parts.length > MOST_RUNS) return null;
  if (objectsIn(parts).length < parts.length || !parts.every(({ text }) => typeof text === 'string')) return null;
  const title = unified(titleOf(topic));
  // Joined first, because a line break can be spread over two parts.
  const text = parts.map(part => part.text as string).join('');
  if (title === '' || unified(text) !== title) return null;
  const runs: Run[] = [];
  let before = '';
  for (const { text, style: inner, ...own } of parts) {
    const more = isObject(inner) && isObject(inner.properties) ? inner.properties : {};
    const shown = unified(before.endsWith('\r') && text.startsWith('\n') ? text.slice(1) : text);
    before = text || before;
    runs.push({ text: shown, style: runStyle({ ...more, ...own }, style) });
  }
  const joined = joinedRuns(runs);
  return joined.length > 1 || !isSame(joined[0]!.style, runStyle({}, style)) ? joined : null;
}

const isSame = (a: RunStyle, b: RunStyle) => a === b || (Object.keys(a) as (keyof RunStyle)[]).every(name => a[name] === b[name]);

/** Parts next to each other that look the same become one, because the distances of letters depend on each other. */
function joinedRuns(runs: Run[]): Run[] {
  const found: Run[] = [];
  for (const { text, style } of runs) {
    if (text === '') continue;
    const last = found.at(-1);
    if (last && isSame(last.style, style)) last.text += text;
    else found.push({ text, style });
  }
  return found;
}

/** Breaks lines where `wrapText` would, with the width that each part really has. */
export function wrapRuns(runs: Run[], maxWidth: number, measure: MeasureText): RunLine[] {
  const text = runs.map(run => run.text).join('');
  const styles = stylesIn(text, joinedRuns(runs));
  const widthOf = ({ text, style }: Run) => measure(text, { family: style.fontFamily, size: style.fontSize, weight: style.fontWeight, italic: style.italic });

  /** Everything between two places. */
  function between(from: number, to: number): Run[] {
    const found: Run[] = [];
    for (let at = from; at < to; ) {
      const { style, end } = styles.at(at);
      found.push({ text: text.slice(at, Math.min(end, to)), style });
      at = end;
    }
    return found;
  }
  const widthOfAll = (pieces: Run[]) => pieces.reduce((sum, piece) => sum + widthOf(piece), 0);
  function lineOf(pieces: Run[], at: number): RunLine {
    let x = 0;
    const placed = pieces.map(piece => {
      const start = x;
      x += widthOf(piece);
      return { ...piece, x: start };
    });
    const largest = Math.max(...(pieces.length > 0 ? pieces.map(({ style }) => style.fontSize) : [styles.at(at).style.fontSize]));
    return { pieces: placed, w: x, h: largest * LINE_HEIGHT };
  }

  function wrapParagraph(from: number, to: number): RunLine[] {
    const whole = between(from, to);
    if (widthOfAll(whole) <= maxWidth) return [lineOf(whole, from)];
    const lines: RunLine[] = [];
    let line: Run[] = [];
    let end = from;
    for (const { 0: word, index } of text.slice(from, to).matchAll(/\S+/g)) {
      const start = from + index;
      const pieces = between(start, start + word.length);
      const space = line.length > 0 ? [{ text: ' ', style: styles.at(end).style }] : [];
      end = start + word.length;
      const joined = joinedRuns([...line, ...space, ...pieces]);
      if (widthOfAll(joined) <= maxWidth) {
        line = joined;
        continue;
      }
      if (line.length > 0) lines.push(lineOf(line, from));
      const broken = breakWord(start, end);
      lines.push(...broken.slice(0, -1).map(piece => lineOf(piece, from)));
      line = broken.at(-1)!;
    }
    if (line.length > 0 || lines.length === 0) lines.push(lineOf(line, from));
    return lines;
  }

  /** Splits a word that is too long for a line, never inside a visible character. */
  function breakWord(from: number, to: number): Run[][] {
    if (widthOfAll(between(from, to)) <= maxWidth) return [between(from, to)];
    const found: Run[][] = [];
    let start = from;
    for (const { segment, index } of graphemes.segment(text.slice(from, to))) {
      const at = from + index;
      if (at === start || widthOfAll(between(start, at + segment.length)) <= maxWidth) continue;
      found.push(between(start, at));
      start = at;
    }
    return [...found, between(start, to)];
  }

  const lines: RunLine[] = [];
  let from = 0;
  for (const { index } of [...text.matchAll(/\n/g), { index: text.length }]) {
    lines.push(...wrapParagraph(from, index));
    from = index + 1;
  }
  return lines;
}

/** Which style each place in the text has, and where that ends. A visible character has the style it begins with. */
function stylesIn(text: string, runs: Run[]): { at: (place: number) => { style: RunStyle; end: number } } {
  const ends: { style: RunStyle; end: number }[] = [];
  const segments = graphemes.segment(text);
  let end = 0;
  for (const { text: part, style } of runs) {
    end += part.length;
    const around = end < text.length ? segments.containing(end) : undefined;
    const next = around && around.index < end ? around.index + around.segment.length : end;
    if (next > (ends.at(-1)?.end ?? 0)) ends.push({ style, end: next });
  }
  return { at: place => ends.find(({ end }) => place < end) ?? ends.at(-1)! };
}
