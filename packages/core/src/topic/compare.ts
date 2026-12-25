import { uniqueIds } from '../agent/names.ts';
import { sheetTitle } from '../edit/sheets.ts';
import { unified } from '../text/runs.ts';
import { isObject, objectsIn } from '../xmind/guards.ts';
import { isSameBytes } from '../xmind/resources.ts';
import type { Sheet, Topic, Workbook } from '../xmind/types.ts';
import { EQUATION_PROVIDER, imageOf, labelsOf, markersOf, resourceIn, TASK_PROVIDER } from './content.ts';
import { listTopics, type ListedTopic, type Place } from './links.ts';
import { indexIn, listOf, type ChildList } from './path.ts';

/* ---------- which topic is which ---------- */

/** The topics and sheets of two versions of a map, and which of them are the same. */
export interface Matching {
  before: ListedTopic[];
  after: ListedTopic[];
  /** For each topic of `before`, where it is in `after`. Null if it is gone. */
  later: (number | null)[];
  /** For each topic of `after`, where it was in `before`. Null if it is new. */
  earlier: (number | null)[];
  laterSheet: (number | null)[];
  earlierSheet: (number | null)[];
}

/** Goes by the ids. What has none, or one that is there twice, is the same as what is beneath the same topic with the same title, or else in the same place. */
export function matchTopics(old: Workbook, now: Workbook): Matching {
  const [before, after] = [listTopics(old), listTopics(now)];
  const later = before.map((): number | null => null);
  const earlier = after.map((): number | null => null);
  const { laterSheet, earlierSheet } = matchSheets(old.sheets, now.sheets);
  const [oldIds, nowIds] = [uniqueIds(before), uniqueIds(after)];
  function pair(i: number, j: number | undefined) {
    if (j === undefined || later[i] !== null || earlier[j] !== null) return;
    later[i] = j;
    earlier[j] = i;
  }

  // Every sheet has its central topic, whatever that is by now.
  const centers = new Map(after.flatMap(({ key, sheetIndex }, j) => (key === 'r' ? [[sheetIndex, j] as const] : [])));
  for (const [i, { key, sheetIndex }] of before.entries()) {
    const sheet = laterSheet[sheetIndex]!;
    if (key === 'r' && sheet !== null) pair(i, centers.get(sheet));
  }
  const byId = new Map(after.flatMap(({ id }, i) => (id !== undefined && nowIds.has(id) ? [[id, i] as const] : [])));
  for (const [i, { id }] of before.entries()) if (id !== undefined && oldIds.has(id)) pair(i, byId.get(id));

  // What no id tells apart. Topics in the same list with the same title come first, because a place changes with every topic added before it.
  const unsure = new Set(before.flatMap(({ id }, i) => (later[i] === null && (id === undefined || !oldIds.has(id)) ? [i] : [])));
  if (unsure.size > 0) {
    /** How many of the unsure ones have each title. */
    const missing = new Map<string, number>();
    for (const i of unsure) missing.set(before[i]!.title, (missing.get(before[i]!.title) ?? 0) + 1);
    const settle = (i: number, j: number) => {
      pair(i, j);
      unsure.delete(i);
      missing.set(before[i]!.title, missing.get(before[i]!.title)! - 1);
    };
    const [oldLists, nowLists] = [listsOf(before), listsOf(after)];
    /** What is still without a partner in an old list, and in the same list by now. */
    function open({ above, sheetIndex, list, members }: TopicList) {
      const olds = members.filter(i => unsure.has(i));
      const partner = above === null ? laterSheet[sheetIndex]! : later[above]!;
      const same = olds.length === 0 || partner === null ? undefined : nowLists.get(above === null ? nameOfList(null, partner, list) : nameOfList(partner, 0, list));
      return { olds, news: same?.members.filter(j => earlier[j] === null) ?? [] };
    }
    function pairByTitle(list: TopicList) {
      const { olds, news } = open(list);
      const atPlace = new Map(news.map(j => [indexIn(after[j]!.key), j]));
      for (const i of olds) {
        const j = atPlace.get(indexIn(before[i]!.key));
        if (j !== undefined && after[j]!.title === before[i]!.title) settle(i, j);
      }
      const byTitle = grouped(news.filter(j => earlier[j] === null), j => after[j]!.title);
      for (const i of olds) {
        const j = unsure.has(i) ? byTitle.get(before[i]!.title)?.shift() : undefined;
        if (j !== undefined) settle(i, j);
      }
    }
    function pairByPlace(list: TopicList) {
      const { olds, news } = open(list);
      const atPlace = new Map(news.map(j => [indexIn(after[j]!.key), j]));
      for (const i of olds) {
        const j = atPlace.get(indexIn(before[i]!.key));
        if (j === undefined) continue;
        const { id, title } = after[j]!;
        // One with an id that was not there before is new, and one with a title that is missing somewhere was moved.
        if ((id === undefined || !nowIds.has(id) || id === before[i]!.id) && !missing.get(title)) settle(i, j);
      }
    }

    // What is beneath a topic always comes after it.
    for (const list of oldLists.values()) pairByTitle(list);
    for (const list of oldLists.values()) {
      pairByTitle(list);
      pairByPlace(list);
    }
    // The rest can be anywhere, if it looks as it did.
    const elsewhere = grouped(earlier.flatMap((i, j) => (i === null && after[j]!.key !== 'r' ? [j] : [])), j => looksOf(after[j]!));
    for (const list of oldLists.values()) {
      pairByTitle(list);
      for (const i of open(list).olds) {
        const alike = elsewhere.get(looksOf(before[i]!)) ?? [];
        while (alike.length > 0 && earlier[alike[0]!] !== null) alike.shift();
        if (alike.length > 0) settle(i, alike.shift()!);
      }
    }
  }
  return { before, after, later, earlier, laterSheet, earlierSheet };
}

