import { attachFiles, imageType, keyOfId, setImage, topicAt, type FileEdit, type Moment, type NewFile, type Workbook } from '@mindmap/core';

const MAX_FILE_BYTES = 100_000_000;
/** The server and this app take a little more than this. */
const MAX_MAP_BYTES = 1_000_000_000;

export interface Point {
  x: number;
  y: number;
}

/** The topic with this key, a new one beneath a topic, or a position on the map. */
export type Spot = { on: string } | { under: string } | Point;
const keyIn = (spot: Spot) => ('on' in spot ? spot.on : 'under' in spot ? spot.under : null);

/** Where files go. Reading them takes a moment, in which the map can change, so a topic is known by more than its key. */
export interface Target {
  sheetIndex: number;
  sheetId: string | undefined;
  spot: Spot;
  topicId: string | undefined;
}

export function targetIn({ workbook, sheetIndex }: Moment, spot: Spot): Target {
  const sheet = workbook.sheets[sheetIndex]!;
  const key = keyIn(spot);
  return { sheetIndex, sheetId: sheet.id, spot, topicId: key === null ? undefined : topicAt(sheet, key)?.id };
}

/** Where the target is by now, or null if it is gone. */
export function locate({ sheets }: Workbook, { sheetIndex, sheetId, spot, topicId }: Target): { sheetIndex: number; spot: Spot } | null {
  const index = sheets[sheetIndex]?.id === sheetId ? sheetIndex : sheets.findIndex(({ id }) => id === sheetId);
  const sheet = sheets[index];
  if (!sheet) return null;
  const key = keyIn(spot);
  if (key === null) return { sheetIndex: index, spot };
  const topic = topicAt(sheet, key);
  if (topic && topic.id === topicId) return { sheetIndex: index, spot };
  const found = topicId === undefined ? null : keyOfId(sheet, topicId);
  return found === null ? null : { sheetIndex: index, spot: 'on' in spot ? { on: found } : { under: found } };
}

/** Reads what can be added, and says why the rest cannot. */
export async function readFiles(files: File[], entries: Workbook['entries'], isShown: boolean): Promise<{ added: NewFile[]; problems: string[] }> {
  let room = MAX_MAP_BYTES - Object.values(entries).reduce((sum, { length }) => sum + length, 0);
  const added: NewFile[] = [];
  const problems: string[] = [];
  for (const file of files) {
    const refuse = (reason: string) => problems.push(`“${file.name}” ${reason}`);
    if (file.size > MAX_FILE_BYTES) refuse('is larger than 100 MB and was not added.');
    else if (file.size > room) refuse('was not added, because the map would become too large.');
    else {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        room -= bytes.length;
        added.push({ name: file.name, bytes, isShown });
      } catch {
        refuse('could not be read and was not added.'); // a folder, for example
      }
    }
  }
  return { added, problems };
}

/** One picture goes on the topic itself. Everything else becomes topics of its own. */
export function addTo(workbook: Workbook, sheetIndex: number, spot: Spot, files: NewFile[]): FileEdit | null {
  const [first, second] = files;
  if ('on' in spot && first?.isShown && !second && imageType(first.bytes)) return setImage(workbook, sheetIndex, spot.on, first.bytes);
  return attachFiles(workbook, sheetIndex, 'x' in spot ? spot : keyIn(spot)!, files);
}
