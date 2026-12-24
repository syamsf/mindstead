import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import type { Topic } from '@mindmap/core';
import { openMap, selected, t, titles, topic } from './helpers.tsx';

const button = (name: string) => screen.getByRole('button', { name });
const field = () => screen.getByLabelText<HTMLTextAreaElement>('Topic text');
const boundaries = () => [...document.querySelectorAll<SVGGElement>('[data-part^="boundary:"]')];
const names = () => boundaries().map(each => each.getAttribute('aria-label'));
const line = (at = 0) => boundaries()[at]!.querySelector('.part-line')!;
const isSelected = (at = 0) => boundaries()[at]!.querySelector('.selection') !== null;
const panel = () => within(screen.getByRole('complementary'));

const boxed = (): Topic => ({
  ...t('root', t('a'), t('b'), t('c')),
  structureClass: 'org.xmind.ui.logic.right',
  boundaries: [{ id: 'x', range: '(0,1)', title: 'Box' }],
  summaries: [{ id: 'y', range: '(1,2)', topicId: 'sum' }],
  children: { attached: [t('a'), t('b'), t('c')], summary: [{ ...t('sum', t('sum0')), id: 'sum' }] },
});

test('a boundary around the selected topics, named right away', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a'), t('b'), t('c')));
  expect([button('Boundary'), button('Summary')].map(each => (each as HTMLButtonElement).disabled)).toEqual([true, true]);
  await user.click(topic('a'));
  await user.keyboard('{Shift>}');
  await user.click(topic('b'));
  await user.keyboard('{/Shift}');
  await user.click(button('Boundary'));
  expect([names(), isSelected(), selected()]).toEqual([['Boundary'], true, []]);
  await user.keyboard('Every batch{Enter}');
  expect(names()).toEqual(['Boundary “Every batch”']);
  expect(isSelected()).toBe(true);
  await user.keyboard('{Control>}zz{/Control}');
  expect([names(), selected()]).toEqual([[], ['a', 'b']]);
});

test('a summary of the selected topics, named right away', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a'), t('b')));
  await user.click(topic('b'));
  await user.keyboard('{Control>}]{/Control}');
  expect([titles(), selected()]).toEqual([['root', 'a', 'b', 'Summary'], ['Summary']]);
  await user.keyboard('In short{Enter}');
  expect(titles()).toEqual(['root', 'a', 'b', 'In short']);
  await user.click(topic('root'));
  expect(button('Summary')).toBeDisabled();
  await user.keyboard('{Control>}{Shift>}B{/Shift}{/Control}');
  expect(names()).toEqual(['Boundary']);
});

test('clicking the line or the title selects a boundary, alone', async () => {
  const user = userEvent.setup();
  await openMap(boxed());
  await user.click(topic('c'));
  await user.keyboard('{Shift>}');
  await user.click(line());
  expect([isSelected(), selected()]).toEqual([true, []]);
  await user.click(topic('a'));
  await user.keyboard('{/Shift}');
  expect([isSelected(), selected()]).toEqual([false, ['a']]);
  await user.click(boundaries()[0]!.querySelector('.part-tab')!);
  expect([isSelected(), selected()]).toEqual([true, []]);
  await user.keyboard('{ArrowDown}');
  expect([isSelected(), selected()]).toEqual([false, ['a']]);
});

test('the title of a boundary is changed on the map', async () => {
  const user = userEvent.setup();
  await openMap(boxed());
  await user.dblClick(line());
  expect(field()).toHaveValue('Box');
  await user.keyboard(' 2{Enter}');
  expect(names()).toEqual(['Boundary “Box 2”']);
  await user.keyboard('{F2}{Control>}a{/Control}{Backspace}{Enter}');
  expect(names()).toEqual(['Boundary']);
  await user.keyboard('new{Escape}');
  expect(names()).toEqual(['Boundary']);
  expect(titles()).toEqual(['root', 'a', 'b', 'c', 'sum', 'sum0']); // no double click made a floating topic
});

test('Delete removes a boundary and keeps its topics', async () => {
  const user = userEvent.setup();
  await openMap(boxed());
  await user.click(line());
  await user.keyboard('{Delete}{Delete}');
  expect([names(), titles()]).toEqual([[], ['root', 'a', 'b', 'c', 'sum', 'sum0']]);
  await user.click(topic('sum'));
  await user.keyboard('{Delete}');
  expect(titles()).toEqual(['root', 'a', 'b', 'c']);
});

