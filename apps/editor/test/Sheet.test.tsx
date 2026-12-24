import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openXmind, type Sheet, type Topic } from '@mindmap/core';
import * as files from '../src/files.ts';
import { openMap, selected, t, titles, topic } from './helpers.tsx';

beforeEach(() => {
  // Otherwise every element is 0 x 0, and nothing could be fitted.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, toJSON: () => ({}) });
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const panel = (name = 'Sheet options') => within(screen.getByRole('complementary', { name }));
const layouts = (name?: string) => within(panel(name).getByRole('radiogroup', { name: 'Layout' }));
const layout = (name: string, options?: string) => layouts(options).getByRole('radio', { name });
const names = (options?: string) => layouts(options).getAllByRole('radio').map(each => each.getAttribute('aria-label') ?? each.textContent);
const current = (options?: string) => layouts(options).queryAllByRole('radio', { checked: true }).map(each => each.textContent);
const sections = () => screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent);
const undo = '{Control>}z{/Control}';
const view = () => document.querySelector('[role="tree"]')!.getAttribute('transform');
const empty = () => document.querySelector('svg.map')!;
const canUndo = () => !screen.getByRole<HTMLButtonElement>('button', { name: 'Undo' }).disabled;

/** The first sheet as it would be downloaded now. */
async function saved(): Promise<Sheet> {
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  const [bytes] = download.mock.lastCall!;
  download.mockRestore();
  return openXmind(bytes).sheets[0]!;
}
const branch = (title: string, layoutClass: string, ...attached: Topic[]): Topic => ({ ...t(title, ...attached), structureClass: `org.xmind.ui.${layoutClass}` });
const map = () => t('root', t('a', t('a1'), t('a2')), t('b', t('b1')), t('c'));

test('with nothing selected, the panel is about the sheet', async () => {
  const user = userEvent.setup();
  await openMap(map());
  expect(sections()).toEqual(['Layout', 'Theme', 'Background', 'Highlight']);
  await user.click(topic('a'));
  expect(screen.queryByRole('complementary', { name: 'Sheet options' })).toBeNull();
  await user.click(empty());
  expect(sections()).toEqual(['Layout', 'Theme', 'Background', 'Highlight']);
  expect(names()).toEqual(['Balanced', 'Logic right', 'Logic left', 'Org chart', 'Tree', 'Timeline', 'Fishbone']);
  expect(current()).toEqual(['Balanced']);
});

test('a layout is one step to undo, and the map is fitted to the screen again', async () => {
  const user = userEvent.setup();
  await openMap(map());
  const before = view();
  await user.click(layout('Timeline'));
  expect(current()).toEqual(['Timeline']);
  expect(selected()).toEqual([]);
  expect(view()).not.toBe(before);
  expect((await saved()).rootTopic.structureClass).toBe('org.xmind.ui.timeline.horizontal');
  await user.keyboard(undo); // the map has the focus
  expect(current()).toEqual(['Balanced']);
  expect(view()).toBe(before);
  expect(canUndo()).toBe(false);
});

test('the layout that a map already has changes nothing, but one that is drawn as another can be made that', async () => {
  const user = userEvent.setup();
  await openMap({ ...map(), structureClass: 'org.xmind.ui.org-chart.up' });
  expect(current()).toEqual(['Org chart']);
  expect(screen.getByText(/which is shown here as/)).toBeVisible();
  await user.click(layout('Org chart'));
  expect(screen.queryByText(/which is shown here as/)).toBeNull();
  expect((await saved()).rootTopic.structureClass).toBe('org.xmind.ui.org-chart.down');
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(canUndo()).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Redo' }));
  await user.click(layout('Org chart'));
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(canUndo()).toBe(false);
});

test('the central topic shows the layout of the map', async () => {
  const user = userEvent.setup();
  await openMap(map());
  await user.click(topic('root'));
  expect(names('Topic options')).toContain('Balanced');
  await user.click(layout('Tree', 'Topic options'));
  expect(current('Topic options')).toEqual(['Tree']);
  expect(selected()).toEqual(['root']);
});

test('branches with different layouts show none as current, and get the same one', async () => {
  const user = userEvent.setup();
  await openMap(t('root', branch('a', 'org-chart.down', t('a1')), branch('b', 'tree.right', t('b1')), t('c')));
  await user.click(topic('a'));
  expect(names('Topic options')).toEqual(['Automatic', 'Logic chart', 'Org chart', 'Tree', 'Timeline', 'Fishbone']);
  expect(current('Topic options')).toEqual(['Org chart']);
  await user.keyboard('{Control>}');
  await user.click(topic('b'));
  await user.keyboard('{/Control}');
  expect(current('Topic options')).toEqual([]);
  await user.click(layout('Fishbone', 'Topic options'));
  expect(current('Topic options')).toEqual(['Fishbone']);
  const classes = async () => (await saved()).rootTopic.children!.attached!.map(child => child.structureClass);
  expect(await classes()).toEqual(['org.xmind.ui.fishbone.rightHeaded', 'org.xmind.ui.fishbone.rightHeaded', undefined]);
  await user.click(layout('Automatic', 'Topic options'));
  expect(await classes()).toEqual([undefined, undefined, undefined]);
  expect(current('Topic options')).toEqual(['Automatic']);
  expect(selected()).toEqual(['a', 'b']);
});

test('a branch that grows to either side has the layout of a logic chart', async () => {
  const user = userEvent.setup();
  await openMap(t('root', branch('a', 'logic.left', t('a1'))));
  await user.click(topic('a'));
  expect(current('Topic options')).toEqual(['Logic chart']);
  await user.click(layout('Logic chart', 'Topic options'));
  expect(canUndo()).toBe(false);
});

test('while a branch is shown alone, the layout is that of the branch', async () => {
  const user = userEvent.setup();
  await openMap(map());
  await user.click(topic('a'));
  await user.click(screen.getByRole('button', { name: 'Show branch only' }));
  await user.click(empty());
  expect(names()).toContain('Automatic');
  expect(current()).toEqual(['Automatic']);
  const before = view();
  await user.click(layout('Org chart'));
  expect(view()).not.toBe(before);
  expect(titles()).toEqual(['a', 'a1', 'a2']);
  const { rootTopic } = await saved();
  expect(rootTopic.structureClass).toBeUndefined();
  expect(rootTopic.children!.attached![0]!.structureClass).toBe('org.xmind.ui.org-chart.down');
});

test('arrow keys move through the pictures, Enter chooses, and Escape goes back to the map', async () => {
  const user = userEvent.setup();
  await openMap(map());
  layout('Balanced').focus();
  await user.keyboard('{ArrowRight}{ArrowRight}');
  expect(layout('Logic left')).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(layout('Timeline')).toHaveFocus();
  await user.keyboard('{ArrowUp}{ArrowLeft}');
  expect(layout('Logic right')).toHaveFocus();
  await user.keyboard('{End}');
  expect(layout('Fishbone')).toHaveFocus();
  await user.keyboard('{Home}{ArrowLeft}');
  expect(layout('Fishbone')).toHaveFocus();
  expect(canUndo()).toBe(false); // passing is not choosing
  await user.keyboard('{Enter}');
  expect(current()).toEqual(['Fishbone']);
  expect(layout('Fishbone')).toHaveFocus();
  // One stop for Tab, not seven.
  expect(layouts().getAllByRole('radio').filter(each => each.tabIndex === 0)).toEqual([layout('Fishbone')]);
  await user.keyboard('{Escape}');
  expect(screen.getByLabelText('Topic text')).toHaveFocus();
});

test('the background can be chosen and given back to the theme', async () => {
  const user = userEvent.setup();
  await openMap(map());
  const field = () => panel().getByLabelText<HTMLInputElement>('Background color');
  const themes = () => panel().getByRole('button', { name: 'Theme’s' });
  expect(field()).toHaveValue('#ffffff');
  expect(themes()).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(field());
  for (const color of ['#111111', '#222222']) fireEvent.input(field(), { target: { value: color } });
  expect(document.querySelector<SVGElement>('svg.map')!.style.background).toBe('rgb(34, 34, 34)');
  expect(themes()).toHaveAttribute('aria-pressed', 'false');
  expect((await saved()).style).toMatchObject({ properties: { 'svg:fill': '#222222' } });
  await user.click(themes());
  expect(field()).toHaveValue('#ffffff');
  expect(await saved()).not.toHaveProperty('style');
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(field()).toHaveValue('#222222');
  await user.click(screen.getByRole('button', { name: 'Undo' })); // one visit to the color picker
  expect(field()).toHaveValue('#ffffff');
  expect(canUndo()).toBe(false);
});

const themes = () => within(panel().getByRole('radiogroup', { name: 'Theme' }));
const theme = (name: string) => themes().getByRole('radio', { name });

test('a theme changes how everything looks, as one step to undo, and moves nothing out of view', async () => {
  const user = userEvent.setup();
  await openMap(map());
  expect(sections()).toEqual(['Layout', 'Theme', 'Background', 'Highlight']);
  expect(themes().getAllByRole('radio').map(each => each.textContent)).toEqual(['Classic', 'Paper', 'Slate', 'Meadow', 'Harbor', 'Ember', 'Mono', 'Candy']);
  expect(themes().queryByRole('radio', { checked: true })).toBeNull();
  await user.click(theme('Slate'));
  expect(theme('Slate')).toBeChecked();
  expect(document.querySelector<SVGElement>('svg.map')!.style.background).toBe('rgb(31, 38, 48)');
  expect(panel().getByLabelText('Background color')).toHaveValue('#1f2630');
  await user.keyboard(undo);
  expect(themes().queryByRole('radio', { checked: true })).toBeNull();
  expect(canUndo()).toBe(false);
});

test('the themes are one stop for Tab, and arrow keys move through them', async () => {
  const user = userEvent.setup();
  await openMap(map());
  theme('Classic').focus();
  await user.keyboard('{ArrowRight}{ArrowDown}');
  expect(theme('Harbor')).toHaveFocus();
  await user.keyboard(' ');
  expect(theme('Harbor')).toBeChecked();
  expect(themes().getAllByRole('radio').filter(each => each.tabIndex === 0)).toEqual([theme('Harbor')]);
});

test('says when the text of some topics cannot be read on a theme, and can put it right', async () => {
  const user = userEvent.setup();
  const own = { ...t('a'), style: { properties: { 'fo:color': '#222222', 'fill-pattern': 'none', 'fo:font-size': '20pt' } } };
  await openMap(t('root', own));
  const hint = 'Some topics have colors of their own that are hard to read on this theme.';
  expect(panel().queryByText(hint)).toBeNull();
  await user.click(theme('Slate'));
  expect(panel().getByText(hint)).toBeVisible();
  await user.click(panel().getByRole('button', { name: 'Reset those' }));
  expect(panel().queryByText(hint)).toBeNull();
  expect((await saved()).rootTopic.children!.attached![0]!.style!.properties).toEqual({ 'fill-pattern': 'none', 'fo:font-size': '20pt' });
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(panel().getByText(hint)).toBeVisible();
  await user.click(theme('Paper'));
  expect(panel().queryByText(hint)).toBeNull();
});
