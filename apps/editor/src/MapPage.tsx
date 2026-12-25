import { openXmind, type Workbook } from '@mindmap/core';
import { Fragment, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { BrowserMeasure } from './browserMeasure.ts';
import { Dialog, useAction } from './Dialog.tsx';
import { contentOf, type Draft, type Drafts } from './drafts.ts';
import { Editor, type EditorHandle } from './Editor.tsx';
import { explain } from './files.ts';
import { HistoryDialog, spokenTime } from './HistoryDialog.tsx';
import { sharingFiles, watch } from './newer.ts';
import { createPictures, type Pictures } from './pictures.ts';
import { folderOf, nameOf, navigate, type TopicName } from './route.ts';
import { addCopy, createSaver, isSameMap, type Saver, type SaveState } from './saver.ts';
import { createScenes, type SceneOf } from './scenes.ts';
import { downloadUrl, ServerError, type Server, type VersionInfo } from './server.ts';
import { SignInForm } from './SignIn.tsx';

export interface Fonts {
  measure: BrowserMeasure;
  /** Makes sure the fonts needed for `text` are ready to measure. */
  loadFonts: (text: string) => Promise<void>;
  /** Calls the listener whenever fonts have arrived, until the returned function is called. */
  onFontsLoaded: (listener: () => void) => () => void;
}

interface Props extends Fonts {
  server: Server;
  drafts: Drafts;
  path: string;
  /** The topic to go to, from the address. */
  topic?: TopicName | undefined;
  /** Whether its earlier versions lie over it: the list, or the one with this name. */
  history?: true | string | undefined;
  /** Called when the map cannot even be opened without signing in. */
  onSignedOut: () => void;
}

interface OpenMap {
  /** Different each time a map is loaded, so that the editor starts afresh. */
  id: number;
  workbook: Workbook;
  sceneOf: SceneOf;
  pictures: Pictures;
  saver: Saver;
}

/** How long leaving a map waits for the last changes to be saved. */
const LEAVING_PATIENCE = 2_000;
/** How long the words about a newer version stay. */
const READING_TIME = 6_000;

const STATUS: Record<SaveState, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  offline: 'Offline. Your changes are kept in this browser.',
  refused: 'Not saved. Trying again.',
  'signed-out': 'Not saved',
  conflict: 'Not saved',
  missing: 'Not saved',
};

