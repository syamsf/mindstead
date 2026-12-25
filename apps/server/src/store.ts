import { createHash, randomBytes } from 'node:crypto';
import { chmod, copyFile, link, lstat, mkdir, open, readdir, readFile, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import type { Stats } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { applyUpdate, isXmind, XmindError } from '@mindmap/core';
import { outdated, type Kept } from './keeping.ts';
import { copyName, isMapName, isNewName, isPath, isTooLong, numbered } from './names.ts';
import { createPainter } from './pictures.ts';

export type StoreErrorCode = 'bad-path' | 'too-long' | 'missing' | 'exists' | 'conflict' | 'not-a-map';

export class StoreError extends Error {
  readonly code: StoreErrorCode;

  constructor(code: StoreErrorCode, options?: ErrorOptions) {
    super(code, options);
    this.name = 'StoreError';
    this.code = code;
  }
}

export interface MapInfo {
  path: string;
  /** Milliseconds since 1970. */
  modified: number;
  size: number;
}

/** An earlier version of a map. */
export interface VersionInfo {
  /** '<time>.xmind' or 'agents/<time>.xmind' */
  name: string;
  /** When it was replaced, in milliseconds since 1970. */
  time: number;
  size: number;
  /** Whether it was replaced by an agent. */
  isByAgent: boolean;
}

/** A map or a folder in the trash. */
export interface Trashed {
  /** Of its folder in the trash. */
  name: string;
  /** Where it was. */
  path: string;
  isMap: boolean;
  /** When it was deleted, in milliseconds since 1970. */
  time: number;
  mapCount: number;
}

/** Everything the app does with files. Paths are described in names.ts. */
export interface Store {
  list(): Promise<{ folders: string[]; maps: MapInfo[] }>;
  read(path: string): Promise<{ bytes: Uint8Array; version: string }>;
  /** The same without the contents. A file that did not change is not read again for this. */
  versionOf(path: string): Promise<{ version: string; size: number }>;
  /** Replaces a map if it is still at version `base`. Gives the new version. */
  save(path: string, bytes: Uint8Array, base: string): Promise<string>;
  /** The same with only what changed since `base`, see `updateOf`. */
  update(path: string, update: Uint8Array, base: string): Promise<string>;
  /**
   * Replaces a map that is still at version `base` by what `edit` makes of it, for an agent: there is a copy of
   * the map from before each time. Nothing is written if `edit` gives back the same bytes, or throws.
   */
  change<T>(path: string, base: string, edit: (bytes: Uint8Array) => { bytes: Uint8Array; result: T }): Promise<{ version: string; result: T }>;
  /** The same for the owner, on whatever version is there. The copies are those of any other save. */
  amend<T>(path: string, edit: (bytes: Uint8Array, version: string) => { bytes: Uint8Array; result: T }): Promise<{ version: string; result: T }>;
  /** Adds a map under this name, or with a number added if the name is taken. */
  create(path: string, bytes: Uint8Array): Promise<{ path: string; version: string }>;
  duplicate(path: string): Promise<string>;
  createFolder(path: string): Promise<void>;
  /** Moves or renames a map or a folder. */
  move(from: string, to: string): Promise<void>;
  /** Moves a map or a folder to the trash. */
  trash(path: string): Promise<void>;
  /** What is in the trash, newest first. */
  trashed(): Promise<Trashed[]>;
  /** Puts something from the trash where it was, or beside what is there by now, with a number. Gives its path. */
  putBack(name: string): Promise<string>;
  /** Deletes these from the trash. Names that are gone are no problem. */
  deleteForGood(names: string[]): Promise<void>;
  /** The earlier versions of a map, newest first. */
  versions(path: string): Promise<VersionInfo[]>;
  readVersion(path: string, name: string): Promise<Uint8Array>;
  /** Makes a map that is still at version `base` what it was. There is a copy of the map from before each time. Gives the new version. */
  restore(path: string, name: string, base: string): Promise<string>;
  /** Adds an earlier version as a map of its own, with a number if the name is taken. Gives its path. */
  copyVersion(path: string, name: string, to: string): Promise<string>;
  /** Draws a small picture, unless `isWanted` says no once its turn has come. That gives null. */
  thumbnail(path: string, isWanted?: () => boolean): Promise<string | null>;
}

/** Holds the trash and the earlier versions. */
const HIDDEN = '.mindmap';
const TEMPORARY = /^\.[0-9a-f]{16}\.mindmap-tmp$/;
/** In a folder of the trash: what was deleted, and its earlier versions. */
const RECORD = '.deleted.json';
const OLD_VERSIONS = '.versions';
const HOUR = 3_600_000;
/** Of those made before changes by agents, in a folder of their own. */
const AGENT_VERSIONS_KEPT = 20;
const AGENT_FOLDER = 'agents';
/** Two changes this close together can have the same time, so what was read meanwhile may be out of date. */
const SAME_TIME = 2_000;

/** Throws if the folder does not exist or cannot be written. */
export async function openStore(root: string, now: () => Date = () => new Date()): Promise<Store> {
  await mkdir(join(root, HIDDEN), { recursive: false }).catch(ignore('EEXIST'));
  await removeTemporary(root);
  await unlink(await writeTemporary(root, new Uint8Array())); // shows whether files can be written

  const trashFolder = join(root, HIDDEN, 'trash');
  const versionsOf = (path: string) => join(root, HIDDEN, 'versions', path);
  const oneAtATime = createQueue();
  const onePictureAtATime = createQueue();
  const paint = createPainter();
  /** What is known about files that have been read, to tell whether they changed since. */
  const known = new Map<string, { stamp: string; version: string }>();

  /** The place on disk, if there is something there that is not behind a link. */
  async function find(path: string): Promise<{ place: string; stats: Stats }> {
    if (!isPath(path)) throw new StoreError('bad-path');
    return within(root, path);
  }

  /** The place of an earlier version. Its name has to be one that the app gives. */
  async function findVersion(path: string, name: string): Promise<string> {
    await findMap(path);
    const time = name.startsWith(`${AGENT_FOLDER}/`) ? name.slice(AGENT_FOLDER.length + 1) : name;
    if (timeIn(time) === null) throw new StoreError('bad-path');
    const { place, stats } = await within(join(root, HIDDEN, 'versions'), `${path}/${name}`);
    if (!stats.isFile()) throw new StoreError('missing');
    return place;
  }

  async function readMapVersion(path: string, name: string): Promise<Uint8Array> {
    const bytes = await readFile(await findVersion(path, name)).catch(missingIfGone);
    if (!isXmind(bytes)) throw new StoreError('not-a-map');
    return bytes;
  }

  async function findMap(path: string): Promise<{ place: string; stats: Stats }> {
    if (!isMapName(path)) throw new StoreError('bad-path');
    const found = await find(path);
    if (!found.stats.isFile()) throw new StoreError('missing');
    return found;
  }

  /** Where something new would go. Its folder must exist. */
  async function newPlace(path: string): Promise<string> {
    if (isPath(path) && isTooLong(basename(path))) throw new StoreError('too-long');
    if (!isPath(path) || !isNewName(basename(path))) throw new StoreError('bad-path');
    const folder = dirname(path);
    if (folder === '.') return join(root, path);
    const { place, stats } = await find(folder);
    if (!stats.isDirectory()) throw new StoreError('missing');
    return join(place, basename(path));
  }

  async function read(path: string): Promise<{ bytes: Uint8Array; version: string }> {
    const { place, stats } = await findMap(path);
    const bytes = await readFile(place).catch(missingIfGone);
    const version = hashOf(bytes);
    if (Date.now() - stats.ctimeMs > SAME_TIME) known.set(path, { stamp: stampOf(stats), version });
    else known.delete(path);
    return { bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length), version };
  }

  /** `nameOf` gives the names to try, until one is free. */
  async function add(path: string, bytes: Uint8Array, nameOf = numbered): Promise<{ path: string; version: string }> {
    if (!isMapName(path)) throw new StoreError('bad-path');
    const temporary = await writeTemporary(dirname(await newPlace(nameOf(path, 1))), bytes);
    try {
      for (let number = 1; ; number++) {
        const candidate = nameOf(path, number);
        if (!(await putNew(temporary, await newPlace(candidate)))) continue;
        await syncFolder(dirname(temporary));
        return { path: candidate, version: hashOf(bytes) };
      }
    } finally {
      await unlink(temporary).catch(ignore('ENOENT'));
    }
  }

  /** Unless there is one from the last hour. */
  async function keepVersion(path: string, place: string): Promise<void> {
    const age = now().getTime() - ((await keptIn(versionsOf(path))).at(-1)?.time ?? 0);
    if (age < 0 || age >= HOUR) await keepAnyway(path, place);
  }

  async function keepAnyway(path: string, place: string): Promise<void> {
    await copyTo(versionsOf(path), place, kept => outdated(kept, now().getTime()));
  }

  async function keepForAgent(path: string, place: string): Promise<void> {
    await copyTo(join(versionsOf(path), AGENT_FOLDER), place, kept => kept.slice(0, -AGENT_VERSIONS_KEPT).map(({ name }) => name));
  }

  /** Copies a map into a folder of earlier versions, and removes those that are too many by then, given the oldest first. */
  async function copyTo(folder: string, place: string, tooMany: (kept: Kept[]) => string[]): Promise<void> {
    await mkdir(folder, { recursive: true });
    const before = new Set((await keptIn(folder)).map(({ time }) => time));
    let time = now().getTime();
    while (before.has(time)) time++; // so the names stay in order
    const name = `${timeName(new Date(time))}.xmind`;
    const temporary = join(folder, temporaryName());
    try {
      await copyFile(place, temporary);
      await rename(temporary, join(folder, name));
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
    // The copy is there, so trouble here is no reason not to save the map.
    for (const old of tooMany(await keptIn(folder))) await unlink(join(folder, old)).catch(console.error);
  }

  /** Puts `bytes` in the place of a map that is still at version `base`. */
  async function replace(path: string, { place, stats }: { place: string; stats: Stats }, bytes: Uint8Array, base: string, keep = keepVersion): Promise<string> {
    const temporary = await writeTemporary(dirname(place), bytes);
    try {
      await chmod(temporary, stats.mode & 0o777);
      const current = hashOf(await readFile(place).catch(missingIfGone));
      if (current !== base) throw new StoreError('conflict');
      await keep(path, place);
      // Copying may have taken a while, and other programs do not wait for us.
      const after = await statOf(place);
      if (!after || after.ino !== stats.ino || after.mtimeMs !== stats.mtimeMs) throw new StoreError('conflict');
      await rename(temporary, place);
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
    await syncFolder(dirname(place));
    return hashOf(bytes);
  }

  /** Where something in the trash is, by the name of its folder there. */
  function trashPlace(name: string): string {
    if (trashTimeIn(name) === null) throw new StoreError('bad-path');
    return join(trashFolder, name);
  }

  /** Makes a folder and those it is in, if they are not there. */
  async function makeFolder(path: string): Promise<void> {
    let place = root;
    for (const part of path.split('/')) {
      place = join(place, part);
      const stats = await statOf(place);
      if (!stats) await mkdir(place);
      else if (!stats.isDirectory()) throw new StoreError('exists');
    }
  }

  /** Moves the earlier versions along. The map matters more, so trouble here is no reason to report a failure. */
  const bringVersions = (entry: string, from: string, to: string) => mergeInto(join(entry, OLD_VERSIONS, from), versionsOf(to)).catch(console.error);

  /** Ends what a crash interrupted: a map can be back already and still be in the trash as well. */
  async function tidyTrash(): Promise<void> {
    for (const { name } of await entriesOf(trashFolder)) {
      if (trashTimeIn(name) === null || !(await statOf(join(trashFolder, name)))?.isDirectory()) continue;
      const entry = join(trashFolder, name);
      const held = await heldIn(entry);
      if (held?.isMap && held.stats.nlink > 1) {
        for (let number = 1; ; number++) {
          const path = numbered(held.path, number);
          const there = await statOf(join(root, path));
          if (!there) break;
          if (there.ino !== held.stats.ino || there.dev !== held.stats.dev) continue;
          await bringVersions(entry, held.path, path);
          await unlink(held.place);
          await removeEmpty(entry);
          break;
        }
      } else if (!held) await removeEmpty(entry);
    }
  }
  await tidyTrash().catch(console.error);

  /** Without a `base`, any version will do. */
  const edited = <T>(path: string, base: string | null, edit: (bytes: Uint8Array, version: string) => { bytes: Uint8Array; result: T }, keep: typeof keepVersion) =>
    oneAtATime(async () => {
      const found = await findMap(path);
      const { bytes, version } = await read(path);
      if (base !== null && version !== base) throw new StoreError('conflict');
      const { bytes: next, result } = edit(bytes, version);
      if (next === bytes) return { version, result };
      if (!isXmind(next)) throw new StoreError('not-a-map');
      return { version: await replace(path, found, next, version, keep), result };
    });

  return {
    async list() {
      const folders: string[] = [];
      const maps: MapInfo[] = [];
      async function visit(folder: string) {
        for (const entry of await entriesOf(join(root, folder))) {
          const path = folder === '' ? entry.name : `${folder}/${entry.name}`;
          if (!isPath(path)) continue;
          if (entry.isDirectory()) {
            folders.push(path);
            await visit(path);
          } else if (entry.isFile() && isMapName(path)) {
            const stats = await statOf(join(root, path)).catch(ignore('EACCES', 'EPERM')); // in a folder that shows names only
            if (stats) maps.push({ path, modified: Math.round(stats.mtimeMs), size: stats.size });
          }
        }
      }
      await visit('');
      return { folders, maps };
    },

    read,

    async versionOf(path) {
      const { stats } = await findMap(path);
      const last = known.get(path);
      if (last?.stamp === stampOf(stats)) return { version: last.version, size: stats.size };
      const { bytes, version } = await read(path);
      return { version, size: bytes.length };
    },

    save: (path, bytes, base) =>
      oneAtATime(async () => {
        const found = await findMap(path);
        if (!isXmind(bytes)) throw new StoreError('not-a-map');
        return replace(path, found, bytes, base);
      }),

    update: (path, update, base) =>
      oneAtATime(async () => {
        const found = await findMap(path);
        const { bytes, version } = await read(path);
        if (version !== base) throw new StoreError('conflict');
        return replace(path, found, updated(bytes, update), base);
      }),

    change: (path, base, edit) => edited(path, base, edit, keepForAgent),
    amend: (path, edit) => edited(path, null, edit, keepVersion),

    create: (path, bytes) =>
      oneAtATime(async () => {
        if (!isXmind(bytes)) throw new StoreError('not-a-map');
        return add(path, bytes);
      }),

    duplicate: path =>
      oneAtATime(async () => {
        const { place } = await findMap(path);
        return (await add(path, await readFile(place), copyName)).path;
      }),

    createFolder: path =>
      oneAtATime(async () => {
        if (isMapName(path)) throw new StoreError('bad-path');
        await mkdir(await newPlace(path)).catch((error: unknown) => {
          throw codeOf(error) === 'EEXIST' ? new StoreError('exists') : error;
        });
      }),

    move: (from, to) =>
      oneAtATime(async () => {
        const { place, stats } = await find(from);
        const isMap = stats.isFile() && isMapName(from);
        if (!isMap && !stats.isDirectory()) throw new StoreError('missing');
        if (isMapName(to) !== isMap || to.startsWith(`${from}/`)) throw new StoreError('bad-path');
        const target = await newPlace(to);
        const existing = await statOf(target);
        // Where capitals do not matter, 'plan' and 'Plan' are the same file.
        if (existing && !(existing.ino === stats.ino && existing.dev === stats.dev)) throw new StoreError('exists');
        await rename(place, target);
        await syncFolder(dirname(target));
        // The map itself has moved, so trouble here is no reason to report a failure.
        if (from !== to) await mergeInto(versionsOf(from), versionsOf(to)).catch(console.error);
      }),

    trash: path =>
      oneAtATime(async () => {
        const { place, stats } = await find(path);
        if (!stats.isDirectory() && !(stats.isFile() && isMapName(path))) throw new StoreError('missing');
        const folder = await newTrashFolder();
        const target = join(folder, path);
        await writeFile(join(folder, RECORD), JSON.stringify({ path }));
        await mkdir(dirname(target), { recursive: true });
        await rename(place, target);
        // A new map with this name starts afresh. The old one is in the trash already, so trouble here is no failure.
        await mergeInto(versionsOf(path), join(folder, OLD_VERSIONS, path)).catch(console.error);
      }),

    async trashed() {
      const all: (Trashed & { number: number })[] = [];
      for (const entry of await entriesOf(trashFolder)) {
        const found = entry.isDirectory() ? trashTimeIn(entry.name) : null;
        const held = found && (await heldIn(join(trashFolder, entry.name)));
        if (held) all.push({ name: entry.name, path: held.path, isMap: held.isMap, time: found.time, mapCount: held.isMap ? 1 : await countMaps(held.place), number: found.number });
      }
      return all.sort((a, b) => b.time - a.time || b.number - a.number).map(({ number, ...trashed }) => trashed);
    },

    putBack: name =>
      oneAtATime(async () => {
        const entry = trashPlace(name);
        const held = (await statOf(entry))?.isDirectory() ? await heldIn(entry) : null;
        if (!held) throw new StoreError('missing');
        const { path, place, isMap } = held;
        if (path.includes('/')) await makeFolder(dirname(path));
        for (let number = 1; ; number++) {
          const candidate = numbered(path, number);
          const target = join(root, candidate);
          if (isMap) {
            if (!(await putNew(place, target))) continue;
            await bringVersions(entry, path, candidate);
            await unlink(place).catch(ignore('ENOENT'));
          } else {
            if (await statOf(target)) continue;
            await bringVersions(entry, path, candidate); // first, because nothing would tell later that they are missing
            await rename(place, target);
          }
          await syncFolder(dirname(target));
          await removeEmpty(entry).catch(console.error);
          return candidate;
        }
      }),

    deleteForGood: names =>
      oneAtATime(async () => {
        const places: string[] = [];
        for (const place of names.map(trashPlace)) {
          const stats = await statOf(place);
          if (stats && !stats.isDirectory()) throw new StoreError('bad-path');
          if (stats) places.push(place);
        }
        for (const place of places) await rm(place, { recursive: true, force: true });
      }),

    async versions(path) {
      await findMap(path);
      const folders = join(root, HIDDEN, 'versions');
      const listed = (folder: string) =>
        within(folders, folder).then(({ place }) => keptIn(place)).catch((error: unknown) => {
          if (error instanceof StoreError) return []; // no version yet
          throw error;
        });
      const [own, byAgents] = [await listed(path), await listed(`${path}/${AGENT_FOLDER}`)];
      return [
        ...own.map(kept => ({ ...kept, isByAgent: false })),
        ...byAgents.map(kept => ({ ...kept, name: `${AGENT_FOLDER}/${kept.name}`, isByAgent: true })),
      ].sort((a, b) => b.time - a.time);
    },

    readVersion: async (path, name) => new Uint8Array(await readFile(await findVersion(path, name)).catch(missingIfGone)),

    restore: (path, name, base) =>
      oneAtATime(async () => {
        const found = await findMap(path);
        return replace(path, found, await readMapVersion(path, name), base, keepAnyway);
      }),

    copyVersion: (path, name, to) => oneAtATime(async () => (await add(to, await readMapVersion(path, name))).path),

    thumbnail: (path, isWanted = () => true) =>
      onePictureAtATime(async () => {
        if (!isWanted()) return null;
        const picture = await paint((await findMap(path)).place);
        if (picture === null) throw new StoreError('not-a-map');
        return picture;
      }),
  };

  async function newTrashFolder(): Promise<string> {
    await mkdir(trashFolder, { recursive: true });
    for (let number = 1; ; number++) {
      const folder = join(trashFolder, timeName(now()) + (number === 1 ? '' : ` ${number}`));
      try {
        await mkdir(folder);
        return folder;
      } catch (error) {
        if (codeOf(error) !== 'EEXIST') throw error;
      }
    }
  }
}

/* ---------- helpers ---------- */

function updated(bytes: Uint8Array, update: Uint8Array): Uint8Array {
  try {
    return applyUpdate(bytes, update);
  } catch (cause) {
    throw cause instanceof XmindError ? new StoreError('not-a-map', { cause }) : cause;
  }
}

const hashOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
/** Differs whenever the file was written or replaced. */
const stampOf = ({ dev, ino, size, mtimeMs, ctimeMs }: Stats) => [dev, ino, size, mtimeMs, ctimeMs].join(' ');

/** Colons are not allowed in file names everywhere. */
const timeName = (time: Date) => time.toISOString().replaceAll(':', '-');
/** The time in the name of an earlier version. Null if the app does not give such names. */
function timeIn(name: string): number | null {
  const parts = /^(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d\.\d{3}Z)\.xmind$/.exec(name);
  if (!parts) return null;
  const time = Date.parse(`${parts[1]}:${parts[2]}:${parts[3]}`);
  return !Number.isNaN(time) && `${timeName(new Date(time))}.xmind` === name ? time : null;
}

/** The time in the name of a folder in the trash, and its number among those of the same time. */
function trashTimeIn(name: string): { time: number; number: number } | null {
  const [, start = '', number = '1'] = /^(\S+)(?: ([2-9]|[1-9]\d{1,8}))?$/.exec(name) ?? [];
  const time = timeIn(`${start}.xmind`);
  return time === null ? null : { time, number: Number(number) };
}

interface Held {
  path: string;
  isMap: boolean;
  place: string;
  stats: Stats;
}

/** The map or folder that a folder of the trash is for. Null if there is none. */
async function heldIn(entry: string): Promise<Held | null> {
  async function at(path: string): Promise<Held | null> {
    const found = await within(entry, path).catch((error: unknown) => {
      if (error instanceof StoreError) return null;
      throw error;
    });
    const isMap = isMapName(path) && found?.stats.isFile() === true;
    return found && (isMap || found.stats.isDirectory()) ? { path, isMap, ...found } : null;
  }
  const recorded = await recordedIn(entry);
  if (recorded !== null) return at(recorded); // if it is not there, a crash came before the move, or after the way back
  // Deleted by an earlier version of the app, which kept no record: as far as there is only one way to go.
  let path = '';
  for (;;) {
    const inside = (await entriesOf(join(entry, path))).filter(({ name }) => path !== '' || (name !== RECORD && name !== OLD_VERSIONS));
    const [only] = inside;
    if (inside.length !== 1 || !isPath(only!.name) || !(only!.isDirectory() || (only!.isFile() && isMapName(only!.name)))) break;
    path = path === '' ? only!.name : `${path}/${only!.name}`;
    if (!only!.isDirectory()) break;
  }
  return path === '' ? null : at(path);
}

async function recordedIn(entry: string): Promise<string | null> {
  try {
    const { path } = JSON.parse(await readFile(join(entry, RECORD), 'utf8')) as { path?: unknown };
    return typeof path === 'string' && isPath(path) ? path : null;
  } catch {
    return null;
  }
}

async function countMaps(folder: string): Promise<number> {
  let count = 0;
  for (const entry of await entriesOf(folder)) {
    if (!isPath(entry.name)) continue;
    if (entry.isDirectory()) count += await countMaps(join(folder, entry.name));
    else if (entry.isFile() && isMapName(entry.name)) count++;
  }
  return count;
}

/** Removes a folder of the trash if nothing but its record and empty folders is left in it. */
async function removeEmpty(entry: string): Promise<void> {
  async function sweep(folder: string): Promise<void> {
    for (const { name } of (await entriesOf(folder)).filter(each => each.isDirectory())) await sweep(join(folder, name));
    await rmdir(folder).catch(ignore('ENOTEMPTY', 'EEXIST', 'ENOENT'));
  }
  const others = (await entriesOf(entry)).filter(({ name }) => name !== RECORD);
  for (const { name } of others.filter(each => each.isDirectory())) await sweep(join(entry, name));
  if ((await entriesOf(entry)).some(({ name }) => name !== RECORD)) return;
  await unlink(join(entry, RECORD)).catch(ignore('ENOENT'));
  await rmdir(entry);
}

/** The earlier versions in a folder, oldest first. Other files in it are left alone. */
async function keptIn(folder: string): Promise<Kept[]> {
  const kept: Kept[] = [];
  for (const entry of await entriesOf(folder)) {
    const time = entry.isFile() ? timeIn(entry.name) : null;
    const stats = time === null ? undefined : await statOf(join(folder, entry.name));
    if (stats) kept.push({ name: entry.name, time: time!, size: stats.size });
  }
  return kept.sort((a, b) => a.time - b.time);
}

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code;

function ignore(...codes: string[]): (error: unknown) => undefined {
  return error => {
    if (!codes.includes(codeOf(error) ?? '')) throw error;
  };
}

function missingIfGone(error: unknown): never {
  throw codeOf(error) === 'ENOENT' ? new StoreError('missing') : error;
}

/** The place of something in a folder, if it is there and not behind a link. */
async function within(folder: string, path: string): Promise<{ place: string; stats: Stats }> {
  let place = folder;
  let stats: Stats | undefined;
  for (const part of path.split('/')) {
    place = join(place, part);
    stats = await statOf(place);
    if (!stats || stats.isSymbolicLink()) throw new StoreError('missing');
  }
  return { place, stats: stats! };
}

async function statOf(place: string): Promise<Stats | undefined> {
  try {
    return await lstat(place);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'ENAMETOOLONG'].includes(codeOf(error) ?? '')) return undefined;
    throw error;
  }
}

