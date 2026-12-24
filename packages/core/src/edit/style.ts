import { contrast, parseColor, readableOn } from '../style/color.ts';
import { DEFAULT_PALETTE, propertiesOf, resolveStyle, sheetBackground, sheetPalette, type LineShape, type Shape, type TopicStyle } from '../style/resolve.ts';
import { contextAt } from '../style/tree.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { changeTopics } from './content.ts';
import { newId } from './id.ts';
import type { Edit } from './topics.ts';

/** Null means: as the theme says. */
export interface StylePatch {
  fill?: string | 'none' | null;
  textColor?: string | null;
  fontSize?: number | null;
  fontWeight?: number | null;
  align?: TopicStyle['align'] | null;
  shape?: Shape | null;
  borderColor?: string | null;
  borderWidth?: number | null;
  lineShape?: LineShape | null;
  lineWidth?: number | null;
}

/** What lines that belong to no topic can have as well. */
interface LinePatch {
  lineColor?: string | null;
  dash?: 'solid' | 'dash' | 'dot' | null;
}

/** Style properties as in the file. Those that are undefined are taken away. */
type Properties = Record<string, unknown>;

const MOST_COLORS = 12;
/** Text with less contrast than this cannot be read well. */
const LOWEST_CONTRAST = 3;

/** Colors the line to each topic and everything beneath it. Null is the color the theme gives. */
export function setBranchColor(sheet: Sheet, keys: string[], color: string | null): Edit | null {
  const parsed = parseColor(color);
  if (color !== null && parsed === null) return null;
  return changeTopics(sheet, keys.filter(key => key !== 'r'), (topic, key) => {
    const { 'line-color': _, ...rest } = withoutBranchFill(propertiesOf(topic.style));
    if (parsed === null) return withProperties(topic, rest);
    const colored: Properties = { ...rest, 'line-color': write(parsed) };
    if (!hasFixedFill(sheet, key, topic, rest)) return withProperties(topic, colored);
    colored['svg:fill'] = write(parsed);
    const { textColor } = styleWith(sheet, key, topic, colored);
    if (!('fo:color' in rest) && contrast(textColor, parsed) < LOWEST_CONTRAST) colored['fo:color'] = write(readableOn(parsed));
    return withProperties(topic, colored);
  });
}

/** The theme can fill topics with one color, whatever the branch. Then a new branch color would hardly show. */
function hasFixedFill(sheet: Sheet, key: string, topic: Topic, own: Properties): boolean {
  if ('svg:fill' in own || 'fill-pattern' in own) return false;
  const [one, other] = ['#010203', '#fefdfc'].map(color => styleWith(sheet, key, topic, { ...own, 'line-color': color }).fill);
  return one !== null && one === other;
}

/** Takes away the fill, and the text color for it, that came with a branch color rather than from a person. */
function withoutBranchFill(own: Properties): Properties {
  const color = parseColor(own['line-color']);
  // A fill that a person chose always has a pattern, see `propertiesFor`.
  if ('fill-pattern' in own || color === null || parseColor(own['svg:fill']) !== color) return own;
  const { 'svg:fill': _, ...rest } = own;
  if (parseColor(rest['fo:color']) !== readableOn(color)) return rest;
  const { 'fo:color': _text, ...bare } = rest;
  return bare;
}

function styleWith(sheet: Sheet, key: string, topic: Topic, properties: Properties): TopicStyle {
  return resolveStyle({ ...topic, style: { properties } }, contextAt(sheet, key)!);
}

export function setTopicStyle(sheet: Sheet, keys: string[], patch: StylePatch): Edit | null {
  const changes = propertiesFor(patch);
  if (patch.fill === undefined || patch.textColor !== undefined) return changeTopics(sheet, keys, topic => withChanges(topic, changes));
  return changeTopics(sheet, keys, (topic, key) => {
    const old = propertiesOf(topic.style);
    const isAutomatic = old['fo:color'] !== undefined && old['fo:color'] === textColorFor(sheet, key, topic, { ...old, 'fo:color': undefined });
    const filled = { ...old, ...(isAutomatic && { 'fo:color': undefined }), ...changes };
    const textColor = filled['fo:color'] ?? textColorFor(sheet, key, topic, filled);
    return withChanges(topic, { ...changes, 'fo:color': textColor });
  });
}

