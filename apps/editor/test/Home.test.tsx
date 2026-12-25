import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openXmind } from '@mindmap/core';
import { expect, test, vi } from 'vitest';
import { buildXmind, fixture } from '../../../packages/core/test/helpers.ts';
import { describeTime } from '../src/MapCard.tsx';
import { ServerError } from '../src/server.ts';
import { fakeServer, type FakeServer } from './fakeServer.ts';
import { fileOf, start, startWith, t } from './helpers.tsx';

const user = userEvent.setup();
const map = buildXmind([{ rootTopic: { title: 'root' } }]);
const names = () => screen.queryAllByRole('listitem').map(item => within(item).getByRole('link').textContent);
const cards = () => [...document.querySelectorAll('.card-name')].map(name => name.textContent);
const button = (name: string) => screen.getByRole('button', { name });

async function choose(what: string, item: string) {
  await user.click(await screen.findByRole('button', { name: `Options for ${what}` }));
  await user.click(screen.getByRole('menuitem', { name: item }));
}
async function startWithMaps(...paths: string[]): Promise<FakeServer> {
  const server = start();
  paths.forEach((path, i) => server.put(path, map, new Date(2026, 0, i + 1).getTime()));
  await waitFor(() => expect(names().length).toBeGreaterThan(0));
  return server;
}

test('shows the maps and folders here, last changed first', async () => {
  await startWithMaps('Old.xmind', 'Work/Deep/Far.xmind', 'New.xmind', 'Home/x.xmind');
  expect(names().slice(0, 2)).toEqual(['Home', 'Work']);
  expect(cards()).toEqual(['New', 'Old']);
  expect(screen.getByRole('link', { name: /^New/ })).toHaveAttribute('href', '/map/New');
  expect(document.querySelector('img')).toHaveAttribute('src', expect.stringMatching(/^\/api\/thumbnail\?path=New.xmind&v=\d+-\d+$/));
  await user.click(screen.getByRole('link', { name: 'Work' }));
  expect(location.pathname).toBe('/folder/Work');
  await user.click(screen.getByRole('link', { name: 'Deep' }));
  expect(cards()).toEqual(['Far']);
  await user.click(within(screen.getByRole('navigation', { name: 'Folders above' })).getByRole('link', { name: 'Maps' }));
  expect(cards()).toEqual(['New', 'Old']);
});

test('shows a card without a picture when there is none', async () => {
  await startWithMaps('Plan.xmind');
  fireEvent.error(document.querySelector('img')!);
  expect(screen.getByText('No preview')).toBeVisible();
});

test('finds maps in every folder, whatever the capitals and accents', async () => {
  await startWithMaps('Café.xmind', 'Work/cafe 2.xmind', 'Tea.xmind');
  await user.type(screen.getByRole('searchbox'), 'CAFE');
  expect(cards()).toEqual(['cafe 2', 'Café']);
  expect(screen.getByText(/Work ·/)).toBeVisible();
  await user.type(screen.getByRole('searchbox'), 'x');
  expect(screen.queryByText(/^Nothing found/)).toBeNull(); // not before the maps have been looked into
  expect(await screen.findByText('Nothing found for “CAFEx”.')).toBeVisible();
  await user.clear(screen.getByRole('searchbox'));
  expect(cards()).toEqual(['Tea', 'Café']);
});

test('a new map opens at once', async () => {
  const server = start({ 'Plan.xmind': map });
  await user.click(await screen.findByRole('button', { name: 'New map' }));
  await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus());
  await user.keyboard('Plan{Enter}');
  expect(await screen.findByRole('treeitem')).toHaveTextContent('Plan');
  expect(location.pathname).toBe('/map/Plan%202'); // the name was taken
  expect(openXmind(server.maps.get('Plan 2.xmind')!.bytes).sheets[0]!.rootTopic.title).toBe('Plan');
});

