import { strFromU8, strToU8 } from 'fflate';
import { onOneLine } from '../edit/clip.ts';
import { propertiesFor, withProperties } from '../edit/style.ts';
import { childrenInTree } from '../layout/tree.ts';
import { FALLBACK_FONTS, propertiesOf, resolveStyle, type StyleContext, type TopicStyle } from '../style/resolve.ts';
import { styledTopics } from '../style/tree.ts';
import { ownerOf, relationshipsOf } from '../topic/groups.ts';
import { childrenOf, isWithin, rawChildren, topicAt } from '../topic/path.ts';
import { arrangementsTo, CLASSES, ownClass } from '../topic/structure.ts';
import { titleOf } from '../topic/tree.ts';
import { isObject } from '../xmind/guards.ts';
import { isMentioned } from '../xmind/resources.ts';
import type { Sheet, Topic, Workbook } from '../xmind/types.ts';
import type { Piece } from './pieces.ts';

/** A map with only this piece, and only the files it needs. */
export function pieceWorkbook(workbook: Workbook, { sheetIndex, root, crop }: Piece): Workbook {
  const whole = workbook.sheets[sheetIndex]!;
  const key = crop ?? root;
  const sheet = crop === null && root === 'r' ? whole : key === 'r' ? withoutFloating(whole) : branchSheet(whole, key);
  return { sheets: [sheet], entries: entriesFor(workbook, sheet) };
}

function withoutFloating(sheet: Sheet): Sheet {
  const { detached: _, ...children } = sheet.rootTopic.children ?? {};
  return { ...sheet, ...relationshipsIn(sheet, 'r'), rootTopic: { ...sheet.rootTopic, children } };
}

function branchSheet(sheet: Sheet, key: string): Sheet {
  const { position: _position, branch: _branch, ...topic } = topicAt(sheet, key)!;
  const styles = new Map(styledTopics(sheet, key, true).map(styled => [styled.key, styled.style]));
  const context: StyleContext = { sheet, parent: null, parentKind: null, kind: 'central', mainIndex: 0 };
  const rootTopic = restyled({ ...topic, structureClass: classAtCenter(sheet, key) }, key, styles, context);
  return { ...sheet, ...relationshipsIn(sheet, key), ...(titleOf(topic) && { title: onOneLine(titleOf(topic)) }), rootTopic };
}

/** Beside a topic in the center, everything grows to the right. Other layouts stay, under the name the file has for them. */
function classAtCenter(sheet: Sheet, key: string): string {
  const { arrangement, name } = arrangementsTo(sheet, key).at(-1)!;
  if (arrangement === 'beside' || arrangement === 'twigs') return CLASSES.logicRight;
  return ownClass(topicAt(sheet, key)!) ?? CLASSES[name];
}

/** Those with both ends at the topic with this key or beneath it. */
function relationshipsIn(sheet: Sheet, key: string): Pick<Sheet, 'relationships'> {
  if (!Array.isArray(sheet.relationships)) return {};
  const isInside = (end: string | null) => end !== null && isWithin(ownerOf(end), key);
  const inside = relationshipsOf(sheet).filter(({ from, to }) => isInside(from) && isInside(to));
  return { relationships: inside.map(({ index }) => sheet.relationships![index]!) };
}

/* ---------- styles ---------- */

/**
 * In another place the theme says something else about a topic. This writes down what would differ, on the
 * topic itself and on everything beneath it. `styles` holds how they should look, by their old keys.
 */
function restyled(topic: Topic, key: string, styles: Map<string, TopicStyle>, context: StyleContext): Topic {
  const { topic: own, style } = matching(topic, styles.get(key)!, context);
  const found = childrenOf(topic);
  if (found.length === 0) return own;
  const inTree = new Map(childrenInTree(topic).map((child, i) => [child, i]));
  const changed = new Map<unknown, Topic>();
  for (const { step, list, topic: child } of found) {
    const index = inTree.get(child);
    const kind = index === undefined ? (list === 'callout' ? 'callout' : 'summary') : context.kind === 'central' ? 'main' : 'sub';
    const mainIndex = kind === 'main' ? index! : context.mainIndex;
    changed.set(child, restyled(child, `${key}.${step}`, styles, { ...context, parent: style, parentKind: context.kind, kind, mainIndex }));
  }
  const children = { ...topic.children };
  for (const list of new Set(found.map(each => each.list))) children[list] = rawChildren(topic, list).map(child => changed.get(child) ?? (child as Topic));
  return { ...own, children };
}

