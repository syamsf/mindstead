import { parseColor } from '../style/color.ts';
import { propertiesOf } from '../style/resolve.ts';
import { CLASSES, SKELETON, structureFor, wanted, type LayoutName } from '../topic/structure.ts';
import { isObject } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { changeTopics } from './content.ts';
import { newId } from './id.ts';
import type { Edit } from './topics.ts';

/** Null is the layout of the map. For the central topic, which is the whole map, there has to be one. */
export function setLayout(sheet: Sheet, keys: string[], name: LayoutName | null): Edit | null {
  const isWhole = keys.includes('r');
  if (isWhole && name === null) return null;
  const changed = changeTopics(sheet, keys, (topic, key) => {
    if (name === null) return withoutClass(topic);
    if (key === 'r') {
      const now = structureFor(sheet, topic, 'central', null);
      // There are several ways to be balanced, and people only chose that it is.
      if (wanted(sheet, topic, 'central') !== null && now.name === name && now.instead === null) return topic;
    }
    return topic.structureClass === CLASSES[name] ? topic : { ...topic, structureClass: CLASSES[name] };
  });
  const skeleton = isWhole && changed ? withSkeleton(sheet, CLASSES[name!]) : {};
  return changed && { sheet: { ...changed.sheet, ...skeleton }, selection: keys };
}

function withoutClass(topic: Topic): Topic {
  if (!('structureClass' in topic)) return topic;
  const { structureClass: _, ...rest } = topic;
  return rest;
}

/** Where the sheet names a layout for its main topics, they would not follow the map. */
function withSkeleton({ extensions }: Sheet, centralTopic: string): Pick<Sheet, 'extensions'> {
  if (!Array.isArray(extensions)) return {};
  const at = extensions.findIndex(extension => isObject(extension) && extension.provider === SKELETON);
  const content = extensions[at]?.content;
  if (!isObject(content)) return {};
  const { mainTopic: _, ...rest } = content;
  return { extensions: extensions.with(at, { ...extensions[at]!, content: { ...rest, centralTopic } }) };
}

/** Null is the background the theme gives. */
export function setBackground(sheet: Sheet, color: string | null): Edit | null {
  const parsed = parseColor(color);
  if (color !== null && parsed === null) return null;
  const { 'svg:fill': old, ...rest } = propertiesOf(sheet.style);
  if (parsed === null) {
    if (old === undefined) return null;
    if (Object.keys(rest).length > 0) return { sheet: { ...sheet, style: { ...sheet.style, properties: rest } }, selection: [] };
    const { style: _, ...bare } = sheet;
    return { sheet: bare, selection: [] };
  }
  if (parseColor(old) === parsed) return null;
  return { sheet: { ...sheet, style: { id: newId(), ...sheet.style, properties: { ...rest, 'svg:fill': parsed.toUpperCase() } } }, selection: [] };
}
