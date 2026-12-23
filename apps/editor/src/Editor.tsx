import {
  look,
  record,
  redo,
  sheetTitle,
  startHistory,
  undo,
  withEdit,
  type Edit,
  type History,
  type Moment,
  type Scene,
  type Sheet,
  type Workbook,
} from '@mindmap/core';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { editFor, isEditCommand, isSelectCommand, selectionFor } from './commands.ts';
import { commandFor, IS_MAC, type Command } from './keyboard.ts';
import { MapView } from './MapView.tsx';
import { Toolbar } from './Toolbar.tsx';
import { fit, reveal, type Viewport } from './viewport.ts';

interface Props {
  name: string;
  /** The map as opened. Give the editor a new React key for another map. */
  workbook: Workbook;
  sceneOf: (sheet: Sheet) => Scene;
  onChange: (workbook: Workbook) => void;
  /** Buttons for the file itself, at the end of the top bar. */
  fileActions: ReactNode;
  /** Messages shown between the top bar and the map. */
  notice: ReactNode;
}

export function Editor({ name, workbook, sceneOf, onChange, fileActions, notice }: Props) {
  const [history, setHistory] = useState(() => startHistory(workbook));
  const [viewport, setViewport] = useState<Viewport>({ scale: 1, x: 0, y: 0 });
  /** Goes up whenever another sheet comes into view, which is when the map is fitted to the screen. */
  const [arrivals, setArrivals] = useState(0);
  const canvas = useRef<HTMLElement>(null);

  // Handlers read the history from here, so that several changes within one event build on each other.
  const latest = useRef(history);
  const shouldReveal = useRef(false);
  function update(next: History, isRevealing = false) {
    if (next === latest.current) return;
    if (showsAnotherSheet(latest.current.present, next.present)) setArrivals(n => n + 1);
    shouldReveal.current = isRevealing;
    latest.current = next;
    setHistory(next);
  }

  const { present } = history;
  const sheet = present.workbook.sheets[present.sheetIndex]!;
  const scene = sceneOf(sheet);
  const selection = useMemo(() => new Set(present.selection), [present.selection]);

  useEffect(() => onChange(present.workbook), [present.workbook]);

  function screenSize() {
    const { width, height } = canvas.current!.getBoundingClientRect();
    return { w: width, h: height };
  }
  function fitToScreen() {
    setViewport(fit(scene.bounds, screenSize()));
  }
  useLayoutEffect(fitToScreen, [arrivals]);

  useLayoutEffect(() => {
    if (!shouldReveal.current) return;
    shouldReveal.current = false;
    const box = scene.nodes.find(node => node.key === present.selection.at(-1))?.box;
    if (box) setViewport(v => reveal(v, box, screenSize()));
  }, [present]);

  const focusMap = () => canvas.current?.focus({ preventScroll: true });
  useEffect(focusMap, []);

  /** Applies an edit to the sheet being shown, as one step to undo. */
  function edit(change: (sheet: Sheet, scene: Scene, moment: Moment) => Edit | null) {
    const moment = latest.current.present;
    const current = moment.workbook.sheets[moment.sheetIndex]!;
    const result = change(current, sceneOf(current), moment);
    if (!result) return;
    update(record(latest.current, withEdit(moment, result)), true);
  }

  function select(keys: string[], isRevealing = false) {
    update(look(latest.current, { selection: keys }), isRevealing);
  }

  function run(command: Command) {
    if (isEditCommand(command)) {
      edit((current, drawn, moment) => editFor(command, current, drawn, moment.selection));
    } else if (isSelectCommand(command)) {
      const { selection: keys } = latest.current.present;
      const next = selectionFor(command, sceneOf(sheet), keys);
      if (next) select(next, command !== 'selectAll');
    } else if (command === 'undo' || command === 'redo') {
      update((command === 'undo' ? undo : redo)(latest.current), true);
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    const command = commandFor(event, IS_MAC);
    if (!command) return;
    event.preventDefault();
    run(command);
  }

  function pick(key: string | null, isAdding: boolean) {
    const { selection: keys } = latest.current.present;
    if (key === null) return isAdding ? undefined : select([]);
    if (!isAdding) return select([key]);
    select(keys.includes(key) ? keys.filter(other => other !== key) : [...keys, key]);
  }

  return (
    <>
      <header className="bar">
        <h1 className="title">{name}</h1>
        <Toolbar
          canUndo={history.done > 0}
          canRedo={history.done < history.steps.length}
          onCommand={command => {
            run(command);
            focusMap();
          }}
        />
        <span className="grow" />
        {fileActions}
      </header>
      {notice}
      {scene.unsupported.length > 0 && (
        <div className="message" role="status">
          This sheet uses a layout that is not supported yet. It is shown as a balanced map, and the file keeps its
          original layout.
        </div>
      )}
      <main className="canvas" ref={canvas} tabIndex={-1} onKeyDown={onKeyDown}>
        <MapView scene={scene} selection={selection} onPick={pick} viewport={viewport} onViewport={setViewport} />
      </main>
      <footer className="bar">
        <div role="tablist" aria-label="Sheets" className="tabs">
          {present.workbook.sheets.map((other, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === present.sheetIndex}
              onClick={() => update(look(latest.current, { sheetIndex: i }))}
            >
              {sheetTitle(other, i)}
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
    </>
  );
}

/** Undo can change which sheet is shown, and moving a sheet changes only its position. */
function showsAnotherSheet(before: Moment, after: Moment): boolean {
  const [a, b] = [before, after].map(moment => moment.workbook.sheets[moment.sheetIndex]!) as [Sheet, Sheet];
  return a !== b && (a.id !== b.id || before.sheetIndex !== after.sheetIndex);
}

function countTopics(scene: Scene): string {
  const count = scene.nodes.reduce((sum, node) => sum + 1 + node.hiddenCount, 0);
  return `${count.toLocaleString('en')} ${count === 1 ? 'topic' : 'topics'}`;
}
