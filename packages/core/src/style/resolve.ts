import type { TopicKind } from '../topic/tree.ts';
import { isObject } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { parseColor, readableOn } from './color.ts';

export type Shape = 'roundedRect' | 'rect' | 'ellipse' | 'underline';
export type LineShape = 'curve' | 'straight' | 'elbow';

export interface TopicStyle {
  fill: string | null;
  textColor: string;
  /** A complete CSS font-family value, ending with the bundled font. */
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  decoration: 'none' | 'underline' | 'line-through';
  align: 'left' | 'center' | 'right';
  borderColor: string;
  borderWidth: number;
  shape: Shape;
  /** Color of the line arriving from the parent. */
  incomingColor: string;
  /** Color, width and shape of the lines leaving towards subtopics. */
  lineColor: string;
  lineWidth: number;
  lineShape: LineShape;
}

export interface StyleContext {
  sheet: Sheet;
  /** The parent topic's style. Floating topics use the central topic's. */
  parent: TopicStyle | null;
  kind: TopicKind;
  /** Position among the main topics of the branch this topic belongs to. */
  mainIndex: number;
}

const DEFAULT_PALETTE = ['#d9534a', '#d98324', '#b59a12', '#3f9a5f', '#1f8a9c', '#3f73c9', '#7d5bbe', '#c2508f'];
const DEFAULT_LINE_COLOR = '#5b6670';
const DEFAULT_BACKGROUND = '#ffffff';
const FALLBACK_FONTS = '"Inter Variable", system-ui, sans-serif';

const THEME_KEYS: Record<TopicKind, string> = {
  central: 'centralTopic',
  main: 'mainTopic',
  sub: 'subTopic',
  floating: 'floatingTopic',
};

interface KindDefaults {
  fill: string | null;
  fontSize: number;
  fontWeight: number;
  shape: Shape;
  lineWidth: number;
}

const DEFAULTS: Record<TopicKind, KindDefaults> = {
  central: { fill: '#1d2329', fontSize: 24, fontWeight: 600, shape: 'roundedRect', lineWidth: 3 },
  main: { fill: null, fontSize: 16, fontWeight: 600, shape: 'roundedRect', lineWidth: 2 },
  sub: { fill: null, fontSize: 14, fontWeight: 400, shape: 'underline', lineWidth: 2 },
  floating: { fill: '#e3e7ea', fontSize: 16, fontWeight: 600, shape: 'roundedRect', lineWidth: 2 },
};

export function resolveStyle(topic: Topic, { sheet, parent, kind, mainIndex }: StyleContext): TopicStyle {
  const own = propertiesOf(topic.style);
  const themed = propertiesOf(sheet.theme?.[THEME_KEYS[kind]]);
  const defaults = DEFAULTS[kind];

  /** The first usable value: the topic's own, then the theme's. */
  function pick<T>(key: string, parse: (value: unknown) => T | null): T | null {
    return parse(own[key]) ?? parse(themed[key]);
  }

  const ownLine = parseColor(own['line-color']);
  const branchLine = ownLine ?? (kind === 'main' ? paletteColor(sheet, mainIndex) : null);
  const lineColor = branchLine ?? parseColor(themed['line-color']) ?? parent?.lineColor ?? DEFAULT_LINE_COLOR;
  const incomingColor = branchLine ?? parent?.lineColor ?? lineColor;

  const noFill = pick('fill-pattern', parseKeyword) === 'none';
  const chosenFill = noFill ? 'none' : pick('svg:fill', parseFill);
  const fill = chosenFill === 'none' ? null : (chosenFill ?? (kind === 'main' ? lineColor : defaults.fill));
  const shape = pick('shape-class', parseShape) ?? defaults.shape;
  // An underline continues the line leading to it, so by default it is just as thick.
  const defaultBorder = shape === 'underline' ? (parent?.lineWidth ?? defaults.lineWidth) : 0;
  const fonts = pick('fo:font-family', parseFontNames);

  return {
    fill,
    textColor: pick('fo:color', parseColor) ?? readableOn(fill ?? sheetBackground(sheet)),
    fontFamily: fonts ? `${fonts}, ${FALLBACK_FONTS}` : FALLBACK_FONTS,
    fontSize: clamp(pick('fo:font-size', parseSize) ?? defaults.fontSize, 6, 200),
    fontWeight: pick('fo:font-weight', parseWeight) ?? defaults.fontWeight,
    italic: pick('fo:font-style', parseKeyword) === 'italic',
    decoration: pick('fo:text-decoration', parseDecoration) ?? 'none',
    align: pick('fo:text-align', parseAlign) ?? (kind === 'central' ? 'center' : 'left'),
    borderColor: pick('border-line-color', parseColor) ?? lineColor,
    borderWidth: clamp(pick('border-line-width', parseSize) ?? defaultBorder, 0, 20),
    shape,
    incomingColor,
    lineColor,
    lineWidth: clamp(pick('line-width', parseSize) ?? defaults.lineWidth, 0, 20),
    lineShape: pick('line-class', parseLineShape) ?? 'curve',
  };
}

