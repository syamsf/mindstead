import { nameWith, openXmind, saveXmind, updateOf, type Workbook } from '@mindmap/core';
import { contentOf, fingerprintOf, newDraftId, type Draft, type Drafts } from './drafts.ts';
import { folderOf, inFolder, nameOf } from './route.ts';
import { ServerError, type Server } from './server.ts';

/**
 * - `saving`: there are changes, and they are being sent or will be in a moment
 * - `offline` and `refused`: it did not work, and is tried again now and then
 * - `signed-out`: waits for `retry`
 * - `conflict` and `missing`: waits until the person decides
 */
export type SaveState = 'saved' | 'saving' | 'offline' | 'refused' | 'signed-out' | 'conflict' | 'missing';

export interface Saver {
  /** The map now looks like this. */
  change(workbook: Workbook): void;
  /** What the map looks like now. */
  current(): Workbook;
  /** The server has this newer version by now, and changes go on from it. False, and nothing happens, if something here is not saved. */
  rebase(workbook: Workbook, version: string): boolean;
  /** Something was entered that takes a moment before it becomes a `change`. Until this ends, not all is saved. */
  waitFor(work: Promise<unknown>): void;
  /** Tries now, for example after signing in. */
  retry(): void;
  /** Saves now, and resolves when everything is saved or cannot be for the time being. */
  flush(): Promise<void>;
  /** Whether nothing would be lost if the page closed now. */
  isSafe(): boolean;
  /** The version on the server, if this is exactly what the map looks like, otherwise null. */
  cleanVersion(): string | null;
  /** Adds the map under another name, and gives its path. This saver is finished then. */
  saveAsCopy(): Promise<string>;
  /** Gives up the changes. This saver is finished then. */
  drop(): Promise<void>;
  /** Sends nothing more. What is not saved stays in its draft, together with what is still being waited for. */
  stop(): void;
}

interface Options {
  server: Pick<Server, 'open' | 'versionOf' | 'save' | 'update' | 'create'>;
  drafts: Drafts;
  path: string;
  /** What is on the server. The map is null if it could not be read, and then there has to be a draft. */
  version: string;
  workbook: Workbook | null;
  /** Changes left over from another time, to be sent right away. They may belong to an older version. */
  draft?: Draft;
  onState: (state: SaveState) => void;
}

const PAUSE = 1_000;
/** While changes keep coming. */
const LONGEST_PAUSE = 10_000;
const OFFLINE_PAUSES = [2_000, 4_000, 8_000, 15_000, 30_000];
const REFUSED_PAUSE = 30_000;
/** Saving does not wait longer than this for the browser's own storage. */
const DRAFT_PATIENCE = 2_000;
/** The next page does not wait longer than this for a save that is still running. */
const STOP_PATIENCE = 2_000;
/** Nor longer than this for what was entered last, such as an equation when the part that draws it loads slowly. */
const WORK_PATIENCE = 10_000;

