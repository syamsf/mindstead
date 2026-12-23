import { openXmind, saveXmind, type Scene, type Sheet, type Workbook } from '@mindmap/core';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import type { BrowserMeasure } from './browserMeasure.ts';
import { Editor } from './Editor.tsx';
import { describeProblem, download, readFile, withoutExtension } from './files.ts';
import { createScenes } from './scenes.ts';

interface OpenMap {
  /** Different for every opened file, even the same one twice. */
  id: number;
  name: string;
  /** As it was opened. */
  workbook: Workbook;
  sceneOf: (sheet: Sheet) => Scene;
}

interface Props {
  measure: BrowserMeasure;
  /** Makes sure the fonts needed for `text` are ready to measure. */
  loadFonts: (text: string) => Promise<void>;
  /** Calls the listener whenever fonts have arrived, until the returned function is called. */
  onFontsLoaded: (listener: () => void) => () => void;
}

export function App({ measure, loadFonts, onFontsLoaded }: Props) {
  const [map, setMap] = useState<OpenMap | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The open map with its edits, and as it was when last saved or opened. */
  const [current, setCurrent] = useState<Workbook | null>(null);
  const [saved, setSaved] = useState<Workbook | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lastRequest = useRef(0);
  const [typed, setTyped] = useState<string | null>(null);
  const hasUnsavedChanges = map !== null && (current !== saved || typed !== null);
  /** What would be lost right now, for code that has been waiting for something. */
  const unsaved = useRef<{ map: string; current: Workbook | null; typed: string | null } | null>(null);
  useLayoutEffect(() => {
    unsaved.current = hasUnsavedChanges ? { map: map.name, current, typed } : null;
  });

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

  async function open(file: File | undefined) {
    if (!file) return;
    const agreed = unsaved.current;
    if (agreed && !confirmLoss(file.name, agreed.map)) return;
    const request = ++lastRequest.current;
    try {
      const workbook = openXmind(await readFile(file));
      await loadFonts(JSON.stringify(workbook.sheets));
      if (request !== lastRequest.current) return; // another file was chosen in the meantime
      const sceneOf = createScenes(measure);
      workbook.sheets.forEach(sceneOf); // so that contents that cannot be drawn are a problem now, not later
      const now = unsaved.current; // there may have been changes while the file was loading
      const isNew = now && (now.current !== agreed?.current || now.typed !== agreed.typed);
      if (isNew && !confirmLoss(file.name, now.map)) return;
      setMap({ id: request, name: withoutExtension(file.name), workbook, sceneOf });
      setCurrent(workbook);
      setSaved(workbook);
      setProblem(null);
    } catch (error) {
      if (request === lastRequest.current) setProblem(describeProblem(file.name, error));
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    void open(event.dataTransfer.files[0]);
  }

  function saveCopy() {
    if (!map || !current) return;
    download(saveXmind(current), `${map.name} copy.xmind`);
    setSaved(current);
  }

  const fileActions = (
    <>
      <input
        ref={fileInput}
        type="file"
        accept=".xmind"
        aria-label="Open a map"
        className="visually-hidden"
        tabIndex={-1}
        onChange={event => {
          void open(event.target.files?.[0]);
          event.target.value = ''; // so the same file can be opened again
        }}
      />
      <button type="button" onClick={() => fileInput.current?.click()}>
        Open
      </button>
      {map && (
        <button type="button" className="primary" onClick={saveCopy}>
          Save a copy
        </button>
      )}
    </>
  );
  const notice = problem && (
    <div className="message problem" role="alert">
      <span>{problem}</span>
      <button type="button" onClick={() => setProblem(null)}>
        Dismiss
      </button>
    </div>
  );

  return (
    <div className="app" onDragOver={event => event.preventDefault()} onDrop={onDrop}>
      {map ? (
        <Editor
          key={map.id}
          name={map.name}
          workbook={map.workbook}
          sceneOf={map.sceneOf}
          measure={measure}
          onChange={setCurrent}
          onTyping={setTyped}
          fileActions={fileActions}
          notice={notice}
        />
      ) : (
        <>
          <header className="bar">
            <span className="grow" />
            {fileActions}
          </header>
          {notice}
          <main className="canvas">
            <p className="empty">Open an .xmind file, or drop one here.</p>
          </main>
        </>
      )}
    </div>
  );
}

function confirmLoss(file: string, map: string): boolean {
  return confirm(`Open ${file}? Your changes to ${map} have not been saved.`);
}
