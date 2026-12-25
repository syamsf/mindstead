import type { Workbook } from '@mindmap/core';

/** In milliseconds. The later ones are for when there was no answer. */
const PAUSES = [3_000, 6_000, 12_000, 30_000];

/**
 * Asks again and again while the page is in view, and at once when it comes into view or the connection is back.
 * `ask` resolves to whether there was an answer. It is never called twice at once. Goes on until the returned function is called.
 */
export function watch(ask: () => Promise<boolean>): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let isAsking = false;
  let isOver = false;

  async function next() {
    clearTimeout(timer);
    if (isAsking || isOver || document.visibilityState !== 'visible') return;
    isAsking = true;
    const isAnswered = await ask().catch(() => false);
    isAsking = false;
    failures = isAnswered ? 0 : failures + 1;
    plan();
  }
  function plan() {
    clearTimeout(timer);
    if (!isOver && document.visibilityState === 'visible') timer = setTimeout(() => void next(), PAUSES[Math.min(failures, PAUSES.length - 1)]);
  }
  const onChange = () => void next(); // when the page is hidden, this only ends the waiting
  document.addEventListener('visibilitychange', onChange);
  window.addEventListener('online', onChange);
  plan();
  return () => {
    isOver = true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onChange);
    window.removeEventListener('online', onChange);
  };
}

/**
 * The map with the files of `before` where they hold the same. Saving compares files by identity, so an undo
 * back to `before` does not have to send them all again, and pictures keep their addresses.
 */
export function sharingFiles(workbook: Workbook, before: Workbook): Workbook {
  const old = before.entries;
  const names = Object.keys(workbook.entries);
  const entries = Object.fromEntries(
    names.map(name => {
      const bytes = workbook.entries[name]!;
      const known = Object.hasOwn(old, name) ? old[name]! : null;
      return [name, known && isEqual(known, bytes) ? known : bytes];
    }),
  );
  const isAll = names.length === Object.keys(old).length && names.every(name => entries[name] === old[name]);
  return { ...workbook, entries: isAll ? old : entries };
}

const isEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);
