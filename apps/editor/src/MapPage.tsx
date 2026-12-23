import { openXmind, type Scene, type Sheet, type Workbook } from '@mindmap/core';
import { useEffect, useEffectEvent, useState } from 'react';
import type { BrowserMeasure } from './browserMeasure.ts';
import { Editor } from './Editor.tsx';
import { explain } from './files.ts';
import { folderOf, nameOf, navigate } from './route.ts';
import { createScenes } from './scenes.ts';
import { downloadUrl, ServerError, type Server } from './server.ts';

export interface Fonts {
  measure: BrowserMeasure;
  /** Makes sure the fonts needed for `text` are ready to measure. */
  loadFonts: (text: string) => Promise<void>;
  /** Calls the listener whenever fonts have arrived, until the returned function is called. */
  onFontsLoaded: (listener: () => void) => () => void;
}

interface Props extends Fonts {
  server: Server;
  path: string;
  onSignedOut: () => void;
}

interface OpenMap {
  workbook: Workbook;
  sceneOf: (sheet: Sheet) => Scene;
}

export function MapPage({ server, path, onSignedOut, measure, loadFonts, onFontsLoaded }: Props) {
  const name = nameOf(path);
  const [map, setMap] = useState<OpenMap | null>(null);
  const [problem, setProblem] = useState<{ text: string; isFile: boolean } | null>(null);
  const [current, setCurrent] = useState<Workbook | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const hasUnsavedChanges = map !== null && (current !== map.workbook || typed !== null);

  useEffect(() => {
    document.title = name;
  }, [name]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const stop = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', stop);
    return () => window.removeEventListener('beforeunload', stop);
  }, [hasUnsavedChanges]);

  const measureAgain = useEffectEvent(() => {
    measure.forget();
    setMap(open => open && { ...open, sceneOf: createScenes(measure) });
  });
  useEffect(() => onFontsLoaded(() => measureAgain()), [onFontsLoaded]);

  const load = useEffectEvent(async (isWanted: () => boolean) => {
    try {
      const { bytes } = await server.open(path);
      const workbook = openXmind(bytes);
      await loadFonts(JSON.stringify(workbook.sheets));
      const sceneOf = createScenes(measure);
      workbook.sheets.forEach(sceneOf); // so that contents that cannot be drawn are a problem now, not later
      if (!isWanted()) return;
      setMap({ workbook, sceneOf });
      setCurrent(workbook);
    } catch (error) {
      if (!isWanted()) return;
      const isServer = error instanceof ServerError;
      if (isServer && error.problem === 'signed-out') onSignedOut();
      else setProblem({ text: explain(error, name), isFile: !isServer });
    }
  });
  useEffect(() => {
    let isWanted = true;
    void load(() => isWanted);
    return () => {
      isWanted = false;
    };
  }, []);

  const goHome = () => navigate({ page: 'home', folder: folderOf(path) });
  if (problem) {
    return (
      <main className="app cannot-open">
        <h1>{name}</h1>
        <p role="alert">{problem.text}</p>
        <div className="dialog-buttons">
          {problem.isFile && (
            <a className="button" href={downloadUrl(path)} download="">
              Download the original
            </a>
          )}
          <button type="button" className="primary" onClick={goHome}>
            Back to maps
          </button>
        </div>
      </main>
    );
  }
  if (!map) return <main className="app" aria-busy="true" />;
  return (
    // A file dropped here by mistake would replace the page.
    <div className="app" onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
      <Editor
        name={name}
        workbook={map.workbook}
        sceneOf={map.sceneOf}
        measure={measure}
        onChange={setCurrent}
        onTyping={setTyped}
        onHome={goHome}
        notice={null}
      />
    </div>
  );
}
