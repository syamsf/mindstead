import type { TopicKind } from '../topic/tree.ts';
import { isObject } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { contrast, DARK_TEXT, darkShade, LIGHT_TEXT, mix, parseColor, parseSheerColor, readableOn } from './color.ts';

export type Shape = 'roundedRect' | 'rect' | 'ellipse' | 'underline';
export type LineShape = 'curve' | 'straight' | 'elbow' | 'roundedElbow';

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

/** What a part of a title can have of its own. */
export type RunStyle = Pick<TopicStyle, 'textColor' | 'fontFamily' | 'fontSize' | 'fontWeight' | 'italic' | 'decoration'>;

export interface StyleContext {
  sheet: Sheet;
  /** The parent topic's style. Floating topics use the central topic's. */
  parent: TopicStyle | null;
  parentKind: TopicKind | null;
  kind: TopicKind;
  /** Position among the main topics of the branch this topic belongs to. */
  mainIndex: number;
}

export const DEFAULT_PALETTE = ['#d9534a', '#d98324', '#b59a12', '#3f9a5f', '#1f8a9c', '#3f73c9', '#7d5bbe', '#c2508f'];
/** On light backgrounds and on dark ones. */
const DEFAULT_LINE_COLORS = ['#5b6670', '#9aa3ab'] as const;
/** Of lines that belong to no branch. */
export const plainLineColor = (background: string) => DEFAULT_LINE_COLORS[readableOn(background) === LIGHT_TEXT ? 1 : 0];
/** Likewise, for topics that would not stand out otherwise. */
const PLAIN_FILLS = ['#1d2329', '#e3e7ea'] as const;
const LEAST_FILL_CONTRAST = 1.3;
const DEFAULT_BACKGROUND = '#ffffff';
/** How strongly the branch color shows in a topic that is filled without naming a color. */
const TINT = 0.196;
/** Also the font of everything the app itself writes on a map. */
export const FALLBACK_FONTS = '"Inter Variable", system-ui, sans-serif';

const THEME_KEYS: Record<TopicKind, string> = {
  central: 'centralTopic',
  main: 'mainTopic',
  sub: 'subTopic',
  floating: 'floatingTopic',
  summary: 'summaryTopic',
  callout: 'calloutTopic',
};

interface KindDefaults {
  fill: string | null;
  fontSize: number;
  fontWeight: number;
  shape: Shape;
  lineWidth: number;
  borderWidth?: number;
}

const DEFAULTS: Record<TopicKind, KindDefaults> = {
  central: { fill: '#1d2329', fontSize: 24, fontWeight: 600, shape: 'roundedRect', lineWidth: 3 },
  main: { fill: null, fontSize: 16, fontWeight: 600, shape: 'roundedRect', lineWidth: 2 },
  sub: { fill: null, fontSize: 14, fontWeight: 400, shape: 'underline', lineWidth: 2 },
  floating: { fill: '#e3e7ea', fontSize: 16, fontWeight: 600, shape: 'roundedRect', lineWidth: 2 },
  summary: { fill: null, fontSize: 14, fontWeight: 400, shape: 'roundedRect', lineWidth: 2, borderWidth: 1.5 },
  callout: { fill: '#1d2329', fontSize: 12, fontWeight: 400, shape: 'roundedRect', lineWidth: 2 },
};

