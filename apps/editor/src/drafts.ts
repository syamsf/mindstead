import { parseKeeping, type Sheet, type Workbook } from '@mindmap/core';

/** A map with changes that may not be on the server yet. */
export interface Draft {
  /** One for each time a map is opened. */
  id: string;
  path: string;
  /** The version on the server that the changes were made to. */
  base: string;
  workbook: Workbook;
  /** The content of a save that was sent and never answered, so it may or may not have arrived. */
  sent: string | null;
  /** When, in milliseconds since 1970. Later drafts always have a higher number. */
  changed: number;
}

/** Keeps drafts in this browser, where they survive a closed tab. */
export interface Drafts {
  put(draft: Draft): Promise<void>;
  /** Does nothing if there is a newer draft with this id by now. */
  remove(draft: Draft): Promise<void>;
  /** The drafts of closed tabs, newest first. The others are looked after by their own tab. */
  orphans(): Promise<Draft[]>;
  /** Says that this page no longer looks after the draft, or will not once `after` is over. `orphans` waits for that. */
  release(id: string, after?: Promise<void>): void;
}

/** What the file `content.json` holds. Equal texts mean equal maps. */
export const contentOf = (workbook: Workbook) => JSON.stringify(workbook.sheets);

const NAME = 'mindmap';
/** How long other tabs have to say which drafts are theirs. */
const PATIENCE = 200;

type Stored = Omit<Draft, 'workbook'> & { content: string };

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

  return {
    async put({ workbook, ...draft }) {
      own.add(draft.id);
      const stored: Stored = { ...draft, content: contentOf(workbook) };
      const isNew = written.get(draft.id) !== workbook.entries;
      await inOneStep((drafts, files) => {
        drafts.put(stored);
        if (isNew) files.put(workbook.entries, draft.id);
      });
      written.set(draft.id, workbook.entries);
    },

    async remove({ id, changed }) {
      await inOneStep((drafts, files) => {
        const request = drafts.get(id);
        request.onsuccess = () => {
          const stored = request.result as Stored | undefined;
          if (!stored || stored.changed > changed) return;
          drafts.delete(id);
          files.delete(id);
          written.delete(id);
        };
      });
    },

    async orphans() {
      await Promise.all(leaving);
      let stored: Stored[] = [];
      const files = new Map<string, Workbook['entries']>();
      const read = () =>
        inOneStep((drafts, contents) => {
          const request = drafts.getAll();
          request.onsuccess = () => {
            stored = request.result as Stored[];
            for (const { id } of stored) {
              const entries = contents.get(id);
              entries.onsuccess = () => files.set(id, entries.result as Workbook['entries']);
            }
          };
        });
      await read();
      if (stored.length === 0) return [];
      const taken = await draftsOfOpenTabs();
      await read(); // an open tab may have finished in the meantime
      return stored
        .filter(({ id }) => !own.has(id) && !taken.has(id))
        .sort((a, b) => b.changed - a.changed)
        .map(({ content, ...draft }) => ({ ...draft, workbook: { sheets: parseKeeping(content) as Sheet[], entries: files.get(draft.id) ?? {} } }));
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
