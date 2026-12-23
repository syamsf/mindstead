import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import type { MeasureText } from '@mindmap/core';
import { buildXmind, fixture } from '../../../packages/core/test/helpers.ts';
import { App } from '../src/App.tsx';

const measure: MeasureText = (text, font) => [...text].length * font.size * 0.6;
const fileOf = (name: string, bytes: Uint8Array) => new File([new Uint8Array(bytes)], name);
const start = () => render(<App measure={measure} loadFonts={async () => {}} />);
const openFile = (name: string, bytes: Uint8Array) =>
  userEvent.upload(screen.getByLabelText('Open a map'), fileOf(name, bytes));

test('invites you to open a file', () => {
  start();
  expect(screen.getByText('Open an .xmind file, or drop one here.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save a copy' })).toBeNull();
});

test('opens a map and switches sheets', async () => {
  start();
  await openFile('zen.xmind', fixture('xmind-zen'));
  expect(await screen.findByText('Central Topic')).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Map 1' })).toHaveAttribute('aria-selected', 'true');
  await userEvent.click(screen.getByRole('tab', { name: 'Map 2' }));
  expect(screen.getByRole('tab', { name: 'Map 2' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByText('Central Topic')).toBeNull();
});

test('opens a dropped file', async () => {
  start();
  fireEvent.drop(screen.getByRole('main'), { dataTransfer: { files: [fileOf('zen.xmind', fixture('xmind-zen'))] } });
  expect(await screen.findByText('Central Topic')).toBeVisible();
});

test('a bad file leaves the open map alone', async () => {
  start();
  await openFile('zen.xmind', fixture('xmind-zen'));
  await screen.findByText('Central Topic');
  await openFile('old.xmind', fixture('xmind-8'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'old.xmind was made with XMind 8 or earlier, which this app cannot open.',
  );
  expect(screen.getByText('Central Topic')).toBeVisible();
  expect(screen.getByText('zen')).toBeVisible();
});

test('a good file clears an earlier message', async () => {
  start();
  await openFile('old.xmind', fixture('xmind-8'));
  await screen.findByRole('alert');
  await openFile('zen.xmind', fixture('xmind-zen'));
  await screen.findByText('Central Topic');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('says when a layout is only approximate', async () => {
  start();
  const rootTopic = { title: 'r', structureClass: 'org.xmind.ui.fishbone.leftHeaded' };
  await openFile('f.xmind', buildXmind([{ title: 'S', rootTopic }]));
  expect(await screen.findByRole('status')).toHaveTextContent(
    'This sheet uses a layout that is not supported yet. It is shown as a balanced map, and the file keeps its original layout.',
  );
});

test('names contents that are not drawn yet, and counts hidden topics', async () => {
  start();
  const folded = { title: 'a', branch: 'folded', labels: ['x'], children: { attached: [{ title: 'b' }, { title: 'c' }] } };
  await openFile('n.xmind', buildXmind([{ rootTopic: { title: 'r', children: { attached: [folded] } } }]));
  expect(await screen.findByText('Has labels')).toBeInTheDocument();
  expect(screen.getByText('+2')).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Sheet 1' })).toBeVisible();
  expect(screen.getByText('4 topics')).toBeVisible();
});

test('titles are shown as text, never as markup', async () => {
  start();
  const title = '<img src=x>';
  await openFile('x.xmind', buildXmind([{ rootTopic: { title } }]));
  expect(await screen.findByText(title)).toBeVisible();
  expect(document.querySelector('img')).toBeNull();
});
