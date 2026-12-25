import { strFromU8, strToU8 } from 'fflate';
import { newId } from '../edit/id.ts';
import { isObject } from './guards.ts';
import type { Sheet, Topic, Workbook } from './types.ts';

/** The files that topics refer to, such as pictures and attachments. */
type Files = Workbook['entries'];

export function mapStrings<T>(value: T, change: (text: string) => string): T {
  if (typeof value === 'string') return change(value) as T;
  if (Array.isArray(value)) return value.map(item => mapStrings(item, change)) as T;
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapStrings(item, change)])) as T;
}

/** Changes the names in `xap:resources/...` references. One can be a whole string, or part of a note's HTML. */
export function mapResources(text: string, rename: (name: string) => string): string {
  if (/^xap:resources\/[^<>"]+$/.test(text)) return `xap:${rename(text.slice(4))}`;
  return text.replace(/xap:(resources\/[^\s"'<>]+)/g, (_, name: string) => `xap:${rename(name)}`);
}

function collectNames(value: unknown, names: Set<string>): void {
  if (typeof value === 'string') {
    if (value.includes('xap:')) mapResources(value, name => (names.add(name), name));
  } else if (Array.isArray(value)) for (const item of value) collectNames(item, names);
  else if (isObject(value)) for (const item of Object.values(value)) collectNames(item, names);
}

export function resourceNames(value: unknown): Set<string> {
  const names = new Set<string>();
  collectNames(value, names);
  return names;
}

/** Whether a file from elsewhere may be added under this name. */
export const isSafeResourceName = (name: string) =>
  /^resources\/[^/\\]+$/.test(name) && name !== 'resources/..' && name !== 'resources/.';

/** The end of a file name, such as '.png', or nothing. */
export const extensionOf = (name: string) => /\.[A-Za-z0-9]{1,8}$/.exec(name)?.[0] ?? '';

export function addResources(entries: Files, resources: Files) {
  const renamed = new Map<string, string>();
  const added: Files = {};
  for (const [name, data] of Object.entries(resources)) {
    if (!isSafeResourceName(name)) continue;
    const existing = entries[name];
    if (existing && isSameBytes(existing, data)) continue;
    const free = existing ? `resources/${newId()}${extensionOf(name)}` : name;
    if (existing) renamed.set(name, free);
    added[free] = data;
  }
  if (Object.keys(added).length === 0) return { entries, renamed };
  return { entries: withManifest({ ...entries, ...added }, Object.keys(added)), renamed };
}

export function isSameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a === b || (a.length === b.length && a.every((byte, i) => byte === b[i]));
}

/** Lists new files in manifest.json, if the file has one that can be read. */
export function withManifest(entries: Files, names: string[]): Files {
  return changeManifest(entries, listed =>
    names.every(name => name in listed) ? listed : { ...listed, ...Object.fromEntries(names.map(name => [name, {}])) },
  );
}

function changeManifest(entries: Files, change: (listed: Record<string, unknown>) => Record<string, unknown>): Files {
  const bytes = entries['manifest.json'];
  if (!bytes) return entries;
  try {
    const manifest: unknown = JSON.parse(strFromU8(bytes));
    if (!isObject(manifest) || !isObject(manifest['file-entries'])) return entries;
    const listed = change(manifest['file-entries']);
    if (listed === manifest['file-entries']) return entries;
    return { ...entries, 'manifest.json': strToU8(JSON.stringify({ ...manifest, 'file-entries': listed })) };
  } catch {
    return entries;
  }
}

/* ---------- files that are no longer needed ---------- */

const NONE: ReadonlySet<string> = new Set();
/** Edits share every topic they do not change, so after an edit only a few have to be looked at again. */
const known = new WeakMap<object, ReadonlySet<string>>();

/** The files this topic and everything beneath it refers to. */
export function resourcesUsed(topic: Topic): ReadonlySet<string> {
  return remembered(topic, () => {
    const { children, ...own } = topic;
    const lists = isObject(children) ? Object.values(children) : [];
    const beneath = lists.flatMap(list => (Array.isArray(list) ? list.filter(isObject) : []));
    return [resourceNames(own), ...beneath.map(child => resourcesUsed(child as Topic))];
  });
}

function usedInSheet(sheet: Sheet): ReadonlySet<string> {
  return remembered(sheet, () => {
    const { rootTopic, ...own } = sheet;
    return [resourceNames(own), resourcesUsed(rootTopic)];
  });
}

function remembered(owner: object, find: () => ReadonlySet<string>[]): ReadonlySet<string> {
  let names = known.get(owner);
  if (!names) {
    const some = find().filter(set => set.size > 0);
    names = some.length === 0 ? NONE : some.length === 1 ? some[0]! : new Set(some.flatMap(set => [...set]));
    known.set(owner, names);
  }
  return names;
}

/** Drops the files that `before` used and this map does not. Files that were never used are left alone. */
export function withoutUnused(workbook: Workbook, before: Workbook): Workbook {
  if (workbook.sheets === before.sheets) return workbook;
  const still = new Set(workbook.sheets.flatMap(sheet => [...usedInSheet(sheet)]));
  const candidates = before.sheets
    .filter(sheet => !workbook.sheets.includes(sheet))
    .flatMap(sheet => [...usedInSheet(sheet)])
    .filter(name => !still.has(name) && name in workbook.entries);
  if (candidates.length === 0) return workbook;
  const text = JSON.stringify(workbook.sheets);
  const gone = new Set(candidates.filter(name => !isMentioned(name, text)));
  if (gone.size === 0) return workbook;
  const without = <T>(files: Record<string, T>) => Object.fromEntries(Object.entries(files).filter(([name]) => !gone.has(name)));
  return { ...workbook, entries: changeManifest(without(workbook.entries), without) };
}

/** Whether this file is named anywhere in the JSON, however unusual the place. */
export function isMentioned(name: string, json: string): boolean {
  return [name, encodeURI(name)].some(form => json.includes(JSON.stringify(form).slice(1, -1)));
}
