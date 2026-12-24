import { openXmind, type Workbook } from '@mindmap/core';
import { Fragment, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { BrowserMeasure } from './browserMeasure.ts';
import { Dialog, useAction } from './Dialog.tsx';
import { contentOf, type Draft, type Drafts } from './drafts.ts';
import { Editor } from './Editor.tsx';
import { explain } from './files.ts';
import { createPictures, type Pictures } from './pictures.ts';
import { folderOf, nameOf, navigate } from './route.ts';
import { addCopy, createSaver, type Saver, type SaveState } from './saver.ts';
import { createScenes, type SceneOf } from './scenes.ts';
import { downloadUrl, ServerError, type Server } from './server.ts';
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

const STATUS: Record<SaveState, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  offline: 'Offline. Your changes are kept in this browser.',
  refused: 'Not saved. Trying again.',
  'signed-out': 'Not saved',
  conflict: 'Not saved',
  missing: 'Not saved',
};

export function MapPage({ server, drafts, path, onSignedOut, measure, loadFonts, onFontsLoaded }: Props) {
  const name = nameOf(path);
  const [map, setMap] = useState<OpenMap | null>(null);
  const [problem, setProblem] = useState<{ text: string; isFile: boolean } | null>(null);
  const [state, setState] = useState<SaveState>('saved');
  const [notes, setNotes] = useState<string[]>([]);
  /** Whether the answer to a question needs a new session first. */
  const [isAsking, setIsAsking] = useState(false);
  const signInFirst = () => setIsAsking(true);
  /** The saver in use, for code that has been waiting for something. */
  const saver = useRef<Saver | null>(null);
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
  async function load(isWanted: () => boolean, note?: string) {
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
      setNotes([note, isRestored && 'Restored changes that had not been saved.'].filter(text => typeof text === 'string'));

      for (const done of left) if (done !== draft && !others.includes(done)) await drafts.remove(done).catch(console.warn);
      await keepAsCopies(others);
    } catch (error) {
      // If this was only about a newer version, the one that is open is still good.
      if (!isWanted() || (saver.current && saver.current.cleanVersion() !== null)) return;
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

  /** Another device may have changed the map since this tab was last looked at. */
  const catchUp = useEffectEvent(async () => {
    const mine = saver.current;
    if (!mine) return;
    const version = mine.cleanVersion();
    if (version === null) return mine.retry();
    const isUnchanged = () => saver.current === mine && mine.cleanVersion() === version;
    try {
      if ((await server.versionOf(path)) !== version && isUnchanged()) await load(isUnchanged, 'Updated to the latest version.');
    } catch (error) {
      const kind = error instanceof ServerError ? error.problem : null;
      if (isUnchanged() && (kind === 'signed-out' || kind === 'missing')) setState(kind);
    }
  });
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && void catchUp();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  async function goHome() {
    const mine = saver.current;
    if (mine) await Promise.race([mine.flush(), new Promise(resolve => setTimeout(resolve, LEAVING_PATIENCE))]);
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
        notice={
          notes.length > 0 && (
            <div className="message" role="status">
              <span>{notes.join('\n')}</span>
              <button type="button" onClick={() => setNotes([])}>
                Dismiss
              </button>
            </div>
          )
        }
      />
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
