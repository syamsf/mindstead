import { contrast, parseColor } from '../style/color.ts';
import { propertiesOf, resolveGroupStyle, sheetBackground } from '../style/resolve.ts';
import { styledTopics, type StyledTopic } from '../style/tree.ts';
import { runsOf } from '../text/runs.ts';
import { boundariesOf, masterBoundariesOf } from '../topic/groups.ts';
import { titleOf } from '../topic/tree.ts';
import { isObject, objectsIn } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { changeTopics } from './content.ts';
import { setPartStyle } from './groups.ts';
import { withChanges } from './style.ts';
import type { Edit } from './topics.ts';

const LEAST_CONTRAST = 2;
type Entry = Record<string, unknown>;

const isLost = (color: string | null, behind: string) => color !== null && contrast(color, behind) < LEAST_CONTRAST;

/** What is behind the title of a topic, or null if the person chose that color too. */
function groundOf({ topic, style }: StyledTopic, behind: string): string | null {
  return parseColor(propertiesOf(topic.style)['svg:fill']) !== null && style.fill !== null ? null : (style.fill ?? behind);
}

/** The color of its own that a part of a title has. */
const colorOf = (part: Entry) => parseColor(part['fo:color'] ?? propertiesOf(part.style)['fo:color']);

/** The topics, relationships and boundaries with a text color of their own that is hard to see on what the theme or the sheet puts behind it. */
export function hardToRead(sheet: Sheet): string[] {
  const behind = sheetBackground(sheet);
  const isPartLost = (kind: 'boundary' | 'relationship', entry: Entry) => {
    if (titleOf(entry as Topic).trim() === '') return false;
    const own = propertiesOf(entry.style);
    if (kind === 'boundary' && parseColor(own['line-color']) !== null) return false; // chosen together
    return isLost(parseColor(own['fo:color']), kind === 'boundary' ? resolveGroupStyle(sheet, kind, entry.style).color : behind);
  };
  const topics = styledTopics(sheet, 'r', true).flatMap(styled => {
    const { key, topic, style } = styled;
    const ground = groundOf(styled, behind);
    const isTitleLost = ground !== null && (isLost(parseColor(propertiesOf(topic.style)['fo:color']), ground) || (runsOf(topic, style) !== null && objectsIn(topic.attributedTitle).some(part => isLost(colorOf(part), ground))));
    const boundaries = [...boundariesOf(topic), ...masterBoundariesOf(topic)].filter(({ index }) => isPartLost('boundary', (topic.boundaries as unknown as Entry[])[index]!));
    return [...(isTitleLost ? [key] : []), ...boundaries.map(({ index }) => `boundary:${key}:${index}`)];
  });
  const relationships = Array.isArray(sheet.relationships) ? sheet.relationships : [];
  return [...topics, ...relationships.flatMap((entry: unknown, i) => (isObject(entry) && isPartLost('relationship', entry) ? [`relationship:${i}`] : []))];
}

/** Takes away exactly those colors, so that the theme's own are used. Null if all can be read. */
export function resetHardToRead(sheet: Sheet): Edit | null {
  const lost = hardToRead(sheet);
  if (lost.length === 0) return null;
  const behind = sheetBackground(sheet);
  const isTopic = (key: string) => !key.includes(':');
  const styled = new Map(styledTopics(sheet, 'r', true).map(each => [each.key, each]));
  const topics = changeTopics(sheet, lost.filter(isTopic), (topic, key) => {
    const ground = groundOf(styled.get(key)!, behind)!;
    const bare = isLost(parseColor(propertiesOf(topic.style)['fo:color']), ground) ? withChanges(topic, { 'fo:color': undefined }) : topic;
    if (!Array.isArray(topic.attributedTitle)) return bare;
    return { ...bare, attributedTitle: topic.attributedTitle.map((part: unknown) => (isObject(part) && isLost(colorOf(part), ground) ? withoutColor(part) : part)) } as Topic;
  });
  let next = topics?.sheet ?? sheet;
  for (const key of lost) if (!isTopic(key)) next = setPartStyle(next, key, { textColor: null })?.sheet ?? next;
  return { sheet: next, selection: lost };
}

function withoutColor({ 'fo:color': _, ...part }: Entry): Entry {
  if (!isObject(part.style) || !isObject(part.style.properties)) return part;
  const { 'fo:color': _inner, ...properties } = part.style.properties;
  return { ...part, style: { ...part.style, properties } };
}
