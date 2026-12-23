import { render, screen } from '@testing-library/react';
import type { MeasureText, Topic } from '@mindmap/core';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import { App } from '../src/App.tsx';
import { addressOf, type Route } from '../src/route.ts';
import { fakeDrafts, type FakeDrafts } from './fakeDrafts.ts';
import { fakeServer, type FakeServer } from './fakeServer.ts';

const width: MeasureText = (text, font) => [...text].length * font.size * 0.6;
export const measure = Object.assign(width, { forget() {} });

/** Opens the app at this address, with these files on the server. */
export function start(files: Record<string, Uint8Array> = {}, route: Route = { page: 'home', folder: '' }) {
  return startWith(fakeServer(files), route);
}
export function startWith(server: FakeServer, route: Route = { page: 'home', folder: '' }, drafts: FakeDrafts = fakeDrafts()) {
  history.replaceState(null, '', addressOf(route));
  render(<App server={server} drafts={drafts} measure={measure} loadFonts={async () => {}} onFontsLoaded={() => () => {}} />);
  return server;
}
/** Opens the app with this map, the only one on the server. */
export const openFile = (path: string, bytes: Uint8Array) => start({ [path]: bytes }, { page: 'map', path });
export const fileOf = (name: string, bytes: Uint8Array) => new File([new Uint8Array(bytes)], name);

export const t = (title: string, ...attached: Topic[]): Topic => ({ title, ...(attached.length > 0 && { children: { attached } }) });

/** Opens a map with this central topic and waits until it is drawn. */
export async function openMap(rootTopic: Topic, name = 'map.xmind') {
  const server = openFile(name, buildXmind([{ title: 'S', rootTopic }]));
  await screen.findByRole('tree');
  return server;
}

export const topic = (title: string) => {
  const found = [...document.querySelectorAll('[data-key]')].find(node => node.querySelector('text')?.textContent === title);
  if (!found) throw new Error(`No topic "${title}" on the map`);
  return found as SVGGElement;
};
export const titles = () => [...document.querySelectorAll('[data-key]')].map(node => node.querySelector('text')?.textContent);
export const selected = () =>
  [...document.querySelectorAll('[data-key][aria-selected="true"]')].map(node => node.querySelector('text')?.textContent);
