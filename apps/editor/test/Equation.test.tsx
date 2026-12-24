import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openXmind, type Topic } from '@mindmap/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { png } from '../../../packages/core/test/helpers.ts';
import { BadEquation, type EquationPicture } from '../src/equation.ts';
import * as files from '../src/files.ts';
import { openMap, t, topic } from './helpers.tsx';

/** The equations being drawn. The tests decide when each is ready. */
const drawing = vi.hoisted(() => new Map<string, { resolve: (picture: EquationPicture) => void; reject: (error: Error) => void }>());
vi.mock('../src/equation.ts', async original => ({
  ...(await original<object>()),
  renderEquation: (latex: string) => new Promise((resolve, reject) => drawing.set(latex, { resolve, reject })),
}));

beforeEach(() => localStorage.setItem('sections', '[]'));
afterEach(() => {
  drawing.clear();
  vi.restoreAllMocks();
  localStorage.clear();
});

const panel = () => within(screen.getByRole('complementary', { name: 'Topic options' }));
const field = () => panel().getByRole<HTMLTextAreaElement>('textbox', { name: 'LaTeX' });
const type = (latex: string) => fireEvent.change(field(), { target: { value: latex } });
const isDrawing = (latex: string) => waitFor(() => expect(drawing.has(latex)).toBe(true));
const finish = (latex: string, w = 40) => act(async () => drawing.get(latex)!.resolve({ svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20"/>`, w, h: 20 }));
const fail = (latex: string, message: string) => act(async () => drawing.get(latex)!.reject(new BadEquation(message)));
const widthOn = (title: string) => topic(title).querySelector('image')?.getAttribute('width');
async function stored(index = 0): Promise<{ topic: Topic; resources: string[] }> {
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  const { sheets, entries } = openXmind(download.mock.lastCall![0]);
  download.mockRestore();
  return { topic: sheets[0]!.rootTopic.children!.attached![index]!, resources: Object.keys(entries).filter(name => name.startsWith('resources/')) };
}
const latexIn = ({ extensions }: Topic) => (extensions as { content: { content: string } }[] | undefined)?.map(({ content }) => content.content);
const undo = () => userEvent.click(screen.getByRole('button', { name: 'Undo' }));

test('typing shows the equation on the map, as one step to undo', async () => {
  await openMap(t('root', t('a')));
  await userEvent.click(topic('a'));
  act(() => field().focus());
  type('x');
  await isDrawing('x');
  await finish('x', 10);
  expect(widthOn('a')).toBe('10');
  type('x+y');
  await isDrawing('x+y');
  await finish('x+y', 30);
  expect(widthOn('a')).toBe('30');
  const { topic: saved, resources } = await stored();
  expect(latexIn(saved)).toEqual(['x+y']);
  expect(resources).toHaveLength(1);
  await undo();
  expect(widthOn('a')).toBeUndefined();
  expect(field().value).toBe('');
});

test('only the last result is shown, even if an earlier one takes longer', async () => {
  await openMap(t('root', t('a')));
  await userEvent.click(topic('a'));
  act(() => field().focus());
  type('slow');
  await isDrawing('slow');
  type('fast');
  await isDrawing('fast');
  await finish('fast', 22);
  await finish('slow', 11);
  expect(widthOn('a')).toBe('22');
  type('late');
  await isDrawing('late');
  type('');
  await waitFor(() => expect(widthOn('a')).toBeUndefined());
  await finish('late', 33);
  expect(widthOn('a')).toBeUndefined();
});

test('a mistake is explained, and the map keeps the equation it had', async () => {
  await openMap(t('root', t('a'), t('b')));
  await userEvent.click(topic('a'));
  act(() => field().focus());
  type('x');
  await isDrawing('x');
  await finish('x', 10);
  type('\\frac{a');
  await isDrawing('\\frac{a');
  await fail('\\frac{a', 'Missing close brace');
  expect(panel().getByText('Missing close brace')).toBeTruthy();
  expect(widthOn('a')).toBe('10');
  act(() => field().blur());
  expect(field().value).toBe('\\frac{a'); // to go on with
  type('\\frac{a}');
  await userEvent.click(topic('b'));
  await isDrawing('\\frac{a}');
  await fail('\\frac{a}', 'Missing argument for \\frac');
  expect(screen.getByText(/“\\frac{a}” was not kept as an equation.*Missing argument/)).toBeTruthy(); // the field is gone
  expect(latexIn((await stored()).topic)).toEqual(['x']);
});

test('what was just typed goes to its own topic when another one is selected, or it has moved', async () => {
  await openMap(t('root', { ...t('a'), id: 'a' }, { ...t('b'), id: 'b' }));
  await userEvent.click(topic('b'));
  act(() => field().focus());
  type('y');
  await userEvent.click(topic('a'));
  await isDrawing('y');
  await userEvent.keyboard('{Delete}');
  await finish('y', 12);
  expect(widthOn('b')).toBe('12');
});

test('nothing happens if the topic is gone by then', async () => {
  await openMap(t('root', { ...t('a'), id: 'a' }, { ...t('b'), id: 'b' }));
  await userEvent.click(topic('a'));
  act(() => field().focus());
  type('y');
  await userEvent.click(topic('a'));
  await isDrawing('y');
  await userEvent.keyboard('{Delete}');
  await finish('y');
  expect(widthOn('b')).toBeUndefined();
  expect(screen.queryByRole('status')).toBeNull();
});

test('an equation takes the place of a picture and the other way round', async () => {
  await openMap(t('root', t('a')));
  const drop = () => fireEvent.drop(topic('a'), { dataTransfer: { files: [new File([png(640, 480) as Uint8Array<ArrayBuffer>], 'p.png', { type: 'image/png' })], types: ['Files'] } });
  drop();
  await waitFor(() => expect(widthOn('a')).toBe('320'));
  expect(panel().getByText('An equation takes the place of the picture.')).toBeTruthy();
  act(() => field().focus());
  type('x');
  await isDrawing('x');
  await finish('x', 10);
  expect((await stored()).resources).toEqual([expect.stringMatching(/\.svg$/)]);
  drop();
  await waitFor(() => expect(widthOn('a')).toBe('320'));
  const { topic: saved, resources } = await stored();
  expect(latexIn(saved)).toBeUndefined();
  expect(resources).toEqual([expect.stringMatching(/\.png$/)]);
  await undo();
  expect(widthOn('a')).toBe('10');
  await undo();
  expect(widthOn('a')).toBe('320');
});

test('an equation without its picture is read as text, and gets a picture when it is changed', async () => {
  const extensions = [{ provider: 'org.xmind.ui.mathJax', content: { content: '\\alpha' } }];
  await openMap(t('root', { ...t('a'), extensions }));
  expect(topic('a').textContent).toContain('\\alpha');
  await userEvent.click(topic('a'));
  expect(field().value).toBe('\\alpha');
  act(() => field().focus());
  type('\\alpha^2');
  await isDrawing('\\alpha^2');
  await finish('\\alpha^2', 18);
  expect(widthOn('a')).toBe('18');
  expect(topic('a').textContent).not.toContain('\\alpha');
});

test('without the part of the app that draws, a message says so', async () => {
  await openMap(t('root', t('a')));
  await userEvent.click(topic('a'));
  type('x');
  await isDrawing('x');
  await act(async () => drawing.get('x')!.reject(new TypeError('Failed to fetch')));
  expect(panel().getByText(/could not be loaded/)).toBeTruthy();
});

test('the section starts folded, and several equations can be removed at once', async () => {
  localStorage.clear();
  const extensions = [{ provider: 'org.xmind.ui.mathJax', content: { content: 'x' } }];
  await openMap(t('root', { ...t('a'), extensions }, { ...t('b'), extensions }));
  await userEvent.click(topic('a'));
  expect(panel().queryByRole('textbox', { name: 'LaTeX' })).toBeNull();
  await userEvent.click(panel().getByRole('button', { name: 'Equation section' }));
  expect(field().value).toBe('x');
  fireEvent.click(topic('b'), { shiftKey: true });
  await userEvent.keyboard('{Control>}a{/Control}');
  await userEvent.click(panel().getByRole('button', { name: 'Remove equation' }));
  expect(latexIn((await stored(0)).topic)).toBeUndefined();
  expect(latexIn((await stored(1)).topic)).toBeUndefined();
});

const status = () => document.querySelector('.save-state')!.textContent;
const goBack = () =>
  act(async () => {
    history.pushState(null, '', '/');
    dispatchEvent(new PopStateEvent('popstate'));
  });
const onServer = (server: Awaited<ReturnType<typeof openMap>>) => openXmind(server.maps.get('map.xmind')!.bytes).sheets[0]!.rootTopic.children!.attached!;

test('an equation that is still being drawn is not lost by leaving the map', async () => {
  const server = await openMap(t('root', t('a')));
  await userEvent.click(topic('a'));
  act(() => field().focus());
  type('y^2');
  await goBack(); // before the pause is over
  await screen.findByRole('button', { name: 'New map' });
  await isDrawing('y^2');
  await finish('y^2');
  await waitFor(() => expect(latexIn(onServer(server)[0]!)).toEqual(['y^2']), { timeout: 3000 });
});

test('a title that is still being typed is not lost either', async () => {
  const server = await openMap(t('root', t('a')));
  await userEvent.click(topic('a'));
  act(() => field().focus());
  type('y^2');
  await isDrawing('y^2');
  await userEvent.click(topic('a'));
  await userEvent.keyboard('half');
  await goBack();
  await screen.findByRole('button', { name: 'New map' });
  await finish('y^2');
  await waitFor(() => expect(latexIn(onServer(server)[0]!)).toEqual(['y^2']), { timeout: 3000 });
  expect(onServer(server)[0]!.title).toBe('half');
});

test('while it is being drawn, the map is not called saved, and closing the tab asks', async () => {
  await openMap(t('root', t('a')));
  await userEvent.click(topic('a'));
  act(() => field().focus());
  expect(status()).toBe('Saved');
  type('z');
  const closing = new Event('beforeunload', { cancelable: true });
  act(() => void window.dispatchEvent(closing)); // before the pause is over
  expect(closing.defaultPrevented).toBe(true);
  expect(drawing.has('z')).toBe(true);
  expect(status()).toBe('Saving…');
  await fail('z', 'No');
  await waitFor(() => expect(status()).toBe('Saved'));
});

test('a mistake does not move on to the topic that takes the place of a deleted one', async () => {
  await openMap(t('root', { ...t('a'), id: 'a' }, { ...t('b'), id: 'b' }));
  await userEvent.click(topic('a'));
  act(() => field().focus());
  type('\\frac{a');
  await isDrawing('\\frac{a');
  await fail('\\frac{a', 'Missing close brace');
  await userEvent.click(topic('a'));
  expect(field().value).toBe('\\frac{a');
  await userEvent.keyboard('{Delete}');
  await waitFor(() => expect(topic('b')).toHaveAttribute('aria-selected', 'true'));
  expect(field().value).toBe('');
  expect(panel().queryByText('Missing close brace')).toBeNull();
});