export function MapPage({ server, drafts, path, topic, history, onSignedOut, measure, loadFonts, onFontsLoaded }: Props) {
  const name = nameOf(path);
  const [map, setMap] = useState<OpenMap | null>(null);
  const [problem, setProblem] = useState<{ text: string; isFile: boolean } | null>(null);
  const [state, setShownState] = useState<SaveState>('saved');
  /** The same, for code that has been waiting for something. */
  const latestState = useRef(state);
  const setState = (next: SaveState) => {
    latestState.current = next;
    setShownState(next);
  };
  const [notes, setNotes] = useState<string[]>([]);
  /** What is said for a moment, such as that a newer version was shown. */
  const [passing, setPassing] = useState<{ text: string } | null>(null);
  /** Whether the answer to a question needs a new session first. */
  const [isAsking, setIsAsking] = useState(false);
  /** Goes up with each new session, after which the history is loaded again. */
  const [session, setSession] = useState(0);
  const signInFirst = () => setIsAsking(true);
  /** The saver in use, for code that has been waiting for something. */
  const saver = useRef<Saver | null>(null);
  const editor = useRef<EditorHandle>(null);
  /** A newer version that is here, but not shown yet. Its workbook is null if it cannot be shown. */
  const newer = useRef<{ version: string; workbook: Workbook | null } | null>(null);
  const isGone = useRef(false);
  /** The drafts that were claimed, and that neither the saver nor a copy has taken over yet. */
  const held = useRef(new Set<string>());
  const letGo = (ids: Iterable<string>) => {
    for (const id of ids) if (held.current.delete(id)) drafts.release(id);
  };

  useEffect(() => {
    document.title = name;
  }, [name]);

  useEffect(() => {
    const stop = (event: BeforeUnloadEvent) => {
      if (saver.current && !saver.current.isSafe()) event.preventDefault();
    };
    window.addEventListener('beforeunload', stop);
    return () => window.removeEventListener('beforeunload', stop);
  }, []);

  const measureAgain = useEffectEvent(() => {
    measure.forget();
    setMap(open => open && { ...open, sceneOf: createScenes(measure, open.pictures.sizeOf) });
  });
  useEffect(() => onFontsLoaded(() => measureAgain()), [onFontsLoaded]);

  const pictures = map?.pictures;
  useEffect(() => {
    pictures?.keep();
    return () => pictures?.close();
  }, [pictures]);

  /** Loads the map, with changes left over from a closed tab. `isWanted` says whether to go on after each wait. */
  async function load(isWanted: () => boolean) {
    let left: Draft[] = [];
    try {
      // First the drafts, because the page before this one may still be saving.
      left = await drafts.claim(isWanted, path).catch(() => []);
      for (const { id } of left) held.current.add(id);
      const found = await fetchMap().catch((error: unknown) => ({ error }));
      if (!isWanted()) return;

      const onServer = 'error' in found ? null : found;
      const [draft, ...others] = left.filter(({ workbook }) => !onServer || contentOf(workbook) !== onServer.content);
      const canGoOn = onServer || (draft && !isWaiting(found));
      if (!canGoOn) throw (found as { error: unknown }).error;

      const { workbook, version } = onServer ?? { workbook: null, version: draft!.base };
      const shown = (draft?.workbook ?? workbook)!;
      await loadFonts(JSON.stringify(shown.sheets));
      const pictures = createPictures(shown.entries);
      const sceneOf = createScenes(measure, pictures.sizeOf);
      shown.sheets.forEach(sheet => sceneOf(sheet)); // so that contents that cannot be drawn are a problem now, not later
      if (!isWanted()) return;

      saver.current?.stop();
      saver.current = createSaver({ server, drafts, path, version, workbook, draft, onState: setState });
      if (draft) held.current.delete(draft.id);
      setState(draft ? 'saving' : 'saved');
      setProblem(null);
      setMap(before => ({ id: (before?.id ?? 0) + 1, workbook: shown, sceneOf, pictures, saver: saver.current! }));
      const isRestored = onServer && draft?.base === version;
      setNotes(isRestored ? ['Restored changes that had not been saved.'] : []);

      for (const done of left) if (done !== draft && !others.includes(done)) await drafts.remove(done).catch(console.warn);
      await keepAsCopies(others);
    } catch (error) {
      if (!isWanted()) return;
      const isServer = error instanceof ServerError;
      if (isServer && error.problem === 'signed-out') onSignedOut();
      else setProblem({ text: explain(error, name), isFile: !isServer });
    } finally {
      letGo(left.map(({ id }) => id)); // the next try, or the next page, finds them again
    }
  }

  async function fetchMap() {
    const { bytes, version } = await server.open(path);
    const workbook = openXmind(bytes);
    return { workbook, version, content: contentOf(workbook) };
  }

  /** Only one draft can go on in the editor. */
  async function keepAsCopies(others: Draft[]) {
    for (const draft of others) {
      try {
        const copy = await addCopy(server, path, draft.workbook);
        await drafts.remove(draft);
        setNotes(before => [...before, `Changes from another tab are now in the map ${nameOf(copy)}.`]);
      } catch (error) {
        console.warn('A draft stays in this browser for now', error);
      }
    }
  }

  const start = useEffectEvent((isWanted: () => boolean) => void load(isWanted));
  useEffect(() => {
    let isWanted = true;
    isGone.current = false;
    start(() => isWanted);
    return () => {
      isWanted = false;
      isGone.current = true;
      saver.current?.stop();
      saver.current = null;
      letGo([...held.current]); // at once, because the next page is already looking
    };
  }, []);

  /** Another device or an agent may have changed the map. Resolves to whether the server answered. */
  const lookForNewer = useEffectEvent(async (): Promise<boolean> => {
    const mine = saver.current;
    const version = mine?.cleanVersion() ?? null;
    // With changes here, saving them finds out. While a question is open, there is nothing to ask.
    if (!mine || version === null || state === 'conflict' || state === 'missing' || state === 'signed-out') return true;
    const isUnchanged = () => saver.current === mine && mine.cleanVersion() === version;
    try {
      const found = await server.versionOf(path);
      if (found === version || !isUnchanged()) return true;
      if (newer.current?.version !== found) {
        const { bytes, version: loaded } = await server.open(path);
        const workbook = read(bytes);
        if (workbook) await loadFonts(JSON.stringify(workbook.sheets));
        newer.current = { version: loaded, workbook };
      }
      if (isUnchanged()) showNewer(mine);
      return true;
    } catch (error) {
      const kind = error instanceof ServerError ? error.problem : null;
      if (isUnchanged() && (kind === 'signed-out' || kind === 'missing')) setState(kind);
      if (kind === null) console.warn('A newer version could not be loaded', error);
      return false;
    }
  });
  /** Shows the version in `newer`, unless something is being done. Then the next round tries again. */
  const showNewer = useEffectEvent((mine: Saver) => {
    const { version, workbook } = newer.current!;
    if (!workbook || !map || map.saver !== mine) return;
    const next = sharingFiles(workbook, mine.current());
    if (isSameMap(next, mine.current())) return void mine.rebase(mine.current(), version);
    if (editor.current?.isBusy() ?? true) return;
    try {
      if (!adopt(map, next, version)) return;
    } catch (error) {
      console.warn('The newer version cannot be drawn', error);
      newer.current = { version, workbook: null };
      return;
    }
    newer.current = null;
    setPassing({ text: 'Updated to the latest version.' });
  });
  /** Shows what the server has by now, as a step that can be undone. False if something here is not saved. Throws if it cannot be drawn. */
  function adopt({ pictures, sceneOf, saver: mine }: OpenMap, next: Workbook, version: string): boolean {
    pictures.use(next.entries);
    next.sheets.forEach(sheet => sceneOf(sheet));
    if (!mine.rebase(next, version)) return false;
    editor.current!.take(next);
    return true;
  }
  useEffect(() => watch(() => lookForNewer()), []);
  useEffect(() => {
    if (passing === null) return;
    const timer = setTimeout(() => setPassing(null), READING_TIME);
    return () => clearTimeout(timer);
  }, [passing]);

  /** Where the address led last. Coming back from the history does not lead there again. */
  const ledTo = useRef('');
  const goToTopic = useEffectEvent(() => {
    if (!editor.current || history) return;
    const place = topic ? `${map!.id} ${topic.sheet} ${topic.name}` : '';
    if (place === ledTo.current) return;
    ledTo.current = place;
    if (!topic || editor.current.show(topic)) return;
    setNotes(before => [...before, 'The topic this address leads to is not in this map any more.']);
  });
  useEffect(() => goToTopic(), [map?.id, topic?.name, topic?.sheet, history]);

  const isInHistory = history !== undefined;
  useEffect(() => {
    if (isInHistory) editor.current?.rest(); // it may have been opened by the browser's own buttons
  }, [isInHistory, map?.id]);

  /** Waits a moment for the last changes to be saved. */
  async function saveNow() {
    const mine = saver.current;
    if (mine) await Promise.race([mine.flush(), new Promise(resolve => setTimeout(resolve, LEAVING_PATIENCE))]);
  }

  /** Makes the open map what it was. Throws if that does not work, unless there is something to ask or say about it. */
  async function restore({ name: version, time }: VersionInfo, before: Workbook) {
    const { saver: mine } = map!;
    await mine.flush();
    const base = mine.cleanVersion();
    if (base === null) {
      const why = latestState.current;
      if (why === 'conflict' || why === 'missing') return; // the question about that is already there
      if (why === 'signed-out') throw new ServerError('signed-out');
      throw why === 'refused' ? new ServerError('refused', { reason: 'the last changes could not be saved' }) : new ServerError('offline');
    }
    let restored: string;
    try {
      restored = await server.restore(path, version, base);
    } catch (error) {
      if (!(error instanceof ServerError && error.problem === 'conflict')) throw error;
      setNotes(all => [...all, 'Nothing was restored, because the map was changed somewhere else in the meantime.']);
      return; // the newer version is shown soon
    }
    if (saver.current !== mine) return;
    // Otherwise the next look at the server shows it.
    if (adopt(map!, sharingFiles(before, mine.current()), restored)) setPassing({ text: `Restored the version of ${spokenTime(time)}.` });
  }

  /** What could not be saved before may work by now. */
  useEffect(() => {
    const onVisible = () => {
      const mine = saver.current;
      if (document.visibilityState === 'visible' && mine?.cleanVersion() === null) mine.retry();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  async function goHome() {
    await saveNow();
    if (!isGone.current) navigate({ page: 'home', folder: folderOf(path) });
  }

  if (problem) {
    return (
      <main className="app cannot-open">
        <h1>{name}</h1>
        <p role="alert">{problem.text}</p>
        <div className="dialog-buttons">
          {problem.isFile ? (
            <a className="button" href={downloadUrl(path)} download="">
              Download the original
            </a>
          ) : (
            <button type="button" onClick={() => void load(() => !isGone.current)}>
              Try again
            </button>
          )}
          <button type="button" className="primary" onClick={goHome}>
            Back to maps
          </button>
        </div>
      </main>
    );
  }
  if (!map) return <main className="app" aria-busy="true" />;

  const { saver: mine } = map;
  const goToCopy = async () => navigate({ page: 'map', path: await mine.saveAsCopy() }, { isReplacing: true });
  return (
    // A file dropped here by mistake would replace the page.
    <div className="app" onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
      <Editor
        key={map.id}
        ref={editor}
        name={name}
        workbook={map.workbook}
        sceneOf={map.sceneOf}
        pictures={map.pictures}
        measure={measure}
        onChange={mine.change}
        onWork={mine.waitFor}
        status={
          <span className="save-state" data-state={state}>
            {STATUS[state]}
          </span>
        }
        onHome={goHome}
        onHistory={() => navigate({ page: 'map', path, history: true })}
        notice={
          <>
            {notes.length > 0 && (
              <div className="message" role="status">
                <span>{notes.join('\n')}</span>
                <button type="button" onClick={() => setNotes([])}>
                  Dismiss
                </button>
              </div>
            )}
            {passing && (
              <div className="passing">
                <span role="status">{passing.text}</span>
              </div>
            )}
          </>
        }
      />
      {history !== undefined && (
        <HistoryDialog
          key={`history ${map.id} ${session}`}
          server={server}
          path={path}
          shown={history}
          current={mine.current}
          onPutBack={(before, what) => editor.current!.putBack(before, what)}
          onRestore={restore}
          beforeLeaving={saveNow}
          onSignedOut={() => setState('signed-out')}
          measure={measure}
          loadFonts={loadFonts}
        />
      )}
      {state === 'conflict' && (
        <Choice
          onSignedOut={signInFirst}
          title="This map was changed somewhere else"
          text="Your last changes are not on the server, because they would replace the newer version there."
          name={name}
          choices={[
            { label: 'Save mine as a copy', act: goToCopy },
            {
              label: 'Load the newer version',
              hint: 'Your changes since then are dropped.',
              confirm: 'Drop my changes',
              act: async () => {
                await fetchMap(); // nothing is dropped before there is something to load
                await mine.drop();
                await load(() => !isGone.current);
              },
            },
          ]}
        />
      )}
      {state === 'missing' && (
        <Choice
          onSignedOut={signInFirst}
          title="This map was moved or deleted"
          text="What you see here is no longer on the server under this name."
          name={name}
          choices={[
            { label: 'Save mine as a copy', act: goToCopy },
            { label: 'Back to maps', act: async () => navigate({ page: 'home', folder: folderOf(path) }) },
          ]}
        />
      )}
      {state === 'signed-out' && (
        <Dialog title="Sign in again">
          <p>The map stays open, and your changes are kept in this browser.</p>
          <SignInForm
            server={server}
            onSignIn={() => {
              setState(mine.cleanVersion() === null ? 'saving' : 'saved');
              mine.retry();
              setSession(n => n + 1);
            }}
          />
        </Dialog>
      )}
      {isAsking && (
        <Dialog title="Sign in again" onCancel={() => setIsAsking(false)}>
          <p>Then answer the question again.</p>
          <SignInForm server={server} onSignIn={() => setIsAsking(false)} />
        </Dialog>
      )}
    </div>
  );
}

/** Null for a file that is no map, such as one that another program broke. */
function read(bytes: Uint8Array): Workbook | null {
  try {
    return openXmind(bytes);
  } catch (error) {
    console.warn('The newer version cannot be opened', error);
    return null;
  }
}

/** Whether the map may well be there, but cannot be had right now. */
function isWaiting(found: unknown): boolean {
  const { error } = found as { error: unknown };
  return error instanceof ServerError && error.problem !== 'missing';
}

interface Answer {
  label: string;
  hint?: string;
  /** If something is lost for good: the label of a second button that has to be pressed as well. */
  confirm?: string;
  act: () => Promise<void>;
}

interface ChoiceProps {
  title: string;
  text: string;
  /** Of the map, for messages. */
  name: string;
  /** The first one loses nothing. */
  choices: Answer[];
  /** Called instead of showing a message. The question stays. */
  onSignedOut: () => void;
}

/** A question that has to be answered. It can appear while someone is typing, so no key may answer it by accident. */
function Choice({ title, text, name, choices, onSignedOut }: ChoiceProps) {
  const { isBusy, problem, run } = useAction(error => explain(error, name));
  const [asked, setAsked] = useState<Answer | null>(null);
  const give = (answer: Answer) =>
    run(() =>
      answer.act().catch((error: unknown) => {
        if (!(error instanceof ServerError && error.problem === 'signed-out')) throw error;
        onSignedOut();
      }),
    );
  return (
    <Dialog title={title} isSudden>
      <p>{asked ? 'Your changes since then will be gone for good.' : text}</p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <div className="choices">
        {asked ? (
          <Fragment key="asked">
            <button type="button" className="primary" disabled={isBusy} onClick={() => setAsked(null)}>
              Back
            </button>
            <button type="button" disabled={isBusy} onClick={() => void give(asked)}>
              {asked.confirm}
            </button>
          </Fragment>
        ) : (
          choices.map((answer, i) => (
            <button
              key={answer.label}
              type="button"
              className={i === 0 ? 'primary' : undefined}
              disabled={isBusy}
              onClick={() => (answer.confirm ? setAsked(answer) : void give(answer))}
            >
              {answer.label}
              {answer.hint && <small>{answer.hint}</small>}
            </button>
          ))
        )}
      </div>
    </Dialog>
  );
}
