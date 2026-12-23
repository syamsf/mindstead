import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import type { Drawn } from './draw.ts';

/**
 * Draws small pictures of maps in another thread, because large maps take a while and everything else would wait.
 * Gives null for what is not a map, or too large for a picture. Only one may be drawn at a time.
 */
export function createPainter(): (place: string) => Promise<string | null> {
  let worker: Worker | null = null;

  function start(): Worker {
    const started = new Worker(new URL('./draw.ts', import.meta.url));
    started.on('error', () => (worker = null)); // the next picture gets a new thread
    return started;
  }

  return async place => {
    const current = (worker ??= start());
    current.ref();
    const answer = once(current, 'message') as Promise<[Drawn]>;
    current.postMessage(place);
    try {
      return (await answer)[0].picture;
    } finally {
      current.unref(); // waiting for work is no reason to keep the program running
    }
  };
}
