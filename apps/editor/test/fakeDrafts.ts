import type { Draft, Drafts } from '../src/drafts.ts';

/** Drafts in memory. Several savers can share them, like tabs of one browser. */
export interface FakeDrafts extends Drafts {
  stored: Map<string, Draft>;
  isBroken: boolean;
}

export function fakeDrafts(drafts: Draft[] = []): FakeDrafts {
  const stored = new Map(drafts.map(draft => [draft.id, draft]));
  const own = new Set<string>();
  const leaving = new Set<Promise<void>>();
  const fake: FakeDrafts = {
    stored,
    isBroken: false,
    async put(draft) {
      own.add(draft.id);
      await Promise.resolve();
      if (fake.isBroken) throw new Error('No room');
      stored.set(draft.id, draft);
    },
    async remove({ id, changed }) {
      await Promise.resolve();
      if ((stored.get(id)?.changed ?? 0) <= changed) stored.delete(id);
    },
    async claim(isWanted, path) {
      await Promise.all(leaving);
      if (!isWanted()) return [];
      const claimed = [...stored.values()].filter(draft => !own.has(draft.id) && (path === undefined || draft.path === path));
      for (const { id } of claimed) own.add(id);
      return claimed.sort((a, b) => b.changed - a.changed);
    },
    release(id, after) {
      if (!after) return void own.delete(id);
      const done = after.then(() => {
        own.delete(id);
        leaving.delete(done);
      });
      leaving.add(done);
    },
  };
  return fake;
}
