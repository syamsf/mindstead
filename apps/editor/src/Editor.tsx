import {
  addChild,
  addFloating,
  addSibling,
  allTopics,
  arrive,
  attachmentOf,
  childrenOf,
  copyTopics,
  coverScene,
  deleteTopics,
  findIn,
  highlight,
  imageType,
  keyOfId,
  linkOf,
  linkToTopic,
  listTopics,
  look,
  moveIn,
  moveOut,
  moveTopics,
  namesIn,
  outlineRows,
  parentKey,
  partOf,
  pasteTopics,
  placeOf,
  putBack,
  record,
  redo,
  relate,
  removeEquation,
  saveXmind,
  setEquation,
  setFolded,
  setTask,
  setTitleAt,
  shiftTopic,
  startHistory,
  textsOf,
  titleAt,
  titleOf,
  topicAt,
  traitsOn,
  undo,
  unfoldAll,
  unfoldTo,
  waysOf,
  withEdit,
  withoutUnused,
  type ContentFlag,
  type Edit,
  type History,
  type MeasureText,
  type Moment,
  type TopicPlace,
  type Rect,
  type Scene,
  type Sheet,
  type Topic,
  type Trait,
  type Ways,
  type Workbook,
} from '@mindmap/core';
import { useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type DragEvent, type MouseEvent, type PointerEvent, type ReactNode, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { addTo, locate, readFiles, targetIn, type Point, type Spot } from './addFiles.ts';
import { isInBranch, isLaidOutAnew, isOther, rootAfter, rootAfterArrival, showsAnotherSheet } from './branch.ts';
import { readClip, readPastedFiles, writeClip } from './clipboard.ts';
import { editFor, groupable, isEditCommand, isSelectCommand, selectionFor } from './commands.ts';
import { ExportDialog } from './ExportDialog.tsx';
import { BadEquation, renderEquation, type EquationPicture } from './equation.ts';
import { withPreview } from './export/run.ts';
import { download } from './files.ts';
import { FindBar, matchBeside } from './FindBar.tsx';
import { IS_MAC, type Command } from './keyboard.ts';
import { layoutNotice } from './layouts.ts';
import { linkState } from './links.ts';
import { MapView } from './MapView.tsx';
import { outlineStep } from './outlineKeys.ts';
import { OutlineView, type OutlineHandle, type Pick } from './OutlineView.tsx';
import { Panel, rememberPanel, wasPanelOpen } from './Panel.tsx';
import { HIDES_KEYBOARD, titleArea, TitleEditor, type LineStep } from './TitleEditor.tsx';
import { HighlightSection } from './panel/HighlightSection.tsx';
import { foldSection } from './panel/Section.tsx';
import type { Pictures } from './pictures.ts';
import { coveredIn, pick, reviewKeys, startReview, type Review } from './review.ts';
import { ReviewBar } from './ReviewBar.tsx';
import type { TopicName } from './route.ts';
import type { SceneOf } from './scenes.ts';
import { PictureAddress } from './Shapes.tsx';
import { Menu } from './Menu.tsx';
import { PhoneBar } from './PhoneBar.tsx';
import { SheetTabs } from './SheetTabs.tsx';
import { TopicPicker } from './TopicPicker.tsx';
import { Toolbar } from './Toolbar.tsx';
import { useScreen } from './useScreen.ts';
import { rememberedView, rememberView, ViewSwitch, type View } from './ViewSwitch.tsx';
import { fit, pan, reveal, toMap, zoomAt, type Viewport } from './viewport.ts';

/** While typing on a phone on its side, less than this is for the map alone. */
const TIGHT = 300;
/** iPhones zoom the page for fields with smaller text. */
const PHONE_TEXT = 16;
/** Typing on a phone zooms in to at least this, because a whole map on it is too small to read. */
const LEGIBLE = 0.85;
const PHONE_MARGIN = 14;
/** Going to a topic from further away zooms in, or it could be in view and still not be seen. */
const FAR = 0.5;
const NONE: ReadonlySet<string> = new Set();
const NOTHING: string[] = [];
/** What does something else in the outline than on the map, or, like a boundary, nothing at all. */
const LINE_COMMANDS: ReadonlySet<Command> = new Set(['after', 'before', 'child', 'shiftUp', 'shiftDown', 'boundary', 'relate']);
/** Adding a topic, moving it while it gets its title, and that title are one step to undo. */
const markOf = (id: string) => `new ${id}`;
const isBlank = (title: string | null) => title !== null && title.trim() === '';

export interface EditorHandle {
  /** Whether something is being done that a change of the whole map would disturb. */
  isBusy(): boolean;
  /** Shows a newer version of the map, as a step that can be undone. */
  take(workbook: Workbook): void;
  /** Goes to a topic. False if it is not there. */
  show(topic: TopicName): boolean;
  /** Ends whatever is being done, such as typing a title. */
  rest(): void;
  /** Returns a topic or a sheet of an earlier version, and goes there. Gives what the person should know about it. */
  putBack(before: Workbook, what: TopicPlace | { sheetIndex: number }): string | null;
}

interface Props {
  ref?: Ref<EditorHandle>;
  name: string;
  /** The map as opened. Give the editor a new React key for another map. */
  workbook: Workbook;
  sceneOf: SceneOf;
  pictures: Pictures;
  measure: MeasureText;
  /** Gets the map after every change, and with every letter of a title that is still being typed. */
  onChange: (workbook: Workbook) => void;
  /** Gets everything that was entered but takes a while. When it ends, `onChange` has been called with what came of it. */
  onWork: (work: Promise<unknown>) => void;
  /** Shown next to the name. */
  status: ReactNode;
  onHome: () => void;
  onHistory: () => void;
  /** Messages shown between the top bar and the map. */
  notice: ReactNode;
}

export function Editor({ ref, name, workbook, sceneOf, pictures, measure, onChange, onWork, status, onHome, onHistory, notice }: Props) {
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
  /** What could not be done, for people. */
  const [problem, setProblem] = useState<string | null>(null);
  /** The topic under files that are being dragged over the map. */
  const [dropKey, setDropKey] = useState<string | null>(null);
  const { isPhone, height: screenHeight, tucked } = useScreen();
  const [isPanelOpen, setIsPanelOpen] = useState(() => !isPhone && wasPanelOpen());
  /** What to highlight by. The sheet being shown does not need to have all of it. */
  const [chosen, setChosen] = useState<Trait[]>([]);
  /** The topics that are to be linked to another one, while that is being chosen. */
  const [linking, setLinking] = useState<string[] | null>(null);
  /** The topic a relationship starts at, while the other one is being chosen. */
  const [relating, setRelating] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  /** The text to find in the map, or null while the field for it is closed. */
  const [finding, setFinding] = useState<string | null>(null);
  const lastFound = useRef('');
  const findField = useRef<HTMLInputElement>(null);
  /** The review that is going on, of what is beneath the topic at `start`. The sheet is the one in view, with that expanded. */
  const [reviewing, setReviewing] = useState<{ review: Review; sheet: Sheet; start: string } | null>(null);
  const isReviewing = reviewing !== null;
  const [view, setView] = useState(rememberedView);
  /** A review needs the places of the map, so it is never in the outline. */
  const isOutline = view === 'outline' && !isReviewing;
  const outline = useRef<OutlineHandle>(null);
  /** The topic just added to the outline, until its first title is finished. If that stays empty, the topic was never there. */
  const fresh = useRef<{ id: string; before: History; after: History } | null>(null);
  const isTyping = useRef(false);
  useLayoutEffect(() => void (isTyping.current = draft !== null));
  const noteField = useRef<{ focus: () => void }>(null);
  const highlightSection = useRef<HTMLDivElement>(null);

  // Handlers read the history from here, so that several changes within one event build on each other.
  const latest = useRef(history);
  const latestRoot = useRef(root);
  const shouldReveal = useRef(false);
  const isComingFromAfar = useRef(false);
  /** What is still being typed somewhere is handed over last of all, when nothing is drawn any more. */
  const isClosing = useRef(false);
  useLayoutEffect(() => {
    isClosing.current = false;
    return () => void (isClosing.current = true);
  }, []);
  /** The title that was being typed when the editor closed, which no step holds. */
  const lastTitle = useRef<{ key: string; title: string } | null>(null);
  function withTitle(moment: Moment): Workbook {
    if (!lastTitle.current) return moment.workbook;
    const { key, title } = lastTitle.current;
    const current = moment.workbook.sheets[moment.sheetIndex]!;
    const renamed = moment.selection.at(-1) === key && setTitleAt(current, key, title);
    return renamed ? withEdit(moment, renamed).workbook : moment.workbook;
  }
  function update(next: History, isRevealing = false, nextRoot?: string) {
    if (next === latest.current) return;
    const { present: before } = latest.current;
    const center = nextRoot ?? rootAfter(before, next.present, latestRoot.current);
    shouldReveal.current = isRevealing;
    show(next, center, showsAnotherSheet(before, next.present) || isLaidOutAnew(before, next.present, latestRoot.current, center));
  }
  function show(next: History, center: string, isNewView: boolean) {
    const { present: before } = latest.current;
    if (isNewView || (latestRoot.current === 'r') !== (center === 'r')) setArrivals(n => n + 1);
    // Nothing out of sight may stay selected, because keys would act on it.
    const seen = next.present.selection.filter(key => isInBranch(next.present.workbook.sheets[next.present.sheetIndex]!, key, center));
    if (next.present.workbook !== before.workbook) onChange(isClosing.current ? withTitle(next.present) : next.present.workbook);
    latest.current = seen.length < next.present.selection.length ? look(next, { selection: seen }) : next;
    latestRoot.current = center;
    setHistory(latest.current);
    setRoot(center);
  }

  /** The buttons and fingers that are down, on the map or anywhere else. */
  const pressed = useRef(new Set<number>());
  useEffect(() => {
    const down = ({ pointerId }: globalThis.PointerEvent) => void pressed.current.add(pointerId);
    const up = ({ pointerId }: globalThis.PointerEvent) => void pressed.current.delete(pointerId);
    // A button that was let go outside the window is only seen by the next move.
    const move = (event: globalThis.PointerEvent) => event.buttons === 0 && up(event);
    const listeners = { pointerdown: down, pointerup: up, pointercancel: up, pointermove: move };
    for (const [name, listener] of Object.entries(listeners)) window.addEventListener(name, listener as EventListener, { capture: true });
    return () => {
      for (const [name, listener] of Object.entries(listeners)) window.removeEventListener(name, listener as EventListener, { capture: true });
    };
  }, []);

  /** The field whose picker the browser may be showing, in a window of its own. What is chosen there is meant for the topics selected now. */
  const picking = useRef<Element | null>(null);
  useEffect(() => {
    const onClick = ({ target }: Event) => {
      if ((target as Element).matches?.('input[type="file"], input[type="color"]')) picking.current = target as Element;
    };
    const onEnd = () => void (picking.current = null);
    // Not every browser tells when a picker closes and nothing was chosen, but the next press or key shows it.
    const ends = ['change', 'cancel', 'pointerdown', 'keydown'];
    window.addEventListener('click', onClick, { capture: true });
    for (const name of ends) window.addEventListener(name, onEnd, { capture: true });
    return () => {
      window.removeEventListener('click', onClick, { capture: true });
      for (const name of ends) window.removeEventListener(name, onEnd, { capture: true });
    };
  }, []);

  useImperativeHandle(ref, () => ({
    isBusy() {
      if (isReviewing || draft !== null || linking !== null || relating !== null || dropKey !== null || isExporting || pressed.current.size > 0 || picking.current?.isConnected) return true;
      return document.querySelector('dialog[open], [role="menu"]') !== null || isEntering(field.current!);
    },
    take(newer) {
      const { present: before } = latest.current;
      const next = arrive(latest.current, newer);
      const { sheetIndex, selection } = next.present;
      const center = rootAfterArrival(before, next.present, latestRoot.current);
      pictures.use(newer.entries);
      // A topic can also have gone out of sight, into one that is folded now.
      const { nodes, groups, relationships } = sceneOf(newer.sheets[sheetIndex]!, center);
      const drawn = new Set([...nodes, ...groups, ...relationships].map(({ key }) => key));
      show(look(next, { selection: selection.filter(key => drawn.has(key)) }), center, isOther(before, next.present));
    },
    show({ name: topic, sheet: number = 1 }) {
      const { workbook: current } = latest.current.present;
      const place = namesIn(current, number - 1).placeOf(topic);
      if (!place) return false;
      endTitle(true);
      setReviewing(null);
      goTo(place);
      return true;
    },
    rest() {
      endTitle(true);
      setReviewing(null);
      setLinking(null);
      setRelating(null);
      setIsExporting(false);
    },
    putBack(before, what) {
      const moment = latest.current.present;
      const back = putBack(moment.workbook, before, what);
      if (!back) return null;
      const { sheetIndex, key } = back.place;
      const next = { ...moment, workbook: back.workbook, sheetIndex, selection: [key] };
      const unfolded = unfoldTo(back.workbook.sheets[sheetIndex]!, key);
      const center = isInBranch(back.workbook.sheets[sheetIndex]!, key, latestRoot.current) ? undefined : 'r';
      isComingFromAfar.current = true;
      update(step(unfolded ? withEdit(next, unfolded) : next), true, center);
      if (back.missing.length === 0) return null;
      return `It is back, but without ${back.missing.length === 1 ? 'a file' : `${back.missing.length} files`} that this version did not have either.`;
    },
  }));

  /** The history with one more step. */
  function step(after: Moment, merge?: string): History {
    const { workbook: before } = latest.current.present;
    const next = withoutUnused(after.workbook, before);
    if (next.entries !== before.entries) pictures.use(next.entries);
    return record(latest.current, { ...after, workbook: next }, merge);
  }

  const { present } = history;
  const sheet = present.workbook.sheets[present.sheetIndex]!;
  const scene = useMemo(() => {
    if (!reviewing) return sceneOf(sheet, root);
    return coverScene(sceneOf(reviewing.sheet, root), coveredIn(reviewing.review), reviewing.review.at !== null);
  }, [sceneOf, sheet, root, reviewing]);
  const layoutsShown = layoutNotice(scene.unsupported);
  const last = present.selection.at(-1);
  const primary = scene.nodes.find(node => node.key === last) ?? null;
  /** The selected boundary or relationship, which can only be selected alone. */
  const part = scene.groups.find(group => group.kind === 'boundary' && group.key === last) ?? scene.relationships.find(line => line.key === last) ?? null;
  const titled = isReviewing ? null : (primary ?? part);
  const rows = useMemo(() => (isOutline ? outlineRows(sheet, root) : []), [isOutline, sheet, root]);
  /** What should be in view. */
  const current = isReviewing ? (scene.nodes.find(node => node.key === reviewing.review.at) ?? null) : primary;
  // Whatever else is done in between ends the choice.
  const canGoOn = relating !== null && draft === null && primary !== null && present.selection.length === 1 && relating === last;
  if (relating !== null && !canGoOn) setRelating(null);

  const traits = useMemo(() => traitsOn(sheet, root), [sheet, root]);
  const chosenHere = useMemo(() => chosen.filter(trait => traits.some(other => other.trait === trait)), [chosen, traits]);
  const highlighted = useMemo(() => highlight(scene, chosenHere), [scene, chosenHere]);

  const { sheets } = present.workbook;
  const links = useMemo(() => {
    // During a review, a link to another topic would lead away, and its title would tell what may be covered.
    const linked = scene.nodes.filter(node => node.flags.includes('link') && !(isReviewing && linkOf(node.topic)?.kind === 'topic'));
    if (linked.length === 0) return new Map();
    // Ids can be there twice, and links lead to the first one.
    const topics = listTopics({ sheets, entries: {} }).filter(({ id }) => id !== undefined).reverse();
    const titles = new Map([...topics.map(({ id, title }) => [id, title] as const), ...sheets.map(({ id, rootTopic }) => [id, titleOf(rootTopic)] as const)]);
    return new Map(linked.flatMap(({ key, topic }) => (linkOf(topic) ? [[key, linkState(topic, id => titles.get(id))!] as const] : [])));
  }, [scene, sheets]);

  const isFinding = finding !== null;
  const texts = useMemo(() => (isFinding ? textsOf({ sheets, entries: {} }) : []), [isFinding, sheets]);
  const matches = useMemo(() => findIn(texts, finding ?? ''), [texts, finding]);
  const found = useMemo(() => new Set(matches.filter(match => match.sheetIndex === present.sheetIndex).map(({ key }) => key)), [matches, present.sheetIndex]);

  const next = reviewing?.review.at ?? null;
  const outlined = useMemo(() => (next !== null ? new Set([next]) : isFinding ? found : NONE), [next, isFinding, found]);

  const typed = titled && draft === titleAt(sheet, titled.key) ? null : draft;
  useLayoutEffect(() => void (lastTitle.current = typed !== null && titled ? { key: titled.key, title: typed } : null));
  useEffect(() => {
    if (fresh.current && isBlank(draft) && isLatest(fresh.current)) return onChange(fresh.current.before.present.workbook);
    const renamed = typed !== null && titled && setTitleAt(sheet, titled.key, typed);
    onChange(renamed ? withEdit(present, renamed).workbook : present.workbook);
  }, [present.workbook, typed]);

  function screenSize() {
    const { width, height } = canvas.current!.getBoundingClientRect();
    return { w: width, h: height };
  }
  function fitToScreen() {
    setViewport(fit(scene.bounds, screenSize(), isPhone ? PHONE_MARGIN : undefined));
  }
  /** Moves the map so that this can be seen, also beside the field for finding topics. */
  function uncover(v: Viewport, box: Rect, size = screenSize()): Viewport {
    return reveal(v, box, size, undefined, coveredByFind());
  }
  useLayoutEffect(() => {
    fitToScreen();
    outline.current?.toTop();
  }, [arrivals]);
  /** The part of the outline that the field for finding topics lies over. */
  const coveredByFind = () => {
    const bar = findField.current?.closest<HTMLElement>('.find');
    return bar ? bar.offsetTop + bar.offsetHeight : 0;
  };
  const revealLine = () => current && outline.current?.reveal(current.key, coveredByFind());

  useLayoutEffect(() => {
    if (!shouldReveal.current) return;
    shouldReveal.current = false;
    const isFar = isComingFromAfar.current;
    isComingFromAfar.current = false;
    if (!current) return;
    if (isOutline) return void revealLine();
    const { x, y, w, h } = current.box;
    setViewport(v => {
      const middle = { x: (x + w / 2) * v.scale + v.x, y: (y + h / 2) * v.scale + v.y };
      return uncover(isFar && v.scale < FAR ? zoomAt(v, middle, LEGIBLE / v.scale) : v, current.box);
    });
  }, [present, reviewing, isOutline]);

  useLayoutEffect(() => {
    if (draft === null || !titled || !isPhone || isOutline) return;
    const { x, y, w, h } = titleArea(titled, measure, draft);
    setViewport(v => {
      const middle = { x: (x + w / 2) * v.scale + v.x, y: (y + h / 2) * v.scale + v.y };
      return v.scale < LEGIBLE ? zoomAt(v, middle, LEGIBLE / v.scale) : v;
    });
  }, [draft !== null]);

  useLayoutEffect(() => {
    if (draft === null || !titled) return;
    if (isOutline) return void revealLine();
    const box = titleArea(titled, measure, draft);
    setViewport(v => uncover(v, box));
  }, [draft]);

  // Opening a keyboard, turning a phone and opening its options all change how much there is of the map.
  const onResize = useEffectEvent((before: { w: number; h: number }, now: { w: number; h: number }) => {
    if (isOutline) return void ((draft !== null || isPhone) && revealLine());
    if (isPhone) setViewport(v => pan(v, (now.w - before.w) / 2, (now.h - before.h) / 2));
    if (draft !== null && titled) setViewport(v => uncover(v, titleArea(titled, measure, draft), now));
    else if (isPhone && (isPanelOpen || isFinding || isReviewing) && current) setViewport(v => uncover(v, current.box, now));
  });
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    let size = screenSize();
    const observer = new ResizeObserver(() => {
      const before = size;
      size = screenSize();
      if (size.w === before.w && size.h === before.h) return;
      flushSync(() => onResize(before, size)); // or the map would be seen at the wrong place for a moment
    });
    observer.observe(canvas.current!);
    return () => observer.disconnect();
  }, []);

  const focusMap = () => field.current!.focus({ preventScroll: true });
  useEffect(focusMap, [isOutline]);

  const isRefocusing = useRef(false);
  /**
   * Phones bring up the keyboard only for a new focus that a person caused, and put it away the same way,
   * so the field loses the focus for a moment. That does not end the title.
   */
  function showKeyboard(isShown: boolean) {
    if (!HIDES_KEYBOARD) return;
    const inputMode = isShown ? 'text' : 'none';
    if (document.activeElement === field.current && field.current!.inputMode === inputMode) return;
    isRefocusing.current = true;
    field.current!.inputMode = inputMode;
    field.current!.blur();
    focusMap();
    isRefocusing.current = false;
  }

  /** Applies an edit to the sheet being shown, as one step to undo. */
  function edit(change: (sheet: Sheet, scene: Scene, moment: Moment) => Edit | null, merge?: string) {
    if (isReviewing) return;
    const moment = latest.current.present;
    const current = moment.workbook.sheets[moment.sheetIndex]!;
    const result = change(current, sceneOf(current, latestRoot.current), moment);
    if (!result) return;
    update(step(withEdit(moment, result), merge), true);
  }

  /**
   * Changes what topics look like or contain. They were chosen earlier, and by now other topics can be
   * selected, or even another sheet be shown, so neither the selection nor the view changes.
   */
  function editInPlace(change: (sheet: Sheet) => Edit | null, sheetIndex: number, merge?: string) {
    if (isReviewing) return;
    const moment = latest.current.present;
    const current = moment.workbook.sheets[sheetIndex];
    const result = current && change(current);
    if (!result) return;
    const sheets = moment.workbook.sheets.with(sheetIndex, result.sheet);
    update(step({ ...moment, workbook: { ...moment.workbook, sheets } }, merge));
  }

  /** Changes the layout, which moves topics to other places. */
  function layOut(change: (sheet: Sheet) => Edit | null) {
    const moment = latest.current.present;
    const result = change(moment.workbook.sheets[moment.sheetIndex]!);
    if (result) update(step({ ...withEdit(moment, result), selection: moment.selection }), true);
  }

  function select(keys: string[], isRevealing = false) {
    update(look(latest.current, { selection: keys }), isRevealing);
  }

  function run(command: Command) {
    if (isReviewing) return;
    setRelating(null);
    if (relating !== null && command === 'clear') return;
    if (isOutline && runInOutline(command)) return;
    if (command === 'relate') {
      const { selection: keys } = latest.current.present;
      if (keys.length === 1 && relating === null && !partOf(keys[0]!)) setRelating(keys[0]!);
      if (keys.length === 2) edit(current => relate(current, keys[0]!, keys[1]!));
    } else if (isEditCommand(command)) {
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

  /** What commands do otherwise in the outline. False for those that do the same as on the map. */
  function runInOutline(command: Command): boolean {
    const key = latest.current.present.selection.at(-1);
    const step = outlineStep(command, rows, key);
    if (step && 'select' in step) select([step.select], true);
    if (step && 'fold' in step) edit(current => setFolded(current, [step.fold], step.isFolded));
    if (step !== undefined) return true;
    if (command === 'after' || command === 'before' || command === 'child') addLine(command);
    else if (command === 'shiftUp') moveLine('up');
    else if (command === 'shiftDown') moveLine('down');
    return LINE_COMMANDS.has(command);
  }

  /** Whether nothing was done since the new topic was added. */
  const isLatest = ({ after }: NonNullable<typeof fresh.current>) => latest.current.steps === after.steps && latest.current.done === after.done;

  /** Adds a line without a title, which is typed next. The keyboard of a phone stays open for it. */
  function addLine(command: 'after' | 'before' | 'child') {
    endTitle(true, true);
    const before = latest.current;
    const { present: moment } = before;
    const current = moment.workbook.sheets[moment.sheetIndex]!;
    const key = moment.selection.at(-1) ?? latestRoot.current;
    const added = command === 'child' || key === latestRoot.current ? addChild(current, key) : addSibling(current, key, command);
    if (!added) return showKeyboard(false); // next to a summary, for example, nothing can be
    const [place] = added.selection as [string];
    const { id } = topicAt(added.sheet, place)!;
    update(step(withEdit(moment, setTitleAt(added.sheet, place, '')!), markOf(id!)), true);
    fresh.current = { id: id!, before, after: latest.current };
    startTitle(place);
  }

  /** Moves the line. What is being typed in it goes along. */
  function moveLine(way: keyof Ways) {
    const key = latest.current.present.selection.at(-1);
    if (key === undefined || key === latestRoot.current) return;
    const added = fresh.current;
    const isOneStep = added !== null && isLatest(added);
    edit(current => {
      if (way === 'in') return moveIn(current, key);
      if (way === 'out') return moveOut(current, key, latestRoot.current);
      return shiftTopic(current, key, way === 'up' ? -1 : 1);
    }, added ? markOf(added.id) : undefined);
    if (isOneStep) added.after = latest.current;
  }

  function onLine(step: LineStep) {
    if (step === 'in' || step === 'out') return moveLine(step);
    if (step === 'next') return fresh.current && isBlank(field.current!.value) ? endTitle(true) : addLine('after');
    if (!fresh.current) return; // a title that was there before can be emptied
    let above = rows[rows.findIndex(row => row.key === latest.current.present.selection.at(-1)) - 1]?.key ?? latestRoot.current;
    endTitle(false, true);
    const { workbook: now, sheetIndex } = latest.current.present;
    const lines = new Set(outlineRows(now.sheets[sheetIndex]!, latestRoot.current).map(row => row.key));
    while (!lines.has(above)) above = parentKey(above) ?? latestRoot.current; // what was only expanded for the new topic is collapsed again
    startTitle(above);
  }

  /** Leaves no trace of a new topic that got no title. */
  function takeBack(added: NonNullable<typeof fresh.current>) {
    if (isLatest(added)) return update(added.before, true);
    edit(current => {
      const key = keyOfId(current, added.id);
      return key === null ? null : deleteTopics(current, [key]);
    });
  }

  function showView(next: View) {
    endTitle(true);
    setRelating(null);
    // Lines and boundaries are only on the map, and nothing out of sight may stay selected.
    if (next === 'outline') select(latest.current.present.selection.filter(each => !partOf(each)));
    shouldReveal.current = true;
    setView(next);
    rememberView(next);
  }

  /** Ends the title being typed. That can take a topic away, so the one at `key` may have another key afterwards, which this gives. Null if it is gone itself. */
  function settle(key: string): string | null {
    if (draft === null) return key;
    const isAdded = fresh.current !== null && key === latest.current.present.selection.at(-1);
    const sheetNow = () => latest.current.present.workbook.sheets[latest.current.present.sheetIndex]!;
    const meant = topicAt(sheetNow(), key);
    endTitle(true);
    if (topicAt(sheetNow(), key) === meant) return key;
    // What a new topic was beneath is another object now, but at the same place.
    return outlineRows(sheetNow(), latestRoot.current).find(row => row.topic === meant)?.key ?? (isAdded && isBlank(draft) ? null : key);
  }

  function pickLine(pressed: string, { isAdding, isTouch, isDouble }: Pick) {
    if (draft !== null && pressed === latest.current.present.selection.at(-1)) return focusMap(); // beside the title being typed
    const key = settle(pressed)!;
    const { selection: keys } = latest.current.present;
    focusMap();
    if (isDouble || (isTouch && keys.length === 1 && keys[0] === key)) startTitle(key);
    else if (!isAdding) select([key]);
    else select(keys.includes(key) ? keys.filter(other => other !== key) : [...keys, key]);
  }

  /** With `isReplacing`, typing replaces the current title, which is selected. */
  function startTitle(key: string, isReplacing = false) {
    if (isReviewing) return;
    select([key], true);
    const { workbook: current, sheetIndex } = latest.current.present;
    const title = titleAt(current.sheets[sheetIndex]!, key);
    showKeyboard(true);
    field.current!.value = title;
    field.current!.setSelectionRange(isReplacing ? 0 : title.length, title.length);
    setDraft(title);
  }

  /** With `isGoingOn`, another title is typed right after this one. */
  function endTitle(isKept: boolean, isGoingOn = false) {
    if (draft === null || isRefocusing.current) return;
    // Something else that has the focus by now keeps it.
    if (!isGoingOn && document.activeElement === field.current) showKeyboard(false);
    const title = field.current!.value;
    field.current!.value = '';
    setDraft(null);
    const added = fresh.current;
    fresh.current = null;
    if (added && (!isKept || isBlank(title))) return takeBack(added);
    const key = latest.current.present.selection.at(-1);
    if (isKept && key !== undefined) edit(current => setTitleAt(current, key, title), added ? markOf(added.id) : undefined);
  }

  function onClipboard(event: ClipboardEvent) {
    event.preventDefault();
    if (isReviewing) return;
    const moment = latest.current.present;
    if (event.type === 'paste') return paste(moment, event.clipboardData);
    // The topic in the center can be copied, but not taken away.
    const keys = moment.selection.filter(key => !partOf(key) && (event.type === 'copy' || key !== latestRoot.current));
    if (keys.length === 0) return;
    writeClip(event.clipboardData, copyTopics(moment.workbook, moment.sheetIndex, keys));
    if (event.type === 'cut') edit(current => deleteTopics(current, keys));
  }

  function paste(moment: Moment, data: DataTransfer) {
    const { workbook: current, sheetIndex, selection } = moment;
    const key = selection.findLast(each => !partOf(each));
    const pastedFiles = readPastedFiles(data);
    try {
      const clip = pastedFiles.length > 0 ? null : readClip(data);
      if (!clip) return void addFiles(pastedFiles, spotOn(key) ?? emptySpot());
      const pasted = pasteTopics(current, sheetIndex, key ?? latestRoot.current, clip);
      if (!pasted) return;
      pictures.use(pasted.workbook.entries);
      sceneOf(pasted.workbook.sheets[sheetIndex]!); // so that what cannot be drawn is never pasted
      update(step({ ...moment, workbook: pasted.workbook, selection: pasted.selection }), true);
      const missing = describeMissing(pasted.missing, pasted.selection.map(key => topicAt(pasted.workbook.sheets[sheetIndex]!, key)!));
      const count = clip.topics.reduce((sum, topic) => sum + allTopics({ rootTopic: topic }).length, 0);
      setProblem(clip.isCut ? `Only the first ${count.toLocaleString('en')} topics were pasted.` : missing);
    } catch (error) {
      console.warn('The clipboard holds topics that cannot be pasted', error);
    }
  }

  /** Where something goes that is not meant for a topic. Around a branch that is shown alone, nothing can float. */
  function emptySpot(at?: Point): Spot {
    if (latestRoot.current !== 'r' || isOutline) return { under: latestRoot.current };
    const { w, h } = screenSize();
    return toMap(viewport, at ?? { x: w / 2, y: h / 2 });
  }

  const spotOn = (key: string | null | undefined) => (key == null ? null : { on: key });

  /** `isShown` says whether pictures are shown on the map, or attached like other files. */
  async function addFiles(files: File[], to: Spot, isShown = true) {
    if (files.length === 0) return;
    const work = readAndAdd(files, to, isShown);
    onWork(work);
    await work;
  }
  async function readAndAdd(files: File[], to: Spot, isShown: boolean) {
    const target = targetIn(latest.current.present, to);
    const { added, problems } = await readFiles(files, latest.current.present.workbook.entries, isShown);
    const moment = latest.current.present;
    const place = locate(moment.workbook, target);
    const result = place && addTo(moment.workbook, place.sheetIndex, place.spot, added);
    if (!place && added.length > 0) problems.push('The topic was deleted before its files could be added.');
    if (result) {
      // What is being typed stays with its topic, which is the selected one.
      const isInView = place!.sheetIndex === moment.sheetIndex && !isTyping.current;
      update(step({ ...moment, workbook: result.workbook, selection: isInView ? result.selection : moment.selection }), isInView);
    }
    setProblem(problems.length > 0 ? problems.join('\n') : null);
  }

  /** Only a picture will do, and it goes on the topic itself. */
  async function addPicture(key: string, file: File) {
    const start = new Uint8Array(await file.slice(0, 100_000).arrayBuffer().catch(() => new ArrayBuffer(0)));
    if (imageType(start)) await addFiles([file], { on: key });
    else setProblem(`“${file.name}” is not a picture that can be shown here.`);
  }

  /** Counts the equations that were entered for a topic, because an earlier one can take longer to draw. */
  const equationTurns = useRef(new Map<string, number>());
  /** Works on topics of the sheet being shown when it is called. Resolves to what is wrong with the equation, or null. */
  function enterEquation(keys: string[], latex: string, merge: string): Promise<string | null> {
    const work = drawAndSet(keys, latex, merge);
    onWork(work);
    return work;
  }
  async function drawAndSet(keys: string[], latex: string, merge: string): Promise<string | null> {
    const turns = equationTurns.current;
    const entered = keys.map(key => {
      const target = targetIn(present, { on: key });
      const name = target.topicId ?? `${present.sheetIndex} ${key}`;
      const turn = (turns.get(name) ?? 0) + 1;
      turns.set(name, turn);
      return { target, isLast: () => turns.get(name) === turn };
    });
    let picture: EquationPicture | null = null;
    try {
      if (latex.trim() !== '') picture = await renderEquation(latex);
    } catch (error) {
      if (error instanceof BadEquation) return error.message;
      console.warn('An equation could not be drawn', error);
      return 'The part of the app that draws equations could not be loaded. Change the equation to try again.';
    }
    const moment = latest.current.present;
    let { workbook: next } = moment;
    for (const { target, isLast } of entered) {
      const place = isLast() ? locate(next, target) : null;
      if (!place || !('on' in place.spot)) continue;
      const { sheetIndex, spot } = place;
      if (picture) next = setEquation(next, sheetIndex, spot.on, latex, picture)?.workbook ?? next;
      else {
        const removed = removeEquation(next.sheets[sheetIndex]!, [spot.on]);
        if (removed) next = { ...next, sheets: next.sheets.with(sheetIndex, removed.sheet) };
      }
    }
    if (next !== moment.workbook) update(step({ ...moment, workbook: next }, merge));
    return null;
  }

  function saveFile(key: string) {
    const { workbook: current, sheetIndex } = latest.current.present;
    const topic = topicAt(current.sheets[sheetIndex]!, key);
    const attachment = topic && attachmentOf(topic, current.entries);
    if (!attachment) return;
    if (attachment.bytes) download(attachment.bytes, attachment.name);
    else setProblem(`The file “${attachment.name}” is missing in this map.`);
  }

  /** Follows the link on a topic, if it leads anywhere. */
  function follow(key: string) {
    const moment = latest.current.present;
    const topic = topicAt(moment.workbook.sheets[moment.sheetIndex]!, key);
    const link = topic && linkOf(topic);
    if (link?.kind === 'web') window.open(link.address, '_blank', 'noopener,noreferrer');
    if (link?.kind !== 'topic') return;
    const place = placeOf(moment.workbook, link.id);
    if (place) goTo(place);
  }
  /** Selects a topic on any sheet and brings it into view. What it is beneath is expanded, as a step that can be undone. */
  function goTo(place: { sheetIndex: number; key: string }) {
    const moment = latest.current.present;
    isComingFromAfar.current = true;
    const unfolded = unfoldTo(moment.workbook.sheets[place.sheetIndex]!, place.key);
    if (!unfolded) return update(look(latest.current, { sheetIndex: place.sheetIndex, selection: [place.key] }), true);
    const next = { ...moment, sheetIndex: place.sheetIndex, selection: [] };
    update(step(withEdit(next, unfolded)), true);
  }
  function openFind() {
    endTitle(true);
    flushSync(() => {
      if (isPhone) showPanel(false);
      setFinding(text => text ?? lastFound.current);
    });
    findField.current!.focus();
    findField.current!.select();
  }
  function closeFind() {
    lastFound.current = finding ?? '';
    setFinding(null);
    focusMap();
  }
  function goToMatch(direction: 1 | -1) {
    const { sheetIndex: on, selection: keys } = latest.current.present;
    const next = matchBeside(texts, matches, on, keys.at(-1), direction);
    if (next) goTo(next);
  }
  /** Covers everything beneath the selected topic, or beneath the one in the center. */
  function openReview() {
    endTitle(true);
    setRelating(null);
    if (isFinding) closeFind();
    const { present: moment } = latest.current;
    const before = moment.workbook.sheets[moment.sheetIndex]!;
    const start = [moment.selection.at(-1) ?? 'r', latestRoot.current].find(key => hasBeneath(before, key));
    if (start === undefined) return;
    const expanded = unfoldAll(before, start);
    const drawn = new Set(sceneOf(expanded, latestRoot.current).nodes.map(({ key }) => key));
    isComingFromAfar.current = true;
    goOn({ sheet: expanded, start, review: startReview(reviewKeys(expanded, start).filter(key => drawn.has(key))) });
    focusMap();
  }
  function goOn(next: NonNullable<typeof reviewing>) {
    shouldReveal.current = true;
    setReviewing(next);
  }
  function closeReview() {
    select([reviewing!.start]);
    shouldReveal.current = true;
    setReviewing(null);
    focusMap();
  }
  const onFindKey = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (isReviewing) return; // the browser's own finds only what is not covered
    const isMod = IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!isMod || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'f' || document.querySelector('dialog[open]')) return;
    event.preventDefault(); // the browser's own would only find what is in view
    openFind();
  });
  useEffect(() => {
    const listener = (event: globalThis.KeyboardEvent) => onFindKey(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
  function openNote(key: string) {
    flushSync(() => {
      select([key]);
      showPanel(true);
      foldSection('note', false);
    });
    noteField.current?.focus();
  }
  function linkTo(keys: string[], place: { sheetIndex: number; key: string }) {
    setLinking(null);
    const moment = latest.current.present;
    const linked = linkToTopic(moment.workbook, moment.sheetIndex, keys, place);
    if (linked) update(step({ ...moment, workbook: linked }));
  }

  function onDragOver(event: DragEvent) {
    if (isReviewing || !event.dataTransfer.types.includes('Files')) return;
    event.dataTransfer.dropEffect = 'copy';
    setDropKey(topicUnder(event.target));
  }
  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDropKey(null);
    const files = [...event.dataTransfer.files];
    if (files.length === 0 || isReviewing) return;
    const under = topicUnder(event.target);
    const key = under === null ? null : settle(under);
    endTitle(true);
    const { left, top } = canvas.current!.getBoundingClientRect();
    void addFiles(files, spotOn(key) ?? emptySpot({ x: event.clientX - left, y: event.clientY - top }));
    focusMap();
  }
  /** The field for a title that is being typed lies over its topic. */
  const topicUnder = (target: EventTarget) =>
    target === field.current ? (primary?.key ?? null) : ((target as Element).closest('[data-key]')?.getAttribute('data-key') ?? null);

  /** The mouse never takes the focus away from the map, and pressing anywhere ends the title being typed. */
  const isOwnField = (target: EventTarget) => (target as Element).closest('input, textarea, select, [contenteditable]') !== null;
  function onPointerDown(event: PointerEvent) {
    // The buttons beneath the map end it themselves, so that the keyboard stays for the next title.
    // So do the lines of the outline, because one that goes away would move the others from under the finger.
    if (event.target !== field.current && !(event.target as Element).closest('.phone-bar, .outline')) endTitle(true);
    // For fingers on the map there is no onMouseDown.
    if (event.pointerType === 'touch' && (event.target as Element).closest('.map')) focusMap();
  }
  function onMouseDown(event: MouseEvent) {
    if (isOwnField(event.target)) return;
    event.preventDefault();
    focusMap();
  }

  function onMiddleButton(event: MouseEvent) {
    // On Linux it would paste the last selected text, from any program, into the focused field. Firefox does so after `auxclick`, others after `mouseup`.
    if (event.button === 1 && !isOwnField(event.target)) event.preventDefault();
  }

  // Topics are only drawn again when this changes, so it reaches the current state through refs.
  const now = useRef<{ fold: (key: string, isFolded: boolean) => void; tick: (key: string) => void; flag: (key: string, flag: ContentFlag) => void }>(null);
  useLayoutEffect(() => {
    now.current = {
      fold(pressed, isFolded) {
        const key = settle(pressed);
        if (key === null) return;
        edit(current => setFolded(current, [key], isFolded));
      },
      tick(pressed) {
        const key = settle(pressed);
        if (key === null) return;
        editInPlace(
          current => setTask(current, [key], task => (task?.kind === 'check' ? { ...task, isDone: !task.isDone } : task)),
          latest.current.present.sheetIndex,
        );
      },
      flag(pressed, which) {
        const key = settle(pressed);
        if (key === null) return;
        if (which === 'attachment') saveFile(key);
        if (which === 'link') follow(key);
        if (which === 'note') openNote(key);
      },
    };
  });
  const fold = useCallback((key: string, isFolded: boolean) => now.current!.fold(key, isFolded), []);
  const tick = useCallback((key: string) => now.current!.tick(key), []);
  const flag = useCallback((key: string, which: ContentFlag) => now.current!.flag(key, which), []);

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
  function openHistory() {
    endTitle(true);
    onHistory();
  }
  function openExport() {
    endTitle(true);
    setIsExporting(true);
  }
  const { workbook: shown, sheetIndex, selection } = present;
  const exported = useMemo(() => ({ workbook: shown, sheetIndex, root, selection, chosen: chosenHere, sceneOf, pictures }), [shown, sheetIndex, root, selection, chosenHere, sceneOf, pictures]);

  function showPanel(isOpen: boolean) {
    setIsPanelOpen(isOpen);
    if (!isPhone) rememberPanel(isOpen);
  }
  function openHighlight() {
    flushSync(() => {
      showPanel(true);
      foldSection('highlight', false);
    });
    highlightSection.current!.scrollIntoView({ block: 'nearest' });
  }

  /** Adds a topic whose title can be typed at once. */
  function addAndType(command: 'after' | 'child') {
    if (isOutline) return addLine(command);
    endTitle(true);
    const before = latest.current;
    run(command);
    if (latest.current !== before) startTitle(latest.current.present.selection.at(-1)!, true);
  }

  const canUndo = history.done > 0;
  const canRedo = history.done < history.steps.length;
  const branch = {
    label: isWhole ? 'Show branch only' : 'Show whole map',
    action: () => (isWhole ? showBranch(primary!.key) : showWholeMap()),
    isEnabled: !isWhole || canShowBranch,
  };
  const canReview = hasBeneath(sheet, root) || (primary !== null && hasBeneath(sheet, primary.key));
  const tools = {
    canBound: !isOutline && groupable('boundary', root, present.selection).length > 0,
    canRelate: !isOutline && part === null && [1, 2].includes(present.selection.length),
    canSum: groupable('summary', root, present.selection).length > 0,
  };
  const viewSwitch = <ViewSwitch view={view} onView={showView} />;
  const isTight = isPhone && draft !== null && screenHeight < TIGHT;
  const isTypingLine = isOutline && draft !== null && last !== undefined;
  const ways = isPhone && isTypingLine ? waysOf(sheet, last, root) : null;

  const header = isReviewing ? (
    <header className="bar">
      <button type="button" onClick={onHome}>
        Maps
      </button>
      <span className="divider" />
      <h1 className="title">{name}</h1>
      <span className="grow" />
      {status}
    </header>
  ) : isPhone ? (
    <header className="bar">
      <button type="button" aria-label="Maps" onClick={onHome}>
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <path d="M11 4 6 9l5 5" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      </button>
      <h1 className="title">{name}</h1>
      <span className="grow" />
      {status}
      {viewSwitch}
      <Menu
        label="More"
        onDone={focusMap}
        items={[
          { label: 'Undo', action: () => run('undo'), isEnabled: canUndo },
          { label: 'Redo', action: () => run('redo'), isEnabled: canRedo },
          branch,
          { label: 'Find', action: openFind },
          { label: 'Review', action: openReview, isEnabled: canReview },
          { label: 'Highlight', action: openHighlight },
          ...(isOutline ? [] : [{ label: 'Fit', action: fitToScreen }]),
          { label: 'History', action: openHistory },
          { label: 'Export', action: openExport },
          { label: 'Download', action: () => void downloadMap() },
        ]}
      />
    </header>
  ) : (
    <header className="bar">
      <button type="button" onClick={onHome}>
        Maps
      </button>
      <span className="divider" />
      <h1 className="title">{name}</h1>
      {status}
      {viewSwitch}
      <Toolbar
        canUndo={canUndo}
        canRedo={canRedo}
        {...tools}
        isRelating={relating !== null}
        isShort={tucked === 'most'}
        onCommand={run}
      />
      <span className="grow" />
      {tucked === 'none' && (
        <button type="button" disabled={!branch.isEnabled} onClick={branch.action}>
          {branch.label}
        </button>
      )}
      {tucked !== 'most' && (
        <button type="button" title="Find (Ctrl+F)" aria-pressed={isFinding} onClick={openFind}>
          Find
        </button>
      )}
      {tucked === 'none' && (
        <>
          <button type="button" title="Cover the topics and see what you remember" disabled={!canReview} onClick={openReview}>
            Review
          </button>
          <button type="button" aria-pressed={highlighted !== null} onClick={openHighlight}>
            Highlight
          </button>
          <button type="button" title="Earlier versions of this map" onClick={openHistory}>
            History
          </button>
        </>
      )}
      <button type="button" aria-pressed={isPanelOpen} onClick={() => showPanel(!isPanelOpen)}>
        Panel
      </button>
      {tucked === 'none' ? (
        <button type="button" onClick={downloadMap}>
          Download
        </button>
      ) : (
        <Menu
          label="More"
          onDone={focusMap}
          items={[
            ...(tucked === 'most'
              ? [
                  { label: 'Relationship', action: () => run('relate'), isEnabled: tools.canRelate },
                  { label: 'Boundary', action: () => run('boundary'), isEnabled: tools.canBound },
                  { label: 'Summary', action: () => run('summary'), isEnabled: tools.canSum },
                  { label: 'Find', action: openFind },
                ]
              : []),
            branch,
            { label: 'Review', action: openReview, isEnabled: canReview },
            { label: 'Highlight', action: openHighlight },
            { label: 'History', action: openHistory },
            { label: 'Download', action: () => void downloadMap() },
          ]}
        />
      )}
      <button type="button" className="primary" onClick={openExport}>
        Export
      </button>
    </header>
  );

  /** The field that receives everything typed. In the outline it lies over a line. */
  const titleField = (place?: CSSProperties) => (
    <TitleEditor
      ref={field}
      titled={titled}
      viewport={viewport}
      place={place}
      measure={measure}
      background={scene.background}
      draft={draft}
      onDraft={title => isRefocusing.current || setDraft(title)}
      onCommit={() => endTitle(true)}
      onCancel={() => endTitle(false)}
      onCommand={run}
      onLine={isOutline ? onLine : undefined}
      onClipboard={onClipboard}
      isOff={isReviewing}
      leastSize={isPhone || HIDES_KEYBOARD ? PHONE_TEXT : 0}
    />
  );

  const tabs = (
    <SheetTabs
      sheets={present.workbook.sheets}
      current={present.sheetIndex}
      onShow={sheetIndex => update(look(latest.current, { sheetIndex }))}
      onEdit={change => {
        const after = change(latest.current.present);
        if (after) update(step(after));
      }}
      onDone={focusMap}
    />
  );

  const footer = isReviewing ? (
    <ReviewBar review={reviewing.review} onChange={review => review !== reviewing.review && goOn({ ...reviewing, review })} onFit={fitToScreen} onClose={closeReview} />
  ) : isPhone ? (
    <footer>
      {!isTight && tabs}
      <PhoneBar
        typing={
          ways
            ? {
                onOut: () => moveLine('out'),
                onIn: () => moveLine('in'),
                onUp: () => moveLine('up'),
                onDown: () => moveLine('down'),
                onDone: () => endTitle(true),
                canOut: ways.out,
                canIn: ways.in,
                canUp: ways.up,
                canDown: ways.down,
              }
            : undefined
        }
        onAdd={addAndType}
        onEdit={() => {
          endTitle(true);
          startTitle(latest.current.present.selection.at(-1) ?? latestRoot.current);
        }}
        onDelete={() => {
          endTitle(true);
          run('delete');
        }}
        onOptions={() => {
          endTitle(true);
          showPanel(true);
        }}
        canDelete={part !== null || selection.some(key => key !== root)}
      />
    </footer>
  ) : (
    <footer className="bar">
      {tabs}
      <span className="grow" />
      <span className="quiet">{countTopics(scene)}</span>
      {!isOutline && (
        <>
          <span className="quiet zoom">{Math.round(viewport.scale * 100)}%</span>
          <button type="button" onClick={fitToScreen}>
            Fit
          </button>
        </>
      )}
    </footer>
  );

  return (
    <PictureAddress value={pictures.urlOf}>
      <div className="editor" onPointerDownCapture={onPointerDown} onMouseDown={onMouseDown} onMouseUp={onMiddleButton} onAuxClick={onMiddleButton}>
        {!isTight && header}
        {notice}
        {problem !== null && !isReviewing && (
          <div className="message" role="status">
            <span>{problem}</span>
            <button type="button" onClick={() => setProblem(null)}>
              Dismiss
            </button>
          </div>
        )}
        {!isWhole && !isReviewing && (
          <div className="message" role="status">
            <span className="one-line">
              Showing only {titleOf(scene.nodes[0]!.topic).trim() ? `“${titleOf(scene.nodes[0]!.topic)}”` : 'one branch'}
            </span>
            <button type="button" onClick={showWholeMap}>
              Show whole map
            </button>
          </div>
        )}
        {layoutsShown !== null && (
          <div className="message" role="status">
            {layoutsShown}
          </div>
        )}
        <div className="workspace">
          <main
            className="canvas"
            ref={canvas}
            onDragOver={onDragOver}
            onDragLeave={event => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDropKey(null)}
            onDrop={onDrop}
          >
            {isOutline ? (
              <OutlineView
                ref={outline}
                rows={rows}
                selection={present.selection}
                highlight={highlighted}
                found={outlined}
                target={dropKey}
                links={links}
                isFixed={false}
                typing={draft !== null && primary ? { key: primary.key, title: draft } : null}
                onPick={pickLine}
                onLeave={() => {
                  endTitle(true);
                  select([]);
                  focusMap();
                }}
                onFold={fold}
                onTick={tick}
                onFlag={flag}
              >
                {titleField}
              </OutlineView>
            ) : (
              <>
                <MapView
                  scene={scene}
                  selection={isReviewing ? NOTHING : present.selection}
                  highlight={isReviewing ? null : highlighted}
                  outlined={outlined}
                  viewport={viewport}
                  isTyping={draft !== null}
                  isFixed={isReviewing}
                  onViewport={setViewport}
                  onSelect={keys => {
                    if (!isReviewing) return select(keys);
                    const review = keys[0] === undefined ? reviewing.review : pick(reviewing.review, keys[0]);
                    if (review !== reviewing.review) goOn({ ...reviewing, review });
                  }}
                  onMove={(keys, to) => edit(current => moveTopics(current, keys, to))}
                  onEditTitle={startTitle}
                  relatingFrom={relating}
                  onRelate={key => {
                    setRelating(null);
                    if (key !== null && relating !== null) edit(current => relate(current, relating, key));
                  }}
                  onAddFloating={center => {
                    if (!isWhole) return;
                    edit(current => addFloating(current, center));
                    startTitle(latest.current.present.selection[0]!, true);
                  }}
                  onTap={isPhone && isPanelOpen && !isReviewing ? () => showPanel(false) : undefined}
                  onFold={fold}
                  onTick={tick}
                  onFlag={flag}
                  target={dropKey}
                  links={links}
                />
                {titleField()}
              </>
            )}
            {isFinding && (
              <FindBar
                ref={findField}
                text={finding}
                count={matches.length}
                number={matches.findIndex(match => match.sheetIndex === sheetIndex && match.key === last) + 1}
                onText={setFinding}
                onGo={goToMatch}
                onClose={closeFind}
              />
            )}
          </main>
          {isPhone && isPanelOpen && !isReviewing && (
            <button type="button" className="close-panel" onClick={() => showPanel(false)}>
              Close
            </button>
          )}
          {isPanelOpen && !isReviewing && (
            <Panel
              key={present.sheetIndex}
              sheet={sheet}
              nodes={scene.nodes.filter(node => present.selection.includes(node.key))}
              groups={scene.groups}
              root={root}
              part={part}
              onLayout={layOut}
              onRemovePart={() => run('delete')}
              onEdit={(change, merge) => editInPlace(change, present.sheetIndex, merge)}
              onDone={focusMap}
              files={{
                entries: present.workbook.entries,
                onPicture: (key, file) => onWork(addPicture(key, file)),
                onAttach: (key, files) => void addFiles(files, { under: key }, false),
                onSaveFile: saveFile,
              }}
              noteField={noteField}
              equations={{ onEquation: enterEquation, onProblem: setProblem }}
              links={{
                stateOf: key => links.get(key) ?? null,
                onFollow: follow,
                onChooseTopic: setLinking,
                onProblem: setProblem,
              }}
            >
              <div ref={highlightSection}>
                <HighlightSection traits={traits} chosen={chosenHere} onChoose={setChosen} />
              </div>
            </Panel>
          )}
        </div>
        {(!isTight || isTypingLine) && (isReviewing || !(isPhone && isPanelOpen)) && footer}
      </div>
      {linking && (
        <TopicPicker
          workbook={present.workbook}
          isOffered={({ sheetIndex: index, key }) => index !== present.sheetIndex || !linking.includes(key)}
          onChoose={place => linkTo(linking, place)}
          onCancel={() => setLinking(null)}
        />
      )}
      {isExporting && <ExportDialog view={exported} name={name} onClose={() => setIsExporting(false)} />}
    </PictureAddress>
  );
}

const HOLDS_TEXT = 'input:not([type="checkbox"], [type="radio"], [type="file"]), textarea, select, [contenteditable]';

/** Whether a field other than `own` may hold something that is half entered. */
function isEntering(own: HTMLElement): boolean {
  const active = document.activeElement;
  if (!active || active === own || !active.matches(HOLDS_TEXT) || active.closest('.find')) return false;
  // Fields in the panel hand over what they hold when the person turns to another window, and can change after that.
  return document.hasFocus() || active.closest('.panel') === null;
}

/** Names the files that were left behind when `topics` were copied in another tab. */
function describeMissing(missing: string[], topics: Topic[]): string | null {
  if (missing.length === 0) return null;
  const attachments = topics
    .flatMap(topic => allTopics({ rootTopic: topic }))
    .flatMap(topic => attachmentOf(topic, {}) ?? [])
    .filter(({ resource }) => missing.includes(resource));
  const others = missing.length - new Set(attachments.map(({ resource }) => resource)).size;
  const names = [...new Set(attachments.map(({ name }) => name)), ...(others > 0 ? [`${others} ${others === 1 ? 'picture' : 'pictures'}`] : [])];
  return `Too large to copy: ${new Intl.ListFormat('en').format(names)}. Open the original map to get what is missing.`;
}

const hasBeneath = (sheet: Sheet, key: string) => childrenOf(topicAt(sheet, key) ?? {}).length > 0;

function countTopics(scene: Scene): string {
  const count = scene.nodes.reduce((sum, node) => sum + 1 + node.hiddenCount, 0);
  return `${count.toLocaleString('en')} ${count === 1 ? 'topic' : 'topics'}`;
}