export function resolveStyle(topic: Topic, { sheet, parent, parentKind, kind, mainIndex }: StyleContext): TopicStyle {
  const own = propertiesOf(topic.style);
  const themed = [propertiesOf(sheet.theme?.[THEME_KEYS[kind]])];
  // "level3" counts from the central topic: it refines the subtopics right below a main topic.
  if (parentKind === 'main') themed.unshift(propertiesOf(sheet.theme?.level3));
  const defaults = DEFAULTS[kind];

  /** The first usable value: the topic's own, then the theme's. */
  function pick<T>(key: string, parse: (value: unknown) => T | null): T | null {
    return parse(own[key]) ?? pickThemed(key, parse);
  }
  function pickThemed<T>(key: string, parse: (value: unknown) => T | null): T | null {
    for (const properties of themed) {
      const value = parse(properties[key]);
      if (value !== null) return value;
    }
    return null;
  }

  const background = sheetBackground(sheet);
  const themedColor = (key: string, behind: string) => pickThemed(key, value => suited(sheet, parseColor(value), behind));
  const defaultLine = plainLineColor(background);
  const ownLine = parseColor(own['line-color']);
  const branchLine = ownLine ?? (kind === 'main' ? paletteColor(sheet, mainIndex) : null);
  const lineColor = branchLine ?? themedColor('line-color', background) ?? parent?.lineColor ?? defaultLine;
  const incomingColor = branchLine ?? parent?.lineColor ?? lineColor;

  const pattern = pick('fill-pattern', parseKeyword);
  const chosenFill = pattern === 'none' ? 'none' : pick('svg:fill', parseFill);
  const isTinted = kind === 'sub' && pattern !== null && chosenFill === null;
  const unnamedFill = isTinted ? mix(incomingColor, background, TINT) : kind === 'main' ? lineColor : defaults.fill;
  const themedFill = chosenFill === 'none' ? null : (chosenFill ?? unnamedFill);
  // On a background of the sheet's own, a topic can have the same color as what is around it.
  const isLost = themedFill !== null && !isTinted && parseFill(own['svg:fill']) === null && ownBackground(sheet) !== null && contrast(themedFill, background) < LEAST_FILL_CONTRAST;
  const fill = isLost ? PLAIN_FILLS[readableOn(background) === LIGHT_TEXT ? 1 : 0] : themedFill;

  function defaultTextColor(): string {
    if (fill !== null && !isTinted) return readableOn(fill);
    if (readableOn(background) === LIGHT_TEXT) return LIGHT_TEXT;
    if (kind === 'main' || kind === 'sub') return darkShade(incomingColor);
    // An unfilled central topic is written in the color it would have been filled with.
    const unusedFill = pick('svg:fill', parseColor);
    return unusedFill !== null && readableOn(unusedFill) === LIGHT_TEXT ? unusedFill : DARK_TEXT;
  }
  const shape = pick('shape-class', parseShape) ?? defaults.shape;
  // An underline continues the line leading to it, so by default it is just as thick.
  const defaultBorder = shape === 'underline' ? (parent?.lineWidth ?? defaults.lineWidth) : fill === null ? (defaults.borderWidth ?? 0) : 0;
  // The theme's width goes with the theme's shape. An underline that was chosen for this topic needs a line.
  const isOwnUnderline = parseShape(own['shape-class']) === 'underline';
  const borderWidth = parseSize(own['border-line-width']) ?? (isOwnUnderline ? null : pickThemed('border-line-width', parseSize)) ?? defaultBorder;
  const inheritedLineWidth = kind === 'sub' ? parent?.lineWidth : undefined;
  const fonts = pick('fo:font-family', parseFontNames);
  // The theme's text color goes with the theme's fill.
  const textColor = parseColor(own['fo:color']) ?? (isLost ? null : themedColor('fo:color', fill ?? background)) ?? defaultTextColor();

  return {
    fill,
    textColor,
    fontFamily: fonts ? withFallback(fonts) : FALLBACK_FONTS,
    fontSize: clamp(pick('fo:font-size', parseSize) ?? defaults.fontSize, ...FONT_SIZES),
    fontWeight: pick('fo:font-weight', parseWeight) ?? defaults.fontWeight,
    italic: pick('fo:font-style', parseKeyword) === 'italic',
    decoration: pick('fo:text-decoration', parseDecoration) ?? 'none',
    align: pick('fo:text-align', parseAlign) ?? (kind === 'central' ? 'center' : 'left'),
    borderColor: parseColor(own['border-line-color']) ?? themedColor('border-line-color', background) ?? (kind === 'summary' ? textColor : lineColor),
    borderWidth: clamp(borderWidth, 0, 20),
    shape,
    incomingColor,
    lineColor,
    lineWidth: clamp(pick('line-width', parseSize) ?? inheritedLineWidth ?? defaults.lineWidth, 0, 20),
    lineShape: pick('line-class', parseLineShape) ?? 'curve',
  };
}

/** The look of a part of a title that has these properties, in a topic that looks like this. */
export function runStyle(own: Record<string, unknown>, topic: TopicStyle): RunStyle {
  const fonts = parseFontNames(own['fo:font-family']);
  const slant = parseKeyword(own['fo:font-style']);
  return {
    textColor: parseColor(own['fo:color']) ?? topic.textColor,
    fontFamily: fonts ? withFallback(fonts) : topic.fontFamily,
    fontSize: clamp(parseSize(own['fo:font-size']) ?? topic.fontSize, ...FONT_SIZES),
    fontWeight: parseWeight(own['fo:font-weight']) ?? topic.fontWeight,
    italic: slant === null ? topic.italic : slant === 'italic',
    decoration: parseDecoration(own['fo:text-decoration']) ?? topic.decoration,
  };
}

const FONT_SIZES = [6, 200] as const;
const withFallback = (fonts: string) => `${fonts}, ${FALLBACK_FONTS}`;

/** How a boundary or the bracket of a summary looks. The text is a boundary's title. */
export interface GroupStyle {
  color: string;
  width: number;
  dash: 'solid' | 'dash' | 'dot';
  fill: string | null;
  /** The color that `fill` is only a hint of. */
  chosenFill: string | null;
  textColor: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  /** Of a bracket. */
  shape: 'brace' | 'square';
}

export type Arrow = 'none' | 'triangle';

export type RelationshipStyle = GroupStyle & { start: Arrow; end: Arrow };

const BOUNDARY_COLOR = '#9aa3ab';
/** XMind shows only this much of a boundary's fill, so that topics on it stay readable. */
const [SHEER, DEFAULT_SHEER] = [0.2, 0.12];

