import { deleteTopics, moveTopics } from '../edit/arrange.ts';
import { addLabels, removeLabel, setTask, toggleMarker } from '../edit/content.ts';
import { setLayout } from '../edit/layout.ts';
import { linkToTopic, setLink } from '../edit/links.ts';
import { setNote } from '../edit/notes.ts';
import { setBranchColor } from '../edit/style.ts';
import { insertTopics, setFolded, setTitle, type Edit } from '../edit/topics.ts';
import { setTheme, THEMES } from '../style/themes.ts';
import { labelsOf, markersOf, plainNote, resourceIn, taskOf, type Task } from '../topic/content.ts';
import { goesWith, summariesOf } from '../topic/groups.ts';
import { cleanAddress, placeOf } from '../topic/links.ts';
import { canonicalMarker } from '../topic/markers.ts';
import { childrenOf, indexIn, isTopicKey, isWithin, listOf, parentKey, rawChildren, topicAt } from '../topic/path.ts';
import type { LayoutName } from '../topic/structure.ts';
import { attached, titleOf } from '../topic/tree.ts';
import { newWorkbook } from '../xmind/create.ts';
import { isObject, objectsIn } from '../xmind/guards.ts';
import { withoutUnused } from '../xmind/resources.ts';
import type { Sheet, Topic, Workbook } from '../xmind/types.ts';
import { buildTopics, checkContents, checkOrder, explained, titleFor, type AgentTask, type Contents, type NewTopic } from './build.ts';
import { AgentError } from './error.ts';
import { namesIn, type Names } from './names.ts';
import { quoted } from './outline.ts';

/** Topics are named as in the outline of the map before any of the changes, or by the ref of a new one. */
export type Change =
  | { do: 'add'; under: string; before?: string; topics: NewTopic[] }
  | ({ do: 'set'; topics: string[] } & Contents)
  /** They keep the order they have in the map. */
  | { do: 'move'; topics: string[]; under: string; before?: string }
  | { do: 'delete'; topics: string[] }
  /** Null is the layout of the map, for a branch. The theme is always that of the sheet. */
  | { do: 'arrange'; layout?: LayoutName | null; topic?: string; theme?: string };

export interface Changed {
  /** The workbook given, if nothing had to be changed. */
  workbook: Workbook;
  added: { name: string; title: string }[];
  /** Boundaries, summaries and relationships that went with topics, although what held them is still there. */
  alsoGone: string[];
  /** Whether names in the outline read before may mean other topics now, because they are positions. */
  isRenamed: boolean;
}

/** All of the changes in order, or an `AgentError` that says which one is not possible. */
export function applyChanges(workbook: Workbook, sheetIndex: number, changes: Change[]): Changed {
  if (changes.length === 0) throw new AgentError('There are no changes in the list.');
  const editing = new Editing(workbook, sheetIndex);
  for (const [i, change] of changes.entries()) explained(`Change ${i + 1} (${change.do})`, () => editing.apply(change));
  return editing.finish();
}

export function createWorkbook({ title, topics, layout, theme }: { title: string; topics: NewTopic[]; layout?: LayoutName; theme?: string }): Workbook {
  const editing = new Editing(newWorkbook(title), 0);
  if (layout !== undefined || theme !== undefined) editing.apply({ do: 'arrange', ...(layout && { layout }), ...(theme !== undefined && { theme }) });
  if (topics.length > 0) editing.apply({ do: 'add', under: 'r', topics });
  return editing.finish().workbook;
}

/**
 * Tells topics apart while they move around. Edits copy what they change with its symbols, and nothing else
 * notices them: keys change with every move, and ids can be missing or there twice.
 */
const NUMBER = Symbol('number');
type Numbered = { [NUMBER]?: number };
const numberOf = (owner: object) => (owner as Numbered)[NUMBER];

class Editing {
  readonly #before: Workbook;
  readonly #names: Names;
  readonly #sheetIndex: number;
  readonly #start: Workbook;
  #workbook: Workbook;
  /** Topics, and what is around and between them. */
  #count = 0;
  /** From the ref of a new topic to its number. */
  readonly #refs = new Map<string, number>();
  readonly #added: number[] = [];
  #keys: Map<number, string> | null = null;
  /** Whether topics were added, moved or deleted, so that others can be in another place. */
  #hasMoved = false;

