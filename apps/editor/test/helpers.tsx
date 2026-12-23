import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MeasureText, Topic } from '@mindmap/core';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import { App } from '../src/App.tsx';

const width: MeasureText = (text, font) => [...text].length * font.size * 0.6;
export const measure = Object.assign(width, { forget() {} });

export const start = () => render(<App measure={measure} loadFonts={async () => {}} onFontsLoaded={() => () => {}} />);
export const fileOf = (name: string, bytes: Uint8Array) => new File([new Uint8Array(bytes)], name);
export const openFile = (name: string, bytes: Uint8Array) =>
  userEvent.upload(screen.getByLabelText('Open a map'), fileOf(name, bytes));

export const t = (title: string, ...attached: Topic[]): Topic => ({ title, ...(attached.length > 0 && { children: { attached } }) });

/** Opens a map with this central topic and waits until it is drawn. */
export async function openMap(rootTopic: Topic, name = 'map.xmind') {
  start();
  await openFile(name, buildXmind([{ title: 'S', rootTopic }]));
  await screen.findByRole('tree');
}

export const topic = (title: string) => {
  const found = [...document.querySelectorAll('[data-key]')].find(node => node.querySelector('text')?.textContent === title);
  if (!found) throw new Error(`No topic "${title}" on the map`);
  return found as SVGGElement;
};
export const titles = () => [...document.querySelectorAll('[data-key]')].map(node => node.querySelector('text')?.textContent);
export const selected = () =>
  [...document.querySelectorAll('[data-key][aria-selected="true"]')].map(node => node.querySelector('text')?.textContent);
