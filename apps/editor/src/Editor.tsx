import {
  addFloating,
  copyTopics,
  deleteTopics,
  highlight,
  isWithin,
  look,
  moveTopics,
  pasteTopics,
  record,
  redo,
  saveXmind,
  setFolded,
  setTask,
  setTitle,
  startHistory,
  titleOf,
  topicAt,
  traitsOn,
  undo,
  withEdit,
  type Edit,
  type History,
  type MeasureText,
  type Moment,
  type Scene,
  type Sheet,
  type Trait,
  type Workbook,
} from '@mindmap/core';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { rootAfter, showsAnotherSheet } from './branch.ts';
import { readClip, writeClip } from './clipboard.ts';
import { editFor, isEditCommand, isSelectCommand, selectionFor } from './commands.ts';
import { ExportDialog } from './ExportDialog.tsx';
import { withPreview } from './export/run.ts';
import { download } from './files.ts';
import type { Command } from './keyboard.ts';
import { MapView } from './MapView.tsx';
import { Panel, rememberPanel, wasPanelOpen } from './Panel.tsx';
import { fieldBox, TitleEditor } from './TitleEditor.tsx';
import { HighlightSection } from './panel/HighlightSection.tsx';
import type { Pictures } from './pictures.ts';
import type { SceneOf } from './scenes.ts';
import { PictureAddress } from './Shapes.tsx';
import { SheetTabs } from './SheetTabs.tsx';
import { Toolbar } from './Toolbar.tsx';
import { fit, reveal, type Viewport } from './viewport.ts';

interface Props {
  name: string;
  /** The map as opened. Give the editor a new React key for another map. */
  workbook: Workbook;
  sceneOf: SceneOf;
  pictures: Pictures;
  measure: MeasureText;
  /** Gets the map after every change, and with every letter of a title that is still being typed. */
  onChange: (workbook: Workbook) => void;
  /** Shown next to the name. */
  status: ReactNode;
  onHome: () => void;
  /** Messages shown between the top bar and the map. */
  notice: ReactNode;
}