/** The text color to write for a topic with a fill of its own, if the one it has from the theme cannot be read there. */
function textColorFor(sheet: Sheet, key: string, topic: Topic, own: Properties): string | undefined {
  if (!('svg:fill' in own) && !('fill-pattern' in own)) return undefined;
  const { textColor, fill } = styleWith(sheet, key, topic, own);
  const behind = fill ?? sheetBackground(sheet);
  return contrast(textColor, behind) < LOWEST_CONTRAST ? write(readableOn(behind)) : undefined;
}

/** The topic with these style properties besides those it has. */
export function withChanges(topic: Topic, changes: Properties): Topic {
  const kept = Object.entries({ ...propertiesOf(topic.style), ...changes }).filter(([, value]) => value !== undefined);
  return withProperties(topic, Object.fromEntries(kept));
}

/** Back to the theme, except for the color of the branch. */
export function resetStyle(sheet: Sheet, keys: string[]): Edit | null {
  return changeTopics(sheet, keys, topic => {
    const own = propertiesOf(topic.style);
    const bare = withoutBranchFill(own);
    const isOwned = (name: string) => OWNED.has(name) && (name in bare || !(name in own));
    return withProperties(topic, Object.fromEntries(Object.entries(own).filter(([name]) => !isOwned(name))));
  });
}

/** The properties to write for these values, the way XMind writes them. Values that cannot be used are left out. */
export function propertiesFor(patch: StylePatch & LinePatch): Properties {
  const properties: Properties = {};
  function put<T>(name: string, value: T | null | undefined, text: (value: T) => string | null) {
    if (value === undefined) return;
    const written = value === null ? undefined : text(value);
    if (written !== null) properties[name] = written;
  }
  const color = (value: string) => {
    const parsed = parseColor(value);
    return parsed === null ? null : write(parsed);
  };
  const points = (value: number) => (Number.isFinite(value) && value >= 0 ? `${value}pt` : null);
  if (patch.fill === 'none') {
    Object.assign(properties, { 'svg:fill': undefined, 'fill-pattern': 'none' });
  } else {
    put('svg:fill', patch.fill, color);
    if (patch.fill === null) properties['fill-pattern'] = undefined;
    else if ('svg:fill' in properties) properties['fill-pattern'] = 'solid';
  }
  put('fo:color', patch.textColor, color);
  put('fo:font-size', patch.fontSize, points);
  put('fo:font-weight', patch.fontWeight, String);
  put('fo:text-align', patch.align, String);
  put('shape-class', patch.shape, shape => `org.xmind.topicShape.${shape}`);
  put('border-line-color', patch.borderColor, color);
  put('border-line-width', patch.borderWidth, points);
  put('line-class', patch.lineShape, shape => `org.xmind.branchConnection.${shape}`);
  put('line-width', patch.lineWidth, points);
  put('line-color', patch.lineColor, color);
  put('line-pattern', patch.dash, String);
  return properties;
}

const OWNED = new Set(
  Object.keys(
    propertiesFor({ fill: null, textColor: null, fontSize: null, fontWeight: null, align: null, shape: null, borderColor: null, borderWidth: null, lineShape: null, lineWidth: null }),
  ),
);

/** XMind writes colors in capitals. */
const write = (color: string) => color.toUpperCase();

/** The topic with exactly these style properties, or the same topic if it has them already. */
export function withProperties(topic: Topic, properties: Properties): Topic {
  const own = propertiesOf(topic.style);
  const names = Object.keys(properties);
  if (names.length === Object.keys(own).length && names.every(name => own[name] === properties[name])) return topic;
  if (names.length === 0) {
    const { style: _, ...rest } = topic;
    return rest;
  }
  return { ...topic, style: { id: newId(), ...topic.style, properties } };
}

/** Colors to choose from: the theme's, then the app's own. */
export function branchPalette(sheet: Sheet): string[] {
  return [...new Set([...sheetPalette(sheet), ...DEFAULT_PALETTE])].slice(0, MOST_COLORS);
}
