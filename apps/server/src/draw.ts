/** Runs in a thread of its own, started by pictures.ts: the place of a map on disk comes in, its picture goes out. */
import { readFileSync } from 'node:fs';
import { parentPort } from 'node:worker_threads';
import { openSheets, thumbnailSvg, XmindError } from '@mindmap/core';

/** Null if there is no picture for this file. */
export type Drawn = { picture: string | null };

function draw(place: string): string | null {
  try {
    return thumbnailSvg(openSheets(readFileSync(place))[0]!);
  } catch (error) {
    if (error instanceof XmindError) return null;
    throw error; // ends the thread, and pictures.ts hears about it
  }
}

parentPort!.on('message', (place: string) => parentPort!.postMessage({ picture: draw(place) } satisfies Drawn));