  constructor(workbook: Workbook, sheetIndex: number) {
    this.#before = workbook;
    this.#sheetIndex = sheetIndex;
    this.#names = namesIn(workbook, sheetIndex);
    const sheet = workbook.sheets[sheetIndex]!;
    const number = <T extends object>(owner: T): T => ({ ...owner, [NUMBER]: this.#count++ });
    this.#start = this.#workbook = this.#with({ ...sheet, rootTopic: mapTopics(sheet.rootTopic, number), ...mapEntries(sheet, ['relationships'], number) });
  }

  get #sheet(): Sheet {
    return this.#workbook.sheets[this.#sheetIndex]!;
  }

  #with(sheet: Sheet, workbook = this.#before): Workbook {
    return { ...workbook, sheets: workbook.sheets.with(this.#sheetIndex, sheet) };
  }

  /** Null is no change. Whatever is not possible has been refused before. */
  #take(edit: Edit | null, movesTopics = false): void {
    if (!edit) return;
    this.#workbook = this.#with(edit.sheet, this.#workbook);
    if (!movesTopics) return;
    this.#keys = null;
    this.#hasMoved = true;
  }

  finish(): Changed {
    if (this.#workbook === this.#start) return { workbook: this.#before, added: [], alsoGone: [], isRenamed: false };
    const strip = <T extends object>(owner: T): T => {
      const { [NUMBER]: _, ...rest } = owner as T & Numbered;
      return rest as T;
    };
    const sheet = this.#sheet;
    const clean = { ...sheet, rootTopic: mapTopics(sheet.rootTopic, strip), ...mapEntries(sheet, ['relationships'], strip) };
    const workbook = withoutUnused(this.#with(clean, this.#workbook), this.#before);
    const names = namesIn(workbook, this.#sheetIndex);
    const added = this.#added.flatMap(number => {
      const key = this.#keyOf(number);
      return key === undefined ? [] : [{ name: names.nameOf(key), title: titleOf(topicAt(clean, key)) }];
    });
    return { workbook, added, alsoGone: this.#goneAlong(), isRenamed: this.#hasMoved && this.#usesPositions() };
  }

  /** Whether a topic had to be named by its position. The center does not count, because it always stays there. */
  #usesPositions(): boolean {
    return topicsIn(this.#before.sheets[this.#sheetIndex]!).some(([key]) => key !== 'r' && this.#names.nameOf(key) === key);
  }

  /* ---------- finding topics ---------- */

  #keyOf(number: number): string | undefined {
    if (!this.#keys) {
      this.#keys = new Map();
      for (const [key, topic] of topicsIn(this.#sheet)) this.#keys.set(numberOf(topic)!, key);
    }
    return this.#keys.get(number);
  }

  /** Where the topic with this name is now. */
  #find(name: string): string {
    const ref = this.#refs.get(name);
    const place = ref === undefined ? this.#names.placeOf(name) : null;
    if (ref === undefined && !place) throw new AgentError(`there is no topic ${quoted(name)}, or more than one has this id. Read the map again for the names in brackets.`);
    if (place && place.sheetIndex !== this.#sheetIndex) throw new AgentError(`the topic ${quoted(name)} is on sheet ${place.sheetIndex + 1}. One call changes one sheet, so say that one.`);
    const key = this.#keyOf(ref ?? numberOf(topicAt(this.#start.sheets[this.#sheetIndex]!, place!.key)!)!);
    if (key === undefined) throw new AgentError(`the topic ${quoted(name)} is no longer there after the changes before this one.`);
    return key;
  }

  #findAll(names: string[]): string[] {
    if (names.length === 0) throw new AgentError('it names no topic.');
    return names.map(name => this.#find(name));
  }

  #titleAt(key: string): string {
    return titleFor(topicAt(this.#sheet, key));
  }

  /** Where in the list of subtopics something goes that is put before the topic with this name, or at the end. */
  #placeUnder(parent: string, before: string | undefined): { index: number; joins: 'previous' | 'next' } {
    if (before === undefined) return { index: rawChildren(topicAt(this.#sheet, parent)!).length, joins: 'previous' };
    const key = this.#find(before);
    if (parentKey(key) !== parent || listOf(key) !== 'attached') throw new AgentError(`the topic ${this.#titleAt(key)} is not right beneath ${this.#titleAt(parent)}, so nothing can be put before it there.`);
    return { index: indexIn(key), joins: 'next' };
  }

  /** Those that can be moved or deleted. */
  #findMovable(names: string[], verb: 'moved' | 'deleted'): string[] {
    const keys = this.#findAll(names);
    for (const key of keys) {
      if (key === 'r') throw new AgentError(`the center of the map cannot be ${verb}.`);
      const list = listOf(key);
      if (list !== 'attached') throw new AgentError(`${this.#titleAt(key)} is ${list === 'summary' ? 'the topic of a summary' : 'a callout'}, which cannot be ${verb} by itself.`);
    }
    return keys;
  }

  /* ---------- changes ---------- */

  apply(change: Change): void {
    switch (change.do) {
      case 'add':
        return this.#add(change);
      case 'set': {
        const { do: _, topics, ...contents } = change;
        if (Object.values(contents).every(value => value === undefined)) throw new AgentError('there is nothing to set.');
        for (const [i, key] of this.#findAll(topics).entries()) explained(quoted(topics[i]!), () => this.#set(key, contents));
        return;
      }
      case 'move':
        return this.#move(change);
      case 'delete':
        return this.#take(deleteTopics(this.#sheet, this.#findMovable(change.topics, 'deleted')), true);
      case 'arrange':
        return this.#arrange(change);
    }
  }

  #add({ under, before, topics: list }: Extract<Change, { do: 'add' }>): void {
    const { topics, ids, refs } = buildTopics(list);
    for (const ref of refs.keys()) {
      if (this.#refs.has(ref) || this.#names.placeOf(ref)) throw new AgentError(`the ref ${quoted(ref)} is taken by another topic. Use another word.`);
    }
    const parent = this.#find(under);
    const { index, joins } = this.#placeUnder(parent, before);
    const numbers = new Map<string, number>();
    const numbered = topics.map(topic => mapTopics(topic, owner => {
      numbers.set((owner as Topic).id!, this.#count);
      return { ...owner, [NUMBER]: this.#count++ };
    }));
    this.#take(insertTopics(this.#sheet, parent, index, numbered, joins), true);
    this.#added.push(...ids.map(id => numbers.get(id)!));
    for (const [ref, id] of refs) this.#refs.set(ref, numbers.get(id)!);
    for (const [i, { level: _, title, ref: _ref, ...contents }] of list.entries()) {
      explained(`Topic ${i + 1} (${titleFor({ title })})`, () => this.#set(this.#keyOf(numbers.get(ids[i]!)!)!, contents));
    }
  }

  #move({ topics, under, before }: Extract<Change, { do: 'move' }>): void {
    const keys = this.#findMovable(topics, 'moved');
    const parent = this.#find(under);
    for (const key of keys) if (isWithin(parent, key)) throw new AgentError(`${this.#titleAt(key)} cannot be moved beneath itself.`);
    if (goesWith(keys, parent, key => topicAt(this.#sheet, key))) throw new AgentError(`${this.#titleAt(parent)} belongs to a summary of the very topics to be moved, and would go with them.`);
    const place = this.#placeUnder(parent, before);
    if (before !== undefined && keys.includes(this.#find(before))) throw new AgentError(`the topic ${quoted(before)} to put them before is moved as well.`);
    this.#take(moveTopics(this.#sheet, keys, { parent, ...place }), true);
  }

  #arrange({ layout, topic, theme }: Extract<Change, { do: 'arrange' }>): void {
    if (layout === undefined && theme === undefined) throw new AgentError('it needs a layout or a theme.');
    if (layout !== undefined) {
      const key = topic === undefined ? 'r' : this.#find(topic);
      if (key === 'r' && layout === null) throw new AgentError('the map itself needs a layout.');
      this.#take(setLayout(this.#sheet, [key], layout));
    }
    if (theme === undefined) return;
    if (!THEMES.some(({ id }) => id === theme)) throw new AgentError(`there is no theme ${quoted(theme)}. There are ${THEMES.map(({ id }) => id).join(', ')}.`);
    this.#take(setTheme(this.#sheet, theme));
  }

  /* ---------- what a topic holds ---------- */

  #set(key: string, contents: Contents): void {
    const topic = topicAt(this.#sheet, key)!;
    checkContents(contents, markersOf(topic));
    const { title, note, labels, markers, task, link, color, folded } = contents;
    if (title !== undefined) this.#take(setTitle(this.#sheet, key, title));
    if (note !== undefined) this.#setNote(key, note ?? '');
    if (labels !== undefined) this.#setLabels(key, labels ?? []);
    if (markers !== undefined) this.#setMarkers(key, markers ?? []);
    if (task !== undefined) this.#take(setTask(this.#sheet, [key], old => (task === null ? null : changedTask(old, task))));
    if (link !== undefined) this.#setLink(key, link);
    if (color !== undefined) {
      if (key === 'r' && color !== null) throw new AgentError('the center of the map is no branch, and cannot have the color of one.');
      this.#take(setBranchColor(this.#sheet, [key], color));
    }
    if (folded !== undefined) {
      if (folded && key === 'r') throw new AgentError('the center of the map cannot be folded.');
      if (folded && attached(topic).length === 0) throw new AgentError('it cannot be folded, because there is nothing beneath it.');
      this.#take(setFolded(this.#sheet, [key], folded));
    }
  }

  /** The same text again leaves bold words and lists as they are. */
  #setNote(key: string, note: string): void {
    const text = note.replace(/\r\n?/g, '\n').replaceAll('\t', '    ').trimEnd();
    if (text === plainNote(topicAt(this.#sheet, key)!)) return;
    this.#take(setNote(this.#sheet, key, text.split('\n').map(line => ({ kind: 'line', level: 0, spans: [{ text: line }] }))));
  }

  #setLabels(key: string, labels: string[]): void {
    const wanted = [...new Set(labels.map(label => label.trim()))];
    const present = labelsOf(topicAt(this.#sheet, key)!);
    if (wanted.length === present.length && wanted.every((label, i) => label === present[i])) return;
    for (const label of present) this.#take(removeLabel(this.#sheet, [key], label));
    this.#take(addLabels(this.#sheet, [key], wanted));
  }

  /** Adds first, so that a marker takes the place of another of its kind. */
  #setMarkers(key: string, markers: string[]): void {
    const present = () => markersOf(topicAt(this.#sheet, key)!).map(canonicalMarker);
    const wanted = markers.map(canonicalMarker);
    for (const id of wanted) if (!present().includes(id)) this.#take(toggleMarker(this.#sheet, [key], id));
    for (const id of new Set(present())) if (!wanted.includes(id)) this.#take(toggleMarker(this.#sheet, [key], id));
  }

  #setLink(key: string, link: string | null): void {
    const { href } = topicAt(this.#sheet, key)!;
    if (typeof href === 'string' && resourceIn(href) !== null) throw new AgentError('it has an attached file, which a link would replace. The file has to be taken away in the app first.');
    if (link === null) return this.#take(setLink(this.#sheet, [key], null));
    const place = this.#placeToLink(link);
    if (place === null) {
      // A bare word would do as an address too, but here it is nearly always the name of a topic that is wrong.
      const address = /[.:@]/.test(link) && !isTopicKey(link) ? cleanAddress(link) : null;
      if (address === null) throw new AgentError(`the link ${quoted(link)} is neither the name of a topic nor a web address.`);
      return this.#take(setLink(this.#sheet, [key], address));
    }
    const target = topicAt(this.#workbook.sheets[place.sheetIndex]!, place.key)!;
    if (target.id !== undefined) {
      const found = placeOf(this.#workbook, target.id);
      if (found?.sheetIndex !== place.sheetIndex || found.key !== place.key) throw new AgentError(`${titleFor(target)} cannot be linked to, because something else in the map has the same id.`);
    }
    this.#workbook = linkToTopic(this.#workbook, this.#sheetIndex, [key], place) ?? this.#workbook;
  }

  #placeToLink(name: string): { sheetIndex: number; key: string } | null {
    const place = this.#refs.has(name) ? null : this.#names.placeOf(name);
    if (place && place.sheetIndex !== this.#sheetIndex) return place;
    return place || this.#refs.has(name) ? { sheetIndex: this.#sheetIndex, key: this.#find(name) } : null;
  }

  /* ---------- what went along ---------- */

  #goneAlong(): string[] {
    const [before, after] = [this.#start.sheets[this.#sheetIndex]!, this.#sheet];
    const left = new Set<number | undefined>([...objectsIn(after.relationships)].map(numberOf));
    const topics = new Map<number, Topic>();
    for (const [, topic] of topicsIn(after)) {
      topics.set(numberOf(topic)!, topic);
      for (const entry of [...objectsIn(topic.boundaries), ...objectsIn(topic.summaries)]) left.add(numberOf(entry));
    }
    const named = (kind: string, title: unknown) => (typeof title === 'string' && title.trim() !== '' ? `${kind} ${titleFor({ title })}` : `a ${kind} without a title`);
    const gone: string[] = [];
    for (const [, topic] of topicsIn(before)) {
      if (!topics.has(numberOf(topic)!)) continue; // what it held went with it
      for (const boundary of objectsIn(topic.boundaries)) if (!left.has(numberOf(boundary))) gone.push(named('boundary', boundary.title));
      for (const { index, key } of summariesOf(topic)) {
        if (!left.has(numberOf((topic.summaries as object[])[index]!))) gone.push(named('summary', titleOf(childrenOf(topic).find(({ step }) => step === key)?.topic)));
      }
    }
    for (const relationship of objectsIn(before.relationships)) if (!left.has(numberOf(relationship))) gone.push(named('relationship', relationship.title));
    return gone;
  }
}

/** What an agent does not name stays. A task with days is done when all of it is. */
function changedTask(old: Task | null, { done, start, due, progress }: AgentTask): Task | null {
  const plan = old?.kind === 'plan' ? old : null;
  if (done !== undefined) {
    if (!plan) return { kind: 'check', isDone: done };
    return { ...plan, progress: done ? 1 : plan.progress === 1 ? 0 : plan.progress };
  }
  if (!plan && progress === undefined && !start && !due) return old;
  const next: Task = {
    kind: 'plan',
    progress: progress === undefined ? (plan?.progress ?? 0) : progress / 100,
    start: start === undefined ? (plan?.start ?? null) : start,
    due: due === undefined ? (plan?.due ?? null) : due,
  };
  checkOrder(next.start, next.due);
  return next;
}

/* ---------- walking through a sheet ---------- */

/** Every topic with its key. */
function topicsIn(sheet: Sheet): [string, Topic][] {
  const found: [string, Topic][] = [['r', sheet.rootTopic]];
  for (const [i, topic] of rawChildren(sheet.rootTopic, 'detached').entries()) if (isObject(topic)) found.push([`f${i}`, topic as Topic]);
  for (const [key, topic] of found) for (const { step, topic: child } of childrenOf(topic)) found.push([`${key}.${step}`, child]); // it grows while it is walked
  return found;
}

/** A copy of a topic and all beneath it, in which `change` was applied to each, and to what is around its subtopics. */
function mapTopics(topic: Topic, change: <T extends object>(owner: T) => T): Topic {
  const { children } = topic;
  const lists = isObject(children)
    ? Object.fromEntries(Object.entries(children).map(([name, list]) => [name, LISTS.has(name) && Array.isArray(list) ? list.map(child => (isObject(child) ? mapTopics(child as Topic, change) : child)) : list]))
    : null;
  return change({ ...topic, ...(lists && { children: lists }), ...mapEntries(topic, ['boundaries', 'summaries'], change) });
}
const LISTS = new Set(['attached', 'detached', 'summary', 'callout']);

function mapEntries(owner: Record<string, unknown>, fields: string[], change: <T extends object>(owner: T) => T): Record<string, unknown[]> {
  return Object.fromEntries(fields.flatMap(field => (Array.isArray(owner[field]) ? [[field, (owner[field] as unknown[]).map(entry => (isObject(entry) ? change(entry) : entry))]] : [])));
}
