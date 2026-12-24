import { bytesIn, MAX_NAME_BYTES, nameWith } from '@mindmap/core';

/* Paths are relative to the maps folder and separated by '/'. Maps include their '.xmind' ending. */

const MAP_ENDING = /\.xmind$/i;

export const isMapName = (path: string) => MAP_ENDING.test(path);

/** Whether a name can be used at all. Names that start with a dot are hidden, ours among them. */
function isUsable(name: string): boolean {
  return name !== '' && !name.startsWith('.') && !/[/\\\u0000-\u001f\u007f]/.test(name);
}

/** Whether this may lead to something in the maps folder. It can never lead out of it. */
export function isPath(path: string): boolean {
  return path.split('/').every(isUsable);
}

/** New names must also work on other systems, since maps are often copied there. */
export function isNewName(name: string): boolean {
  return isUsable(name) && !/[ .]$/.test(name) && !isTooLong(name);
}

export const isTooLong = (name: string) => bytesIn(name) > MAX_NAME_BYTES;

/** 'Plan.xmind' -> 'Plan 2.xmind'. The first one has no number. */
export function numbered(path: string, number: number): string {
  return number === 1 ? path : withSuffix(path, ` ${number}`);
}

/** 'Plan.xmind' -> 'Plan copy.xmind', then 'Plan copy 2.xmind' */
export function copyName(path: string, number = 1): string {
  return withSuffix(path, number === 1 ? ' copy' : ` copy ${number}`);
}

/** Shortens names that would become too long. */
function withSuffix(path: string, suffix: string): string {
  const start = path.lastIndexOf('/') + 1;
  const ending = MAP_ENDING.exec(path)?.[0] ?? '';
  return path.slice(0, start) + nameWith(path.slice(start, path.length - ending.length), suffix, ending);
}
