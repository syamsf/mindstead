/** Like structuredClone, whose byte arrays jsdom's tests do not recognize as such. */
function clone<T>(value: T): T {
  if (value instanceof Uint8Array) return value.slice() as T;
  if (Array.isArray(value)) return value.map(clone) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)])) as T;
}

/** As much of IndexedDB as drafts.ts uses, in memory. Several pages can share one. */
export function fakeIndexedDB() {
  const stores = new Map<string, { keyPath: string | null; records: Map<string, unknown> }>();
  const log: string[] = [];
  /** `written` counts the bytes of files. */
  const state = { isBroken: false, log, written: 0 };
  /** Keys can be lists, and equal ones are the same key. */
  const nameOf = (key: unknown) => JSON.stringify(key);
  const bytesIn = (value: unknown): number =>
    value instanceof Uint8Array ? value.length : typeof value === 'object' && value !== null ? Object.values(value).reduce((sum: number, item) => sum + bytesIn(item), 0) : 0;

  function request<T>(result: T) {
    const made = { result, onsuccess: null as (() => void) | null };
    queueMicrotask(() => made.onsuccess?.());
    return made;
  }
  function objectStore(name: string) {
    const { keyPath, records } = stores.get(name)!;
    return {
      put(value: Record<string, unknown>, key?: unknown) {
        log.push(`put ${name}`);
        state.written += bytesIn(value);
        const copy = clone(value);
        records.set(nameOf(keyPath ? value[keyPath] : key), copy);
        return request(undefined);
      },
      count: (key: unknown) => request(records.has(nameOf(key)) ? 1 : 0),
      get: (key: unknown) => request(clone(records.get(nameOf(key)))),
      getAll: () => request(clone([...records.values()])),
      delete: (key: unknown) => request(void records.delete(nameOf(key))),
    };
  }
  const database = {
    createObjectStore: (name: string, options?: { keyPath: string }) =>
      void stores.set(name, { keyPath: options?.keyPath ?? null, records: new Map() }),
    transaction() {
      const made = { objectStore, oncomplete: null as (() => void) | null, onabort: null as (() => void) | null, error: new Error('No room') };
      setTimeout(() => (state.isBroken ? made.onabort?.() : made.oncomplete?.()), 5);
      return made;
    },
  };
  return Object.assign(state, {
    /** How many records there are. */
    count: () => [...stores.values()].reduce((sum, { records }) => sum + records.size, 0),
    set: (store: string, key: unknown, value: unknown) => void stores.get(store)!.records.set(nameOf(key), value),
    open() {
      const made = { result: database, onupgradeneeded: null as (() => void) | null, onsuccess: null as (() => void) | null };
      queueMicrotask(() => {
        if (stores.size === 0) made.onupgradeneeded?.();
        made.onsuccess?.();
      });
      return made;
    },
  });
}
