import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { openXmind, type Topic, type Workbook } from '@mindmap/core';
import { strFromU8 } from 'fflate';
import { buildXmind, png } from '../../../packages/core/test/helpers.ts';
import { CLIP_TYPE } from '../src/clipboard.ts';
import * as files from '../src/files.ts';
import { openFile, openMap, selected, t, titles, topic } from './helpers.tsx';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const panel = () => within(screen.getByRole('complementary', { name: 'Topic options' }));
const canvas = () => document.querySelector('.canvas')!;
const picture = (name = 'p.png') => new File([png(640, 480) as Uint8Array<ArrayBuffer>], name, { type: 'image/png' });
const file = (name: string, text = 'hello') => new File([text], name);
const drop = (target: Element, ...dropped: File[]) => fireEvent.drop(target, { dataTransfer: { files: dropped, types: ['Files'] }, clientX: 30, clientY: 40 });
const field = () => screen.getByRole('textbox', { name: 'Topic text' });
/** jsdom has no DataTransfer. */
function clipboard(contents: Record<string, string> = {}, pasted: File[] = []) {
  const data = new Map(Object.entries(contents));
  return { files: pasted, types: [...data.keys()], getData: (type: string) => data.get(type) ?? '', setData: (type: string, value: string) => void data.set(type, value) };
}

async function saved(): Promise<Workbook> {
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  const [bytes] = download.mock.lastCall!;
  download.mockRestore();
  return openXmind(bytes);
}
const root = async () => (await saved()).sheets[0]!.rootTopic;
const resources = ({ entries }: Workbook) => Object.keys(entries).filter(name => name.startsWith('resources/'));

test('a dropped picture goes on the topic under the pointer', async () => {
  await openMap(t('root', t('a'), t('b')));
  drop(topic('b'), picture());
  await waitFor(() => expect(topic('b').querySelector('image')).not.toBeNull());
  expect(selected()).toEqual(['b']);
  const map = await saved();
  expect(map.sheets[0]!.rootTopic.children!.attached![1]).toMatchObject({ title: 'b', image: { width: 320, height: 240 } });
  expect(resources(map)).toHaveLength(1);
});

test('a picture dropped on the empty map floats, and one that is pasted goes on the selected topic', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a')));
  drop(canvas(), picture());
  await waitFor(() => expect(titles()).toHaveLength(3));
  expect((await root()).children!.detached![0]).toMatchObject({ title: '', position: expect.anything(), image: { width: 320 } });
  await user.click(topic('a'));
  fireEvent.paste(field(), { clipboardData: clipboard({}, [picture()]) });
  await waitFor(() => expect(topic('a').querySelector('image')).not.toBeNull());
  await user.keyboard('{Escape}');
  fireEvent.paste(field(), { clipboardData: clipboard({}, [picture()]) });
  await waitFor(() => expect(titles()).toHaveLength(4));
  expect((await root()).children!.detached).toHaveLength(2);
});

test('other files become subtopics or float, and several pictures stay apart', async () => {
  await openMap(t('root', t('a')));
  drop(topic('a'), file('one.txt'), picture());
  await waitFor(() => expect(titles()).toEqual(['root', 'a', 'one.txt', '']));
  drop(canvas(), file('two.txt'));
  await waitFor(() => expect(titles()).toContain('two.txt'));
  const { children } = await root();
  expect(children!.attached![0]!.children!.attached![0]).toMatchObject({ title: 'one.txt', href: expect.stringMatching(/^xap:resources\/.+\.txt$/) });
  expect(children!.detached![0]).toMatchObject({ title: 'two.txt' });
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(titles()).toEqual(['root', 'a']); // one step for all that was dropped at once
  expect(resources(await saved())).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
  expect(resources(await saved())).toHaveLength(2);
});

test('while one branch is shown, files dropped beside it go beneath its topic', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a', t('a0')), t('b')));
  await user.click(topic('a'));
  await user.click(screen.getByRole('button', { name: 'Show branch only' }));
  drop(canvas(), picture());
  await waitFor(() => expect(titles()).toEqual(['a', 'a0', '']));
});

test('text on the clipboard wins over a picture of it, but not when it only names the files', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a')));
  await user.click(topic('a'));
  fireEvent.paste(field(), { clipboardData: clipboard({ 'text/plain': 'cell' }, [picture()]) });
  expect(titles()).toEqual(['root', 'a', 'cell']);
  await user.click(topic('a'));
  fireEvent.paste(field(), { clipboardData: clipboard({ 'text/plain': '/home/me/my notes.txt\n' }, [file('my notes.txt')]) });
  await waitFor(() => expect(titles()).toEqual(['root', 'a', 'cell', 'my notes.txt']));
});

test('files that are too large or cannot be read are named, and the others added', async () => {
  await openMap(t('root', t('a')));
  const film = file('film.mp4');
  Object.defineProperty(film, 'size', { value: 100_000_001 });
  const folder = file('folder');
  folder.arrayBuffer = async () => Promise.reject(new DOMException('', 'NotFoundError'));
  drop(topic('a'), film, folder, file('ok.txt'));
  const message = await screen.findByText(/“film.mp4” is larger than 100 MB and was not added\./);
  expect(message).toHaveTextContent('“folder” could not be read and was not added.');
  expect(titles()).toEqual(['root', 'a', 'ok.txt']);
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByText(/film.mp4/)).toBeNull();
});