/** What is in a folder, or nothing if it went away or is not ours to read. */
async function entriesOf(folder: string) {
  try {
    return await readdir(folder, { withFileTypes: true });
  } catch (error) {
    if (['ENOENT', 'EACCES', 'EPERM'].includes(codeOf(error) ?? '')) return [];
    throw error;
  }
}

const temporaryName = () => `.${randomBytes(8).toString('hex')}.mindmap-tmp`;

/** Writes a complete new file next to where it is needed, since only a move within one disk is atomic. */
async function writeTemporary(folder: string, bytes: Uint8Array): Promise<string> {
  const place = join(folder, temporaryName());
  try {
    const file = await open(place, 'wx');
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally {
      await file.close();
    }
  } catch (error) {
    await unlink(place).catch(() => {});
    throw error;
  }
  return place;
}

/** Gives a finished file its name, unless the name is taken. */
async function putNew(temporary: string, place: string): Promise<boolean> {
  try {
    await link(temporary, place);
    return true;
  } catch (error) {
    if (codeOf(error) === 'EEXIST') return false;
    // Some file systems have no links.
    if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EMLINK'].includes(codeOf(error) ?? '')) throw error;
    if (await statOf(place)) return false;
    await rename(temporary, place);
    return true;
  }
}

/** Makes a move last through a power failure. Not every file system can do this. */
async function syncFolder(folder: string): Promise<void> {
  try {
    const handle = await open(folder, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // The files themselves are complete either way.
  }
}

/** Moves a folder, or its contents if the new one already exists. */
async function mergeInto(from: string, to: string): Promise<void> {
  if (!(await statOf(from))) return;
  if (!(await statOf(to))) {
    await mkdir(dirname(to), { recursive: true });
    return rename(from, to);
  }
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const [source, target] = [join(from, entry.name), join(to, entry.name)];
    if (entry.isDirectory()) await mergeInto(source, target);
    else await rename(source, target);
  }
  await rmdir(from);
}

/** Removes files that a crash left half-written. */
async function removeTemporary(folder: string): Promise<void> {
  for (const entry of await entriesOf(folder)) {
    const place = join(folder, entry.name);
    if (entry.isDirectory()) await removeTemporary(place);
    else if (entry.isFile() && TEMPORARY.test(entry.name)) await unlink(place).catch(ignore('ENOENT'));
  }
}

/** Runs tasks one after another, in the order they were asked for. */
function createQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return task => {
    const result = last.then(task);
    last = result.catch(() => {});
    return result;
  };
}
