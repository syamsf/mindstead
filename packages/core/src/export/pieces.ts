import { zipSync } from 'fflate';
import { sheetTitle } from '../edit/sheets.ts';
import { boundsOf, type Scene } from '../scene/build.ts';
import { isWithin, outermost, rawChildren, topicAt } from '../topic/path.ts';
import { ownerOf, straysOf } from '../topic/groups.ts';
import { titleOf } from '../topic/tree.ts';
import { isObject } from '../xmind/guards.ts';
import { ALREADY_COMPRESSED } from '../xmind/save.ts';
import type { Topic, Workbook } from '../xmind/types.ts';

export type What = 'map' | 'selected' | 'branches' | 'sheets';

/** What goes into one exported file. */
export interface Piece {
  /** What the file is about. Use `fileNames` for the name of the file. */
  name: string;
  sheetIndex: number;
  /** The key of the topic in the center. */
  root: string;
  /** Only this topic and what is beneath it, in the places they have around `root`. */
  crop: string | null;
}

interface View {
  workbook: Workbook;
  sheetIndex: number;
  root: string;
  selection: string[];
}

export function piecesOf({ workbook, sheetIndex, root, selection }: View, name: string, what: What): Piece[] {
  const sheet = workbook.sheets[sheetIndex]!;
  const titleAt = (key: string) => titleOf(topicAt(sheet, key));
  switch (what) {
    case 'map':
      return [{ name: root === 'r' ? name : titleAt(root), sheetIndex, root, crop: null }];
    case 'selected':
      return outermost(selection.filter(key => topicAt(sheet, key))).map(key => ({ name: titleAt(key), sheetIndex, root, crop: key }));
    case 'branches':
      return mainKeys(sheet.rootTopic).map(key => ({ name: titleAt(key), sheetIndex, root: key, crop: null }));
    case 'sheets':
      return workbook.sheets.map((each, i) => ({ name: sheetTitle(each, i), sheetIndex: i, root: 'r', crop: null }));
  }
}

/** The keys of the topics that lines lead to from the central one. */
function mainKeys(central: Topic): string[] {
  const attached = rawChildren(central).flatMap((topic, i) => (isObject(topic) ? [`r.${i}`] : []));
  return [...attached, ...straysOf(central).map(({ key }) => `r.${key}`)];
}

/** The scene without everything that is not beneath one topic. */
export function cropScene(scene: Scene, key: string): Scene {
  const nodes = scene.nodes.filter(node => isWithin(node.key, key));
  const edges = scene.edges.filter(edge => edge.key !== key && isWithin(edge.key, key));
  const groups = scene.groups.filter(({ topic }) => isWithin(topic, key));
  const isInside = (end: string) => isWithin(ownerOf(end), key);
  const relationships = scene.relationships.filter(({ from, to }) => isInside(from) && isInside(to));
  return { ...scene, nodes, edges, groups, relationships, bounds: boundsOf(nodes, groups, relationships) };
}

const LONGEST = 120;
/** Names that Windows keeps for devices, whatever comes after a dot. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i;

/** File names that work on every system, are at most 120 bytes long and differ in more than capitals. */
export function fileNames(titles: string[], extension: string): string[] {
  const cleaned = titles.map(title => {
    const name = title
      .replace(/[\p{Cs}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '')
      .replace(/[\\/:*?"<>|\p{Cc}\s]+/gu, ' ')
      .replace(/^[ .]+|[ .]+$/g, '');
    return cut(name.replace(RESERVED, '$1_'), LONGEST - extension.length - 1) || 'Untitled';
  });
  const same = (name: string) => name.normalize('NFC').toLowerCase();
  const taken = new Set(cleaned.map(same));
  const used = new Set<string>();
  const next = new Map<string, number>();
  return cleaned.map(name => {
    let unique = name;
    if (used.has(same(name))) {
      let number = next.get(same(name)) ?? 2;
      do {
        const suffix = ` ${number++}`;
        unique = cut(name, LONGEST - extension.length - 1 - suffix.length) + suffix;
      } while (taken.has(same(unique)) || used.has(same(unique)));
      next.set(same(name), number);
    }
    used.add(same(unique));
    return `${unique}.${extension}`;
  });
}

/** The start of a text, at most this many bytes long and without half characters. */
function cut(text: string, bytes: number): string {
  let [kept, length] = ['', 0];
  for (const character of text) {
    length += new TextEncoder().encode(character).length;
    if (length > bytes) return kept.trimEnd();
    kept += character;
  }
  return kept;
}

export function zipFiles(files: Record<string, Uint8Array>): Uint8Array {
  const entries = Object.entries(files).map(([name, data]) => [name, [data, { level: ALREADY_COMPRESSED.test(name) ? 0 : 6 }]]);
  return zipSync(Object.fromEntries(entries));
}
