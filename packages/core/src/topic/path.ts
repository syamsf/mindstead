import { isObject } from '../xmind/guards.ts';
import type { Sheet, Topic } from '../xmind/types.ts';

/*
 * A topic's key says where it is in the file: 'r' is the central topic, 'r.0.2' the third
 * entry of its first entry's `attached`, 'f1' the second floating topic. 'r.0.s1' is the second
 * entry of `summary` there, and 'r.0.c1' that of `callout`. Topic ids are not used for this,
 * because files may lack them or repeat them.
 */
const KEY = /^(?:r|f(\d+))((?:\.[sc]?\d+)*)$/;

export type ChildList = 'attached' | 'summary' | 'callout';
const LISTS: [prefix: string, list: ChildList][] = [
  ['', 'attached'],
  ['s', 'summary'],
  ['c', 'callout'],
];

interface Step {
  list: ChildList;
  index: number;
}

interface Path {
  /** Position in `detached`, or null under the central topic. */
  floating: number | null;
  steps: Step[];
}

function parseKey(key: string): Path | null {
  const match = KEY.exec(key);
  if (!match) return null;
  return {
    floating: match[1] === undefined ? null : Number(match[1]),
    steps: match[2]!.split('.').slice(1).map(stepOf),
  };
}

function stepOf(step: string): Step {
  const [, list] = LISTS.find(([prefix]) => prefix !== '' && step.startsWith(prefix)) ?? LISTS[0]!;
  return { list, index: Number(/\d+/.exec(step)![0]) };
}

export const isTopicKey = (key: string) => KEY.test(key);

/** Whether the topic at `key` can go elsewhere. Summary topics and callouts belong where they are. */
export function canMove(key: string): boolean {
  return key !== 'r' && isTopicKey(key) && listOf(key) === 'attached';
}

/** Which list of its parent a topic is in. The central topic and floating ones count as attached. */
export function listOf(key: string): ChildList {
  return parentKey(key) === null ? 'attached' : stepOf(key.slice(key.lastIndexOf('.') + 1)).list;
}

/** Every topic right beneath this one, with the last part of its key. */
export function childrenOf(topic: Topic): { step: string; list: ChildList; topic: Topic }[] {
  return LISTS.flatMap(([prefix, list]) =>
    rawChildren(topic, list).flatMap((child, i) => (isObject(child) ? [{ step: `${prefix}${i}`, list, topic: child as Topic }] : [])),
  );
}

/** The entries of one of the lists exactly as in the file, so that positions match. */
export function rawChildren(topic: Topic, kind: ChildList | 'detached' = 'attached'): unknown[] {
  const list: unknown = topic.children?.[kind];
  return Array.isArray(list) ? list : [];
}

function childAt(topic: Topic | undefined, index: number, kind?: ChildList | 'detached'): Topic | undefined {
  const child = topic && rawChildren(topic, kind)[index];
  return isObject(child) ? child : undefined;
}

export function topicAt(sheet: Sheet, key: string): Topic | undefined {
  const path = parseKey(key);
  if (!path) return undefined;
  const start = path.floating === null ? sheet.rootTopic : childAt(sheet.rootTopic, path.floating, 'detached');
  return path.steps.reduce<Topic | undefined>((topic, { index, list }) => childAt(topic, index, list), start);
}

/** The first topic with this id, or null. */
export function keyOfId(sheet: Sheet, id: string): string | null {
  const found: [string, unknown][] = [['r', sheet.rootTopic], ...rawChildren(sheet.rootTopic, 'detached').map((topic, i): [string, unknown] => [`f${i}`, topic])];
  for (const [key, topic] of found) { // the list grows while it is walked
    if (!isObject(topic)) continue;
    if (topic.id === id) return key;
    found.push(...childrenOf(topic).map(({ step, topic: child }): [string, unknown] => [`${key}.${step}`, child]));
  }
  return null;
}

export function parentKey(key: string): string | null {
  const dot = key.lastIndexOf('.');
  return dot === -1 ? null : key.slice(0, dot);
}

/** The topic's position among its siblings, or among the floating topics. */
export function indexIn(key: string): number {
  return Number(/\d+$/.exec(key)?.[0] ?? 0);
}

/** Whether `key` is `ancestor` or somewhere beneath it. */
export function isWithin(key: string, ancestor: string): boolean {
  return key === ancestor || key.startsWith(`${ancestor}.`);
}

/** The keys that are not beneath another listed key, once each, in file order. */
export function outermost(keys: string[]): string[] {
  const kept = new Set(keys.filter(key => !keys.some(other => other !== key && isWithin(key, other))));
  return [...kept].sort(byFileOrder);
}

function byFileOrder(a: string, b: string): number {
  const [pathA, pathB] = [parseKey(a), parseKey(b)];
  if (!pathA || !pathB) return 0;
  const [stepsA, stepsB] = [pathA, pathB].map(({ floating, steps }) => [
    floating ?? -1,
    ...steps.flatMap(({ list, index }) => [LISTS.findIndex(([, name]) => name === list), index]),
  ]) as [number[], number[]];
  for (const [i, step] of stepsA.entries()) {
    const difference = step - (stepsB[i] ?? -1);
    if (difference !== 0) return difference;
  }
  return stepsA.length - stepsB.length;
}

/** The sheet with one topic changed. Everything not on the way to it is shared with the old sheet. */
export function replaceTopic(sheet: Sheet, key: string, change: (topic: Topic) => Topic): Sheet {
  const path = parseKey(key);
  if (!path || !topicAt(sheet, key)) return sheet;

  function replaceIn(topic: Topic, steps: Step[]): Topic {
    const [step, ...rest] = steps;
    return step === undefined ? change(topic) : replaceChild(topic, step.list, step.index, child => replaceIn(child, rest));
  }
  const rootTopic =
    path.floating === null
      ? replaceIn(sheet.rootTopic, path.steps)
      : replaceChild(sheet.rootTopic, 'detached', path.floating, child => replaceIn(child, path.steps));
  return { ...sheet, rootTopic };
}

function replaceChild(topic: Topic, kind: ChildList | 'detached', index: number, change: (child: Topic) => Topic): Topic {
  const list = rawChildren(topic, kind).map((child, i) => (i === index ? change(child as Topic) : child));
  return { ...topic, children: { ...topic.children, [kind]: list as Topic[] } };
}
