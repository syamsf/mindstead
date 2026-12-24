import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { openXmind, type Topic } from '@mindmap/core';
import * as files from '../src/files.ts';
import { openMap, selected, t, titles, topic } from './helpers.tsx';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const panel = () => within(screen.getByRole('complementary', { name: 'Topic options' }));
const field = (name: string) => panel().getByLabelText<HTMLInputElement>(name);
const select = (name: string) => panel().getByRole<HTMLSelectElement>('combobox', { name });
const button = (name: string | RegExp) => panel().getByRole('button', { name });
const undo = '{Control>}z{/Control}';
const texts = (title: string) => [...topic(title).querySelectorAll('text')].slice(1).map(text => text.textContent);

/** The map as it would be downloaded now. */
async function saved(): Promise<Topic> {
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  const [bytes] = download.mock.lastCall!;
  download.mockRestore();
  return openXmind(bytes).sheets[0]!.rootTopic;
}
const child = async (index: number) => (await saved()).children!.attached![index]!;

async function openAndSelect(root: Topic, ...chosen: string[]) {
  const user = userEvent.setup();
  await openMap(root);
  for (const [i, title] of chosen.entries()) {
    if (i > 0) await user.keyboard('{Control>}');
    await user.click(topic(title));
    if (i > 0) await user.keyboard('{/Control}');
  }
  return user;
}

test('shows options only while topics are selected', async () => {
  const user = await openAndSelect(t('root', t('a')));
  expect(screen.queryByText('Branch color')).toBeNull();
  await user.click(topic('a'));
  expect(panel().getByText('Branch color')).toBeVisible();
  expect(field('Shape')).toHaveValue('roundedRect');
  await user.click(topic('root'));
  expect(panel().queryByText('Branch color')).toBeNull(); // the center has no branch
  expect(field('Shape')).toBeVisible();
});

test('a swatch colors every selected branch, as one step to undo', async () => {
  const user = await openAndSelect(t('root', t('a'), t('b'), t('c')), 'a', 'b');
  await user.click(button('Color #3f73c9'));
  expect(await child(0)).toMatchObject({ style: { properties: { 'line-color': '#3F73C9' } } });
  expect(await child(1)).toMatchObject({ style: { properties: { 'line-color': '#3F73C9' } } });
  expect(await child(2)).not.toHaveProperty('style');
  expect(button('Color #3f73c9')).toHaveAttribute('aria-pressed', 'true');
  expect(selected()).toEqual(['a', 'b']);
  await user.keyboard(undo); // the map still has the focus
  expect(await child(0)).not.toHaveProperty('style');
  expect(await child(1)).not.toHaveProperty('style');
  await user.click(button('Color #3f73c9'));
  await user.click(button('Automatic'));
  expect(await child(0)).not.toHaveProperty('style');
});

test('one visit to the color picker is one step to undo', async () => {
  const user = await openAndSelect(t('root', t('a')), 'a');
  const pick = (color: string) => fireEvent.input(field('Other color'), { target: { value: color } });
  fireEvent.click(field('Other color'));
  for (const color of ['#111111', '#222222', '#333333', '#444444', '#555555']) pick(color);
  fireEvent.click(field('Other color'));
  pick('#666666');
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await child(0)).toMatchObject({ style: { properties: { 'line-color': '#555555' } } });
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await child(0)).not.toHaveProperty('style');
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('a color picked after another topic was clicked belongs to the first one', async () => {
  const user = await openAndSelect(t('root', t('a'), t('b')), 'a');
  fireEvent.click(field('Other color'));
  await user.click(topic('b'));
  fireEvent.input(field('Other color'), { target: { value: '#123456' } });
  expect(await child(0)).toMatchObject({ style: { properties: { 'line-color': '#123456' } } });
  expect(await child(1)).not.toHaveProperty('style');
  expect(selected()).toEqual(['b']);
});

