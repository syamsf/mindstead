import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { openXmind, type Topic } from '@mindmap/core';
import { buildXmind } from '../../../packages/core/test/helpers.ts';
import * as files from '../src/files.ts';
import { openFile, openMap, selected, t, titles, topic } from './helpers.tsx';

afterEach(() => vi.restoreAllMocks());

const id = (topic: Topic): Topic => ({ ...topic, id: `id ${topic.title}` });
const map = () => t('root', id(t('Sales')), id(t('Finance', t('Costs'), t('Funding', t('Loan')))), id(t('Team')));
const show = () => screen.getByRole('button', { name: 'Show branch only' });
const notice = () => screen.queryByRole('status');
const back = () => within(notice()!).getByRole('button', { name: 'Show whole map' });

async function openBranch(title: string, root = map()) {
  const user = userEvent.setup();
  await openMap(root);
  await user.click(topic(title));
  await user.click(show());
  return user;
}
async function saved() {
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  const [bytes] = download.mock.lastCall!;
  download.mockRestore();
  return openXmind(bytes).sheets[0]!.rootTopic;
}

test('shows the selected branch alone, and the whole map again', async () => {
  const user = await openBranch('Finance');
  expect(titles()).toEqual(['Finance', 'Costs', 'Funding', 'Loan']);
  expect(notice()).toHaveTextContent('Showing only “Finance”');
  expect(selected()).toEqual(['Finance']);
  expect(screen.getByText('4 topics')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await user.click(topic('Loan'));
  await user.click(back());
  expect(titles()).toHaveLength(7);
  expect(selected()).toEqual(['Finance']);
  expect(notice()).toBeNull();

  await user.click(show());
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Show whole map' }));
  expect(titles()).toHaveLength(7);
});

test('the whole map has no branch to show for the central topic or for nothing', async () => {
  const user = userEvent.setup();
  await openMap(map());
  expect(show()).toBeDisabled();
  await user.click(topic('root'));
  expect(show()).toBeDisabled();
  await user.click(topic('Team'));
  expect(show()).toBeEnabled();
});

test('editing works as usual, and the whole map is saved', async () => {
  const user = await openBranch('Finance');
  await user.click(topic('Costs'));
  await user.keyboard('{Enter}');
  expect(titles()).toEqual(['Finance', 'Costs', 'Subtopic 3', 'Funding', 'Loan']);
  await user.click(topic('Loan'));
  await user.keyboard('{Delete}');
  const root = await saved();
  expect(root.children!.attached!.map(({ title }) => title)).toEqual(['Sales', 'Finance', 'Team']);
  expect(root.children!.attached![1]!.children!.attached!.map(({ title }) => title)).toEqual(['Costs', 'Subtopic 3', 'Funding']);
});

test('the topic in the center can only get subtopics', async () => {
  const user = await openBranch('Finance');
  const before = titles();
  for (const keys of ['{Delete}', '{Control>}{Enter}{/Control}', '{Alt>}{ArrowUp}{/Alt}', '{Alt>}{ArrowDown}{/Alt}', '{Control>}/{/Control}']) {
    await user.keyboard(keys);
    expect(titles()).toEqual(before);
  }
  await user.dblClick(document.querySelector('.map')!);
  expect(titles()).toEqual(before);
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Collapse' })).toBeNull();

  await user.keyboard('{Enter}');
  expect(titles()).toEqual([...before, 'Subtopic 3']);
  await user.click(topic('Finance'));
  await user.keyboard('{Shift>}{Enter}{/Shift}');
  expect(titles()).toEqual([...before, 'Subtopic 3', 'Subtopic 4']);
  // Together with others, only the others go.
  await user.keyboard('{Control>}a{/Control}{Delete}');
  expect(titles()).toEqual(['Finance']);
  expect((await saved()).children!.attached).toHaveLength(3);
});

test('undoing keeps the branch even if it moves', async () => {
  const user = userEvent.setup();
  await openMap(map());
  await user.click(topic('Finance'));
  await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
  expect(titles().slice(0, 2)).toEqual(['root', 'Finance']);
  await user.click(show());
  await user.keyboard('{Control>}z{/Control}');
  expect(titles()).toEqual(['Finance', 'Costs', 'Funding', 'Loan']);
  expect(selected()).toEqual(['Finance']);
  await user.keyboard('{Enter}');
  expect((await saved()).children!.attached![1]!.children!.attached).toHaveLength(3);
});

test('undoing the branch itself shows the whole map', async () => {
  const user = userEvent.setup();
  await openMap(map());
  await user.click(topic('Team'));
  await user.keyboard('{Enter}');
  await user.click(show());
  expect(titles()).toEqual(['Main topic 4']);
  await user.keyboard('{Control>}z{/Control}');
  expect(titles()).toHaveLength(7);
  expect(notice()).toBeNull();
});

test('undoing something outside the branch shows it', async () => {
  const user = userEvent.setup();
  await openMap(map());
  await user.click(topic('Sales'));
  await user.keyboard('{Tab}');
  await user.click(topic('Finance'));
  await user.click(show());
  await user.keyboard('{Control>}z{/Control}');
  expect(titles()).toHaveLength(7);
  expect(selected()).toEqual(['Sales']);
});

test('another sheet is always shown whole', async () => {
  const user = userEvent.setup();
  openFile('map.xmind', buildXmind([
    { id: '1', title: 'One', rootTopic: map() },
    { id: '2', title: 'Two', rootTopic: t('second', t('x')) },
  ]));
  await screen.findByRole('tree');
  await user.click(topic('Finance'));
  await user.click(show());
  await user.click(screen.getByRole('tab', { name: 'Two' }));
  await waitFor(() => expect(titles()).toEqual(['second', 'x']));
  await user.click(screen.getByRole('tab', { name: 'One' }));
  expect(titles()).toHaveLength(7);
});

test('pasting with nothing selected goes beneath the branch', async () => {
  const user = await openBranch('Finance');
  await user.keyboard('{Escape}');
  expect(selected()).toEqual([]);
  fireEvent.paste(screen.getByLabelText('Topic text'), {
    clipboardData: { types: ['text/plain'], getData: (type: string) => (type === 'text/plain' ? 'pasted' : ''), files: [], items: [] },
  });
  expect(titles()).toEqual(['Finance', 'Costs', 'Funding', 'Loan', 'pasted']);
  await user.keyboard('{Escape}{Tab}');
  expect(titles()).toContain('Subtopic 4');
});

test('a topic without an id is found by its place', async () => {
  const user = await openBranch('b', t('root', t('a'), t('b', t('b0'))));
  await user.keyboard('{Enter}{Control>}z{/Control}');
  expect(titles()).toEqual(['b', 'b0']);
});

test('undoing something out of sight shows it, also if it was never selected', async () => {
  const todo = { ...id(t('Sales')), extensions: [{ provider: 'org.xmind.ui.task', content: { status: 'todo' } }] };
  const user = userEvent.setup();
  await openMap(t('root', todo, id(t('Finance', t('Costs')))));
  await user.click(topic('Finance'));
  await user.click(within(topic('Sales') as unknown as HTMLElement).getByRole('checkbox', { name: 'Done' }));
  await user.click(show());
  await user.keyboard('{Control>}z{/Control}');
  expect(titles()).toEqual(['root', 'Sales', 'Finance', 'Costs']);
});

test('a title that is not text does not get in the way', async () => {
  const user = await openBranch('Costs', t('root', { ...t('', t('Costs')), title: 2027 as unknown as string }));
  await user.click(back());
  await user.click(document.querySelector('[data-key="r.0"]')!);
  await user.keyboard('{F2}{Enter}');
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await user.click(show());
  expect(notice()).toHaveTextContent('Showing only one branch');
});

test('a branch has only the boundaries, summaries and relationships that are all in it', async () => {
  const user = userEvent.setup();
  const finance = { ...id(t('Finance', id(t('Costs')), id(t('Funding')))), boundaries: [{ id: 'b', range: '(0,1)', title: 'Money' }], summaries: [{ id: 's', range: '(0,1)', topicId: 'id Total' }] };
  finance.children!.summary = [id(t('Total'))];
  const root = { ...t('root', id(t('Sales')), finance), boundaries: [{ id: 'c', range: '(0,1)', title: 'All' }] };
  const link = (from: string, to: string, title: string) => ({ id: title, end1Id: `id ${from}`, end2Id: `id ${to}`, title });
  await openFile('map.xmind', buildXmind([{ rootTopic: root, relationships: [link('Sales', 'Costs', 'pays'), link('Costs', 'Total', 'counts')] }]));
  await screen.findByRole('treeitem', { name: 'Finance' });
  // A boundary around topics on both sides of the map is there twice.
  const parts = () => [...new Set([...document.querySelectorAll('[data-part]')].map(part => part.getAttribute('aria-label')))];
  expect(parts()).toHaveLength(4);
  await user.click(topic('Finance'));
  await user.click(show());
  expect(titles()).toEqual(['Finance', 'Costs', 'Funding', 'Total']);
  expect(parts()).toEqual(['Boundary “Money”', 'Relationship “counts” from “Costs” to “Total”']);
});