export function createSaver({ server, drafts, path, version, workbook, draft, onState }: Options): Saver {
  const id = draft?.id ?? newDraftId();
  let current = (draft?.workbook ?? workbook)!;
  let changed = draft?.changed ?? 0;
  let sent = draft?.sent ?? [];
  /** The version the next save is meant to replace. */
  let base = draft?.base ?? version;
  /** What the map looks like at `base`, if known. */
  let saved: Workbook | null = draft && draft.base !== version ? null : workbook;
  /** The draft that is in the browser's storage. */
  let stored: Draft | null = draft ?? null;

  let state: SaveState = 'saved';
  let running: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstUnsaved: number | null = null;
  let failures = 0;
  let isFinished = false;
  let isDropped = false;
  /** What was entered and is not in `current` yet. */
  const pending = new Set<Promise<void>>();
  /** From then on, the draft may belong to another page. */
  let isReleased = false;

  // With a save that was never answered, the server may have something else than `saved`.
  const isDirty = () => current !== saved || sent.length > 0;
  const waitsForPerson = () => state === 'conflict' || state === 'missing' || state === 'signed-out';

  /** Nothing is left to send. */
  const rest = () => setState(pending.size > 0 ? 'saving' : 'saved');

  function setState(next: SaveState) {
    if (next === state) return;
    state = next;
    if (!isFinished) onState(next);
  }

  /** Brings the stored draft up to date. Resolves when it is. */
  const keepDraft = oneAtATime(async () => {
    if (isReleased) return;
    try {
      if (isDirty()) {
        const next: Draft = { id, path, base, workbook: current, sent, changed };
        await drafts.put(next);
        stored = next;
      } else if (stored) {
        await drafts.remove(stored);
        stored = null;
      }
    } catch (error) {
      console.warn('This browser cannot keep unsaved changes', error); // so isSafe() stays false
    }
  });

  function saveIn(pause: number) {
    clearTimeout(timer);
    if (!isFinished) timer = setTimeout(() => void attempt(), pause);
  }
  function saveSoon() {
    firstUnsaved ??= Date.now();
    saveIn(Math.max(0, Math.min(PAUSE, firstUnsaved + LONGEST_PAUSE - Date.now())));
  }

  function attempt(): Promise<void> {
    if (running) return running;
    if (isFinished || waitsForPerson() || !isDirty()) return Promise.resolve();
    clearTimeout(timer);
    running = save()
      .catch(onFailure)
      .finally(() => (running = null));
    return running;
  }

  async function save(): Promise<void> {
    // Even at the same version, an earlier save may still be on its way. It stays in `sent` until one is answered.
    if (sent.length > 0 && (await server.versionOf(path)) !== base) await compare();

    const attempted = current;
    if (saved && sent.length === 0 && isDirty() && isSameMap(attempted, saved)) saved = attempted; // such as a finished title that was saved half-typed
    if (isDirty()) {
      const update = saved && updateOf(attempted, saved);
      const bytes = update ?? saveXmind(attempted);
      sent = [...new Set([...sent, fingerprintOf(contentOf(attempted))])];
      firstUnsaved = null;
      await atMost(DRAFT_PATIENCE, keepDraft());
      try {
        base = await (update ? sendUpdate(update, attempted) : server.save(path, bytes, base));
        saved = attempted;
        sent = []; // whatever is still on its way was meant for an older version, and will be turned away
      } catch (error) {
        if (!(error instanceof ServerError && error.problem === 'conflict')) throw error;
        await compare();
      }
    }
    failures = 0;
    void keepDraft();
    if (isDirty()) {
      setState('saving');
      saveSoon();
    } else {
      firstUnsaved = null;
      rest();
    }
  }

  /** Only what changed, or everything if the server cannot do anything with that. */
  function sendUpdate(update: Uint8Array, whole: Workbook): Promise<string> {
    return server.update(path, update, base).catch((error: unknown) => {
      if (!(error instanceof ServerError && error.problem === 'refused')) throw error;
      console.warn('An update was refused', error.reason);
      return server.save(path, saveXmind(whole), base);
    });
  }

  /**
   * The server has another version than expected. It may be one of our own, whose answer was lost.
   * If so, goes on from there, and otherwise throws the conflict.
   */
  async function compare(): Promise<void> {
    const found = await server.open(path);
    const print = fingerprintIn(found.bytes);
    const now = current;
    const isCurrent = print === fingerprintOf(contentOf(now));
    if (print === null || (!isCurrent && !sent.includes(print))) throw new ServerError('conflict');
    base = found.version;
    saved = isCurrent ? now : null;
    sent = [];
  }

  function onFailure(error: unknown) {
    const problem = error instanceof ServerError ? error.problem : 'refused';
    if (!(error instanceof ServerError)) console.error(error);
    switch (problem) {
      case 'offline':
        setState('offline');
        saveIn(OFFLINE_PAUSES[Math.min(failures++, OFFLINE_PAUSES.length - 1)]!);
        break;
      case 'signed-out':
      case 'conflict':
      case 'missing':
        setState(problem);
        break;
      default:
        setState('refused');
        saveIn(REFUSED_PAUSE);
    }
    void keepDraft();
  }

  const onOnline = () => state === 'offline' && void attempt();
  window.addEventListener('online', onOnline);

  function finish() {
    isFinished = true;
    clearTimeout(timer);
    window.removeEventListener('online', onOnline);
  }

  async function drop() {
    finish();
    isDropped = true;
    await running;
    await keepDraft(); // so that nothing is written after the removal
    if (stored) await drafts.remove(stored).catch(console.warn);
    drafts.release(id);
  }

  if (draft) {
    state = 'saving';
    void keepDraft(); // this tab looks after it from now on
    queueMicrotask(() => void attempt());
  }

  return {
    change(next) {
      if (next === current || isDropped || isReleased) return;
      current = next;
      changed = Math.max(Date.now(), changed + 1);
      void keepDraft();
      if (isFinished || running || waitsForPerson()) return; // whatever comes next will find the change
      if (!isDirty()) {
        clearTimeout(timer);
        firstUnsaved = null;
        rest();
      } else if (state === 'saved' || state === 'saving') {
        setState('saving');
        saveSoon();
      } // otherwise the next try is already planned
    },

    current: () => current,

    rebase(next, newer) {
      if (isFinished || running || pending.size > 0 || isDirty() || waitsForPerson()) return false;
      current = saved = next;
      base = newer;
      return true;
    },

    waitFor(work) {
      const over = () => {
        pending.delete(done);
        if (state === 'saving' && !running && !isDirty()) rest();
      };
      const done: Promise<void> = work.then(over, over);
      pending.add(done);
      if (state === 'saved') setState('saving');
    },

    retry() {
      if (state === 'signed-out') setState('saving');
      void attempt();
    },

    async flush() {
      if (isFinished) return;
      do {
        await Promise.all(pending);
        await attempt();
      } while (!isFinished && (isDirty() || pending.size > 0) && state === 'saving');
      await keepDraft();
    },

    isSafe: () => pending.size === 0 && (!isDirty() || stored?.workbook === current),

    cleanVersion: () => (isDirty() || pending.size > 0 ? null : base),

    async saveAsCopy() {
      await atMost(WORK_PATIENCE, Promise.all(pending));
      await running;
      const copy = await addCopy(server, path, current);
      await drop();
      return copy;
    },

    drop,

    stop() {
      if (isFinished) return;
      finish();
      const isKept = (async () => {
        await atMost(WORK_PATIENCE, Promise.all(pending));
        await atMost(STOP_PATIENCE, running);
        await atMost(DRAFT_PATIENCE, keepDraft());
        isReleased = true;
      })();
      drafts.release(id, isKept); // from then on, the next page may send it
    },
  };
}

