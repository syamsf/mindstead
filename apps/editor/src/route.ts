import { isTopicKey } from '@mindmap/core';
import { useSyncExternalStore } from 'react';

/** A topic by its id, or by its position, which only means something together with its sheet. */
export interface TopicName {
  name: string;
  /** From 1. */
  sheet?: number;
}

export type Route =
  /** With `find`, what is found for it. */
  | { page: 'home'; folder: string; find?: string }
  /** With `topic`, at this topic. With `history`, its earlier versions lie over it: the list, or the one with this name. */
  | { page: 'map'; path: string; topic?: TopicName; history?: true | string }
  /** What is due in all maps. */
  | { page: 'due' }
  /** What was deleted. */
  | { page: 'trash' };

const HOME: Route = { page: 'home', folder: '' };
const ENDING = '.xmind';
const isMap = (path: string) => path.toLowerCase().endsWith(ENDING);

/** What an address shows. `search` is its part from the question mark on. */
export function routeOf(pathname: string, search = ''): Route {
  const route = placeAt(pathname);
  const query = new URLSearchParams(search);
  const [find, name, sheet] = [query.get('find'), query.get('topic'), query.get('sheet')];
  if (route.page === 'due' || route.page === 'trash') return route;
  if (route.page === 'home') return find ? { ...route, find } : route;
  const earlier = query.get('version') || query.has('history');
  if (earlier) return { ...route, history: earlier };
  return name ? { ...route, topic: { name, ...(/^[1-9]\d{0,5}$/.test(sheet ?? '') && { sheet: Number(sheet) }) } } : route;
}

function placeAt(pathname: string): Route {
  let parts: string[];
  try {
    parts = pathname.split('/').slice(1).map(decodeURIComponent);
  } catch {
    return HOME;
  }
  const [page, ...rest] = parts;
  const path = rest.filter(Boolean).join('/');
  if (path === '') return page === 'due' || page === 'trash' ? { page } : HOME;
  if (page === 'folder') return { page: 'home', folder: path };
  if (page === 'map') return { page: 'map', path: isMap(path) ? path : path + ENDING };
  return HOME;
}

export function addressOf(route: Route): string {
  const encode = (path: string) => path.split('/').map(encodeURIComponent).join('/');
  const withQuery = (address: string, query: Record<string, string>) => (Object.keys(query).length > 0 ? `${address}?${new URLSearchParams(query)}` : address);
  if (route.page === 'due' || route.page === 'trash') return `/${route.page}`;
  if (route.page === 'home') return withQuery(route.folder === '' ? '/' : `/folder/${encode(route.folder)}`, route.find ? { find: route.find } : {});
  // Addresses look better without the ending, but it stays where leaving it out would name another file.
  const short = route.path.endsWith(ENDING) ? route.path.slice(0, -ENDING.length) : route.path;
  const { name, sheet } = route.topic ?? {};
  const address = `/map/${encode(isMap(short) ? route.path : short)}`;
  if (route.history) return route.history === true ? `${address}?history` : withQuery(address, { version: route.history });
  return withQuery(address, { ...(name && { topic: name }), ...(sheet !== undefined && { sheet: String(sheet) }) });
}

/** Leads to a topic. `name` is what the server calls it. */
export function topicRoute(path: string, name: string, sheet: number): Route {
  return { page: 'map', path, topic: { name, ...(isTopicKey(name) && { sheet }) } };
}

const listeners = new Set<() => void>();
const announce = () => listeners.forEach(listener => listener());

/** Steps further back are not looked at. */
const LONGEST_TRAIL = 10;
/** The addresses that led to this one, the last one at the end. The browser keeps them with each entry of its history, also through a reload. */
const trail = () => (history.state as { trail?: string[] } | null)?.trail ?? [];

export function navigate(route: Route, { isReplacing = false } = {}): void {
  const led = isReplacing ? trail() : [...trail(), here()].slice(-LONGEST_TRAIL);
  history[isReplacing ? 'replaceState' : 'pushState']({ trail: led }, '', addressOf(route));
  announce();
}

let isGoingUp = false;

/**
 * From something that lies over a map to what is beneath it. If that was open before, it is a step back,
 * like the browser's own button. Otherwise it takes the place of this address.
 */
export function goUp(to: Route & { page: 'map' }): void {
  if (isGoingUp) return; // the browser takes a moment
  const led = trail();
  for (let i = led.length - 1; i >= 0; i--) {
    const route = routeAt(led[i]!);
    if (route.page !== 'map' || route.path !== to.path) break;
    if (route.history !== to.history) continue;
    isGoingUp = true;
    window.addEventListener('popstate', () => (isGoingUp = false), { once: true });
    return history.go(i - led.length);
  }
  navigate(to, { isReplacing: true });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

const here = () => location.pathname + location.search;
function routeAt(address: string): Route {
  const [pathname = '', ...search] = address.split('?');
  return routeOf(pathname, search.join('?'));
}

export function useRoute(): Route {
  return routeAt(useSyncExternalStore(subscribe, here));
}

/** 'Work/Plan.xmind' -> 'Plan' */
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.xmind$/i, '');
/** 'Work/Plan.xmind' -> 'Work' */
export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const inFolder = (folder: string, name: string) => (folder === '' ? name : `${folder}/${name}`);
