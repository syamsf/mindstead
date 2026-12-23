import type { TopicStyle } from '../style/resolve.ts';
import type { TopicKind } from '../topic/tree.ts';
import type { Topic } from '../xmind/types.ts';

export interface FontSpec {
  family: string;
  size: number;
  weight: number;
  italic: boolean;
}

/** Width in pixels of one line of text. Supplied by the caller, since only a browser can measure fonts. */
export type MeasureText = (text: string, font: FontSpec) => number;

export interface TopicSize {
  w: number;
  h: number;
  lines: string[];
  lineHeight: number;
  padX: number;
  padY: number;
}

/** Horizontal room one content flag icon takes. */
export const FLAG_WIDTH = 18;

const MAX_TEXT_WIDTH = 320;
const MIN_WIDTH = 40;
const MIN_HEIGHT = 24;
const LINE_HEIGHT = 1.35;

/** Extra room on each side, per pixel of content, for an ellipse to clear the content's corners. */
const ELLIPSE_INSET = (Math.SQRT2 - 1) / 2;

const PADDING: Record<TopicKind, { x: number; y: number }> = {
  central: { x: 24, y: 14 },
  main: { x: 16, y: 9 },
  floating: { x: 14, y: 8 },
  sub: { x: 6, y: 4 },
};

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  return text.split(/\r\n|\r|\n/).flatMap(paragraph => wrapParagraph(paragraph, maxWidth, measure));
}

function wrapParagraph(paragraph: string, maxWidth: number, measure: (s: string) => number): string[] {
  if (measure(paragraph) <= maxWidth) return [paragraph];

  const lines: string[] = [];
  let line = '';
  for (const word of paragraph.split(/\s+/).filter(Boolean)) {
    const joined = line === '' ? word : `${line} ${word}`;
    if (measure(joined) <= maxWidth) {
      line = joined;
      continue;
    }
    if (line !== '') lines.push(line);
    const pieces = breakWord(word, maxWidth, measure);
    lines.push(...pieces.slice(0, -1));
    line = pieces.at(-1) ?? '';
  }
  if (line !== '' || lines.length === 0) lines.push(line);
  return lines;
}

/** Splits a word that is too long for a line, never inside a visible character. */
function breakWord(word: string, maxWidth: number, measure: (s: string) => number): string[] {
  if (measure(word) <= maxWidth) return [word];
  const pieces: string[] = [];
  let piece = '';
  for (const { segment } of graphemes.segment(word)) {
    if (piece !== '' && measure(piece + segment) > maxWidth) {
      pieces.push(piece);
      piece = segment;
    } else {
      piece += segment;
    }
  }
  pieces.push(piece);
  return pieces;
}

export function measureTopic(
  topic: Topic,
  kind: TopicKind,
  style: TopicStyle,
  flagCount: number,
  measure: MeasureText,
): TopicSize {
  const font: FontSpec = {
    family: style.fontFamily,
    size: style.fontSize,
    weight: style.fontWeight,
    italic: style.italic,
  };
  const widthOf = (s: string) => measure(s, font);
  const title = typeof topic.title === 'string' ? topic.title : '';
  const lines = wrapText(title, maxTextWidth(topic), widthOf);
  const lineHeight = style.fontSize * LINE_HEIGHT;
  const pad = PADDING[kind];
  const contentW = Math.max(MIN_WIDTH - 2 * pad.x, ...lines.map(widthOf)) + flagCount * FLAG_WIDTH;
  const contentH = Math.max(MIN_HEIGHT - 2 * pad.y, lines.length * lineHeight);
  const inset = style.shape === 'ellipse' ? ELLIPSE_INSET : 0;
  const padX = pad.x + inset * contentW;
  const padY = pad.y + inset * contentH;
  return {
    w: contentW + 2 * padX,
    h: contentH + 2 * padY,
    lines,
    lineHeight,
    padX,
    padY,
  };
}

function maxTextWidth(topic: Topic): number {
  const { width } = topic;
  return typeof width === 'number' && width >= 40 && width <= 2000 ? width : MAX_TEXT_WIDTH;
}
