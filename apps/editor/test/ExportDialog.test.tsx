import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { strFromU8, strToU8, unzipSync } from 'fflate';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openXmind, type Topic } from '@mindmap/core';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import * as fonts from '../src/export/fonts.ts';
import * as pdf from '../src/export/pdf.ts';
import * as png from '../src/export/png.ts';
import * as files from '../src/files.ts';
import { openFile, t, topic } from './helpers.tsx';

let downloads: { name: string; bytes: Uint8Array }[];
/** Pictures are made one at a time; each entry finishes one. */
let making: { scale: number; svg: string; finish: () => void }[];
let isManual: boolean;
/** The widest picture, in pixels, that the pretended browser can make. */
let widest: number;

beforeEach(() => {
  [downloads, making, isManual, widest] = [[], [], false, 1e6];
  vi.spyOn(files, 'download').mockImplementation((bytes, name) => void downloads.push({ name, bytes }));
  vi.spyOn(png, 'canMake').mockImplementation((w, _h, scale) => w * scale <= widest);
  vi.spyOn(png, 'largestScale').mockImplementation((w, _h, below) => [3, 2, 1, 0.5, 0.25].find(s => s < below && w * s <= widest) ?? null);
  vi.spyOn(png, 'toPng').mockImplementation(async ({ svg }, scale) => {
    await new Promise<void>(finish => {
      making.push({ scale, svg, finish });
      if (!isManual) finish();
    });
    return strToU8(`${scale}x ${svg}`);
  });
});
afterEach(() => vi.restoreAllMocks());

const labeled = (title: string, ...attached: Topic[]): Topic => ({ ...t(title, ...attached), labels: ['x'] });
const root = () => t('root', labeled('Sales', t('s1')), t('Finance', t('f1'), t('f2')), t('a/b'));
const SHEETS = () => [
  { id: '1', title: 'One', rootTopic: root() },
  { id: '2', title: 'Two', rootTopic: t('second', t('c')) },
];

async function openExport(sheets: object[] = SHEETS(), before: (user: ReturnType<typeof userEvent.setup>) => Promise<void> = async () => {}) {
  const user = userEvent.setup();
  openFile('Home server.xmind', buildXmind(sheets));
  await screen.findByRole('tree');
  await before(user);
  await user.click(screen.getByRole('button', { name: 'Export' }));
  return user;
}
const dialog = () => within(screen.getByRole('dialog', { name: 'Export' }));
const radio = (name: string | RegExp) => dialog().getByRole('radio', { name });
const box = (name: string) => dialog().queryByRole('checkbox', { name });
const go = (user: ReturnType<typeof userEvent.setup>) => user.click(dialog().getByRole('button', { name: 'Export' }));
const arrived = () => waitFor(() => expect(downloads).toHaveLength(1));
const inZip = () => unzipSync(downloads[0]!.bytes);

test('offers what there is to export', async () => {
  const user = await openExport();
  expect(radio('This sheet')).toBeChecked();
  expect(radio('Selected topics')).toBeDisabled();
  expect(radio('One file per main branch (3)')).toBeEnabled();
  expect(radio('All sheets (2)')).toBeEnabled();
  expect(radio('PNG')).toBeChecked();
  expect(radio('2x')).toBeChecked();
  expect(dialog().getByText(/^[\d,]+ × [\d,]+ pixels$/)).toBeVisible();
  expect(box('Transparent background')).not.toBeChecked();
  expect(box('Keep highlight')).toBeNull();

  await user.click(radio('SVG'));
  expect(dialog().queryByRole('radio', { name: '2x' })).toBeNull();
  expect(box('Transparent background')).toBeVisible();
  await user.click(radio('PDF'));
  expect(dialog().queryByRole('radio', { name: '2x' })).toBeNull();
  expect(box('Transparent background')).toBeNull();
  await user.click(radio('Markdown'));
  expect(box('Transparent background')).toBeNull();
  await user.click(radio('.xmind'));
  expect(box('Transparent background')).toBeNull();
});