export function sheetBackground(sheet: Sheet): string {
  return (
    parseColor(propertiesOf(sheet.style)['svg:fill']) ??
    parseColor(propertiesOf(sheet.theme?.map)['svg:fill']) ??
    DEFAULT_BACKGROUND
  );
}

function propertiesOf(style: unknown): Record<string, unknown> {
  return isObject(style) && isObject(style.properties) ? style.properties : {};
}

function paletteColor(sheet: Sheet, index: number): string | null {
  const palette = sheetPalette(sheet);
  return palette[index % palette.length] ?? null;
}

function sheetPalette(sheet: Sheet): string[] {
  const listed = propertiesOf(sheet.theme?.map)['multi-line-colors'];
  if (typeof listed === 'string') {
    const colors = listed.split(/\s+/).map(parseColor).filter(color => color !== null);
    if (colors.length > 0) return colors;
  }
  const hasTopicStyles = Object.values(THEME_KEYS).some(key => isObject(sheet.theme?.[key]));
  return hasTopicStyles ? [] : DEFAULT_PALETTE;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseKeyword(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const word = value.trim().toLowerCase();
  return word === '' || word === 'inherited' ? null : word;
}

/** 'none' is a choice of its own: it overrides the theme's color, unlike a missing value. */
function parseFill(value: unknown): string | null {
  return parseKeyword(value) === 'none' ? 'none' : parseColor(value);
}

/** XMind draws "28pt" as 28 pixels, so both units mean the same here. */
function parseSize(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const digits = /^\s*(\d+(?:\.\d+)?)\s*(?:pt|px)?\s*$/.exec(value)?.[1];
  return digits === undefined ? null : Number(digits);
}

function parseWeight(value: unknown): number | null {
  const word = parseKeyword(typeof value === 'number' ? String(value) : value);
  if (word === 'bold') return 700;
  if (word === 'normal') return 400;
  return word !== null && /^[1-9]00$/.test(word) ? Number(word) : null;
}

function parseDecoration(value: unknown): TopicStyle['decoration'] | null {
  const word = parseKeyword(value);
  return word === 'none' || word === 'underline' || word === 'line-through' ? word : null;
}

function parseAlign(value: unknown): TopicStyle['align'] | null {
  const word = parseKeyword(value);
  return word === 'left' || word === 'center' || word === 'right' ? word : null;
}

/** 'org.xmind.topicShape.roundedRect' -> 'roundedrect' */
function lastSegment(value: unknown): string | null {
  return parseKeyword(value)?.split('.').at(-1) ?? null;
}

function parseShape(value: unknown): Shape | null {
  const name = lastSegment(value);
  if (name === null) return null;
  if (name.endsWith('ellipse') || name.endsWith('circle')) return 'ellipse';
  if (name === 'underline' || name === 'rect') return name;
  return 'roundedRect';
}

function parseLineShape(value: unknown): LineShape | null {
  const name = lastSegment(value);
  if (name === null) return null;
  if (name.includes('elbow')) return 'elbow';
  return name === 'straight' ? 'straight' : 'curve';
}

/** Keeps ordinary names only, and quotes them so odd characters cannot break the CSS value. */
function parseFontNames(value: unknown): string | null {
  if (typeof value !== 'string' || value === 'inherited') return null;
  const names = value
    .split(',')
    .map(name => name.trim().replace(/^(['"])(.*)\1$/, '$2'))
    .filter(name => /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(name) && name !== 'sans-serif');
  return names.length > 0 ? names.map(name => `"${name}"`).join(', ') : null;
}