export function resolveGroupStyle(sheet: Sheet, kind: 'boundary' | 'summary' | 'relationship', own: unknown): GroupStyle {
  const background = sheetBackground(sheet);
  const [first, themed] = [propertiesOf(own), propertiesOf(sheet.theme?.[kind])];
  const pick = <T>(key: string, parse: (value: unknown) => T | null): T | null => parse(first[key]) ?? parse(themed[key]);
  const isBoundary = kind === 'boundary';
  const isGray = kind !== 'summary';
  const pickColor = (key: string, parse: (value: unknown) => string | null, behind: string) => parse(first[key]) ?? suited(sheet, parse(themed[key]), behind);
  const color = pickColor('line-color', value => parseSheerColor(value, background), background) ?? (isGray ? BOUNDARY_COLOR : readableOn(background));
  const fill = pick('svg:fill', parseFill);
  const isFilled = isBoundary && fill !== 'none' && pick('fill-pattern', parseKeyword) !== 'none';
  const fonts = pick('fo:font-family', parseFontNames);
  return {
    color,
    width: clamp(pick('line-width', parseSize) ?? (isBoundary ? 1.5 : 2), 0, 20),
    dash: pick('line-pattern', parseDash) ?? (isGray ? 'dash' : 'solid'),
    fill: !isFilled ? null : fill === null ? mix(BOUNDARY_COLOR, background, DEFAULT_SHEER) : mix(fill, background, SHEER),
    chosenFill: isFilled ? (fill ?? BOUNDARY_COLOR) : null,
    textColor: pickColor('fo:color', parseColor, isBoundary ? color : background) ?? readableOn(isBoundary ? color : background),
    fontFamily: fonts ? withFallback(fonts) : FALLBACK_FONTS,
    fontSize: clamp(pick('fo:font-size', parseSize) ?? (isBoundary ? 11 : 12), 6, 60),
    fontWeight: pick('fo:font-weight', parseWeight) ?? 400,
    shape: pick('shape-class', lastSegment) === 'square' ? 'square' : 'brace',
  };
}

export function resolveRelationshipStyle(sheet: Sheet, own: unknown): RelationshipStyle {
  const group = resolveGroupStyle(sheet, 'relationship', own);
  const [first, themed] = [propertiesOf(own), propertiesOf(sheet.theme?.relationship)];
  const arrow = (key: string) => {
    const name = lastSegment(first[key]) ?? lastSegment(themed[key]);
    // Every kind of arrow is drawn as a triangle. "Attached" is a line that just touches.
    return name === null ? null : name === 'none' || name === 'attached' ? 'none' : 'triangle';
  };
  return { ...group, start: arrow('arrow-begin-class') ?? 'none', end: arrow('arrow-end-class') ?? 'triangle' };
}

/** 'handdrawn-dash' -> 'dash' */
function parseDash(value: unknown): GroupStyle['dash'] | null {
  const word = parseKeyword(value);
  if (word === null) return null;
  return word.includes('dash') ? 'dash' : word.includes('dot') ? 'dot' : word.includes('solid') ? 'solid' : null;
}

export function sheetBackground(sheet: Sheet): string {
  return ownBackground(sheet) ?? themeBackground(sheet);
}

/** The background that was chosen for this sheet, or null if it has that of its theme. */
export function ownBackground(sheet: Sheet): string | null {
  return parseColor(propertiesOf(sheet.style)['svg:fill']);
}

const themeBackground = (sheet: Sheet) => parseColor(propertiesOf(sheet.theme?.map)['svg:fill']) ?? DEFAULT_BACKGROUND;

const LEAST_CONTRAST = 3;

/** A theme's colors go with its background. On another one, those that are hard to see there are left out. */
function suited(sheet: Sheet, color: string | null, behind: string): string | null {
  if (color === null || ownBackground(sheet) === null) return color;
  const now = contrast(color, behind);
  return now < LEAST_CONTRAST && now < contrast(color, themeBackground(sheet)) ? null : color;
}

export function propertiesOf(style: unknown): Record<string, unknown> {
  return isObject(style) && isObject(style.properties) ? style.properties : {};
}

function paletteColor(sheet: Sheet, index: number): string | null {
  const palette = sheetPalette(sheet);
  return palette[index % palette.length] ?? null;
}

/** The theme's colors for branches, or none if it colors them all alike. */
export function sheetPalette(sheet: Sheet): string[] {
  const listed = propertiesOf(sheet.theme?.map)['multi-line-colors'];
  if (typeof listed === 'string') {
    const colors = listed.split(/\s+/).map(parseColor).filter(color => color !== null);
    if (colors.length > 0) return colors;
  }
  const hasTopicStyles = (['central', 'main', 'sub', 'floating'] as const).map(kind => THEME_KEYS[kind]).some(key => isObject(sheet.theme?.[key]));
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

/** Whether the topic has a shape of its own that this app draws as another one. */
export function hasOtherShape(topic: Topic): boolean {
  const name = lastSegment(propertiesOf(topic.style)['shape-class']);
  return name !== null && !['roundedrect', 'rect', 'underline'].includes(name) && parseShape(name) !== 'ellipse';
}

function parseLineShape(value: unknown): LineShape | null {
  const name = lastSegment(value);
  if (name === null) return null;
  if (name === 'roundedelbow') return 'roundedElbow';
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
