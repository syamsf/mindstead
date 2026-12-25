import { isObject } from '../xmind/guards.ts';
import type { Topic, Workbook } from '../xmind/types.ts';
import { childrenOf, keyOfId, rawChildren } from './path.ts';
import { titleOf } from './tree.ts';

export type Link =
  /** An address that is safe to open. */
  | { kind: 'web'; address: string }
  /** Leads to a topic or sheet of the same map. */
  | { kind: 'topic'; id: string }
  /** A file on somebody's computer, or anything else that cannot be opened. */
  | { kind: 'file' | 'other'; address: string };

const TOPIC = 'xmind:#';
/** Browsers leave these out of addresses, so "java\nscript:" would still run. */
const IGNORED = /[\u0000-\u001f\u007f]/g;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const HOST = /^(?:[\p{L}\p{N}._~-]+|\[[0-9a-f:.]+\])(?::\d{1,5})?(?=[/?#]|$)/iu;
/** Only a name. A password in an address could be read by anyone who sees the map. */
const PERSON = /^[^\s/\\?#@:]+@/;
const MAIL = /^[^\s@/:?#]+@[^\s@/:?#]+$/;

/** The link on a topic, or null if it has none. An attached file is no link. */
export function linkOf({ href }: Topic): Link | null {
  if (typeof href !== 'string' || href.trim() === '' || href.startsWith('xap:')) return null;
  if (href.startsWith(TOPIC)) return { kind: 'topic', id: href.slice(TOPIC.length) };
  const address = cleanAddress(href);
  if (address !== null) return { kind: 'web', address };
  return { kind: /^\s*file:/i.test(href) ? 'file' : 'other', address: href };
}

export const linkTo = (id: string) => TOPIC + id;

/** The complete address for what someone typed, or null if it is nothing that may be opened. */
export function cleanAddress(typed: string): string | null {
  const text = typed.replace(IGNORED, '').trim();
  const isHost = HOST.test(text); // also "localhost:8080", which looks like a scheme
  const scheme = SCHEME.exec(text)?.[1]?.toLowerCase();
  const encoded = (address: string) => address.replace(/[\s<>"]/g, encodeURIComponent);
  if (scheme === 'http' || scheme === 'https') {
    return text.startsWith('://', scheme.length) && HOST.test(text.slice(scheme.length + 3).replace(PERSON, '')) ? encoded(text) : null;
  }
  if (scheme === 'mailto' || scheme === 'tel') return text.length > scheme.length + 1 ? encoded(text) : null;
  if (MAIL.test(text)) return `mailto:${text}`;
  if (text.startsWith('//')) return cleanAddress(`https:${text}`);
  return isHost ? encoded(`https://${text}`) : null;
}

export interface Place {
  sheetIndex: number;
  key: string;
}

/** Where the topic with this id is. The id of a sheet stands for its central topic. */
export function placeOf({ sheets }: Workbook, id: string): Place | null {
  for (const [sheetIndex, sheet] of sheets.entries()) {
    const key = sheet.id === id ? 'r' : keyOfId(sheet, id);
    if (key !== null) return { sheetIndex, key };
  }
  return null;
}

export interface ListedTopic extends Place {
  id: string | undefined;
  title: string;
  /** The title of the topic above, if there is one. */
  parent: string | null;
  /** Where that one is in the list. */
  above: number | null;
  topic: Topic;
}

/** Every topic on every sheet, each followed by what is beneath it. */
export function listTopics({ sheets }: Workbook): ListedTopic[] {
  const listed: ListedTopic[] = [];
  for (const [sheetIndex, { rootTopic }] of sheets.entries()) {
    /** Those still to be listed, the next one last. */
    const open: { topic: unknown; key: string; above: number | null }[] = rawChildren(rootTopic, 'detached').map((topic, i) => ({ topic, key: `f${i}`, above: null })).reverse();
    open.push({ topic: rootTopic, key: 'r', above: null });
    while (open.length > 0) {
      const { topic, key, above } = open.pop()!;
      if (!isObject(topic)) continue;
      const parent = above === null ? null : listed[above]!.title;
      listed.push({ sheetIndex, key, id: typeof topic.id === 'string' ? topic.id : undefined, title: titleOf(topic), parent, above, topic });
      const at = listed.length - 1;
      for (const { step, topic: child } of childrenOf(topic).toReversed()) open.push({ topic: child, key: `${key}.${step}`, above: at });
    }
  }
  return listed;
}