test('files find their topic again if the map changed while they were read', async () => {
  const user = userEvent.setup();
  await openMap({ title: 'root', children: { attached: [{ id: '1', title: 'a' }, { id: '2', title: 'b' }] } });
  const slow = file('slow.txt');
  let finish = (_: ArrayBuffer) => {};
  slow.arrayBuffer = () => new Promise(resolve => (finish = resolve));
  drop(topic('b'), slow);
  await user.click(topic('a'));
  await user.keyboard('{Delete}');
  finish(new ArrayBuffer(3));
  await waitFor(() => expect(titles()).toEqual(['root', 'b', 'slow.txt']));
  expect((await root()).children!.attached![0]!.children!.attached![0]).toMatchObject({ title: 'slow.txt' });
});

test('the panel adds, replaces, resizes and removes a picture', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a')));
  await user.click(topic('a'));
  await user.upload(panel().getByLabelText('Picture file'), picture());
  await waitFor(() => expect(panel().getByLabelText('Width')).toHaveValue(320));
  await user.clear(panel().getByLabelText('Width'));
  await user.type(panel().getByLabelText('Width'), '100{Enter}');
  expect((await root()).children!.attached![0]).toMatchObject({ image: { width: 100, height: 75 } });
  await user.click(panel().getByRole('button', { name: 'Remove picture' }));
  expect(topic('a').querySelector('image')).toBeNull();
  expect(resources(await saved())).toEqual([]);
  await user.keyboard('{Control>}z{/Control}');
  expect(resources(await saved())).toHaveLength(1);
  fireEvent.change(panel().getByLabelText('Picture file'), { target: { files: [file('x.txt')] } });
  expect(await screen.findByText('“x.txt” is not a picture that can be shown here.')).toBeVisible();
});

test('files are attached from the panel, and saved from the panel or the paper clip', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a')));
  await user.click(topic('a'));
  await user.upload(panel().getByLabelText('Files to attach'), [file('page.html', '<b>x</b>'), picture('photo.png')]);
  await waitFor(() => expect(titles()).toEqual(['root', 'a', 'page.html', 'photo.png']));
  expect(topic('photo.png').querySelector('image')).toBeNull(); // attached, not shown
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  await user.click(within(topic('page.html') as unknown as HTMLElement).getByRole('button', { name: 'Save the file page.html' }));
  expect(strFromU8(download.mock.lastCall![0])).toBe('<b>x</b>');
  expect(download.mock.lastCall![1]).toBe('page.html');
  await user.click(topic('photo.png'));
  await user.click(panel().getByRole('button', { name: 'Save photo.png' }));
  expect(download).toHaveBeenLastCalledWith(expect.anything(), 'photo.png');
});

test('says so if an attached file is missing', async () => {
  const user = userEvent.setup();
  await openMap(t('root', { title: 'a.pdf', href: 'xap:resources/1.pdf' }));
  await user.click(within(topic('a.pdf') as unknown as HTMLElement).getByRole('button', { name: 'Save the file a.pdf' }));
  expect(screen.getByText('The file “a.pdf” is missing in this map.')).toBeVisible();
});

test('a large attachment can be copied within the tab, and another tab says which file is missing', async () => {
  const user = userEvent.setup();
  const film: Topic = { title: 'film.mp4', href: 'xap:resources/1.mp4' };
  const bytes = buildXmind([{ rootTopic: t('root', film, { title: 'big', image: { src: 'xap:resources/2.png' } }, t('b')) }], {
    'resources/1.mp4': new Uint8Array(11_000_000),
    'resources/2.png': new Uint8Array(11_000_000),
  });
  openFile('map.xmind', bytes);
  await screen.findByRole('tree');
  await user.click(topic('film.mp4'));
  await user.keyboard('{Shift>}');
  await user.click(topic('big'));
  await user.keyboard('{/Shift}');
  const data = clipboard();
  fireEvent.cut(field(), { clipboardData: data });
  expect(resources(await saved())).toEqual([]);
  await user.click(topic('b'));
  fireEvent.paste(field(), { clipboardData: data });
  expect(titles()).toEqual(['root', 'b', 'film.mp4', 'big']);
  expect(resources(await saved())).toHaveLength(2);

  // Another tab would not know this copy.
  const other = clipboard({ [CLIP_TYPE]: data.getData(CLIP_TYPE).replace(/"id":"[^"]+"/, '"id":"unknown"') });
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await user.click(topic('b'));
  fireEvent.paste(field(), { clipboardData: other });
  expect(screen.getByText('Too large to copy: film.mp4 and 1 picture. Open the original map to get what is missing.')).toBeVisible();
});

test('parts of the panel can be folded, and stay so', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a')));
  await user.click(topic('a'));
  const toggle = () => panel().getByRole('button', { name: 'Picture and files section' });
  expect(toggle()).toHaveAttribute('aria-expanded', 'true');
  await user.click(toggle());
  expect(panel().queryByRole('button', { name: 'Attach files…' })).toBeNull();
  expect(JSON.parse(localStorage.getItem('sections')!)).toEqual(['equation', 'files']);
  await user.click(panel().getByRole('button', { name: 'Highlight section' }));
  Element.prototype.scrollIntoView = () => {}; // jsdom does not scroll
  await user.click(screen.getByRole('button', { name: 'Highlight' })); // asks for it, so it opens
  expect(panel().getByRole('button', { name: 'Highlight section' })).toHaveAttribute('aria-expanded', 'true');
});
