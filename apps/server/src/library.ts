import { findIn, openSheets, sheetTitle, textsOf, XmindError, type Found, type TopicText } from '@mindmap/core';
import { StoreError, type Store } from './store.ts';

/** Where a topic is among all maps. */
export interface InMap {
  path: string;
  /** From 1. */
  sheet: number;
  /** Null if the map has only this one. */
  sheetTitle: string | null;
  /** What to call the topic, see `Names`. */
  name: string;
  title: string;
  /** The titles of the topics above it, the outermost first. */
  above: string[];
}

export type FoundInMap = InMap & Pick<Found, 'where' | 'excerpt'>;

/** What the maps contain. */
export interface Library {
  /** Titles come first, then labels, then notes, and within these what is in the map changed last. */
  search(query: string, isWanted?: (path: string) => boolean): Promise<{ found: FoundInMap[]; skipped: string[] }>;
}

interface Contents {
  sheetTitles: string[];
  texts: TopicText[];
}

const ORDER: Found['where'][] = ['title', 'label', 'note'];

/** Remembers what it has read, and reads a map again only when its file has changed. */
export function createLibrary(store: Pick<Store, 'list' | 'read' | 'versionOf'>): Library {
  /** The contents are null for a file that cannot be read. */
  const known = new Map<string, { version: string; contents: Contents | null }>();
  const turns = new Map<string, Promise<unknown>>();

  /** One after another for each map, so that a second request finds what the first one has read. */
  function contentsOf(path: string): Promise<Contents | null> {
    const turn = (turns.get(path) ?? Promise.resolve()).catch(() => {}).then(() => look(path));
    turns.set(path, turn);
    const end = () => turns.get(path) === turn && turns.delete(path);
    turn.then(end, end);
    return turn;
  }
  async function look(path: string): Promise<Contents | null> {
    const last = known.get(path);
    if (last && last.version === (await store.versionOf(path)).version) return last.contents;
    const { bytes, version } = await store.read(path);
    const contents = contentsIn(bytes);
    known.set(path, { version, contents });
    return contents;
  }

  /** The contents of all maps, the one changed last first. */
  async function all(isWanted: (path: string) => boolean): Promise<{ read: ({ path: string } & Contents)[]; skipped: string[] }> {
    const maps = (await store.list()).maps.toSorted((a, b) => b.modified - a.modified);
    const paths = new Set(maps.map(({ path }) => path));
    for (const path of known.keys()) if (!paths.has(path)) known.delete(path);
    const [read, skipped] = [[] as ({ path: string } & Contents)[], [] as string[]];
    for (const { path } of maps) {
      if (!isWanted(path)) continue;
      try {
        const contents = await contentsOf(path);
        if (contents) read.push({ path, ...contents });
        else skipped.push(path);
      } catch (error) {
        if (error instanceof StoreError && error.code === 'missing') continue; // gone since it was listed
        console.error(`Reading ${path}`, error);
        skipped.push(path);
      }
    }
    return { read, skipped };
  }

  const placeIn = (path: string, sheetTitles: string[], { sheetIndex, name, title, above }: Pick<Found, 'sheetIndex' | 'name' | 'title' | 'above'>): InMap => ({
    path,
    sheet: sheetIndex + 1,
    sheetTitle: sheetTitles.length > 1 ? sheetTitles[sheetIndex]! : null,
    name,
    title,
    above,
  });

  return {
    async search(query, isWanted = () => true) {
      const { read, skipped } = await all(isWanted);
      const found = read.flatMap(({ path, sheetTitles, texts }) => findIn(texts, query).map(each => ({ ...placeIn(path, sheetTitles, each), where: each.where, excerpt: each.excerpt })));
      return { found: found.sort((a, b) => ORDER.indexOf(a.where) - ORDER.indexOf(b.where)), skipped };
    },
  };
}

function contentsIn(bytes: Uint8Array): Contents | null {
  try {
    const sheets = openSheets(bytes);
    return { sheetTitles: sheets.map(sheetTitle), texts: textsOf({ sheets, entries: {} }) };
  } catch (error) {
    if (error instanceof XmindError) return null;
    throw error;
  }
}