test('a map without branches has none to export, and floating topics are mentioned', async () => {
  const alone = { title: 'One', rootTopic: { title: 'root', children: { detached: [{ title: 'f', position: { x: 0, y: 300 } }] } } };
  await openExport([alone]);
  expect(radio('One file per main branch')).toBeDisabled();
  expect(dialog().queryByText(/floating/i)).toBeNull();
});

test('says that floating topics are in none of the files for main branches', async () => {
  const rootTopic = { ...root(), children: { ...root().children, detached: [{ title: 'f', position: { x: 0, y: 300 } }] } };
  const user = await openExport([{ title: 'One', rootTopic }]);
  await user.click(radio(/^One file per main branch/));
  expect(dialog().getByText(/floating topics/i)).toBeVisible();
});

test('while one branch is shown, that is what gets exported', async () => {
  const user = await openExport(SHEETS(), async user => {
    await user.click(topic('Finance'));
    await user.click(screen.getByRole('button', { name: 'Show branch only' }));
  });
  expect(radio('This branch')).toBeChecked();
  expect(dialog().queryByRole('radio', { name: /main branch|All sheets/ })).toBeNull();
  expect(radio('Selected topics (1 file)')).toBeEnabled();
  await user.click(radio('Markdown'));
  await go(user);
  await arrived();
  expect(downloads[0]!.name).toBe('Finance.md');
  expect(strFromU8(downloads[0]!.bytes)).toBe('# Finance\n\n## f1\n\n## f2\n');
});