test('styles can be chosen and reset', async () => {
  const user = await openAndSelect(t('root', t('a')), 'a');
  await user.selectOptions(field('Shape'), 'Ellipse');
  await user.selectOptions(field('Text size'), '24');
  await user.selectOptions(field('Text weight'), 'Bold');
  await user.selectOptions(field('Border width'), '3');
  await user.selectOptions(field('Line shape'), 'Elbow');
  await user.selectOptions(field('Line width'), '4');
  await user.click(button('Align right'));
  await user.click(button('No fill'));
  expect((await child(0)).style!.properties).toEqual({
    'shape-class': 'org.xmind.topicShape.ellipse',
    'fo:font-size': '24pt',
    'fo:font-weight': '700',
    'border-line-width': '3pt',
    'line-class': 'org.xmind.branchConnection.elbow',
    'line-width': '4pt',
    'fo:text-align': 'right',
    'fill-pattern': 'none',
  });
  await user.click(button('Reset'));
  expect(await child(0)).not.toHaveProperty('style');
});

test('topics that differ show "Mixed", and change only when a value is chosen', async () => {
  const styled = (title: string, size: string): Topic => ({ ...t(title), style: { properties: { 'fo:font-size': size } } });
  const user = await openAndSelect(t('root', styled('a', '12pt'), styled('b', '30pt')), 'a', 'b');
  expect(select('Text size').selectedOptions[0]).toHaveTextContent('Mixed');
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await user.selectOptions(field('Text size'), '16');
  expect((await child(1)).style!.properties).toEqual({ 'fo:font-size': '16pt' });
  expect(field('Text size')).toHaveValue('16');
});

test('a shape this app does not draw is kept', async () => {
  const cloud = { ...t('a'), style: { properties: { 'shape-class': 'org.xmind.topicShape.cloud' } } };
  const user = await openAndSelect(t('root', cloud), 'a');
  expect(select('Shape').selectedOptions[0]).toHaveTextContent('Other');
  await user.selectOptions(field('Text size'), '24');
  expect((await child(0)).style!.properties).toMatchObject({ 'shape-class': 'org.xmind.topicShape.cloud' });
});

test('labels are added with Enter or a comma', async () => {
  const user = await openAndSelect(t('root', { ...t('a'), labels: ['old'] }, { ...t('b'), labels: ['used'] }), 'a');
  await user.type(field('Add a label'), 'buy{Enter}soon,');
  expect(texts('a')).toEqual(['old', 'buy', 'soon']);
  expect(field('Add a label')).toHaveFocus();
  expect(field('Add a label')).toHaveValue('');
  const suggested = [...document.getElementById(field('Add a label').getAttribute('list')!)!.querySelectorAll('option')].map(o => o.value);
  expect(suggested).toEqual(['used']);
  await user.click(button('Remove label old'));
  expect(texts('a')).toEqual(['buy', 'soon']);
  await user.type(field('Add a label'), 'half{Escape}');
  expect(texts('a')).toEqual(['buy', 'soon']);
  expect(screen.getByLabelText('Topic text')).toHaveFocus();
});

test('pasted labels are split at commas', async () => {
  const user = await openAndSelect(t('root', t('a')), 'a');
  await user.click(field('Add a label'));
  await user.paste('one, two ,, three');
  await user.keyboard('{Enter}');
  expect((await child(0)).labels).toEqual(['one', 'two', 'three']);
});

test('what is half entered goes to the topic it was meant for', async () => {
  const plan = { extensions: [{ provider: 'org.xmind.ui.task', content: { progress: 0.1 } }] };
  const user = await openAndSelect(t('root', { ...t('a'), ...plan }, { ...t('b'), ...plan }), 'a');
  await user.type(field('Add a label'), 'ri');
  await user.click(topic('b'));
  expect((await child(0)).labels).toEqual(['ri']);
  expect(await child(1)).not.toHaveProperty('labels');
  expect(selected()).toEqual(['b']);
  await user.clear(field('Progress'));
  await user.type(field('Progress'), '5');
  await user.click(topic('a'));
  expect((await child(1)).extensions![0]!.content).toEqual({ progress: 0.05 });
  expect((await child(0)).extensions![0]!.content).toEqual({ progress: 0.1 });
});

test('keys typed in the panel do nothing on the map', async () => {
  const user = await openAndSelect(t('root', t('a'), t('b')), 'a');
  await user.type(field('Add a label'), 'x y{Delete}{Backspace}');
  await user.keyboard(undo);
  await user.keyboard('{Tab}');
  expect(titles()).toEqual(['root', 'a', 'b']);
});

