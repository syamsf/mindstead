/* Paths are relative to the maps folder and separated by '/'. Maps include their '.xmind' ending. */

const MAP_ENDING = /\.xmind$/i;
const MAX_BYTES = 255; // what common file systems allow for one name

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
  return isUsable(name) && !/[ .]$/.test(name) && Buffer.byteLength(name) <= MAX_BYTES;
}

/** 'Plan.xmind' -> 'Plan 2.xmind'. The first one has no number. */
export function numbered(path: string, number: number): string {
  return number === 1 ? path : path.replace(MAP_ENDING, ending => ` ${number}${ending}`);
}

/** 'Plan.xmind' -> 'Plan copy.xmind' */
export function copyName(path: string): string {
  return path.replace(MAP_ENDING, ending => ` copy${ending}`);
}
