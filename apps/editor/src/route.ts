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
  /** With `topic`, at this topic. */
  | { page: 'map'; path: string; topic?: TopicName }
  /** What is due in all maps. */
  | { page: 'due' };

const HOME: Route = { page: 'home', folder: '' };
const ENDING = '.xmind';
const isMap = (path: string) => path.toLowerCase().endsWith(ENDING);

/** What an address shows. `search` is its part from the question mark on. */
export function routeOf(pathname: string, search = ''): Route {
  const route = placeAt(pathname);
  const query = new URLSearchParams(search);
  const [find, name, sheet] = [query.get('find'), query.get('topic'), query.get('sheet')];
  if (route.page === 'due') return route;
  if (route.page === 'home') return find ? { ...route, find } : route;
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
  if (path === '') return page === 'due' ? { page: 'due' } : HOME;
  if (page === 'folder') return { page: 'home', folder: path };
  if (page === 'map') return { page: 'map', path: isMap(path) ? path : path + ENDING };
  return HOME;
}

export function addressOf(route: Route): string {
  const encode = (path: string) => path.split('/').map(encodeURIComponent).join('/');
  const withQuery = (address: string, query: Record<string, string>) => (Object.keys(query).length > 0 ? `${address}?${new URLSearchParams(query)}` : address);
  if (route.page === 'due') return '/due';
  if (route.page === 'home') return withQuery(route.folder === '' ? '/' : `/folder/${encode(route.folder)}`, route.find ? { find: route.find } : {});
  // Addresses look better without the ending, but it stays where leaving it out would name another file.
  const short = route.path.endsWith(ENDING) ? route.path.slice(0, -ENDING.length) : route.path;
  const { name, sheet } = route.topic ?? {};
  return withQuery(`/map/${encode(isMap(short) ? route.path : short)}`, { ...(name && { topic: name }), ...(sheet !== undefined && { sheet: String(sheet) }) });
}

/** Leads to a topic. `name` is what the server calls it. */
export function topicRoute(path: string, name: string, sheet: number): Route {
  return { page: 'map', path, topic: { name, ...(isTopicKey(name) && { sheet }) } };
}

const listeners = new Set<() => void>();
const announce = () => listeners.forEach(listener => listener());

export function navigate(route: Route, { isReplacing = false } = {}): void {
  history[isReplacing ? 'replaceState' : 'pushState'](null, '', addressOf(route));
  announce();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

export function useRoute(): Route {
  const [pathname = '', ...search] = useSyncExternalStore(subscribe, () => location.pathname + location.search).split('?');
  return routeOf(pathname, search.join('?'));
}

/** 'Work/Plan.xmind' -> 'Plan' */
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.xmind$/i, '');
/** 'Work/Plan.xmind' -> 'Work' */
export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const inFolder = (folder: string, name: string) => (folder === '' ? name : `${folder}/${name}`);
