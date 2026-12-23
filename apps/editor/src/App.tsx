import { buildScene, openXmind, saveXmind, type MeasureText, type Scene, type Workbook } from '@mindmap/core';
import { useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import { describeProblem, download, readFile, withoutExtension } from './files.ts';
import { MapView } from './MapView.tsx';
import { fit, type Viewport } from './viewport.ts';

interface OpenMap {
  name: string;
  workbook: Workbook;
  /** One per sheet, in order. */
  scenes: Scene[];
}

interface Props {
  measure: MeasureText;
  /** Makes sure the fonts needed for `text` are ready to measure. */
  loadFonts: (text: string) => Promise<void>;
}

export function App({ measure, loadFonts }: Props) {
  const [map, setMap] = useState<OpenMap | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [viewport, setViewport] = useState<Viewport>({ scale: 1, x: 0, y: 0 });
  const canvas = useRef<HTMLElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const scene = map?.scenes[sheetIndex];

  function fitToScreen() {
    if (!scene || !canvas.current) return;
    const { width, height } = canvas.current.getBoundingClientRect();
    setViewport(fit(scene.bounds, { w: width, h: height }));
  }
  useLayoutEffect(fitToScreen, [scene]);

  async function open(file: File | undefined) {
    if (!file) return;
    try {
      const workbook = openXmind(await readFile(file));
      await loadFonts(JSON.stringify(workbook.sheets));
      const scenes = workbook.sheets.map(sheet => buildScene(sheet, measure));
      setMap({ name: withoutExtension(file.name), workbook, scenes });
      setSheetIndex(0);
      setProblem(null);
    } catch (error) {
      setProblem(describeProblem(file.name, error));
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    void open(event.dataTransfer.files[0]);
  }

  return (
    <div className="app" onDragOver={event => event.preventDefault()} onDrop={onDrop}>
      <header className="bar">
        {map && <h1 className="title">{map.name}</h1>}
        <span className="grow" />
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
          <button
            type="button"
            className="primary"
            onClick={() => download(saveXmind(map.workbook), `${map.name} copy.xmind`)}
          >
            Save a copy
          </button>
        )}
      </header>

      {problem && (
        <div className="message problem" role="alert">
          <span>{problem}</span>
          <button type="button" onClick={() => setProblem(null)}>
            Dismiss
          </button>
        </div>
      )}
      {scene && scene.unsupported.length > 0 && (
        <div className="message" role="status">
          This sheet uses a layout that is not supported yet. It is shown as a balanced map, and the file keeps its
          original layout.
        </div>
      )}

      <main className="canvas" ref={canvas}>
        {scene ? (
          <MapView scene={scene} viewport={viewport} onViewport={setViewport} />
        ) : (
          <p className="empty">Open an .xmind file, or drop one here.</p>
        )}
      </main>

      {map && scene && (
        <footer className="bar">
          <div role="tablist" aria-label="Sheets" className="tabs">
            {map.workbook.sheets.map((sheet, i) => (
              <button key={i} type="button" role="tab" aria-selected={i === sheetIndex} onClick={() => setSheetIndex(i)}>
                {(typeof sheet.title === 'string' && sheet.title) || `Sheet ${i + 1}`}
              </button>
            ))}
          </div>
          <span className="grow" />
          <span className="quiet">{countTopics(scene)}</span>
          <span className="quiet zoom">{Math.round(viewport.scale * 100)}%</span>
          <button type="button" onClick={fitToScreen}>
            Fit
          </button>
        </footer>
      )}
    </div>
  );
}

function countTopics(scene: Scene): string {
  const count = scene.nodes.reduce((sum, node) => sum + 1 + node.hiddenCount, 0);
  return `${count.toLocaleString('en')} ${count === 1 ? 'topic' : 'topics'}`;
}