/** Topics beneath the same one, or the floating ones of a sheet, by where they are in what was listed. */
interface TopicList {
  above: number | null;
  sheetIndex: number;
  list: ChildList;
  members: number[];
}

const nameOfList = (above: number | null, sheetIndex: number, list: ChildList) => (above === null ? `sheet ${sheetIndex}` : `${above} ${list}`);

/** Every list but those of central topics, which have only one. */
function listsOf(listed: ListedTopic[]): Map<string, TopicList> {
  const lists = new Map<string, TopicList>();
  for (const [i, { above, sheetIndex, key }] of listed.entries()) {
    if (key === 'r') continue;
    const list = listOf(key);
    const name = nameOfList(above, sheetIndex, list);
    const known = lists.get(name);
    if (known) known.members.push(i);
    else lists.set(name, { above, sheetIndex, list, members: [i] });
  }
  return lists;
}

function grouped(places: number[], nameOf: (place: number) => string): Map<string, number[]> {
  const groups = new Map<string, number[]>();
  for (const place of places) {
    const name = nameOf(place);
    const group = groups.get(name);
    if (group) group.push(place);
    else groups.set(name, [place]);
  }
  return groups;
}

/** Text that is the same for topics that look the same. Not their files and ids, which can get other names. */
const looksOf = ({ title, topic }: ListedTopic) =>
  JSON.stringify([title, topic.notes, topic.labels, topic.markers, extension(topic, TASK_PROVIDER), ...LOOK.map(field => topic[field])], (field, value: unknown) => (field === 'id' ? undefined : value));

function matchSheets(before: Sheet[], after: Sheet[]) {
  const laterSheet = before.map((): number | null => null);
  const earlierSheet = after.map((): number | null => null);
  const isAlone = (sheets: Sheet[], id: unknown) => typeof id === 'string' && sheets.filter(sheet => sheet.id === id).length === 1;
  for (const [i, { id }] of before.entries()) {
    const hasId = isAlone(before, id);
    const j = hasId ? (isAlone(after, id) ? after.findIndex(sheet => sheet.id === id) : -1) : after[i] && !isAlone(after, after[i].id) ? i : -1;
    if (j === -1 || earlierSheet[j] !== null) continue;
    laterSheet[i] = j;
    earlierSheet[j] = i;
  }
  return { laterSheet, earlierSheet };
}