test('one file comes as itself, in the size asked for', async () => {
  const user = await openExport();
  await user.click(radio('3x'));
  await user.click(box('Transparent background')!);
  await go(user);
  await arrived();
  expect(downloads[0]!.name).toBe('Home server.png');
  expect(strFromU8(downloads[0]!.bytes)).toMatch(/^3x <svg/);
  expect(making[0]!.svg).not.toMatch(/viewBox="[^"]*"><rect/); // the background would come first
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('several files come as one zip', async () => {
  const user = await openExport();
  await user.click(radio(/^One file per main branch/));
  await go(user);
  await arrived();
  expect(downloads[0]!.name).toBe('Home server.zip');
  expect(Object.keys(inZip())).toEqual(['Sales.png', 'Finance.png', 'a b.png']);
  expect(strFromU8(inZip()['Finance.png']!)).toContain('>f2</tspan>');
  expect(strFromU8(inZip()['Finance.png']!)).not.toContain('>Sales</tspan>');
});

test('selected topics are cut out of the map', async () => {
  const user = await openExport(SHEETS(), async user => {
    await user.click(topic('Sales'));
    await user.keyboard('{Control>}');
    await user.click(topic('f2'));
    await user.keyboard('{/Control}');
  });
  await user.click(radio('Selected topics (2 files)'));
  await user.click(radio('SVG'));
  await go(user);
  await arrived();
  expect(Object.keys(inZip())).toEqual(['Sales.svg', 'f2.svg']);
  const titles = (name: string) => [...strFromU8(inZip()[name]!).matchAll(/>([^<>]+)<\/tspan>/g)].map(match => match[1]);
  expect(titles('Sales.svg')).toEqual(['Sales', 's1']);
  expect(titles('f2.svg')).toEqual(['f2']);
});

test('shows how far it is, and Cancel stops it', async () => {
  isManual = true;
  const user = await openExport();
  await user.click(radio(/^One file per main branch/));
  await go(user);
  expect(await dialog().findByText('1 of 3')).toBeVisible();
  await waitFor(() => expect(making).toHaveLength(1));
  making[0]!.finish();
  expect(await dialog().findByText('2 of 3')).toBeVisible();
  await waitFor(() => expect(making).toHaveLength(2));
  await user.click(dialog().getByRole('button', { name: 'Cancel' }));
  making[1]!.finish();
  await waitFor(() => expect(dialog().getByRole('button', { name: 'Export' })).toBeEnabled());
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(making).toHaveLength(2);
  expect(downloads).toEqual([]);
  await user.click(dialog().getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a map that is too large can be exported smaller or as SVG', async () => {
  const user = await openExport();
  const width = Number(/^([\d,]+)/.exec(dialog().getByText(/pixels$/).textContent)![1]!.replaceAll(',', '')) / 2;
  widest = width * 2;
  await user.click(radio('3x'));
  await go(user);
  expect(await dialog().findByRole('alert')).toHaveTextContent('This map is too large for a 3x picture in this browser. 2x works.');
  expect(downloads).toEqual([]);
  expect(making).toEqual([]);
  await user.click(dialog().getByRole('button', { name: 'Use 2x' }));
  await arrived();
  expect(making.map(({ scale }) => scale)).toEqual([2]);
});

test('of several files the first that is too large is named, and the size offered works for all', async () => {
  const long = (n: number) => 'word '.repeat(n).trim();
  const user = await openExport([{ title: 'One', rootTopic: t('root', t('small'), t('wide', t(long(8))), t('wider', t(long(8), t(long(8), t(long(8)))))) }]);
  widest = 900;
  await user.click(radio(/^One file per main branch/));
  await user.click(radio('3x'));
  await go(user);
  const alert = await dialog().findByRole('alert');
  expect(alert).toHaveTextContent(/^“wide” is too large for a 3x picture in this browser\. (1|0\.5)x works/);
  expect(making).toEqual([]);
  await user.click(dialog().getByRole('button', { name: 'Use SVG' }));
  await arrived();
  expect(Object.keys(inZip())).toEqual(['small.svg', 'wide.svg', 'wider.svg']);
});

test('if no size works there is still SVG', async () => {
  widest = 0;
  const user = await openExport();
  await go(user);
  expect(await dialog().findByRole('alert')).toHaveTextContent('This map is too large for a picture in this browser.');
  expect(dialog().queryByRole('button', { name: /^Use \d/ })).toBeNull();
  expect(dialog().getByRole('button', { name: 'Use SVG' })).toBeVisible();
});

test('a browser that runs out of memory halfway offers a smaller size too', async () => {
  vi.mocked(png.toPng).mockRejectedValueOnce(new png.TooLarge());
  const user = await openExport();
  await go(user);
  expect(await dialog().findByRole('alert')).toHaveTextContent('This map is too large for a 2x picture in this browser. 1x works.');
});

test('any other failure is reported, and the window stays', async () => {
  vi.mocked(png.toPng).mockRejectedValueOnce(new RangeError('Array buffer allocation failed'));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const user = await openExport();
  await go(user);
  expect(await dialog().findByRole('alert')).toHaveTextContent('That did not work. The browser may be short of memory. Try fewer files, or a smaller size.');
  expect(downloads).toEqual([]);
  await go(user);
  await arrived();
});

test('the highlight is kept if wanted, on sheets that have a match', async () => {
  const highlighting = async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'x, 1 topic' }));
  const user = await openExport(SHEETS(), highlighting);
  expect(box('Keep highlight')).toBeChecked();
  await user.click(radio(/^All sheets/));
  await user.click(radio('SVG'));
  await go(user);
  await arrived();
  expect(strFromU8(inZip()['One.svg']!)).toContain('opacity="0.2"');
  expect(strFromU8(inZip()['Two.svg']!)).not.toContain('opacity="0.2"');

  downloads = [];
  await user.click(screen.getByRole('button', { name: 'Export' }));
  await user.click(radio('SVG'));
  await user.click(box('Keep highlight')!);
  await go(user);
  await arrived();
  expect(strFromU8(downloads[0]!.bytes)).not.toContain('opacity="0.2"');
});

test('a title that is still being typed is exported', async () => {
  const user = await openExport(SHEETS(), async user => {
    await user.click(topic('Finance'));
    await user.keyboard('Money');
  });
  await user.click(radio('Markdown'));
  await go(user);
  await arrived();
  expect(strFromU8(downloads[0]!.bytes)).toContain('## Money\n');
});

