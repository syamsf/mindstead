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
  const state = { isBroken: false, log };

  function request<T>(result: T) {
    const made = { result, onsuccess: null as (() => void) | null };
    queueMicrotask(() => made.onsuccess?.());
    return made;
  }
  function objectStore(name: string) {
    const { keyPath, records } = stores.get(name)!;
    return {
      put(value: Record<string, unknown>, key?: string) {
        log.push(`put ${name}`);
        const copy = clone(value);
        records.set(keyPath ? (value[keyPath] as string) : key!, copy);
        return request(undefined);
      },
      count: (key: string) => request(records.has(key) ? 1 : 0),
      get: (key: string) => request(clone(records.get(key))),
      getAll: () => request(clone([...records.values()])),
      delete: (key: string) => request(void records.delete(key)),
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