/* ---------- what differs ---------- */

export type Aspect = 'title' | 'note' | 'labels' | 'markers' | 'task' | 'link' | 'picture' | 'look' | 'place';

/** `title` and `above`, the titles of the topics it is beneath, are for people. `count` is how many more came or went with it. */
export type MapChange =
  /** `place` is in the newer version. */
  | { kind: 'added'; place: Place; title: string; above: string[]; count: number }
  /** `place` is in the older version. */
  | { kind: 'deleted'; place: Place; title: string; above: string[]; count: number }
  /** `oldTitle` is null if the title is the same. */
  | { kind: 'changed'; before: Place; after: Place; title: string; oldTitle: string | null; above: string[]; aspects: Aspect[] }
  /** `sheetIndex` is in the version that has the sheet, and `count` that of its topics that the other one has nowhere. */
  | { kind: 'sheet-added' | 'sheet-deleted'; sheetIndex: number; title: string; count: number };

export interface Comparison {
  changes: MapChange[];
  /** Whether something differs that is not in `changes`, such as the order or the theme. What is collapsed does not count. */
  isOtherwiseDifferent: boolean;
}

const LOOK = ['style', 'structureClass', 'width', 'customWidth', 'notesDisplay'];
const NAMED = new Set([...LOOK, 'id', 'title', 'attributedTitle', 'titleUnedited', 'notes', 'labels', 'markers', 'href', 'image', 'extensions', 'children', 'branch']);

export function compareWorkbooks(old: Workbook, now: Workbook): Comparison {
  const { before, after, later, earlier, laterSheet, earlierSheet } = matchTopics(old, now);
  const changes: MapChange[] = [];
  const news = lonely(after, earlier, earlierSheet);
  const gone = lonely(before, later, laterSheet);

  for (const [sheetIndex, count] of news.sheets) changes.push({ kind: 'sheet-added', sheetIndex, title: sheetTitle(now.sheets[sheetIndex]!, sheetIndex), count });
  for (const [sheetIndex, count] of gone.sheets) changes.push({ kind: 'sheet-deleted', sheetIndex, title: sheetTitle(old.sheets[sheetIndex]!, sheetIndex), count });
  for (const [j, count] of news.branches) changes.push({ kind: 'added', ...described(after, j), count });

  const isSameFile = (name: string | null) => name === null || !old.entries[name] || !now.entries[name] || isSameBytes(old.entries[name], now.entries[name]);
  let isOtherwiseDifferent = !isAscending(laterSheet) || laterSheet.some((j, i) => j !== null && !isSame(around(old.sheets[i]!), around(now.sheets[j]!)));
  /** For each parent, the last of its topics so far. */
  const last = new Map<string, number>();
  for (const [i, j] of later.entries()) {
    if (j === null) continue;
    const [a, b] = [before[i]!, after[j]!];
    const aspects = a.topic === b.topic ? ([] as Aspect[]) : aspectsOf(a.topic, b.topic, isSameFile);
    const isBeneathSame = a.above === null ? b.above === null && laterSheet[a.sheetIndex] === b.sheetIndex : later[a.above] === b.above;
    if (!isBeneathSame || listOf(a.key) !== listOf(b.key)) aspects.push('place');
    else {
      const parent = a.above === null ? `sheet ${a.sheetIndex}` : `${a.above}`;
      if (j < (last.get(parent) ?? -1)) isOtherwiseDifferent = true;
      last.set(parent, j);
    }
    if (a.topic !== b.topic && !isSame(rest(a.topic), rest(b.topic))) isOtherwiseDifferent = true;
    if (aspects.length === 0) continue;
    const { place, title, above } = described(after, j);
    changes.push({ kind: 'changed', before: { sheetIndex: a.sheetIndex, key: a.key }, after: place, title, oldTitle: aspects.includes('title') ? a.title : null, above, aspects });
  }
  for (const [i, count] of gone.branches) changes.push({ kind: 'deleted', ...described(before, i), count });
  return { changes, isOtherwiseDifferent };
}