test('markers are picked from a list, one of a kind', async () => {
  const user = await openAndSelect(t('root', t('a')), 'a');
  await user.click(button('Add a marker'));
  await user.click(button('Priority 1'));
  await user.click(button('Priority 2'));
  await user.click(button('Red flag'));
  expect((await child(0)).markers).toEqual([{ markerId: 'priority-2' }, { markerId: 'flag-red' }]);
  expect(button('Priority 2')).toHaveAttribute('aria-pressed', 'true');
  await user.click(button('Remove Priority 2'));
  expect((await child(0)).markers).toEqual([{ markerId: 'flag-red' }]);
});

test('a task can be a checkbox or a plan', async () => {
  const user = await openAndSelect(t('root', t('a')), 'a');
  const content = async () => (await child(0)).extensions?.[0]?.content;
  await user.selectOptions(field('Task'), 'Checkbox');
  expect(await content()).toEqual({ status: 'todo' });
  await user.click(field('Done'));
  expect(await content()).toEqual({ status: 'done' });
  await user.click(field('Done'));

  await user.selectOptions(field('Task'), 'Planned');
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  expect(await content()).toMatchObject({ start: today, duration: 86_400_000, progress: 0 });
  await user.type(field('Progress'), '{Control>}a{/Control}40{Enter}');
  expect(await content()).toMatchObject({ progress: 0.4 });
  fireEvent.change(field('Start'), { target: { value: '2027-03-15' } });
  fireEvent.blur(field('Start'));
  fireEvent.change(field('Due'), { target: { value: '2027-03-18' } });
  fireEvent.blur(field('Due'));
  expect(await content()).toEqual({
    start: new Date(2027, 2, 15).getTime(),
    due: new Date(2027, 2, 18, 23, 59, 59).getTime(),
    duration: 4 * 86_400_000,
    progress: 0.4,
  });
  await user.selectOptions(field('Task'), 'None');
  expect(await child(0)).not.toHaveProperty('extensions');
});

const planned = (title: string, content: object): Topic => ({ ...t(title), extensions: [{ provider: 'org.xmind.ui.task', content }] });
const day = (date: number) => new Date(2027, 2, date).getTime();
const plan = { start: day(15), due: day(19) - 1000, duration: 4 * 86_400_000, progress: 0.4 };
const contentOf = async (index: number) => (await child(index)).extensions![0]!.content;
/** While a date is typed, the browser reports a complete one after nearly every digit. */
function typeDate(input: HTMLElement, ...values: string[]) {
  input.focus();
  for (const value of values) {
    fireEvent.keyDown(input, { key: '1' });
    fireEvent.change(input, { target: { value } });
    expect(input).toHaveValue(value); // what is being typed stays
  }
}

