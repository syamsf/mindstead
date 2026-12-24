import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { buildScene, type Topic } from '@mindmap/core';
import { fieldBox } from '../src/TitleEditor.tsx';
import { measure, openMap, selected, t, titles, topic } from './helpers.tsx';

const field = () => screen.getByLabelText<HTMLTextAreaElement>('Topic text');
const undo = '{Control>}z{/Control}';

async function openAndSelect(title: string) {
  const user = userEvent.setup();
  await openMap(t('root', t('a', t('a0')), t('b')));
  await user.click(topic(title));
  return user;
}

test('typing replaces the title, and Enter keeps it', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('new title{Enter}');
  expect(titles()).toEqual(['root', 'new title', 'a0', 'b']);
  expect(selected()).toEqual(['new title']);
  expect(field()).toHaveValue('');
  expect(field()).toHaveFocus();
  await user.keyboard(undo);
  expect(titles()).toEqual(['root', 'a', 'a0', 'b']);
});

test('F2 and a double-click start with the current title', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('{F2}');
  expect(field()).toHaveValue('a');
  await user.keyboard('bc{Tab}');
  expect(titles()).toEqual(['root', 'abc', 'a0', 'b']);
  await user.dblClick(topic('b'));
  expect(field()).toHaveValue('b');
  await user.keyboard('!{Enter}');
  expect(titles()).toEqual(['root', 'abc', 'a0', 'b!']);
});

test('Escape drops what was typed and keeps the selection', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('zzz{Escape}');
  expect(titles()).toEqual(['root', 'a', 'a0', 'b']);
  expect(selected()).toEqual(['a']);
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('clicking elsewhere keeps what was typed', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('one');
  await user.click(topic('b'));
  expect(titles()).toEqual(['root', 'one', 'a0', 'b']);
  expect(selected()).toEqual(['b']);
  await user.keyboard('two');
  await user.click(screen.getByRole('button', { name: 'Subtopic' }));
  expect(titles()).toEqual(['root', 'one', 'a0', 'two', 'Subtopic 1']);
  expect(field()).toHaveFocus();
});

test('switching to another window does not end typing', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('half');
  fireEvent.blur(field()); // the field stays the document's active element
  expect(field()).toHaveValue('half');
  await user.keyboard(' done{Enter}');
  expect(titles()).toContain('half done');
});

test('Shift+Enter adds a line', async () => {
  const user = await openAndSelect('b');
  await user.keyboard('one{Shift>}{Enter}{/Shift}two{Enter}');
  expect([...topic('onetwo').querySelectorAll('text tspan')].map(line => line.textContent)).toEqual(['one', 'two']);
});

test('an unchanged title is not a step to undo, and a title can be emptied', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('{F2}{Enter}');
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await user.keyboard('{F2}{Backspace}{Enter}');
  expect(titles()).toEqual(['root', '', 'a0', 'b']);
});

test('keys act on the map only while no title is being typed', async () => {
  const user = await openAndSelect('a');
  await user.keyboard('xy{ArrowLeft}{Delete}{Enter}');
  expect(titles()).toEqual(['root', 'x', 'a0', 'b']);
  await user.keyboard(' ');
  expect(field()).toHaveValue('');
  await user.keyboard('a b{Enter}');
  expect(titles()).toEqual(['root', 'a b', 'a0', 'b']);
});

test('typing with nothing selected does nothing', async () => {
  const user = userEvent.setup();
  await openMap(t('root', t('a')));
  await user.keyboard('abc{Enter}');
  expect(titles()).toEqual(['root', 'a', 'Main topic 2']);
});

test('keys pressed for an input method are left to it', async () => {
  await openAndSelect('a');
  fireEvent.compositionStart(field());
  fireEvent.keyDown(field(), { key: 'Enter', isComposing: true });
  fireEvent.keyDown(field(), { key: 'Enter', keyCode: 229 }); // Safari, just after composing
  expect(titles()).toEqual(['root', 'a', 'a0', 'b']);
});

const RICH: Topic = {
  title: 'a title',
  labels: ['one', 'two'],
  markers: [{ markerId: 'priority-1' }, { markerId: 'flag-red' }],
  extensions: [{ provider: 'org.xmind.ui.task', content: { start: 0, duration: 86400000, progress: 0.5 } }],
  href: 'https://example.com',
};

test.each(['org.xmind.ui.logic.right', 'org.xmind.ui.logic.left'])('the text stays exactly where the title is, with %s', structureClass => {
  for (const content of [RICH, { title: 'a title' }]) {
    const { nodes } = buildScene({ rootTopic: { ...t('root', content), structureClass } }, measure);
    const node = nodes[1]!;
    const { x, y, w, h, pad } = fieldBox(node, measure, 'a title');
    const { title } = node.size;
    expect(x + pad.left).toBeCloseTo(node.box.x + title.x);
    expect(y + pad.top).toBeCloseTo(node.box.y + title.y);
    expect(w - pad.left - pad.right).toBeCloseTo(title.w);
    expect(h - pad.top - pad.bottom).toBeCloseTo(title.h);
    // Nothing else on the topic is covered.
    for (const icon of node.size.icons) expect(node.box.x + icon.x + 16).toBeLessThanOrEqual(x);
    if (node.size.card) expect(y + h).toBeLessThanOrEqual(node.box.y + node.size.card.bar.y);
  }
});

test('the field grows with the text the way the topic will', () => {
  const { nodes } = buildScene({ rootTopic: { ...t('root', RICH), structureClass: 'org.xmind.ui.logic.right' } }, measure);
  const long = 'a much longer title than the one before it';
  const after = buildScene({ rootTopic: { ...t('root', { ...RICH, title: long }), structureClass: 'org.xmind.ui.logic.right' } }, measure).nodes[1]!;
  const { x, w, pad } = fieldBox(nodes[1]!, measure, long);
  expect(w - pad.left - pad.right).toBeCloseTo(after.size.title.w);
  expect(x + pad.left).toBeCloseTo(nodes[1]!.box.x + after.size.title.x);
});

test('the field grows to both sides where a topic is centered', () => {
  const long = 'a much longer title than the one before it';
  const sides = (structureClass: string) => {
    const node = buildScene({ rootTopic: { ...t('root', t('a', t('a0'))), structureClass: `org.xmind.ui.${structureClass}` } }, measure).nodes[1]!;
    const [before, after] = [fieldBox(node, measure, 'a'), fieldBox(node, measure, long)];
    return [before.x - after.x, after.x + after.w - before.x - before.w].map(Math.round);
  };
  for (const centered of ['org-chart.down', 'fishbone.leftHeaded', 'fishbone.rightHeaded']) {
    const [left, right] = sides(centered);
    expect(left).toBeGreaterThan(20);
    expect(left).toBe(right);
  }
  for (const outward of ['tree.right', 'timeline.horizontal', 'logic.right']) expect(sides(outward)[0]).toBe(0);
  expect(sides('tree.left')[1]).toBe(0);
});

test('beneath an image, the field covers the title only', () => {
  const picture = { image: { src: 'xap:resources/p.png', width: 100, height: 80 } };
  for (const [title, typed] of [['a title', 'a title'], ['', 'x']] as const) {
    const [node] = buildScene({ rootTopic: { title, ...picture } }, measure).nodes;
    const { y, h, size, pad } = fieldBox(node!, measure, typed);
    expect(y).toBeGreaterThanOrEqual(node!.box.y + node!.size.image!.rect.y + 80);
    expect(h - pad.top - pad.bottom).toBeCloseTo(size.lineHeight);
  }
});
