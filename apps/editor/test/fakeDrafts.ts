import type { Draft, Drafts } from '../src/drafts.ts';

/** Drafts in memory. Several savers can share them, like tabs of one browser. */
export interface FakeDrafts extends Drafts {
  stored: Map<string, Draft>;
  isBroken: boolean;
}

export function fakeDrafts(drafts: Draft[] = []): FakeDrafts {
  const stored = new Map(drafts.map(draft => [draft.id, draft]));
  const own = new Set<string>();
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
    orphans: async () => [...stored.values()].filter(({ id }) => !own.has(id)).sort((a, b) => b.changed - a.changed),
    release: id => void own.delete(id),
  };
  return fake;
}
