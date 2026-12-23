import { DAY_MS, dayCount, endOf, labelsOf, markersOf, startOf, TASK_PROVIDER, taskOf, type Task } from '../topic/content.ts';
import { canonicalMarker, isSingleMarker, markerGroup } from '../topic/markers.ts';
import { replaceTopic, topicAt } from '../topic/path.ts';
import { isObject } from '../xmind/guards.ts';
import type { Extension, Sheet, Topic } from '../xmind/types.ts';
import type { Edit } from './topics.ts';

/** Changes several topics. `change` gives back the same topic where nothing is to be done. */
export function changeTopics(sheet: Sheet, keys: string[], change: (topic: Topic, key: string) => Topic): Edit | null {
  let next = sheet;
  for (const key of keys) {
    const topic = topicAt(next, key);
    const changed = topic && change(topic, key);
    if (changed && changed !== topic) next = replaceTopic(next, key, () => changed);
  }
  return next === sheet ? null : { sheet: next, selection: keys };
}

/** The topic with this field, or without it if there is nothing to put in. */
function withList(topic: Topic, field: 'labels' | 'markers' | 'extensions', list: unknown[]): Topic {
  if (list.length > 0) return { ...topic, [field]: list };
  const { [field]: _, ...rest } = topic;
  return rest;
}
const listIn = (topic: Topic, field: string): unknown[] => (Array.isArray(topic[field]) ? (topic[field] as unknown[]) : []);

export function addLabels(sheet: Sheet, keys: string[], labels: string[]): Edit | null {
  const wanted = labels.map(label => label.trim()).filter(label => label !== '');
  return changeTopics(sheet, keys, topic => {
    const present = new Set(labelsOf(topic));
    const added = [...new Set(wanted)].filter(label => !present.has(label));
    return added.length > 0 ? withList(topic, 'labels', [...listIn(topic, 'labels'), ...added]) : topic;
  });
}

export function removeLabel(sheet: Sheet, keys: string[], label: string): Edit | null {
  return changeTopics(sheet, keys, topic =>
    labelsOf(topic).includes(label) ? withList(topic, 'labels', listIn(topic, 'labels').filter(other => other !== label)) : topic,
  );
}

/** Takes the marker off if every topic has it. Otherwise all of them get it. */
export function toggleMarker(sheet: Sheet, keys: string[], id: string): Edit | null {
  const idOf = (marker: unknown) => (isObject(marker) && typeof marker.markerId === 'string' ? canonicalMarker(marker.markerId) : null);
  const has = (topic: Topic) => markersOf(topic).some(other => canonicalMarker(other) === canonicalMarker(id));
  const isEverywhere = keys.every(key => has(topicAt(sheet, key) ?? {}));

  function takesPlaceOf(other: string | null): boolean {
    return other !== null && isSingleMarker(id) && markerGroup(other) === markerGroup(id);
  }
  return changeTopics(sheet, keys, topic => {
    const markers = listIn(topic, 'markers');
    if (isEverywhere) return withList(topic, 'markers', markers.filter(marker => idOf(marker) !== canonicalMarker(id)));
    if (has(topic)) return topic;
    const at = markers.findIndex(marker => takesPlaceOf(idOf(marker)));
    if (at === -1) return withList(topic, 'markers', [...markers, { markerId: id }]);
    const replaced = { ...(markers[at] as object), markerId: id };
    return withList(topic, 'markers', [...markers.slice(0, at), replaced, ...markers.slice(at + 1).filter(marker => !takesPlaceOf(idOf(marker)))]);
  });
}

/** Changes what kind of task each topic is, or how far it is. Null means no task. */
export function setTask(sheet: Sheet, keys: string[], change: (task: Task | null) => Task | null): Edit | null {
  return changeTopics(sheet, keys, topic => {
    const before = taskOf(topic);
    const after = inOrder(before, change(before));
    if (isSameTask(before, after)) return topic;
    const extensions = listIn(topic, 'extensions') as Extension[];
    const isTask = (extension: Extension) => isObject(extension) && extension.provider === TASK_PROVIDER;
    if (after === null) return withList(topic, 'extensions', extensions.filter(extension => !isTask(extension)));

    const at = extensions.findIndex(isTask);
    if (at === -1) return withList(topic, 'extensions', [...extensions, { provider: TASK_PROVIDER, content: contentFor({}, before, after) }]);
    const { content } = extensions[at]!;
    return withList(topic, 'extensions', extensions.with(at, { ...extensions[at]!, content: contentFor(isObject(content) ? content : {}, before, after) }));
  });
}

/** Keeps the progress within bounds, and moves the date that was not changed if the two would cross. */
function inOrder(before: Task | null, task: Task | null): Task | null {
  if (task?.kind !== 'plan') return task;
  const progress = Math.min(1, Math.max(0, task.progress));
  const { start, due } = task;
  if (start === null || due === null || start <= due) return { ...task, progress };
  const isStartNew = before?.kind !== 'plan' || before.start !== start;
  return isStartNew ? { ...task, progress, due: start } : { ...task, progress, start: due };
}

function isSameTask(a: Task | null, b: Task | null): boolean {
  if (a?.kind === 'check' && b?.kind === 'check') return a.isDone === b.isDone;
  if (a?.kind === 'plan' && b?.kind === 'plan') return a.progress === b.progress && a.start === b.start && a.due === b.due;
  return a === b;
}

/** The task as XMind writes it. Whatever is not about the change stays as it is. */
function contentFor(content: Record<string, unknown>, before: Task | null, after: Task): Record<string, unknown> {
  const { status: _status, ...withoutStatus } = content;
  const { start: _start, due: _due, duration: _duration, ...undated } = withoutStatus;
  if (after.kind === 'check') {
    const { progress: _progress, ...rest } = undated;
    return { ...rest, status: after.isDone ? 'done' : 'todo' };
  }
  const old = before?.kind === 'plan' ? before : null;
  const { start, due, progress } = after;
  const hasSameDates = old !== null && old.start === start && old.due === due;
  const isUndated = start === null && due === null;
  return {
    ...(hasSameDates ? withoutStatus : undated),
    ...(!hasSameDates && start !== null && { start: startOf(start) }),
    ...(!hasSameDates && due !== null && { due: endOf(due) }),
    ...(!hasSameDates && start !== null && due !== null && { duration: dayCount(start, due) * DAY_MS }),
    ...((progress !== old?.progress || isUndated) && { progress }),
  };
}