test('all sheets as .xmind are the whole file', async () => {
  const user = await openExport();
  await user.click(radio(/^All sheets/));
  await user.click(radio('.xmind'));
  await go(user);
  await arrived();
  expect(downloads[0]!.name).toBe('Home server.xmind');
  expect(openXmind(downloads[0]!.bytes).sheets.map(({ title }) => title)).toEqual(['One', 'Two']);
});

const OLD = { 'Thumbnails/thumbnail.png': strToU8('old'), 'resources/a.bin': strToU8('data'), 'manifest.json': strToU8('{ "file-entries": {"Thumbnails/thumbnail.png":{}} }') };

test('downloads and .xmind files get a new preview picture, and nothing else changes', async () => {
  const user = userEvent.setup();
  const bytes = buildXmind(SHEETS(), OLD);
  openFile('Home server.xmind', bytes);
  await screen.findByRole('tree');
  await user.click(screen.getByRole('button', { name: 'Download' }));
  await arrived();
  const [before, after] = [unzipSync(bytes), inZip()];
  expect(strFromU8(after['Thumbnails/thumbnail.png']!)).toMatch(/^(1|0\.\d+)x <svg/);
  expect({ ...after, 'Thumbnails/thumbnail.png': null }).toEqual({ ...before, 'Thumbnails/thumbnail.png': null });
});

test('a map without a list of a preview gets one', async () => {
  const user = await openExport([SHEETS()[0]!]);
  await user.click(radio('.xmind'));
  await go(user);
  await arrived();
  expect(inZip()).toHaveProperty(['Thumbnails/thumbnail.png']);
});

test('without a new preview picture the file keeps the old one', async () => {
  vi.mocked(png.toPng).mockRejectedValue(new png.TooLarge());
  openFile('Home server.xmind', buildXmind(SHEETS(), OLD));
  await screen.findByRole('tree');
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await arrived();
  expect(strFromU8(inZip()['Thumbnails/thumbnail.png']!)).toBe('old');
});

test('only a font that cannot be loaded is blamed on the connection', async () => {
  vi.spyOn(fonts, 'fontCss').mockRejectedValueOnce(new fonts.NoFont());
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const user = await openExport();
  await go(user);
  expect(await dialog().findByRole('alert')).toHaveTextContent('That did not work. Check the connection and try again.');
});

test('a selected topic without a match is not faded entirely', async () => {
  const user = await openExport(SHEETS(), async user => {
    await user.click(screen.getByRole('button', { name: 'x, 1 topic' }));
    await user.click(topic('Finance'));
  });
  await user.click(radio('Selected topics (1 file)'));
  await user.click(radio('SVG'));
  await go(user);
  await arrived();
  expect(strFromU8(downloads[0]!.bytes)).not.toContain('opacity="0.2"');
});

test('names the topics that are in no branch', async () => {
  const sheet = (more: Topic) => ({ id: '1', title: 'One', rootTopic: { ...root(), ...more, children: { ...root().children, ...more.children } } });
  const summary = { summaries: [{ id: 's', range: '(0,1)', topicId: 'both' }] };
  const both = { ...t('Both'), id: 'both' };
  const user = await openExport([sheet({ ...summary, children: { summary: [both], callout: [t('Look')] } })]);
  const hint = () => dialog().queryByText(/belong to no branch/)?.textContent;
  expect(hint()).toBeUndefined();
  await user.click(radio('One file per main branch (3)'));
  expect(hint()).toBe('Summaries of main branches and callouts of the central topic belong to no branch, so they are in none of the files.');
});

