import { applyUpdate } from '@mindmap/core';
import { createLibrary } from '../../server/src/library.ts';
import { StoreError } from '../../server/src/store.ts';
import { tick, tickFrom } from '../../server/src/tick.ts';
import { folderOf, inFolder, nameOf } from '../src/route.ts';
import { ServerError, type Problem, type Server, type Trashed, type VersionInfo } from '../src/server.ts';

interface StoredMap {
  bytes: Uint8Array;
  version: string;
  modified: number;
}

interface KeptMap extends VersionInfo {
  bytes: Uint8Array;
}

/** `maps` and `folders` are what is in it, by their paths from before. */
interface Thrown extends Trashed {
  maps: Map<string, StoredMap>;
  folders: string[];
}

/** A server in memory that behaves like the real one, and can be made to fail. */
export interface FakeServer extends Server {
  maps: Map<string, StoredMap>;
  folders: Set<string>;
  /** While set, every request fails like this. */
  trouble: Problem | null;
  password: string;
  /** Puts a file there, or changes it, as another program would. */
  put(path: string, bytes: Uint8Array, modified?: number): void;
  /** The earlier versions of each map, the newest first. */
  kept: Map<string, KeptMap[]>;
  /** What is in the trash, the newest first. */
  bin: Thrown[];
  /** Adds an earlier version, and gives its name. Without a time it is from now. */
  keep(path: string, bytes: Uint8Array, time?: number, isByAgent?: boolean): string;
  /** How many bytes each save sent. */
  sizes: number[];
  /** What was asked for, such as 'save Plan.xmind'. */
  calls: string[];
  /** Runs before each save, while the browser waits. */
  beforeSave: () => Promise<void>;
  /** Does the next save, but loses the answer. */
  losesNextAnswer: boolean;
}

