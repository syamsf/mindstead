import { useSyncExternalStore } from 'react';

export type Route = { page: 'home'; folder: string } | { page: 'map'; path: string };

const HOME: Route = { page: 'home', folder: '' };
const ENDING = '.xmind';
const isMap = (path: string) => path.toLowerCase().endsWith(ENDING);

/** What the address `pathname` shows. */
export function routeOf(pathname: string): Route {
  let parts: string[];
  try {
    parts = pathname.split('/').slice(1).map(decodeURIComponent);
  } catch {
    return HOME;
  }
  const [page, ...rest] = parts;
  const path = rest.filter(Boolean).join('/');
  if (path === '') return HOME;
  if (page === 'folder') return { page: 'home', folder: path };
  if (page === 'map') return { page: 'map', path: isMap(path) ? path : path + ENDING };
  return HOME;
}

export function addressOf(route: Route): string {
  const encode = (path: string) => path.split('/').map(encodeURIComponent).join('/');
  if (route.page === 'home') return route.folder === '' ? '/' : `/folder/${encode(route.folder)}`;
  // Addresses look better without the ending, but it stays where leaving it out would name another file.
  const short = route.path.endsWith(ENDING) ? route.path.slice(0, -ENDING.length) : route.path;
  return `/map/${encode(isMap(short) ? route.path : short)}`;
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
  return routeOf(useSyncExternalStore(subscribe, () => location.pathname));
}

/** 'Work/Plan.xmind' -> 'Plan' */
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.xmind$/i, '');
/** 'Work/Plan.xmind' -> 'Work' */
export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const inFolder = (folder: string, name: string) => (folder === '' ? name : `${folder}/${name}`);