test('no command does harm while a boundary is selected', async () => {
  const user = userEvent.setup();
  await openMap(boxed());
  const keys = ['{Tab}', '{Enter}', '{Shift>}{Enter}{/Shift}', '{Control>}{Enter}{/Control}', '{Alt>}{ArrowUp}{/Alt}', '{Control>}/{/Control}', '{Control>}]{/Control}', '{Control>}{Shift>}B{/Shift}{/Control}'];
  for (const press of keys) {
    await user.click(line());
    await user.keyboard(press);
    expect([names(), titles()], press).toEqual([['Boundary “Box”'], ['root', 'a', 'b', 'c', 'sum', 'sum0']]);
  }
  expect(button('Undo')).toBeDisabled();
  expect([button('Show branch only'), button('Boundary'), button('Summary')].map(each => (each as HTMLButtonElement).disabled)).toEqual([true, true, true]);

  const written = new Map<string, string>();
  const clipboardData = { setData: (type: string, text: string) => written.set(type, text), getData: () => 'pasted', types: ['text/plain'], files: [], items: [] };
  fireEvent.copy(field(), { clipboardData });
  fireEvent.cut(field(), { clipboardData });
  expect([written.size, titles().length]).toEqual([0, 6]);
  fireEvent.paste(field(), { clipboardData });
  expect(titles()).toContain('pasted'); // as if nothing were selected
});

test('the panel changes the look of a boundary, in one step for each choice', async () => {
  const user = userEvent.setup();
  await openMap(boxed());
  await user.click(line());
  const section = within(panel().getByRole('region', { name: 'Boundary' }));
  expect(panel().queryByRole('region', { name: 'Topic style' })).toBeNull();
  await user.clear(section.getByLabelText('Title'));
  await user.type(section.getByLabelText('Title'), 'Renamed{Enter}');
  expect(names()).toEqual(['Boundary “Renamed”']);
  fireEvent.change(section.getByLabelText('Color'), { target: { value: '#ff0000' } });
  fireEvent.change(section.getByLabelText('Fill'), { target: { value: '#00ff00' } });
  await user.selectOptions(section.getByLabelText('Line style'), 'Dotted');
  await user.selectOptions(section.getByLabelText('Line width'), '4');
  const drawn = () => [...document.querySelectorAll('svg.map rect')].find(each => each.getAttribute('stroke') === '#ff0000');
  expect(drawn()?.getAttribute('stroke-width')).toBe('4');
  expect(section.getByLabelText('Fill')).toHaveValue('#00ff00');
  await user.click(section.getByRole('button', { name: 'No fill' }));
  expect(section.getByLabelText('Fill')).toHaveAttribute('data-empty', 'true');
  expect(isSelected()).toBe(true);
  await user.click(section.getByRole('button', { name: 'Remove' }));
  expect([names(), panel().queryByRole('region', { name: 'Boundary' })]).toEqual([[], null]);
});

test('the panel changes the bracket of a summary', async () => {
  const user = userEvent.setup();
  await openMap(boxed());
  await user.click(topic('sum'));
  const section = within(panel().getByRole('region', { name: 'Bracket' }));
  fireEvent.change(section.getByLabelText('Color'), { target: { value: '#ff0000' } });
  expect(document.querySelector('svg.map path[stroke="#ff0000"]')).not.toBeNull();
  expect(section.queryByLabelText('Fill')).toBeNull();
  await user.click(topic('sum0'));
  expect(panel().queryByRole('region', { name: 'Bracket' })).toBeNull();
});

test('a boundary within a branch that is shown alone', async () => {
  const user = userEvent.setup();
  await openMap(t('root', { ...t('p', t('a'), t('b')), boundaries: [{ id: 'x', range: '(0,0)' }] }, t('q')));
  await user.click(topic('p'));
  await user.click(button('Show branch only'));
  await user.keyboard('{Control>}{Shift>}B{/Shift}{/Control}'); // around the branch itself it could not be seen
  expect(names()).toEqual(['Boundary']);
  await user.click(line());
  await user.keyboard('inside{Enter}');
  expect([names(), titles()]).toEqual([['Boundary “inside”'], ['p', 'a', 'b']]);
  expect(isSelected()).toBe(true);
  await user.keyboard('{Delete}');
  expect([names(), titles()]).toEqual([[], ['p', 'a', 'b']]);
});