function matching(topic: Topic, want: TopicStyle, context: StyleContext): { topic: Topic; style: TopicStyle } {
  let [result, style] = [topic, resolveStyle(topic, context)];
  // Some values follow from others, so writing one can change a second one.
  for (let round = 0; round < 4; round++) {
    const properties = differences(style, want, context.kind === 'central');
    if (Object.keys(properties).length === 0) break;
    const all = { ...propertiesOf(result.style), ...properties };
    result = withProperties(result, Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined)));
    style = resolveStyle(result, context);
  }
  return { topic: result, style };
}

function differences(is: TopicStyle, want: TopicStyle, isCentral: boolean): Record<string, unknown> {
  const differs = (name: keyof TopicStyle) => is[name] !== want[name];
  const pick = <K extends keyof TopicStyle>(name: K) => (differs(name) ? { [name]: want[name] } : {}) as Partial<Pick<TopicStyle, K>>;
  const properties = propertiesFor({
    ...(differs('fill') && { fill: want.fill ?? 'none' }),
    ...pick('textColor'),
    ...pick('fontSize'),
    ...pick('fontWeight'),
    ...pick('align'),
    ...pick('shape'),
    ...pick('borderColor'),
    ...pick('borderWidth'),
    ...pick('lineShape'),
    ...pick('lineWidth'),
  });
  // One property colors the line to a topic and those leaving it. The first is always drawn, unless there is none.
  const line = isCentral ? 'lineColor' : 'incomingColor';
  if (differs(line)) properties['line-color'] = want[line].toUpperCase();
  if (differs('italic')) properties['fo:font-style'] = want.italic ? 'italic' : 'normal';
  if (differs('decoration')) properties['fo:text-decoration'] = want.decoration;
  if (differs('fontFamily')) {
    const named = want.fontFamily === FALLBACK_FONTS ? 'Inter Variable' : want.fontFamily.slice(0, -`, ${FALLBACK_FONTS}`.length);
    properties['fo:font-family'] = named.replaceAll('"', '');
  }
  return properties;
}

/* ---------- files ---------- */

/** Everything but attachments of other topics, and pictures and copies of the whole map. */
function entriesFor({ entries }: Workbook, sheet: Sheet): Workbook['entries'] {
  const text = JSON.stringify(sheet);
  const isNeeded = (name: string) =>
    name.startsWith('resources/') ? isMentioned(name, text) : name !== 'content.xml' && !name.startsWith('Thumbnails/');
  const kept = Object.fromEntries(Object.entries(entries).filter(([name]) => isNeeded(name)));
  const isListed = (name: string) => name === 'content.json' || name in kept;
  changeJson(kept, 'manifest.json', manifest => {
    if (!isObject(manifest['file-entries'])) return manifest;
    return { ...manifest, 'file-entries': Object.fromEntries(Object.entries(manifest['file-entries']).filter(([name]) => isListed(name))) };
  });
  changeJson(kept, 'metadata.json', ({ activeSheetId, ...metadata }) => {
    const hasActive = activeSheetId !== undefined && sheet.id !== undefined;
    return { ...metadata, ...(hasActive && { activeSheetId: sheet.id }) };
  });
  return kept;
}

function changeJson(entries: Workbook['entries'], name: string, change: (value: Record<string, unknown>) => unknown): void {
  const bytes = entries[name];
  if (!bytes) return;
  try {
    const value: unknown = JSON.parse(strFromU8(bytes));
    if (isObject(value)) entries[name] = strToU8(JSON.stringify(change(value)));
  } catch {
    // It could not be read before either.
  }
}