export function Editor({ name, workbook, sceneOf, pictures, measure, onChange, status, onHome, notice }: Props) {
  const [history, setHistory] = useState(() => startHistory(workbook));
  /** The key of the topic in the center. Another than 'r' is shown alone, with what is beneath it. */
  const [root, setRoot] = useState('r');
  const [viewport, setViewport] = useState<Viewport>({ scale: 1, x: 0, y: 0 });
  /** Goes up whenever another sheet or branch comes into view, which is when the map is fitted to the screen. */
  const [arrivals, setArrivals] = useState(0);
  const canvas = useRef<HTMLElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  /** The title being typed for the last selected topic, or null. */
  const [draft, setDraft] = useState<string | null>(null);
  const [isMissingFiles, setIsMissingFiles] = useState(false);
  const [isPanelOpen, setIsPanelOpen] = useState(wasPanelOpen);
  /** What to highlight by. The sheet being shown does not need to have all of it. */
  const [chosen, setChosen] = useState<Trait[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const highlightSection = useRef<HTMLDivElement>(null);

  // Handlers read the history from here, so that several changes within one event build on each other.
  const latest = useRef(history);
  const latestRoot = useRef(root);
  const shouldReveal = useRef(false);
  function update(next: History, isRevealing = false, nextRoot?: string) {
    if (next === latest.current) return;
    const { present: before } = latest.current;
    const center = nextRoot ?? rootAfter(before, next.present, latestRoot.current);
    const wasWhole = latestRoot.current === 'r';
    if (showsAnotherSheet(before, next.present) || wasWhole !== (center === 'r')) setArrivals(n => n + 1);
    shouldReveal.current = isRevealing;
    // Nothing out of sight may stay selected, because keys would act on it.
    const seen = next.present.selection.filter(key => center === 'r' || isWithin(key, center));
    latest.current = seen.length < next.present.selection.length ? look(next, { selection: seen }) : next;
    latestRoot.current = center;
    setHistory(latest.current);
    setRoot(center);
  }

  const { present } = history;
  const sheet = present.workbook.sheets[present.sheetIndex]!;
  const scene = sceneOf(sheet, root);
  const primary = scene.nodes.find(node => node.key === present.selection.at(-1)) ?? null;

  const traits = useMemo(() => traitsOn(sheet, root), [sheet, root]);
  const chosenHere = useMemo(() => chosen.filter(trait => traits.some(other => other.trait === trait)), [chosen, traits]);
  const highlighted = useMemo(() => highlight(scene, chosenHere), [scene, chosenHere]);

  const typed = draft === titleOf(primary?.topic) ? null : draft;
  useEffect(() => {
    const titled = typed !== null && primary && setTitle(sheet, primary.key, typed);
    onChange(titled ? withEdit(present, titled).workbook : present.workbook);
  }, [present.workbook, typed]);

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
    if (primary) setViewport(v => reveal(v, primary.box, screenSize()));
  }, [present]);

  useLayoutEffect(() => {
    if (draft === null || !primary) return;
    const box = fieldBox(primary, measure, draft);
    setViewport(v => reveal(v, box, screenSize()));
  }, [draft]);

  const focusMap = () => field.current!.focus({ preventScroll: true });
  useEffect(focusMap, []);

  /** Applies an edit to the sheet being shown, as one step to undo. */
  function edit(change: (sheet: Sheet, scene: Scene, moment: Moment) => Edit | null) {
    const moment = latest.current.present;
    const current = moment.workbook.sheets[moment.sheetIndex]!;
    const result = change(current, sceneOf(current, latestRoot.current), moment);
    if (!result) return;
    update(record(latest.current, withEdit(moment, result)), true);
  }

  /**
   * Changes what topics look like or contain. They were chosen earlier, and by now other topics can be
   * selected, or even another sheet be shown, so neither the selection nor the view changes.
   */
  function editInPlace(change: (sheet: Sheet) => Edit | null, sheetIndex: number, merge?: string) {
    const moment = latest.current.present;
    const current = moment.workbook.sheets[sheetIndex];
    const result = current && change(current);
    if (!result) return;
    const sheets = moment.workbook.sheets.with(sheetIndex, result.sheet);
    update(record(latest.current, { ...moment, workbook: { ...moment.workbook, sheets } }, merge));
  }

  function select(keys: string[], isRevealing = false) {
    update(look(latest.current, { selection: keys }), isRevealing);
  }

  function run(command: Command) {
    if (isEditCommand(command)) {
      edit((current, drawn, moment) => editFor(command, current, drawn, moment.selection));
    } else if (isSelectCommand(command)) {
      const { selection: keys } = latest.current.present;
      const next = selectionFor(command, sceneOf(sheet, latestRoot.current), keys);
      if (next) select(next, command !== 'selectAll');
    } else if (command === 'edit') {
      const key = latest.current.present.selection.at(-1);
      if (key !== undefined) startTitle(key);
    } else if (command === 'undo' || command === 'redo') {
      update((command === 'undo' ? undo : redo)(latest.current), true);
    }
  }

  /** With `isReplacing`, typing replaces the current title, which is selected. */
  function startTitle(key: string, isReplacing = false) {
    select([key], true);
    const { workbook: current, sheetIndex } = latest.current.present;
    const title = titleOf(topicAt(current.sheets[sheetIndex]!, key));
    field.current!.value = title;
    field.current!.setSelectionRange(isReplacing ? 0 : title.length, title.length);
    setDraft(title);
  }

  function endTitle(isKept: boolean) {
    if (draft === null) return;
    const title = field.current!.value;
    field.current!.value = '';
    setDraft(null);
    const key = latest.current.present.selection.at(-1);
    if (isKept && key !== undefined) edit(current => setTitle(current, key, title));
  }

  function onClipboard(event: ClipboardEvent) {
    event.preventDefault();
    const moment = latest.current.present;
    if (event.type === 'paste') return paste(moment, event.clipboardData);
    // The topic in the center can be copied, but not taken away.
    const keys = event.type === 'cut' ? moment.selection.filter(key => key !== latestRoot.current) : moment.selection;
    if (keys.length === 0) return;
    writeClip(event.clipboardData, copyTopics(moment.workbook, moment.sheetIndex, keys));
    if (event.type === 'cut') edit(current => deleteTopics(current, keys));
  }

  function paste(moment: Moment, data: DataTransfer) {
    const { workbook: current, sheetIndex, selection } = moment;
    try {
      const clip = readClip(data);
      const pasted = clip && pasteTopics(current, sheetIndex, selection.at(-1) ?? latestRoot.current, clip);
      if (!pasted) return;
      pictures.use(pasted.workbook.entries);
      sceneOf(pasted.workbook.sheets[sheetIndex]!); // so that what cannot be drawn is never pasted
      update(record(latest.current, { ...moment, workbook: pasted.workbook, selection: pasted.selection }), true);
      setIsMissingFiles(pasted.missing.length > 0);
    } catch (error) {
      console.warn('The clipboard holds topics that cannot be pasted', error);
    }
  }

  /** The mouse never takes the focus away from the map, and pressing anywhere ends the title being typed. */
  const isOwnField = (target: EventTarget) => [HTMLInputElement, HTMLTextAreaElement, HTMLSelectElement].some(kind => target instanceof kind);
  function onPointerDown(event: PointerEvent) {
    if (event.target !== field.current) endTitle(true);
  }
  function onMouseDown(event: MouseEvent) {
    if (isOwnField(event.target)) return;
    event.preventDefault();
    focusMap();
  }

  function onMouseUp(event: MouseEvent) {
    // On Linux the middle button would paste the last selected text, from any program, into the focused field.
    if (event.button === 1 && !isOwnField(event.target)) event.preventDefault();
  }

  // Topics are only drawn again when this changes, so it reaches the current state through refs.
  const now = useRef<{ fold: (key: string, isFolded: boolean) => void; tick: (key: string) => void }>(null);
  useLayoutEffect(() => {
    now.current = {
      fold: (key, isFolded) => edit(current => setFolded(current, [key], isFolded)),
      tick: key =>
        editInPlace(
          current => setTask(current, [key], task => (task?.kind === 'check' ? { ...task, isDone: !task.isDone } : task)),
          latest.current.present.sheetIndex,
        ),
    };
  });
  const fold = useCallback((key: string, isFolded: boolean) => now.current!.fold(key, isFolded), []);
  const tick = useCallback((key: string) => now.current!.tick(key), []);

  function showBranch(key: string) {
    update(look(latest.current, { selection: [key] }), true, key);
  }
  function showWholeMap() {
    update(look(latest.current, { selection: [latestRoot.current] }), true, 'r');
  }
  const [isWhole, canShowBranch] = [root === 'r', primary !== null && primary.key !== 'r'];

  async function downloadMap() {
    endTitle(true);
    download(saveXmind(await withPreview(latest.current.present.workbook, sceneOf, pictures)), `${name}.xmind`);
  }
  function openExport() {
    endTitle(true);
    setIsExporting(true);
  }
  const { workbook: shown, sheetIndex, selection } = present;
  const view = useMemo(() => ({ workbook: shown, sheetIndex, root, selection, chosen: chosenHere, sceneOf, pictures }), [shown, sheetIndex, root, selection, chosenHere, sceneOf, pictures]);

  function showPanel(isOpen: boolean) {
    setIsPanelOpen(isOpen);
    rememberPanel(isOpen);
  }
  function openHighlight() {
    flushSync(() => showPanel(true));
    highlightSection.current!.scrollIntoView({ block: 'nearest' });
  }

  return (
    <PictureAddress value={pictures.urlOf}>
      <div className="editor" onPointerDownCapture={onPointerDown} onMouseDown={onMouseDown} onMouseUp={onMouseUp}>
        <header className="bar">
          <button type="button" onClick={onHome}>
            Maps
          </button>
          <span className="divider" />
          <h1 className="title">{name}</h1>
          {status}
          <Toolbar
            canUndo={history.done > 0}
            canRedo={history.done < history.steps.length}
            onCommand={run}
          />
          <span className="grow" />
          <button type="button" disabled={isWhole && !canShowBranch} onClick={() => (isWhole ? showBranch(primary!.key) : showWholeMap())}>
            {isWhole ? 'Show branch only' : 'Show whole map'}
          </button>
          <button type="button" aria-pressed={highlighted !== null} onClick={openHighlight}>
            Highlight
          </button>
          <button type="button" aria-pressed={isPanelOpen} onClick={() => showPanel(!isPanelOpen)}>
            Panel
          </button>
          <button type="button" onClick={downloadMap}>
            Download
          </button>
          <button type="button" className="primary" onClick={openExport}>
            Export
          </button>
        </header>
        {notice}
        {isMissingFiles && (
          <div className="message" role="status">
            <span>Some images or attachments were too large to copy. Open the original map to get them.</span>
            <button type="button" onClick={() => setIsMissingFiles(false)}>
              Dismiss
            </button>
          </div>
        )}
        {!isWhole && (
          <div className="message" role="status">
            <span className="one-line">
              Showing only {titleOf(scene.nodes[0]!.topic).trim() ? `“${titleOf(scene.nodes[0]!.topic)}”` : 'one branch'}
            </span>
            <button type="button" onClick={showWholeMap}>
              Show whole map
            </button>
          </div>
        )}
        {scene.unsupported.length > 0 && (
          <div className="message" role="status">
            This sheet uses a layout that is not supported yet. It is shown as a balanced map, and the file keeps its
            original layout.
          </div>
        )}
        <div className="workspace">
          <main className="canvas" ref={canvas}>
            <MapView
              scene={scene}
              selection={present.selection}
              highlight={highlighted}
              viewport={viewport}
              isTyping={draft !== null}
              onViewport={setViewport}
              onSelect={select}
              onMove={(keys, to) => edit(current => moveTopics(current, keys, to))}
              onEditTitle={startTitle}
              onAddFloating={center => {
                if (!isWhole) return;
                edit(current => addFloating(current, center));
                startTitle(latest.current.present.selection[0]!, true);
              }}
              onFold={fold}
              onTick={tick}
            />
            <TitleEditor
              ref={field}
              node={primary}
              viewport={viewport}
              measure={measure}
              background={scene.background}
              draft={draft}
              onDraft={setDraft}
              onCommit={() => endTitle(true)}
              onCancel={() => endTitle(false)}
              onCommand={run}
              onClipboard={onClipboard}
            />
          </main>
          {isPanelOpen && (
            <Panel
              key={present.sheetIndex}
              sheet={sheet}
              nodes={scene.nodes.filter(node => present.selection.includes(node.key))}
              onEdit={(change, merge) => editInPlace(change, present.sheetIndex, merge)}
              onDone={focusMap}
            >
              <div ref={highlightSection}>
                <HighlightSection traits={traits} chosen={chosenHere} onChoose={setChosen} />
              </div>
            </Panel>
          )}
        </div>
        <footer className="bar">
          <SheetTabs
            sheets={present.workbook.sheets}
            current={present.sheetIndex}
            onShow={sheetIndex => update(look(latest.current, { sheetIndex }))}
            onEdit={change => {
              const after = change(latest.current.present);
              if (after) update(record(latest.current, after));
            }}
            onDone={focusMap}
          />
          <span className="grow" />
          <span className="quiet">{countTopics(scene)}</span>
          <span className="quiet zoom">{Math.round(viewport.scale * 100)}%</span>
          <button type="button" onClick={fitToScreen}>
            Fit
          </button>
        </footer>
      </div>
      {isExporting && <ExportDialog view={view} name={name} onClose={() => setIsExporting(false)} />}
    </PictureAddress>
  );
}

function countTopics(scene: Scene): string {
  const count = scene.nodes.reduce((sum, node) => sum + 1 + node.hiddenCount, 0);
  return `${count.toLocaleString('en')} ${count === 1 ? 'topic' : 'topics'}`;
}
