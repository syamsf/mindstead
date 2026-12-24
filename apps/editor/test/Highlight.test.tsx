import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Topic } from '@mindmap/core';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import { openFile, openMap, t, topic } from './helpers.tsx';

const scrolled = vi.fn();
beforeEach(() => {
  Element.prototype.scrollIntoView = scrolled;
});
afterEach(() => {
  localStorage.clear();
  scrolled.mockClear();
});

const labeled = (title: string, label: string, ...attached: Topic[]): Topic => ({ ...t(title, ...attached), labels: [label] });
const choice = (name: string | RegExp) => within(screen.getByRole('region', { name: 'Highlight' })).getByRole('button', { name });
const opener = () => screen.getByRole('button', { name: 'Highlight' });
const faded = () =>
  [...document.querySelectorAll('[data-key]')].filter(node => node.querySelector('[opacity="0.2"]')).map(node => node.querySelector('text')!.textContent);
const undo = () => screen.getByRole('button', { name: 'Undo' });

test('choosing a label fades the topics without it and the lines to them', async () => {
  const user = userEvent.setup();
  await openMap(t('root', labeled('a', 'buy'), t('b'), labeled('c', 'rent')));
  expect(faded()).toEqual([]);
  await user.click(choice('buy, 1 topic'));
  expect(faded()).toEqual(['root', 'b', 'c']);
  expect(document.querySelectorAll('[role="tree"] > g[opacity="0.2"]')).toHaveLength(2);
  expect(choice('buy, 1 topic')).toHaveAttribute('aria-pressed', 'true');
  expect(opener()).toHaveAttribute('aria-pressed', 'true');

  await user.click(choice('rent, 1 topic'));
  expect(faded()).toEqual(['root', 'b']);
  await user.click(choice('Clear'));
  expect(faded()).toEqual([]);
  expect(opener()).toHaveAttribute('aria-pressed', 'false');
  expect(undo()).toBeDisabled();
});

test('selecting a faded topic still shows a clear outline', async () => {
  const user = userEvent.setup();
  await openMap(t('root', labeled('a', 'buy'), t('b')));
  await user.click(choice('buy, 1 topic'));
  await user.click(topic('b'));
  expect(topic('b').querySelector('.selection')!.closest('[opacity]')).toBeNull();
});

test('a collapsed topic with a match beneath keeps a clear, filled badge', async () => {
  const user = userEvent.setup();
  await openMap(t('root', { ...t('shut', labeled('a', 'buy')), branch: 'folded' }, { ...t('other', t('x')), branch: 'folded' }));
  const badge = (title: string) => topic(title).querySelector('.fold')!;
  const before = badge('shut').querySelector('rect')!.getAttribute('fill');
  await user.click(choice('buy, 1 topic'));
  expect(faded()).toEqual(['root', 'shut', 'other']);
  expect(badge('shut').closest('[opacity]')).toBeNull();
  expect(badge('shut').querySelector('rect')!.getAttribute('fill')).not.toBe(before);
  expect(badge('other').closest('[opacity="0.2"]')).not.toBeNull();
  expect(badge('other').querySelector('rect')!.getAttribute('fill')).toBe(before);
});

test('removing the last label of its kind shows everything again, until that is undone', async () => {
  const user = userEvent.setup();
  await openMap(t('root', labeled('a', 'buy'), t('b')));
  await user.click(choice('buy, 1 topic'));
  await user.click(topic('a'));
  await user.click(screen.getByRole('button', { name: 'Remove label buy' }));
  expect(faded()).toEqual([]);
  expect(opener()).toHaveAttribute('aria-pressed', 'false');
  await user.click(undo());
  expect(faded()).toEqual(['root', 'b']);
});

test('another sheet is highlighted only if it has the same label', async () => {
  const user = userEvent.setup();
  const sheets = [
    { id: '1', title: 'One', rootTopic: t('root', labeled('a', 'buy'), t('b')) },
    { id: '2', title: 'Two', rootTopic: t('second', t('c')) },
    { id: '3', title: 'Three', rootTopic: t('third', labeled('d', 'buy'), t('e')) },
  ];
  openFile('map.xmind', buildXmind(sheets));
  await screen.findByRole('tree');
  await user.click(choice('buy, 1 topic'));
  await user.click(screen.getByRole('tab', { name: 'Two' }));
  await waitFor(() => expect(topic('second')).toBeVisible());
  expect(faded()).toEqual([]);
  await user.click(screen.getByRole('tab', { name: 'Three' }));
  expect(faded()).toEqual(['third', 'e']);
});

test('the button in the top bar opens the panel at this section', async () => {
  localStorage.setItem('panel', 'closed');
  await openMap(t('root', t('a')));
  expect(screen.queryByRole('complementary')).toBeNull();
  fireEvent.click(opener());
  expect(screen.getByRole('region', { name: 'Highlight' })).toBeVisible();
  expect(screen.getByText(/labels, markers and tasks/i)).toBeVisible(); // says what could be highlighted
  expect(scrolled).toHaveBeenCalled();
});

test('tasks and markers can be chosen by name', async () => {
  const user = userEvent.setup();
  const doing = { ...t('a'), extensions: [{ provider: 'org.xmind.ui.task', content: { start: 1_800_000_000_000, progress: 0.5 } }] };
  await openMap(t('root', doing, { ...t('b'), markers: [{ markerId: 'priority-1' }] }, t('c')));
  await user.click(choice('Tasks in progress, 1 topic'));
  expect(faded()).toEqual(['root', 'b', 'c']);
  await user.click(choice('Priority 1, 1 topic'));
  expect(faded()).toEqual(['root', 'c']);
});

test('boundaries around topics without the label fade as well', async () => {
  const user = userEvent.setup();
  const boundaries = [{ id: '1', range: '(0,0)', title: 'With' }, { id: '2', range: '(1,1)', title: 'Without' }];
  await openMap({ ...t('root', labeled('a', 'buy'), t('b')), boundaries } as Topic);
  await user.click(choice('buy, 1 topic'));
  const isFaded = (title: string) => screen.getByText(title).closest('[opacity="0.2"]') !== null;
  expect([isFaded('With'), isFaded('Without')]).toEqual([false, true]);
});
