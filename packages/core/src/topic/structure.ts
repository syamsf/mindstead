import { isObject, objectsIn } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';
import { childrenOf, listOf, parentKey, topicAt } from './path.ts';
import { detached, type TopicKind } from './tree.ts';

/** What people can choose. A file can hold more, see `structureFor`. */
export type LayoutName = 'balanced' | 'logicRight' | 'logicLeft' | 'org' | 'tree' | 'timeline' | 'fishbone';

/** How the subtopics of one topic are placed. Twigs are those on the ribs of a fishbone, which nobody chooses. */
export type Arrangement = 'beside' | 'org' | 'tree' | 'timeline' | 'fishbone' | 'twigs';

export interface Structure {
  arrangement: Arrangement;
  /** The side it says to grow to. Only the topic everything starts from can choose. */
  side: 'left' | 'right' | null;
  /** On which side of a timeline the subtopics of its topics are. */
  hang: 'both' | 'up' | 'down';
  name: LayoutName;
  /** Whether subtopics are placed the same way, where that is usual. Not beneath the topics of a timeline. */
  passesOn: boolean;
  /** The class in the file, if it is drawn as something else. */
  instead: string | null;
}

export const SKELETON = 'org.xmind.ui.skeleton.structure.style';
const PREFIX = 'org.xmind.ui.';
const DEFAULT = `${PREFIX}map`;

/** What is written for each layout. */
export const CLASSES: Record<LayoutName, string> = {
  balanced: `${PREFIX}map.clockwise`,
  logicRight: `${PREFIX}logic.right`,
  logicLeft: `${PREFIX}logic.left`,
  org: `${PREFIX}org-chart.down`,
  tree: `${PREFIX}tree.right`,
  timeline: `${PREFIX}timeline.horizontal`,
  fishbone: `${PREFIX}fishbone.rightHeaded`,
};

const NAMES: Record<Arrangement, LayoutName> = { beside: 'logicRight', org: 'org', tree: 'tree', timeline: 'timeline', fishbone: 'fishbone', twigs: 'logicRight' };

function understood(structureClass: string): Structure {
  const [family, ...rest] = structureClass.startsWith(PREFIX) ? structureClass.slice(PREFIX.length).split('.') : [''];
  const [kind, variant] = [rest.join('.'), rest.at(-1)];
  const is = (arrangement: Arrangement, side: Structure['side'], isExact = true, more: Partial<Structure> = {}): Structure => ({
    arrangement,
    side,
    hang: 'both',
    passesOn: true,
    name: NAMES[arrangement],
    instead: isExact ? null : structureClass,
    ...more,
  });
  const side = variant === 'left' ? 'left' : 'right';
  switch (family) {
    case 'map':
      return is('beside', null, true, { name: 'balanced' });
    case 'logic':
    case 'logic-chart':
      return is('beside', side, true, { name: side === 'left' ? 'logicLeft' : 'logicRight' });
    case 'org-chart':
      return is('org', null, kind === 'down');
    case 'tree':
      return is('tree', side, kind === 'left' || kind === 'right');
    case 'timeline':
      if (rest[0] !== 'horizontal') return is('tree', 'right', false);
      return is('timeline', 'right', true, { hang: variant === 'up' || variant === 'down' ? variant : 'both' });
    case 'fishbone':
      // The head is where it starts, so it grows away from the side that has the head.
      return is('fishbone', variant === 'leftHeaded' ? 'right' : 'left', variant === 'leftHeaded' || variant === 'rightHeaded');
    default:
      return is('beside', 'right', false);
  }
}

const usable = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' && value !== 'inherited' ? value : null);

/** The class the topic itself has. */
export const ownClass = (topic: Topic): string | null => usable(topic.structureClass);

function skeletonOf(sheet: Sheet): Record<string, unknown> {
  const extension = objectsIn(sheet.extensions).find(e => e.provider === SKELETON);
  return isObject(extension?.content) ? extension.content : {};
}

/** The class a topic has, by itself or because the sheet says so for topics of its kind. */
export function wanted(sheet: Sheet, topic: Topic, kind: TopicKind): string | null {
  const name = { central: 'centralTopic', main: 'mainTopic', floating: 'floatingTopic', sub: 'subTopic', summary: 'summaryTopic', callout: 'calloutTopic' }[kind];
  return ownClass(topic) ?? usable(skeletonOf(sheet)[name]);
}

/** What a topic without a class of its own does, by what the topic above it does. */
function inherited(parent: Structure | null, kind: TopicKind): Structure {
  const plain = understood(parent ? CLASSES.logicRight : DEFAULT);
  if (!parent || kind === 'callout' || kind === 'floating') return plain;
  const isOnLine = kind === 'main' || kind === 'sub';
  switch (parent.arrangement) {
    case 'org':
    case 'tree':
      return parent.passesOn ? understood(CLASSES[parent.arrangement]) : plain;
    case 'timeline':
      return { ...understood(CLASSES.tree), passesOn: false };
    case 'fishbone':
      return isOnLine ? { ...plain, arrangement: 'twigs' } : plain;
    default:
      return plain;
  }
}

export function structureFor(sheet: Sheet, topic: Topic, kind: TopicKind, parent: Structure | null): Structure {
  const own = wanted(sheet, topic, kind);
  return own === null ? inherited(parent, kind) : understood(own);
}

/** The structures of the topics from the outermost one down to the topic at `key`, which comes last. */
export function arrangementsTo(sheet: Sheet, key: string): Structure[] {
  const keys: string[] = [];
  for (let at: string | null = key; at !== null; at = parentKey(at)) keys.unshift(at);
  const found: Structure[] = [];
  for (const [i, at] of keys.entries()) {
    const topic = topicAt(sheet, at);
    if (!topic) return [];
    found.push(structureFor(sheet, topic, kindAt(at, i), found.at(-1) ?? null));
  }
  return found;
}

/** The structure of every topic from the one at `root` on, also of those that are hidden. That topic itself is never a twig. */
export function structuresIn(sheet: Sheet, root = 'r'): Map<Topic, Structure> {
  const start = topicAt(sheet, root);
  const own = arrangementsTo(sheet, root).at(-1);
  if (!start || !own) return new Map();
  const found = new Map<Topic, Structure>([[start, own.arrangement === 'twigs' ? { ...own, arrangement: 'beside' } : own]]);
  if (root === 'r') for (const topic of detached(start)) found.set(topic, structureFor(sheet, topic, 'floating', null));
  for (const [topic, structure] of found) { // it grows while it is walked
    for (const { topic: child, list } of childrenOf(topic)) {
      const kind = list !== 'attached' ? list : topic === sheet.rootTopic ? 'main' : 'sub';
      found.set(child, structureFor(sheet, child, kind, structure));
    }
  }
  return found;
}

function kindAt(key: string, depth: number): TopicKind {
  if (depth === 0) return key === 'r' ? 'central' : 'floating';
  const list = listOf(key);
  if (list !== 'attached') return list;
  return depth === 1 && key.startsWith('r') ? 'main' : 'sub';
}

/** The layout of the topic at `key` as people know it, whether it was chosen for this very topic, and whether it is drawn just as the file has it. */
export function layoutAt(sheet: Sheet, key: string): { name: LayoutName; isOwn: boolean; isExact: boolean } | null {
  const topic = topicAt(sheet, key);
  const structure = arrangementsTo(sheet, key).at(-1);
  return topic && structure ? { name: structure.name, isOwn: ownClass(topic) !== null, isExact: structure.instead === null } : null;
}