/** Adds a map that cannot be saved at `path` next to it, and gives the new path. */
export async function addCopy(server: Pick<Server, 'create'>, path: string, workbook: Workbook): Promise<string> {
  const name = nameWith(nameOf(path), ' (my changes)', '.xmind');
  const bytes = saveXmind(workbook);
  const copy = await server.create(inFolder(folderOf(path), name), bytes).catch((error: unknown) => {
    // The folder may be gone together with the map.
    if (error instanceof ServerError && error.problem === 'missing') return server.create(name, bytes);
    throw error;
  });
  return copy.path;
}

export const isSameMap = (a: Workbook, b: Workbook) => a.entries === b.entries && contentOf(a) === contentOf(b);

function fingerprintIn(bytes: Uint8Array): string | null {
  try {
    return fingerprintOf(contentOf(openXmind(bytes)));
  } catch {
    return null; // certainly not ours
  }
}

/** Waits for `task`, but no longer than this. */
const atMost = (ms: number, task: Promise<unknown> | null) => Promise.race([task, new Promise(resolve => setTimeout(resolve, ms))]);

/**
 * Runs `task` whenever asked, but never twice at once: calls that come while it runs share one more run
 * after it. The promise resolves after a run that began after the call.
 */
function oneAtATime(task: () => Promise<void>): () => Promise<void> {
  let current: Promise<void> | null = null;
  let next: Promise<void> | null = null;
  function start(): Promise<void> {
    current = task().finally(() => (current = null));
    return current;
  }
  return () => {
    if (!current) return start();
    next ??= current.then(() => {
      next = null;
      return start();
    });
    return next;
  };
}
