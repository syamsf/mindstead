import { parseKeeping, type Sheet, type Workbook } from '@mindmap/core';

/** A map with changes that may not be on the server yet. */
export interface Draft {
  /** One for each time a map is opened. */
  id: string;
  path: string;
  /** The version on the server that the changes were made to. */
  base: string;
  workbook: Workbook;
  /** Fingerprints of the saves that were sent and never answered. Any of them may have arrived, or still arrive. */
  sent: string[];
  /** When, in milliseconds since 1970. Later drafts always have a higher number. */
  changed: number;
}

/** Keeps drafts in this browser, where they survive a closed tab. */
export interface Drafts {
  put(draft: Draft): Promise<void>;
  /** Does nothing if there is a newer draft with this id by now. */
  remove(draft: Draft): Promise<void>;
  /**
   * The drafts that closed tabs left, newest first, of all maps or of one. They belong to this page from now on,
   * and no other tab gets them, until it closes or releases them. Takes none if `isWanted` says no by then.
   */
  claim(isWanted: () => boolean, path?: string): Promise<Draft[]>;
  /** Says that this page no longer looks after the draft, or will not once `after` is over. `claim` waits for that. */
  release(id: string, after?: Promise<void>): void;
}

/** What the file `content.json` holds. Equal texts mean equal maps. */
export const contentOf = (workbook: Workbook) => JSON.stringify(workbook.sheets);

/** A short text that is different for different contents. Browsers offer real hashes only over https. */
export function fingerprintOf(content: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < content.length; i++) {
    const code = content.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [content.length, a >>> 0, b >>> 0].map(part => part.toString(36)).join('-');
}

export function newDraftId(): string {
  return [...crypto.getRandomValues(new Uint32Array(4))].map(part => part.toString(36)).join('');
}

/** Calls `onDone` with the files of a draft, or with null if one is not there. */
function readAll(files: IDBObjectStore, { id, names }: Stored, onDone: (entries: Workbook['entries'] | null) => void): void {
  if (!names) {
    const request = files.get(id);
    request.onsuccess = () => onDone((request.result as Workbook['entries'] | undefined) ?? null);
    return;
  }
  const found = new Map<string, Uint8Array | undefined>();
  const finish = () => onDone([...found.values()].includes(undefined) ? null : (Object.fromEntries(found) as Workbook['entries']));
  if (names.length === 0) return finish();
  let left = names.length;
  for (const name of names) {
    found.set(name, undefined); // in the order of the map
    const request = files.get([id, name]);
    request.onsuccess = () => {
      found.set(name, request.result as Uint8Array | undefined);
      if (--left === 0) finish();
    };
  }
}

function deleteAll(drafts: IDBObjectStore, files: IDBObjectStore, { id, names }: Stored): void {
  drafts.delete(id);
  files.delete(id);
  for (const name of names ?? []) files.delete([id, name]);
}

const NAME = 'mindmap';
/** How long other tabs have to say which drafts are theirs. */
const PATIENCE = 200;

/**
 * `names` are those of the files, each of which is kept by itself under the key [id, name].
 * Without `names`, an earlier version of the app wrote it, which kept all files together under the id.
 */
type Stored = Omit<Draft, 'workbook'> & { content: string; names?: string[] };

