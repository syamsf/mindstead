import { FALLBACK_FONTS, type GroupStyle, type TopicStyle } from '../style/resolve.ts';
import type { Size } from '../image/size.ts';
import { dayCount, equationOf, imageOf, labelsOf, markersOf, shownNote, taskOf, type Day, type Task, type TopicImage } from '../topic/content.ts';
import { titleOf, type TopicKind } from '../topic/tree.ts';
import type { Topic } from '../xmind/types.ts';
import { runsOf, wrapRuns, type Run, type RunLine } from './runs.ts';

export interface FontSpec {
  family: string;
  size: number;
  weight: number;
  italic: boolean;
}

/** Width in pixels of one line of text. Supplied by the caller, since only a browser can measure fonts. */
export type MeasureText = (text: string, font: FontSpec) => number;

/** The size of a picture in the map, or null if there is none with this name. */
export type ImageSizeOf = (name: string) => Size | null;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The size of a topic's box, and where things go. All positions count from the box's top left corner. */
export interface TopicSize {
  w: number;
  h: number;
  /** The title as plain text. */
  lines: string[];
  /** Of a plain title. */
  lineHeight: number;
  /** If parts of the title look different: each with its left end and its baseline. */
  pieces: { x: number; y: number; run: Run }[] | null;
  padX: number;
  padY: number;
  /** Above the title. */
  image: { name: string | null; rect: Rect; isEquation: boolean } | null;
  /** Where the lines of text go. */
  title: Rect;
  /** Before the title, each ICON_SIZE wide. */
  icons: Icon[];
  /** Beneath the title: the note, if it is shown on the map, and an equation that has no picture. `y` is the middle of the first line. */
  note: { lines: string[]; x: number; y: number; lineHeight: number } | null;
  card: Card | null;
  /** Beneath the box. */
  labels: Label[];
  /** How much room the labels take beneath the box. */
  below: number;
}

/** A checkbox, with the id 'todo' or 'done', or a marker. */
export interface Icon {
  kind: 'check' | 'marker';
  id: string;
  x: number;
  y: number;
}

/** How far a planned task is, beneath the title. */
export interface Card {
  bar: Rect;
  percent: string;
  dates: string | null;
  days: string | null;
  /** The middle of the line with the dates. */
  y: number;
  daysWidth: number;
}

export interface Label {
  label: string;
  /** The label as shown, which is cut if it is very long. */
  text: string;
  rect: Rect;
}

/** Horizontal room one content flag icon takes. */
export const FLAG_WIDTH = 18;

export const ICON_SIZE = 16;
const ICON_GAP = 4;

export const LABEL_FONT = 11;
const LABEL_HEIGHT = 18;
const LABEL_PADDING = 7;
const LABEL_GAP = 4;
const LABELS_TOP = 5;
const MAX_LABEL_WIDTH = 200;

export const CARD_FONT = 10;
const CARD_WIDTH = 180;
const CARD_PADDING = { x: 10, y: 8 };
const PERCENT_WIDTH = 34;
const BAR_HEIGHT = 4;
/** From the title to the bar's row, and from there to the row with the dates. */
const [BAR_ROW, DATES_ROW] = [22, 22];

export const NOTE_FONT = 12;
const NOTE_LINE = 17;
const NOTE_GAP = 4;
const MAX_NOTE_LINES = 12;
/** What is beyond this is never on the map, however narrow its letters are. */
const MAX_NOTE_LENGTH = 10_000;

const MAX_IMAGE = 320;
/** For pictures that are missing or cannot be read. */
const NO_IMAGE: Size = { w: 120, h: 90 };
const IMAGE_GAP = 6;

const MAX_TEXT_WIDTH = 320;
const MAX_CALLOUT_WIDTH = 200;
const MIN_WIDTH = 40;
const MIN_HEIGHT = 24;
export const LINE_HEIGHT = 1.35;
/** From the middle of a line down to where letters stand, in font sizes. */
export const BASELINE = 0.36;

