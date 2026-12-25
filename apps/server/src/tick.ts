import { changeTask, isTopicKey, namesIn, openXmind, saveXmind, XmindError, type TaskContent } from '@mindmap/core';
import { Refusal } from './http.ts';
import { StoreError, type Store } from './store.ts';

/** Says how far a task is. Everything but `to` tells which one is meant, as it was listed. */
export interface Tick {
  path: string;
  version: string;
  /** From 1. */
  sheet: number;
  name: string;
  title: string;
  from: TaskContent;
  /** Differs from `from` only in `status` and `progress`. */
  to: TaskContent;
}

/** Changes the version of the map that is there now, if the task is still what it was. */
export async function tick(store: Pick<Store, 'amend'>, { path, version, sheet, name, title, from, to }: Tick): Promise<{ before: string; version: string }> {
  const { version: after, result: before } = await store.amend(path, (bytes, current) => {
    // A position says nothing about a map that has changed.
    if (isTopicKey(name) && version !== current) throw new StoreError('conflict');
    const workbook = opened(bytes);
    const place = namesIn(workbook, sheet - 1).placeOf(name);
    const edit = place?.sheetIndex === sheet - 1 ? changeTask(workbook.sheets[place.sheetIndex]!, place.key, title, from, to) : null;
    if (!edit) throw new StoreError('conflict');
    return { bytes: saveXmind({ ...workbook, sheets: workbook.sheets.with(sheet - 1, edit.sheet) }), result: current };
  });
  return { before, version: after };
}

function opened(bytes: Uint8Array) {
  try {
    return openXmind(bytes);
  } catch (cause) {
    throw cause instanceof XmindError ? new StoreError('not-a-map', { cause }) : cause;
  }
}

/** Refuses what is no tick. */
export function tickFrom(value: Record<string, unknown>): Tick {
  const { path, version, sheet, name, title } = value;
  const [from, to] = [taskFrom(value.from), taskFrom(value.to)];
  const isSound = [path, version, name, title].every(text => typeof text === 'string') && Number.isInteger(sheet) && (sheet as number) >= 1;
  if (!isSound || !from || !to || !isTickOf(from, to)) throw new Refusal(400, 'bad-request');
  return { path, version, sheet, name, title, from, to } as Tick;
}

const TYPES: Record<keyof TaskContent, string> = { status: 'string', start: 'number', due: 'number', duration: 'number', progress: 'number' };

function taskFrom(value: unknown): TaskContent | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const isSound = Object.entries(value).every(([field, content]) => Object.hasOwn(TYPES, field) && typeof content === TYPES[field as keyof TaskContent]);
  return isSound ? value : null;
}

function isTickOf(from: TaskContent, to: TaskContent): boolean {
  if (to.start !== from.start || to.due !== from.due || to.duration !== from.duration) return false;
  const isStatus = to.status === undefined || to.status === from.status || to.status === 'todo' || to.status === 'done';
  const isProgress = to.progress === undefined || (to.progress >= 0 && to.progress <= 1);
  return isStatus && isProgress;
}