test('a date that is typed is only taken once it is complete', async () => {
  await openAndSelect(t('root', planned('a', plan)), 'a');
  typeDate(field('Due'), '2027-03-02', '2027-03-25');
  expect(await contentOf(0)).toEqual(plan);
  fireEvent.keyDown(field('Due'), { key: 'Enter' });
  expect(await contentOf(0)).toMatchObject({ start: day(15), duration: 11 * 86_400_000 });
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await contentOf(0)).toEqual(plan);
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('a year that is not complete is no date', async () => {
  await openAndSelect(t('root', planned('a', plan)), 'a');
  typeDate(field('Due'), '0002-03-18', '0020-03-18', '0202-03-18');
  fireEvent.blur(field('Due'));
  expect(field('Due')).toHaveValue('2027-03-18');
  expect(await contentOf(0)).toEqual(plan);
});

test('a date that is typed or cleared stays with its topic when another one is clicked', async () => {
  const user = await openAndSelect(t('root', planned('a', plan), planned('b', plan)), 'a');
  typeDate(field('Due'), '2027-03-25');
  await user.click(topic('b'));
  expect(await contentOf(0)).toMatchObject({ start: day(15), duration: 11 * 86_400_000 });
  typeDate(field('Due'), '');
  await user.click(topic('a'));
  expect(await contentOf(1)).toEqual({ start: day(15), progress: 0.4 });
});

test('a date is taken from the calendar once it is chosen, not while moving through the days', async () => {
  await openAndSelect(t('root', planned('a', plan)), 'a');
  fireEvent.keyDown(field('Due'), { key: 'Tab' });
  fireEvent.pointerDown(field('Due'), { pointerType: 'mouse' });
  for (const value of ['2027-03-11', '2027-03-04', '2027-03-25']) fireEvent.input(field('Due'), { target: { value } });
  expect(await contentOf(0)).toEqual(plan);
  field('Due').dispatchEvent(new Event('change', { bubbles: true }));
  await vi.waitFor(async () => expect(await contentOf(0)).toMatchObject({ start: day(15), duration: 11 * 86_400_000 }));
});

test('Escape gives up what is half entered', async () => {
  const user = await openAndSelect(t('root', planned('a', plan)), 'a');
  await user.clear(field('Progress'));
  await user.type(field('Progress'), '9{Escape}');
  expect(screen.getByLabelText('Topic text')).toHaveFocus();
  expect(field('Progress')).toHaveValue(40);
  typeDate(field('Due'), '2027-03-02');
  fireEvent.keyDown(field('Due'), { key: 'Escape' });
  expect(field('Due')).toHaveValue('2027-03-18');
  expect(await contentOf(0)).toEqual(plan);
});

const tick = (title: string) => within(topic(title) as unknown as HTMLElement).getByRole('checkbox', { name: 'Done' });

test('a checkbox on the map can be ticked without selecting its topic', async () => {
  const todo = { ...t('a'), extensions: [{ provider: 'org.xmind.ui.task', content: { status: 'todo' } }] };
  const user = await openAndSelect(t('root', todo, t('b')), 'b');
  await user.click(tick('a'));
  expect((await child(0)).extensions![0]!.content).toEqual({ status: 'done' });
  expect(tick('a')).toHaveAttribute('aria-checked', 'true');
  expect(selected()).toEqual(['b']);
  await user.dblClick(tick('a'));
  expect(screen.getByLabelText('Topic text')).toHaveAttribute('data-typing', 'false');
  expect((await child(0)).extensions![0]!.content).toEqual({ status: 'done' });
});

test('the panel can be closed, and stays closed', async () => {
  const user = await openAndSelect(t('root', t('a')), 'a');
  const toggle = screen.getByRole('button', { name: 'Panel' });
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await user.click(toggle);
  expect(screen.queryByRole('complementary')).toBeNull();
  expect(localStorage.getItem('panel')).toBe('closed');
});

test('a browser that refuses to remember still has the panel', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('refused');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('refused');
  });
  const user = await openAndSelect(t('root', t('a')));
  expect(screen.getByRole('complementary')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Panel' }));
  expect(screen.queryByRole('complementary')).toBeNull();
});

test('a label with a comma can be chosen whole, but not typed', async () => {
  const user = await openAndSelect(t('root', t('a'), { ...t('b'), labels: ['Doe, Jane'] }), 'a');
  fireEvent.change(field('Add a label'), { target: { value: 'Doe, Jane' } }); // what choosing it from the list does
  await user.type(field('Add a label'), '{Enter}');
  expect(texts('a')).toEqual(['Doe, Jane']);
  await user.type(field('Add a label'), 'Roe, Rick{Enter}');
  expect(texts('a')).toEqual(['Doe, Jane', 'Roe', 'Rick']);
});

test('what is half entered is kept when the tab closes', async () => {
  const plan = { extensions: [{ provider: 'org.xmind.ui.task', content: { progress: 0.1 } }] };
  const user = await openAndSelect(t('root', { ...t('a'), ...plan }), 'a');
  const close = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  await user.type(field('Add a label'), 'ri');
  close();
  expect((await child(0)).labels).toEqual(['ri']);
  await user.clear(field('Progress'));
  await user.type(field('Progress'), '5');
  close();
  expect((await child(0)).extensions![0]!.content).toMatchObject({ progress: 0.05 });
  fireEvent.keyDown(field('Due'), { key: '2' });
  fireEvent.change(field('Due'), { target: { value: '2027-03-02' } });
  expect((await child(0)).extensions![0]!.content).not.toHaveProperty('due');
  close();
  expect((await child(0)).extensions![0]!.content).toHaveProperty('due');
  expect(field('Due')).toHaveValue('2027-03-02');
});

test('looking at another tab adds no half-typed label', async () => {
  const user = await openAndSelect(t('root', t('a')), 'a');
  await user.type(field('Add a label'), 'hal');
  const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  visible.mockRestore();
  expect(field('Add a label')).toHaveValue('hal');
  await user.type(field('Add a label'), 'f{Enter}');
  expect((await child(0)).labels).toEqual(['half']);
});
