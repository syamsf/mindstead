import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useAction } from './Dialog.tsx';
import type { Draft, Drafts } from './drafts.ts';
import { explain } from './files.ts';
import { nameOf, navigate } from './route.ts';
import { createSaver, type Saver, type SaveState } from './saver.ts';
import { ServerError, type Server } from './server.ts';

interface Props {
  server: Server;
  drafts: Drafts;
  onSignedOut: () => void;
  /** Called when something has arrived on the server. */
  onSent: () => void;
}

/** The newest draft of a map. The older ones wait until it is dealt with. */
interface Leftover {
  path: string;
  saver: Saver;
  state: SaveState;
  older: Draft[];
}

/** Sends the changes that closed tabs left in this browser, and lists those that cannot be sent. */
export function Leftovers({ server, drafts, onSignedOut, onSent }: Props) {
  const [leftovers, setLeftovers] = useState<Leftover[]>([]);
  /** By the path of their map. */
  const known = useRef(new Map<string, Leftover>());
  const show = () => setLeftovers([...known.current.values()]);

  function send([draft, ...older]: Draft[]) {
    if (!draft) return;
    const { path } = draft;
    const onState = (state: SaveState) => {
      const leftover = { ...known.current.get(path)!, state };
      known.current.set(path, leftover);
      if (state === 'saved') finish(leftover);
      else if (state === 'signed-out') onSignedOut();
      show();
    };
    const saver = createSaver({ server, drafts, path, version: draft.base, workbook: null, draft, onState });
    known.current.set(path, { path, saver, state: 'saving', older });
  }
  function finish({ path, saver, older }: Leftover) {
    saver.stop();
    known.current.delete(path);
    send(older);
    show();
    onSent();
  }

  async function look(isWanted: () => boolean) {
    const found = await drafts.claim(isWanted).catch((error: unknown) => {
      console.warn('This browser cannot keep unsaved changes', error);
      return [];
    });
    if (!isWanted()) return found.forEach(({ id }) => drafts.release(id));
    for (const [path, all] of Map.groupBy(found, draft => draft.path)) {
      const leftover = known.current.get(path);
      if (leftover) known.current.set(path, { ...leftover, older: [...leftover.older, ...all] });
      else send(all);
    }
  }
  const lookNow = useEffectEvent((isWanted: () => boolean) => void look(isWanted));
  useEffect(() => {
    let isHere = true;
    lookNow(() => isHere);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      for (const { saver } of known.current.values()) saver.retry();
      lookNow(() => isHere);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      isHere = false;
      document.removeEventListener('visibilitychange', onVisible);
      for (const { saver, older } of known.current.values()) {
        saver.stop();
        for (const { id } of older) drafts.release(id);
      }
      known.current.clear();
    };
  }, []);

  const waiting = leftovers.filter(({ state }) => state !== 'saving' && state !== 'signed-out');
  if (waiting.length === 0) return null;
  return (
    <ul className="leftovers" aria-label="Changes that are not on the server">
      {waiting.map(leftover => (
        <Row key={leftover.path} leftover={leftover} onSignedOut={onSignedOut} onSaved={() => finish(known.current.get(leftover.path)!)} />
      ))}
    </ul>
  );
}

const HINT: Partial<Record<SaveState, string>> = {
  offline: ' They are sent as soon as it can be reached.',
  refused: ' Sending them is tried again now and then.',
};

function Row({ leftover: { path, saver, state }, onSignedOut, onSaved }: { leftover: Leftover; onSignedOut: () => void; onSaved: () => void }) {
  const { isBusy, problem, run } = useAction(error => explain(error, nameOf(path)));
  async function saveAsCopy() {
    try {
      await saver.saveAsCopy();
      onSaved();
    } catch (error) {
      if (!(error instanceof ServerError && error.problem === 'signed-out')) throw error;
      onSignedOut();
    }
  }
  return (
    <li className="message">
      <span>
        {nameOf(path)} has changes in this browser that are not on the server.{HINT[state]}
      </span>
      {problem && (
        <span className="problem" role="alert">
          {problem}
        </span>
      )}
      {state === 'conflict' && (
        <button type="button" onClick={() => navigate({ page: 'map', path })}>
          Open
        </button>
      )}
      {state === 'missing' && (
        <button type="button" disabled={isBusy} onClick={() => void run(saveAsCopy)}>
          Save as a copy
        </button>
      )}
    </li>
  );
}