/** Extra room on each side, per pixel of content, for an ellipse to clear the content's corners. */
const ELLIPSE_INSET = (Math.SQRT2 - 1) / 2;

const PADDING: Record<TopicKind, { x: number; y: number }> = {
  central: { x: 24, y: 14 },
  main: { x: 16, y: 9 },
  floating: { x: 14, y: 8 },
  sub: { x: 6, y: 4 },
  summary: { x: 10, y: 6 },
  callout: { x: 10, y: 6 },
};

export const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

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
  imageSizeOf: ImageSizeOf = () => null,
): TopicSize {
  const font: FontSpec = {
    family: style.fontFamily,
    size: style.fontSize,
    weight: style.fontWeight,
    italic: style.italic,
  };
  const widthOf = (s: string) => measure(s, font);
  const text = titleOf(topic);
  const picture = imageOf(topic);
  const image = picture && { ...picture, ...sizeOnMap(picture, imageSizeOf) };
  const runs = runsOf(topic, style);
  const formatted = runs && wrapRuns(runs, maxTextWidth(topic, kind), measure);
  const lines = formatted ? formatted.map(({ pieces }) => pieces.map(piece => piece.text).join('')) : image && text === '' ? [] : wrapText(text, maxTextWidth(topic, kind), widthOf);
  const lineHeight = style.fontSize * LINE_HEIGHT;
  const task = taskOf(topic);
  const card = task?.kind === 'plan' ? contentsOf(task, measure) : null;
  // An equation without its picture is better read than not seen.
  const equation = picture === null ? equationOf(topic) : null;
  const note = noteLines([equation, shownNote(topic)].filter(Boolean).join('\n'), maxTextWidth(topic, kind), measure);
  const labels = labelsOf(topic).map(label => tagFor(label, measure));
  const ids: Pick<Icon, 'kind' | 'id'>[] = markersOf(topic).map(id => ({ kind: 'marker', id }));
  if (task?.kind === 'check') ids.unshift({ kind: 'check', id: task.isDone ? 'done' : 'todo' });

  const pad = card ? { x: Math.max(PADDING[kind].x, CARD_PADDING.x), y: Math.max(PADDING[kind].y, CARD_PADDING.y) } : PADDING[kind];
  const iconsW = ids.length * (ICON_SIZE + ICON_GAP);
  const flagsW = flagCount * FLAG_WIDTH;
  const titleW = Math.max(MIN_WIDTH - 2 * pad.x, ...(formatted ? formatted.map(line => line.w) : lines.map(widthOf)));
  // Wide enough for the widest label, which then never reaches into the next column.
  const widest = Math.max(card?.width ?? 0, image?.w ?? 0, note.width, ...labels.map(({ rect }) => rect.w - 2 * pad.x));
  const contentW = Math.max(iconsW + titleW + flagsW, widest);

  const titleH = formatted ? formatted.reduce((sum, line) => sum + line.h, 0) : lines.length * lineHeight;
  const rowH = Math.max(titleH, ids.length > 0 || (image && flagCount > 0) ? ICON_SIZE : 0);
  const noteH = note.lines.length > 0 ? NOTE_GAP + note.lines.length * NOTE_LINE : 0;
  const imageH = image ? image.h + (rowH > 0 || card || noteH > 0 ? IMAGE_GAP : 0) : 0;
  const cardH = card ? BAR_ROW + (card.dates === null ? 0 : DATES_ROW) : 0;
  const contentH = Math.max(MIN_HEIGHT - 2 * pad.y, imageH + rowH + noteH + cardH);
  const inset = style.shape === 'ellipse' ? ELLIPSE_INSET : 0;
  const padX = pad.x + inset * contentW;
  const padY = pad.y + inset * contentH;
  const w = contentW + 2 * padX;
  const h = contentH + 2 * padY;

  const imageY = padY + (contentH - imageH - rowH - noteH - cardH) / 2;
  const top = imageY + imageH;
  const title = { x: padX + iconsW, y: top + (rowH - titleH) / 2, w: contentW - iconsW - flagsW, h: titleH };
  const iconY = top + (rowH - ICON_SIZE) / 2;
  const barY = top + rowH + noteH + BAR_ROW - 8;
  return {
    w,
    h,
    lines,
    lineHeight,
    pieces: formatted && placePieces(formatted, title, style.align),
    padX,
    padY,
    image: image && { name: image.name, rect: { x: (w - image.w) / 2, y: imageY, w: image.w, h: image.h }, isEquation: image.isEquation },
    title,
    icons: ids.map((icon, i) => ({ ...icon, x: padX + i * (ICON_SIZE + ICON_GAP), y: iconY })),
    note: noteH > 0 ? { lines: note.lines, x: padX, y: top + rowH + NOTE_GAP + NOTE_LINE / 2, lineHeight: NOTE_LINE } : null,
    card: card && {
      bar: { x: padX, y: barY - BAR_HEIGHT / 2, w: contentW - PERCENT_WIDTH, h: BAR_HEIGHT },
      percent: card.percent,
      dates: card.dates,
      days: card.days,
      daysWidth: card.daysWidth,
      y: barY + DATES_ROW - 3,
    },
    ...inRows(labels, w, h),
  };
}