test('a branch as Markdown has its summaries', async () => {
  const sales: Topic = { ...t('Sales', t('s1')), summaries: [{ id: 's', range: '(0,0)', topicId: 'sum' }] } as Topic;
  sales.children!.summary = [{ ...t('Sum'), id: 'sum' }];
  const user = await openExport([{ id: '1', title: 'One', rootTopic: t('root', sales, t('b')) }]);
  await user.click(radio('One file per main branch (2)'));
  await user.click(radio('Markdown'));
  await go(user);
  await arrived();
  expect(strFromU8(inZip()['Sales.md']!)).toBe('# Sales\n\n- *Summary of "s1":* Sum\n\n## s1\n');
});

/** Stands in for the PDF writer, which needs a real browser. Each page is finished by hand. */
function pretendPdf() {
  const made: { roots: string[]; faded: boolean[]; title: string; pages: number }[] = [];
  const next: (() => void)[] = [];
  vi.spyOn(pdf, 'toPdf').mockImplementation(async (pages, title, _pictures, onPage) => {
    const file = { roots: pages.map(({ scene }) => scene.root), faded: pages.map(({ faded }) => faded !== null), title, pages: 0 };
    made.push(file);
    for (const i of pages.keys()) {
      await onPage(i + 1);
      file.pages++;
      if (isManual) await new Promise<void>(finish => next.push(finish));
    }
    return strToU8('%PDF');
  });
  const finishPage = async () => {
    await waitFor(() => expect(next).toHaveLength(1));
    next.pop()!();
  };
  return { made, finishPage };
}

test('several pieces become one PDF with a page each', async () => {
  const { made } = pretendPdf();
  const user = await openExport(SHEETS(), async user => {
    await user.click(topic('Sales'));
    await user.keyboard('{Control>}');
    await user.click(topic('f2'));
    await user.keyboard('{/Control}');
  });
  await user.click(radio('PDF'));
  expect(radio('Selected topics (1 file with 2 pages)')).toBeEnabled();
  expect(radio('All sheets (2)')).toBeEnabled();
  await user.click(radio('One page per main branch (3)'));
  await go(user);
  await arrived();
  expect(downloads[0]!.name).toBe('Home server.pdf');
  expect(made).toEqual([{ roots: ['r.0', 'r.1', 'r.2'], faded: [false, false, false], title: 'Home server', pages: 3 }]);
});

test('one topic as PDF has its own name', async () => {
  const { made } = pretendPdf();
  const user = await openExport(SHEETS(), async user => {
    await user.click(screen.getByRole('button', { name: 'x, 1 topic' }));
    await user.click(topic('Sales'));
  });
  await user.click(radio('PDF'));
  expect(box('Keep highlight')).toBeChecked();
  await user.click(radio('Selected topics (1 file)'));
  await go(user);
  await arrived();
  expect(downloads[0]!.name).toBe('Sales.pdf');
  expect(made).toEqual([{ roots: ['r'], faded: [true], title: 'Sales', pages: 1 }]);
});

test('Cancel stops a PDF between two pages', async () => {
  isManual = true;
  const { made, finishPage } = pretendPdf();
  const user = await openExport();
  await user.click(radio('PDF'));
  await user.click(radio(/^One page per main branch/));
  await go(user);
  expect(await dialog().findByText('1 of 3')).toBeVisible();
  await finishPage();
  expect(await dialog().findByText('2 of 3')).toBeVisible();
  await user.click(dialog().getByRole('button', { name: 'Cancel' }));
  await finishPage();
  await waitFor(() => expect(dialog().getByRole('button', { name: 'Export' })).toBeEnabled());
  expect(made[0]!.pages).toBe(2);
  expect(downloads).toEqual([]);
});

test('for a PDF, the topics in no branch are on none of the pages', async () => {
  const rootTopic = { ...root(), children: { ...root().children, detached: [{ title: 'f', position: { x: 0, y: 300 } }] } };
  const user = await openExport([{ title: 'One', rootTopic }]);
  await user.click(radio('PDF'));
  await user.click(radio(/^One page per main branch/));
  expect(dialog().getByText('Floating topics belong to no branch, so they are on none of the pages.')).toBeVisible();
});