export function openDrafts(): Drafts {
  const own = new Set<string>();
  const leaving = new Set<Promise<void>>();
  /** The files last written for each draft. They rarely change and can be large, so they are written once. */
  const written = new Map<string, Workbook['entries']>();

  const channel = new BroadcastChannel(NAME);
  const listeners = new Set<(ids: string[]) => void>();
  channel.onmessage = ({ data }: MessageEvent<{ question?: true; answer?: string[] }>) => {
    if (data.question) channel.postMessage({ answer: [...own] });
    if (data.answer) for (const listen of listeners) listen(data.answer);
  };
  async function draftsOfOpenTabs(): Promise<Set<string>> {
    const ids = new Set<string>();
    const listen = (answer: string[]) => answer.forEach(id => ids.add(id));
    listeners.add(listen);
    channel.postMessage({ question: true });
    await new Promise(resolve => setTimeout(resolve, PATIENCE));
    listeners.delete(listen);
    return ids;
  }

  let database: Promise<IDBDatabase> | null = null;
  function connect(): Promise<IDBDatabase> {
    database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('drafts', { keyPath: 'id' });
        request.result.createObjectStore('files');
      };
      request.onsuccess = () => {
        // The browser closes it when the person clears its storage.
        request.result.onclose = () => (database = null);
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    }).catch((error: unknown) => {
      database = null; // so that the next try starts afresh
      throw error;
    });
    return database;
  }

  /** Runs `work` in one step that happens completely or not at all. */
  async function inOneStep(work: (drafts: IDBObjectStore, files: IDBObjectStore) => void): Promise<void> {
    const connection = await connect();
    await new Promise<void>((resolve, reject) => {
      const transaction = connection.transaction(['drafts', 'files'], 'readwrite', { durability: 'strict' });
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      work(transaction.objectStore('drafts'), transaction.objectStore('files'));
    });
  }

  /**
   * Each draft gets a new id in the same step in which it is found, so of several tabs only one can have it.
   * It also shuts out a tab that was asleep and did not answer: what that one writes later is another draft.
   */
  async function claim(isWanted: () => boolean, path?: string): Promise<Draft[]> {
    await Promise.all(leaving);
    let seen: Stored[] = [];
    await inOneStep(drafts => {
      const request = drafts.getAll();
      request.onsuccess = () => (seen = request.result as Stored[]);
    });
    const orphans = seen.filter(draft => !own.has(draft.id) && (path === undefined || draft.path === path));
    if (orphans.length === 0) return [];
    const taken = await draftsOfOpenTabs();
    if (!isWanted()) return [];

    const newIds = new Map(orphans.filter(({ id }) => !taken.has(id)).map(({ id }) => [id, newDraftId()]));
    for (const id of newIds.values()) own.add(id); // before anyone can see them
    const claimed: Draft[] = [];
    try {
      await inOneStep((drafts, files) => {
        for (const [id, newId] of newIds) {
          const request = drafts.get(id);
          request.onsuccess = () => {
            const stored = request.result as Stored | undefined;
            if (!stored) return; // another tab was faster
            readAll(files, stored, entries => {
              if (!entries) return console.warn('A draft without its files is left alone', id);
              const { content, names: _, ...draft } = stored;
              deleteAll(drafts, files, stored);
              drafts.put({ ...stored, id: newId, names: Object.keys(entries) });
              for (const [name, bytes] of Object.entries(entries)) files.put(bytes, [newId, name]);
              claimed.push({ ...draft, id: newId, workbook: { sheets: parseKeeping(content) as Sheet[], entries } });
            });
          };
        }
      });
    } catch (error) {
      for (const id of newIds.values()) own.delete(id);
      throw error;
    }
    const isUseful = isWanted();
    const kept = new Set(isUseful ? claimed.map(({ id }) => id) : []);
    for (const id of newIds.values()) if (!kept.has(id)) own.delete(id);
    if (!isUseful) return [];
    for (const { id, workbook } of claimed) written.set(id, workbook.entries);
    return claimed.sort((a, b) => b.changed - a.changed);
  }
  let lastClaim: Promise<unknown> = Promise.resolve();

  return {
    async put({ workbook, ...draft }) {
      own.add(draft.id);
      const { entries } = workbook;
      const before = written.get(draft.id) ?? {};
      const stored: Stored = { ...draft, content: contentOf(workbook), names: Object.keys(entries) };
      if (before !== entries) written.set(draft.id, {}); // until this has worked, nothing is certain
      await inOneStep((drafts, files) => {
        // All may be gone, for instance when the person has cleared the browser's storage.
        const count = drafts.count(draft.id);
        count.onsuccess = () => {
          const there = count.result === 0 ? {} : before;
          for (const [name, bytes] of Object.entries(entries)) if (there[name] !== bytes) files.put(bytes, [draft.id, name]);
          for (const name of Object.keys(there)) if (!Object.hasOwn(entries, name)) files.delete([draft.id, name]);
        };
        drafts.put(stored);
      });
      written.set(draft.id, entries);
    },

    async remove({ id, changed }) {
      await inOneStep((drafts, files) => {
        const request = drafts.get(id);
        request.onsuccess = () => {
          const stored = request.result as Stored | undefined;
          if (!stored || stored.changed > changed) return;
          deleteAll(drafts, files, stored);
          written.delete(id);
        };
      });
    },

    claim(isWanted, path) {
      const claimed = lastClaim.then(() => claim(isWanted, path));
      lastClaim = claimed.catch(() => {});
      return claimed;
    },

    release(id, after) {
      const letGo = () => {
        own.delete(id);
        written.delete(id);
      };
      if (!after) return letGo();
      const done = after.then(letGo).finally(() => leaving.delete(done));
      leaving.add(done);
    },
  };
}