/** The lines beneath each other within `title`. Each has one baseline, for its largest letters. */
function placePieces(lines: RunLine[], title: Rect, align: TopicStyle['align']): TopicSize['pieces'] {
  const share = { left: 0, center: 0.5, right: 1 }[align];
  let top = title.y;
  return lines.flatMap(({ pieces, w, h }) => {
    const [left, y] = [title.x + (title.w - w) * share, top + h / 2 + (h / LINE_HEIGHT) * BASELINE];
    top += h;
    return pieces.map(({ x, ...run }) => ({ x: left + x, y, run }));
  });
}

function noteLines(note: string, maxWidth: number, measure: MeasureText): { lines: string[]; width: number } {
  if (note === '') return { lines: [], width: 0 };
  const widthOf = (text: string) => measure(text, appFont(NOTE_FONT));
  const all: string[] = [];
  for (const paragraph of note.slice(0, MAX_NOTE_LENGTH).split('\n')) {
    all.push(...wrapText(paragraph, maxWidth, widthOf));
    if (all.length > MAX_NOTE_LINES) break;
  }
  const lines = all.slice(0, MAX_NOTE_LINES);
  if (all.length > MAX_NOTE_LINES) lines.push(`${lines.pop()}…`);
  return { lines, width: Math.max(...lines.map(widthOf)) };
}

/** The size in the file, with a missing side by proportion. Without either, the picture's own size within limits. */
function sizeOnMap({ name, width, height }: TopicImage, imageSizeOf: ImageSizeOf): Size {
  const itself = (name === null ? null : imageSizeOf(name)) ?? NO_IMAGE;
  if (width !== null && height !== null) return { w: width, h: height };
  if (width !== null) return { w: width, h: (width * itself.h) / itself.w };
  if (height !== null) return { w: (height * itself.w) / itself.h, h: height };
  return naturalSize(itself);
}

/** How large a picture is shown if nobody has chosen a size. */
export function naturalSize(itself: Size | null): Size {
  const { w, h } = itself ?? NO_IMAGE;
  const scale = Math.min(1, MAX_IMAGE / w, MAX_IMAGE / h);
  return { w: w * scale, h: h * scale };
}

const appFont = (size: number): FontSpec => ({ family: FALLBACK_FONTS, size, weight: 400, italic: false });