test('makes folders, and says when a name is taken', async () => {
  await startWithMaps('Work/Plan.xmind');
  await user.click(button('New folder'));
  await user.keyboard('Work{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('The name “Work” is taken here.');
  await user.clear(screen.getByLabelText('Name'));
  await user.type(screen.getByLabelText('Name'), 'Home{Enter}');
  await waitFor(() => expect(names()).toEqual(['Home', 'Work']));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('renames maps and folders', async () => {
  const server = await startWithMaps('Work/Plan.XMIND');
  await choose('Work', 'Rename');
  expect(screen.getByLabelText('Name')).toHaveValue('Work');
  await user.keyboard('Job{Enter}');
  await user.click(await screen.findByRole('link', { name: 'Job' }));
  await choose('Plan', 'Rename');
  await user.keyboard('.x{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('“.x” cannot be used as a name.');
  await user.clear(screen.getByLabelText('Name'));
  await user.keyboard('Idea{Enter}');
  await waitFor(() => expect(cards()).toEqual(['Idea']));
  expect([...server.maps.keys()]).toEqual(['Job/Idea.XMIND']);
});

test('moves maps and folders, but no folder into itself', async () => {
  const server = await startWithMaps('Plan.xmind', 'Work/Deep/x.xmind', 'Home/y.xmind');
  const folders = () => screen.getAllByRole('option').map(option => option.textContent);
  await choose('Work', 'Move');
  expect(folders()).toEqual(['Maps', 'Home']);
  await user.click(button('Cancel'));
  await choose('Plan', 'Move');
  expect(folders()).toEqual(['Maps', 'Home', 'Work', 'Work / Deep']);
  await user.selectOptions(screen.getByLabelText('To folder'), 'Work / Deep');
  await user.click(button('Move'));
  await waitFor(() => expect(cards()).toEqual([]));
  expect(server.maps.has('Work/Deep/Plan.xmind')).toBe(true);
});

test('duplicates', async () => {
  await startWithMaps('Plan.xmind');
  await choose('Plan', 'Duplicate');
  await waitFor(() => expect(cards()).toEqual(['Plan copy', 'Plan']));
});

test('asks before deleting', async () => {
  const server = await startWithMaps('Plan.xmind', 'Work/a.xmind', 'Work/Deep/b.xmind');
  await choose('Plan', 'Delete');
  expect(screen.getByRole('dialog', { name: 'Delete Plan?' })).toHaveTextContent('It goes to the trash, and can be put back from there.');
  await user.click(button('Cancel'));
  expect(server.maps.has('Plan.xmind')).toBe(true);
  await choose('Work', 'Delete');
  expect(screen.getByRole('dialog')).toHaveTextContent('The folder and the 2 maps in it go to the trash');
  await user.click(button('Delete'));
  await waitFor(() => expect(names()).toHaveLength(1));
  expect([...server.maps.keys()]).toEqual(['Plan.xmind']);
});

test('uploads what can be opened, and says why the rest was left out', async () => {
  const server = await startWithMaps('Work/Plan.xmind');
  await user.click(screen.getByRole('link', { name: 'Work' }));
  const files = [fileOf('Plan.xmind', map), fileOf('old.xmind', fixture('xmind-8')), fileOf('Idea.xmind', map)];
  await user.upload(screen.getByLabelText('Upload maps'), files);
  expect(await screen.findByRole('alert')).toHaveTextContent('old.xmind was made with XMind 8 or earlier');
  await waitFor(() => expect(cards().sort()).toEqual(['Idea', 'Plan', 'Plan 2']));
  fireEvent.drop(screen.getByRole('main'), { dataTransfer: { files: [fileOf('Dropped.xmind', map)] } });
  await waitFor(() => expect(server.maps.has('Work/Dropped.xmind')).toBe(true));
});

test('says when the server cannot be reached, and when something is gone', async () => {
  const server = await startWithMaps('Plan.xmind');
  server.maps.clear();
  await choose('Plan', 'Duplicate');
  expect(await screen.findByRole('alert')).toHaveTextContent('Plan is no longer there.');
  server.trouble = 'offline';
  await user.click(button('New folder'));
  await user.keyboard('x{Enter}');
  const dialog = screen.getByRole('dialog');
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('The server cannot be reached.');
});

test('signs out', async () => {
  await startWithMaps('Plan.xmind');
  await user.click(button('More'));
  await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));
  expect(await screen.findByLabelText('Password')).toBeVisible();
  expect(cards()).toEqual([]);
});

test('an empty home page says what to do', async () => {
  start();
  expect(await screen.findByText('No maps here yet. Make a new one, or drop .xmind files here.')).toBeVisible();
});

test('times are easy to read', () => {
  const now = new Date(2026, 11, 23, 15, 0);
  expect(describeTime(new Date(2026, 11, 23, 4, 5).getTime(), now)).toBe('Today, 04:05');
  expect(describeTime(new Date(2026, 11, 22, 23, 59).getTime(), now)).toBe('Yesterday');
  expect(describeTime(new Date(2026, 11, 3).getTime(), now)).toBe('3 Dec 2026');
});

test('a slash in a name is refused, since it would mean a folder', async () => {
  const server = await startWithMaps('Work/x.xmind', 'Plan.xmind');
  await choose('Plan', 'Rename');
  await user.clear(screen.getByLabelText('Name'));
  await user.type(screen.getByLabelText('Name'), 'Work/Plan{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('/');
  expect(server.maps.has('Plan.xmind')).toBe(true);
  await user.click(button('Cancel'));
  await user.click(button('New map'));
  await user.type(screen.getByLabelText('Name'), '9/11 notes{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('/');
  expect(server.maps.size).toBe(2);
});

test('says when a name is too long', async () => {
  await startWithMaps('Plan.xmind');
  await user.click(button('New folder'));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'é'.repeat(128) } });
  await user.type(screen.getByLabelText('Name'), '{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent(/^This name is too long\.$/);
});

const search = () => screen.getByRole<HTMLInputElement>('searchbox');
const garden = buildXmind([
  { title: 'Plan', rootTopic: { title: 'Garden' } },
  { title: 'Beds', rootTopic: t('Garden', t('Beds', { ...t('Site', { id: 'x', title: 'Near Berlin' } as never), id: 's' })) },
]);
const offers = buildXmind([{ rootTopic: t('Offers', { title: 'M\u00fcller', notes: { plain: { content: 'They moved to Berlin in May.' } } }, { title: 'Meier', labels: ['Berlin'] }) }]);
const results = () => within(screen.getByRole('list', { name: 'Topics' }));

test('topics are shown beneath the maps', async () => {
  start({ 'Berlin trip.xmind': map, 'Garden.xmind': garden, 'Work/Offers.xmind': offers });
  await user.type(await screen.findByRole('searchbox'), 'berlin');
  expect(cards()).toEqual(['Berlin trip']); // at once
  expect(screen.queryByRole('list', { name: 'Topics' })).toBeNull();
  await screen.findByRole('list', { name: 'Topics' });
  const links = results().getAllByRole('link');
  expect(links.map(link => link.getAttribute('href'))).toEqual(['/map/Garden?topic=x', '/map/Work/Offers?topic=r.1&sheet=1', '/map/Work/Offers?topic=r.0&sheet=1']);
  expect(links.map(link => link.textContent)).toEqual(['Near Berlin' + 'Garden \u203a Beds \u203a Beds \u203a Site', 'Meier' + 'Work/Offers' + 'Label: Berlin', 'M\u00fcller' + 'Work/Offers' + 'In the note: \u201cThey moved to Berlin in May.\u201d']);
});

test('the maps are searched once typing pauses, and from two characters on', async () => {
  const server = start({ 'Garden.xmind': garden });
  await user.type(await screen.findByRole('searchbox'), 'b');
  await new Promise(resolve => setTimeout(resolve, 400));
  await user.type(search(), 'erlin');
  await screen.findByRole('list', { name: 'Topics' });
  expect(server.calls.filter(call => call.startsWith('search'))).toEqual(['search berlin']);
  await user.clear(search());
  expect(screen.queryByRole('list', { name: 'Topics' })).toBeNull();
});

test('an older answer never replaces a newer one', async () => {
  const server = fakeServer({ 'Garden.xmind': garden });
  const now = server.search;
  let answerFirst = () => {};
  server.search = async text => {
    const answer = await now(text);
    if (text === 'site') await new Promise<void>(resolve => (answerFirst = resolve));
    return answer;
  };
  startWith(server);
  await user.type(await screen.findByRole('searchbox'), 'site');
  await waitFor(() => expect(server.calls).toContain('search site'));
  await user.clear(search());
  await user.type(search(), 'berlin');
  await screen.findByRole('list', { name: 'Topics' });
  answerFirst();
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(results().getAllByRole('link')).toHaveLength(1);
  expect(results().getByRole('link', { name: /Near Berlin/ })).toBeVisible();
});

test('the address keeps the search, so that going back leads to it', async () => {
  start({ 'Berlin trip.xmind': map, 'Work/Garden.xmind': garden });
  await user.click(await screen.findByRole('link', { name: 'Work' }));
  const entries = history.length;
  await user.type(search(), 'berlin');
  await waitFor(() => expect(location.pathname + location.search).toBe('/folder/Work?find=berlin'));
  expect(history.length).toBe(entries);
  await user.type(search(), ' trip');
  await user.click(screen.getByRole('link', { name: /^Berlin trip/ })); // before the pause is over
  expect(location.pathname).toBe('/map/Berlin%20trip');
  history.back();
  await waitFor(() => expect(search()).toHaveValue('berlin trip'));
  expect(location.search).toBe('?find=berlin+trip');
  await waitFor(() => expect(cards()).toEqual(['Berlin trip']));
  history.back();
  await waitFor(() => expect(search()).toHaveValue(''));
});

test('says what is missing from the results', async () => {
  const many = buildXmind([{ rootTopic: t('root', ...Array.from({ length: 60 }, (_, i) => t(`many ${i}`))) }]);
  const server = start({ 'Many.xmind': many, 'Work/Broken.xmind': new Uint8Array([1, 2, 3]) });
  await user.type(await screen.findByRole('searchbox'), 'many');
  await screen.findByRole('list', { name: 'Topics' });
  expect(results().getAllByRole('link')).toHaveLength(50);
  expect(screen.getByText('There are more. Type another word to find them.')).toBeVisible();
  expect(screen.getByText('These maps could not be read: Work/Broken')).toBeVisible();
  server.trouble = 'offline';
  await user.type(search(), ' 1');
  expect(await screen.findByText(/^The topics could not be searched\. The server cannot be reached/)).toBeVisible();
  await user.clear(search());
  await user.type(search(), 'many');
  expect(cards()).toEqual(['Many']);
  server.trouble = 'signed-out';
  await user.type(search(), ' 2');
  expect(await screen.findByLabelText('Password')).toBeVisible();
});

test('a search is done again when the page comes back into view', async () => {
  const server = start({ 'Garden.xmind': garden }, { page: 'home', folder: '', find: 'berlin' });
  expect(await screen.findByRole('list', { name: 'Topics' })).toBeVisible();
  expect(search()).toHaveValue('berlin');
  server.put('Garden.xmind', map);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  fireEvent(document, new Event('visibilitychange'));
  expect(await screen.findByText('Nothing found for \u201cberlin\u201d.')).toBeVisible();
});

test('the link to what is due says how much it is', async () => {
  const task = (content: object) => ({ ...t('x'), extensions: [{ provider: 'org.xmind.ui.task', content }] });
  const day = 86_400_000;
  const due = (...days: number[]) => buildXmind([{ rootTopic: t('root', task({ status: 'todo' }), ...days.map(n => task({ due: Date.now() + n * day }))) }]);
  const server = start({ 'Plan.xmind': due(-3, 0, 5), 'Work/Other.xmind': due(-40) });
  expect(await screen.findByRole('link', { name: 'Due (3)' })).toHaveAttribute('href', '/due');
  server.put('Plan.xmind', due(5));
  fireEvent(document, new Event('visibilitychange'));
  expect(await screen.findByRole('link', { name: 'Due (1)' })).toBeVisible();
  server.maps.delete('Work/Other.xmind');
  fireEvent(document, new Event('visibilitychange'));
  await user.click(await screen.findByRole('link', { name: 'Due' }));
  expect(location.pathname).toBe('/due');
});

test('that the tasks cannot be loaded is no reason for a message', async () => {
  const server = fakeServer({ 'Plan.xmind': map });
  server.tasks = () => Promise.reject(new ServerError('refused'));
  startWith(server);
  expect(await screen.findByRole('link', { name: /^Plan/ })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Due' })).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});