export function fakeServer(files: Record<string, Uint8Array> = {}): FakeServer {
  let count = 0;
  const maps = new Map<string, StoredMap>();
  const folders = new Set<string>();
  const kept = new Map<string, KeptMap[]>();

  function findVersion(path: string, name: string): KeptMap {
    find(path);
    const version = kept.get(path)?.find(each => each.name === name);
    if (!version) throw new ServerError('missing');
    return version;
  }
  function find(path: string): StoredMap {
    const map = maps.get(path);
    if (!map) throw new ServerError('missing');
    return map;
  }
  /** The path, or the next free one: 'Plan 2.xmind'. */
  function free(path: string): string {
    const name = nameOf(path);
    for (let i = 1; ; i++) {
      const candidate = inFolder(folderOf(path), `${name}${i === 1 ? '' : ` ${i}`}.xmind`);
      if (!maps.has(candidate)) return candidate;
    }
  }
  async function request(call: string) {
    fake.calls.push(call);
    await Promise.resolve();
    if (fake.trouble) throw new ServerError(fake.trouble, { seconds: 3 });
  }

  async function replace(path: string, base: string, makeBytes: () => Uint8Array) {
    await request(`save ${path}`);
    await fake.beforeSave();
    if (find(path).version !== base) throw new ServerError('conflict');
    fake.put(path, makeBytes());
    if (fake.losesNextAnswer) {
      fake.losesNextAnswer = false;
      throw new ServerError('offline');
    }
  }

  /** Finds the same as the real one. */
  const found = <T>(act: () => T): T => {
    try {
      return act();
    } catch {
      throw new StoreError('missing');
    }
  };
  const listed = () => [...maps].map(([path, { bytes, modified }]) => ({ path, modified, size: bytes.length }));
  const library = createLibrary({
    list: async () => ({ folders: [], maps: listed() }),
    read: async path => found(() => find(path)),
    versionOf: async path => found(() => ({ version: find(path).version, size: find(path).bytes.length })),
  });

  const fake: FakeServer = {
    maps,
    folders,
    kept,
    bin: [],
    trouble: null,
    password: 'right',
    calls: [],
    sizes: [],
    beforeSave: async () => {},
    losesNextAnswer: false,
    put(path, bytes, modified = Date.now()) {
      maps.set(path, { bytes, version: `v${++count}`, modified });
      for (let folder = folderOf(path); folder !== ''; folder = folderOf(folder)) folders.add(folder);
    },
    keep(path, bytes, time = Date.now(), isByAgent = false) {
      const name = `${isByAgent ? 'before-agents/' : ''}${new Date(time).toISOString().replaceAll(':', '-')}.xmind`;
      kept.set(path, [...(kept.get(path) ?? []), { name, time, size: bytes.length, isByAgent, bytes }].sort((a, b) => b.time - a.time));
      return name;
    },
    async signIn(password) {
      fake.calls.push('sign in');
      await Promise.resolve();
      if (fake.trouble && fake.trouble !== 'signed-out') throw new ServerError(fake.trouble, { seconds: 3 });
      if (password !== fake.password) throw new ServerError('wrong-password');
      fake.trouble = null;
    },
    async signOut() {
      await request('sign out');
      fake.trouble = 'signed-out';
    },
    async list() {
      await request('list');
      return { folders: [...folders], maps: listed() };
    },
    async search(text) {
      await request(`search ${text}`);
      const { found, skipped } = await library.search(text);
      return { found: found.slice(0, 50), hasMore: found.length > 50, skipped };
    },
    async tasks() {
      await request('tasks');
      return library.tasks();
    },
    async tick({ path, version, sheet, name, title, task }, to) {
      await request(`tick ${title}`);
      await fake.beforeSave();
      const store = {
        amend: async <T>(_: string, edit: (bytes: Uint8Array, version: string) => { bytes: Uint8Array; result: T }) => {
          const { bytes, result } = edit(find(path).bytes, find(path).version);
          fake.put(path, bytes);
          return { version: find(path).version, result };
        },
      };
      const answer = await tick(store, tickFrom({ path, version, sheet, name, title, from: task, to })).catch((error: unknown) => {
        throw error instanceof StoreError ? new ServerError(error.code === 'conflict' ? 'conflict' : 'refused', { reason: error.code }) : error;
      });
      if (!fake.losesNextAnswer) return answer;
      fake.losesNextAnswer = false;
      throw new ServerError('offline');
    },
    async open(path) {
      await request(`open ${path}`);
      const { bytes, version } = find(path);
      return { bytes, version };
    },
    async versionOf(path) {
      await request(`version ${path}`);
      return find(path).version;
    },
    async save(path, bytes, base) {
      fake.sizes.push(bytes.length);
      await replace(path, base, () => bytes);
      return find(path).version;
    },
    async update(path, update, base) {
      fake.sizes.push(update.length);
      await replace(path, base, () => applyUpdate(find(path).bytes, update));
      return find(path).version;
    },
    async create(path, bytes) {
      await request(`create ${path}`);
      const actual = free(path);
      fake.put(actual, bytes);
      return { path: actual, version: find(actual).version };
    },
    async versions(path) {
      await request(`versions ${path}`);
      find(path);
      return (kept.get(path) ?? []).map(({ bytes, ...info }) => info);
    },
    async openVersion(path, name) {
      await request(`open version ${name}`);
      return findVersion(path, name).bytes;
    },
    async restore(path, name, base) {
      await request(`restore ${name} over ${base}`);
      await fake.beforeSave();
      const { bytes } = findVersion(path, name);
      const now = find(path);
      if (now.version !== base) throw new ServerError('conflict');
      fake.keep(path, now.bytes);
      fake.put(path, bytes);
      return find(path).version;
    },
    async copyVersion(path, name, to) {
      await request(`copy ${name} to ${to}`);
      const { bytes } = findVersion(path, name);
      const copy = free(to);
      fake.put(copy, bytes);
      return copy;
    },
    async duplicate(path) {
      await request(`duplicate ${path}`);
      const copy = free(inFolder(folderOf(path), `${nameOf(path)} copy.xmind`));
      fake.put(copy, find(path).bytes);
      return copy;
    },
    async createFolder(path) {
      await request(`folder ${path}`);
      if (new TextEncoder().encode(nameOf(path)).length > 255) throw new ServerError('refused', { reason: 'too-long' });
      if (folders.has(path)) throw new ServerError('exists');
      folders.add(path);
    },
    async move(from, to) {
      await request(`move ${from} to ${to}`);
      if (maps.has(to) || folders.has(to)) throw new ServerError('exists');
      if (to.split('/').some(part => part.startsWith('.'))) throw new ServerError('refused', { reason: 'bad-path' });
      const renamed = (path: string) => (path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path);
      if (!maps.has(from) && !folders.has(from)) throw new ServerError('missing');
      for (const [path, map] of [...maps]) {
        maps.delete(path);
        maps.set(renamed(path), map);
      }
      for (const path of [...folders]) {
        folders.delete(path);
        folders.add(renamed(path));
      }
    },
    async trash(path) {
      await request(`trash ${path}`);
      if (!maps.has(path) && !folders.has(path)) throw new ServerError('missing');
      const isInside = (other: string) => other === path || other.startsWith(`${path}/`);
      const thrown: Thrown = { name: `t${++count}`, path, isMap: maps.has(path), time: Date.now(), mapCount: 0, maps: new Map([...maps].filter(([other]) => isInside(other))), folders: [...folders].filter(isInside) };
      thrown.mapCount = thrown.maps.size;
      fake.bin.unshift(thrown);
      for (const other of thrown.maps.keys()) maps.delete(other);
      for (const other of thrown.folders) folders.delete(other);
    },
    async trashed() {
      await request('trashed');
      return fake.bin.map(({ maps, folders, ...trashed }) => trashed);
    },
    async putBack(name) {
      await request(`put back ${name}`);
      const thrown = fake.bin.find(each => each.name === name);
      if (!thrown) throw new ServerError('missing');
      let to = thrown.path;
      if (thrown.isMap) to = free(to);
      else for (let i = 2; folders.has(to); i++) to = `${thrown.path} ${i}`;
      const renamed = (path: string) => to + path.slice(thrown.path.length);
      for (const [path, map] of thrown.maps) fake.put(renamed(path), map.bytes, map.modified);
      for (const path of thrown.folders) folders.add(renamed(path));
      fake.bin = fake.bin.filter(each => each !== thrown);
      return to;
    },
    async deleteForGood(names) {
      await request(`delete for good ${names.join(', ')}`);
      fake.bin = fake.bin.filter(({ name }) => !names.includes(name));
    },
  };
  for (const [path, bytes] of Object.entries(files)) fake.put(path, bytes);
  return fake;
}
