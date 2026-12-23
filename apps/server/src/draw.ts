/** Runs in a thread of its own, started by pictures.ts: the bytes of a map come in, its picture goes out. */
import { parentPort } from 'node:worker_threads';
import { openXmind, thumbnailSvg, XmindError } from '@mindmap/core';

/** Null if the file is not a map. */
export type Drawn = { picture: string | null };

function draw(bytes: Uint8Array): string | null {
  try {
    return thumbnailSvg(openXmind(bytes).sheets[0]!);
  } catch (error) {
    if (error instanceof XmindError) return null;
    throw error; // ends the thread, and pictures.ts hears about it
  }
}

parentPort!.on('message', (bytes: Uint8Array) => parentPort!.postMessage({ picture: draw(bytes) } satisfies Drawn));