function contentsOf({ progress, start, due }: Extract<Task, { kind: 'plan' }>, measure: MeasureText) {
  const count = start !== null && due !== null ? dayCount(start, due) : null;
  const days = count === null ? null : `${count} ${count === 1 ? 'day' : 'days'}`;
  const dates = datesOf(start, due);
  const widthOf = (text: string) => measure(text, appFont(CARD_FONT));
  const daysWidth = days === null ? 0 : widthOf(days) + 12;
  const width = Math.max(CARD_WIDTH - 2 * CARD_PADDING.x, dates === null ? 0 : widthOf(dates) + 10 + daysWidth);
  return { percent: `${Math.round(progress * 100)}%`, dates, days, daysWidth, width };
}

export function datesOf(start: Day | null, due: Day | null): string | null {
  if (start === null) return due === null ? null : `Until ${formatDay(due)}`;
  if (due === null) return `From ${formatDay(start)}`;
  return start === due ? formatDay(start) : `${formatDay(start)} – ${formatDay(due)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2027-03-15' -> 'Mar 15, 2027' */
export function formatDay(day: Day): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return `${MONTHS[month - 1]} ${date}, ${year}`;
}

function tagFor(label: string, measure: MeasureText): Label {
  const { text, w } = shorten(label, text => measure(text, appFont(LABEL_FONT)));
  return { label, text, rect: { x: 0, y: 0, w: w + 2 * LABEL_PADDING, h: LABEL_HEIGHT } };
}

/** The title of a boundary, as it is shown above it. Longer ones than `longest` are cut. */
export function measureGroupTitle(title: string, style: GroupStyle, measure: MeasureText, longest = MAX_LABEL_WIDTH): { text: string; w: number; h: number } | null {
  if (title.trim() === '') return null;
  const font: FontSpec = { family: style.fontFamily, size: style.fontSize, weight: style.fontWeight, italic: false };
  const { text, w } = shorten(title, text => measure(text, font), longest);
  return { text, w: w + 2 * LABEL_PADDING, h: Math.max(20, style.fontSize * 1.5) };
}

/** The title of a relationship, on as many lines as it needs. */
export function measureRelationshipTitle(title: string, style: GroupStyle, measure: MeasureText): { lines: string[]; lineHeight: number; w: number; h: number } | null {
  if (title.trim() === '') return null;
  const widthOf = (text: string) => measure(text, { family: style.fontFamily, size: style.fontSize, weight: style.fontWeight, italic: false });
  const lines = wrapText(title.trim(), MAX_LABEL_WIDTH, widthOf);
  const lineHeight = style.fontSize * LINE_HEIGHT;
  return { lines, lineHeight, w: Math.max(...lines.map(widthOf)), h: lines.length * lineHeight };
}

/** On one line, and cut if it is very long. */
function shorten(title: string, widthOf: (text: string) => number, longest = MAX_LABEL_WIDTH): { text: string; w: number } {
  const line = title.replace(/\s+/g, ' ').trim();
  let text = line.length > longest ? '' : line;
  if (text === '' || widthOf(text) > longest) {
    text = '';
    for (const { segment } of graphemes.segment(line.slice(0, longest))) {
      if (widthOf(`${text}${segment}…`) > longest) break;
      text += segment;
    }
    text += '…';
  }
  return { text, w: widthOf(text) };
}

/** Puts labels beneath a box, side by side as long as they fit within its width. */
function inRows(labels: Label[], w: number, h: number): Pick<TopicSize, 'labels' | 'below'> {
  let [x, y] = [0, h + LABELS_TOP];
  const placed = labels.map(tag => {
    if (x > 0 && x + tag.rect.w > w) {
      x = 0;
      y += LABEL_HEIGHT + LABEL_GAP;
    }
    const rect = { ...tag.rect, x, y };
    x += tag.rect.w + LABEL_GAP;
    return { ...tag, rect };
  });
  return { labels: placed, below: labels.length > 0 ? y + LABEL_HEIGHT - h : 0 };
}

function maxTextWidth(topic: Topic, kind: TopicKind): number {
  const { width } = topic;
  return typeof width === 'number' && width >= 40 && width <= 2000 ? width : kind === 'callout' ? MAX_CALLOUT_WIDTH : MAX_TEXT_WIDTH;
}