/** The topics without a partner: the outermost ones and whole sheets, with how many more are beneath each. */
function lonely(listed: ListedTopic[], partner: (number | null)[], partnerSheet: (number | null)[]) {
  const branches = new Map<number, number>();
  const sheets = new Map(partnerSheet.flatMap((other, i): [number, number][] => (other === null ? [[i, 0]] : [])));
  /** The outermost topic of the branch that each one is in. */
  const start = new Map<number, number>();
  for (const [i, { above, sheetIndex }] of listed.entries()) {
    if (partner[i] !== null) continue;
    if (sheets.has(sheetIndex)) {
      sheets.set(sheetIndex, sheets.get(sheetIndex)! + 1);
      continue;
    }
    const outermost = above === null ? undefined : start.get(above);
    start.set(i, outermost ?? i);
    branches.set(outermost ?? i, outermost === undefined ? 0 : branches.get(outermost)! + 1);
  }
  return { branches, sheets };
}

function described(listed: ListedTopic[], i: number): { place: Place; title: string; above: string[] } {
  const { sheetIndex, key, title } = listed[i]!;
  const above: string[] = [];
  for (let at = listed[i]!.above; at !== null; at = listed[at]!.above) above.unshift(listed[at]!.title);
  return { place: { sheetIndex, key }, title, above };
}

function aspectsOf(a: Topic, b: Topic, isSameFile: (name: string | null) => boolean): Aspect[] {
  const titles = [a, b].map(({ title }) => (typeof title === 'string' ? unified(title) : ''));
  const isTitled = titles[0] !== titles[1];
  const isImaged = !isSame(a.image, b.image) || !isSame(extension(a, EQUATION_PROVIDER), extension(b, EQUATION_PROVIDER));
  const differs: Record<Exclude<Aspect, 'place'>, boolean> = {
    title: isTitled,
    note: !isSame(a.notes, b.notes),
    labels: !isSame(labelsOf(a), labelsOf(b)),
    markers: !isSame(markersOf(a), markersOf(b)),
    task: !isSame(extension(a, TASK_PROVIDER), extension(b, TASK_PROVIDER)),
    link: !isSame(a.href, b.href) || (typeof b.href === 'string' && !isSameFile(resourceIn(b.href))),
    picture: isImaged || !isSameFile(imageOf(b)?.name ?? null),
    // Another title always has other formatted parts.
    look: LOOK.some(field => !isSame(a[field], b[field])) || (!isTitled && !isSame(a.attributedTitle, b.attributedTitle)),
  };
  return (Object.keys(differs) as Exclude<Aspect, 'place'>[]).filter(aspect => differs[aspect]);
}

const extension = (topic: Topic, provider: string) => objectsIn(topic.extensions).find(each => each.provider === provider)?.content;

/** What a topic has that no aspect stands for. */
function rest(topic: Topic): object {
  const extensions = objectsIn(topic.extensions).filter(({ provider }) => provider !== TASK_PROVIDER && provider !== EQUATION_PROVIDER);
  return { ...Object.fromEntries(Object.entries(topic).filter(([field]) => !NAMED.has(field))), ...(extensions.length > 0 && { extensions }) };
}

/** A sheet without its topics. */
const around = ({ rootTopic: _, ...sheet }: Sheet) => sheet;

const isAscending = (places: (number | null)[]) => {
  const there = places.filter(place => place !== null);
  return there.every((place, i) => i === 0 || place > there[i - 1]!);
};

/** Whether two values from files say the same. A field that is undefined counts as one that is not there. */
function isSame(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => isSame(item, b[i]));
  if (isObject(a) && isObject(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => isSame(a[key], b[key]));
  return typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b); // numbers kept as text
}
