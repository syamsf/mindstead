import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openXmind } from '@mindmap/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openMap, selected, start, t, titles, topic } from './helpers.tsx';

function resize(width: number, height: number) {
  Object.assign(window, { innerWidth: width, innerHeight: height });
  act(() => void window.dispatchEvent(new Event('resize')));
}
beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = () => {}; // jsdom does not scroll
  resize(390, 844);
});
afterEach(() => {
  vi.unstubAllGlobals();
  resize(1280, 800);
});

const field = () => screen.getByLabelText<HTMLTextAreaElement>('Topic text');
const isTyping = () => field().dataset.typing === 'true';
const bar = () => within(screen.getByRole('toolbar', { name: 'Topic' }));
const press = (name: string) => userEvent.click(bar().getByRole('button', { name }));
const pick = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  await userEvent.click(screen.getByRole('menuitem', { name }));
};
const click = (title: string) => {
  fireEvent.pointerDown(topic(title), { isPrimary: true, button: 0, buttons: 1, pointerId: 1 });
  fireEvent.pointerUp(topic(title), { isPrimary: true, button: 0, pointerId: 1 });
};

test('a new topic can be named at once, and another one added while typing', async () => {
  await openMap(t('Root', t('One')));
  expect(titles()).toEqual(['Root', 'One']);
  click('One');
  await press('+Sub');
  expect(isTyping()).toBe(true);
  expect([field().selectionStart, field().selectionEnd]).toEqual([0, field().value.length]);
  await userEvent.type(field(), 'below', { initialSelectionStart: 0, initialSelectionEnd: field().value.length });
  await press('+Topic');
  expect(titles()).toContain('below');
  expect(isTyping()).toBe(true);
  await userEvent.type(field(), 'beside{Enter}', { initialSelectionStart: 0, initialSelectionEnd: field().value.length });
  expect(titles()).toEqual(['Root', 'One', 'below', 'beside']);
  expect(isTyping()).toBe(false);
  await press('Edit');
  expect(field().value).toBe('beside');
});

test('with nothing selected, the buttons act on the center, which cannot be deleted', async () => {
  await openMap(t('Root', t('One')));
  expect(bar().getByRole('button', { name: 'Delete' })).toBeDisabled();
  await press('Edit');
  expect(field().value).toBe('Root');
  await userEvent.keyboard('{Escape}');
  expect(bar().getByRole('button', { name: 'Delete' })).toBeDisabled();
  await press('+Topic');
  await userEvent.keyboard('{Escape}');
  expect(titles()).toHaveLength(3);
  await press('Delete');
  expect(titles()).toEqual(['Root', 'One']);
});

test('the menu has what the bar of the desktop has', async () => {
  await openMap(t('Root', t('One', t('Two')), t('Three')));
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Undo', 'Redo', 'Show branch only', 'Find', 'Review', 'Highlight', 'Fit', 'History', 'Export', 'Download']);
  expect(screen.getByRole('menuitem', { name: 'Undo' })).toBeDisabled();
  expect(screen.getByRole('menuitem', { name: 'Show branch only' })).toBeDisabled();
  await userEvent.keyboard('{Escape}');
  click('One');
  await press('Delete');
  expect(titles()).toEqual(['Root', 'Three']);
  await pick('Undo');
  expect(titles()).toHaveLength(4);
  click('One');
  await pick('Show branch only');
  expect(titles()).toEqual(['One', 'Two']);
  await pick('Show whole map');
  expect(titles()).toHaveLength(4);
  await pick('Highlight');
  expect(screen.getByRole('complementary')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Boundary' })).toBeNull();
});

test('the options start closed, cover the buttons, close with a tap on the map, and are not remembered', async () => {
  localStorage.setItem('panel', 'open');
  await openMap(t('Root', t('One')));
  expect(screen.queryByRole('complementary')).toBeNull();
  click('One');
  await press('Options');
  expect(screen.getByRole('complementary')).toBeVisible();
  expect(screen.queryByRole('toolbar', { name: 'Topic' })).toBeNull();
  click('One');
  expect(screen.queryByRole('complementary')).toBeNull();
  expect(selected()).toEqual(['One']);
  await press('Options');
  await userEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('complementary')).toBeNull();
  expect(localStorage.getItem('panel')).toBe('open');
});

test('a wider window has the page of the desktop, and nothing being typed gets lost on the way', async () => {
  const server = await openMap(t('Root', t('One')));
  click('One');
  await press('Edit');
  await userEvent.type(field(), ' more');
  resize(1024, 768);
  expect(screen.queryByRole('toolbar', { name: 'Topic' })).toBeNull();
  expect(screen.getByRole('toolbar', { name: 'Edit' })).toBeVisible();
  expect(field().value).toBe('One more');
  await userEvent.keyboard('{Enter}');
  expect(titles()).toEqual(['Root', 'One more']);
  await waitFor(() => expect(openXmind(server.maps.get('map.xmind')!.bytes).sheets[0]!.rootTopic.children!.attached![0]!.title).toBe('One more'));
});

test('what has no room in the header of a narrower window is in its menu', async () => {
  await openMap(t('Root', t('One', t('Two'))));
  const items = () => screen.getAllByRole('menuitem').map(item => item.textContent);
  const more = () => userEvent.click(screen.getByRole('button', { name: 'More' }));
  resize(1500, 900);
  expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Download' })).toBeVisible();
  resize(1280, 800);
  expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
  await more();
  expect(items()).toEqual(['Show branch only', 'Review', 'Highlight', 'History', 'Download']);
  expect(screen.getByRole('button', { name: 'Find' })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  resize(820, 768);
  expect(screen.queryByRole('button', { name: 'Boundary' })).toBeNull();
  click('One');
  await more();
  expect(items()).toEqual(['Relationship', 'Boundary', 'Summary', 'Find', 'Show branch only', 'Review', 'Highlight', 'History', 'Download']);
  await userEvent.click(screen.getByRole('menuitem', { name: 'Boundary' }));
  expect(document.querySelector('[data-part^="boundary:"]')).not.toBeNull();
});

test('a phone on its side is still a phone, and a low window on a computer is not', () => {
  start();
  const isPhone = () => document.documentElement.classList.contains('phone');
  expect(isPhone()).toBe(true);
  vi.stubGlobal('screen', { width: 844, height: 390 });
  resize(844, 390);
  expect(isPhone()).toBe(false);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }));
  resize(844, 390);
  expect(isPhone()).toBe(true);
  vi.stubGlobal('screen', { width: 1180, height: 820 }); // a tablet whose keyboard is up
  resize(1180, 390);
  expect(isPhone()).toBe(false);
});

test('the page is as high as what a keyboard over it leaves', () => {
  const seen = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 });
  vi.stubGlobal('visualViewport', seen);
  start();
  const { style } = document.documentElement;
  expect(style.getPropertyValue('--height')).toBe('');
  Object.assign(seen, { height: 500, offsetTop: 90 });
  act(() => void seen.dispatchEvent(new Event('resize')));
  expect([style.getPropertyValue('--height'), style.getPropertyValue('--top')]).toEqual(['500px', '90px']);
  Object.assign(seen, { height: 422, offsetTop: 90, scale: 2 }); // someone zoomed the page to read it
  act(() => void seen.dispatchEvent(new Event('resize')));
  expect([style.getPropertyValue('--height'), style.getPropertyValue('--top')]).toEqual(['', '']);
});

test('the home page keeps uploading, new folders and signing out in its menu', async () => {
  start();
  await screen.findByText(/No maps here yet/);
  expect(screen.getByRole('button', { name: 'New map' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'More' }));
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Upload', 'New folder', 'Sign out']);
});

test('while typing in the outline, the buttons move the line', async () => {
  await openMap(t('Root', t('One', t('Deep')), t('Two')));
  await userEvent.click(screen.getByRole('button', { name: 'Outline' }));
  const outline = () => [...document.querySelectorAll('.outline [data-key]')].map(line => `${line.getAttribute('aria-level')} ${line.querySelector('.line-title')!.textContent}`);
  const names = () => bar().getAllByRole('button').map(button => button.textContent);
  const usable = () => bar().getAllByRole<HTMLButtonElement>('button').filter(button => !button.disabled).map(button => button.textContent);
  await userEvent.click(document.querySelectorAll('.line-title')[3]!);
  expect(names()).toEqual(['Edit', '+Topic', '+Sub', 'Delete', 'Options']);
  await press('+Topic');
  expect(names()).toEqual(['Out', 'In', 'Up', 'Down', 'Done']);
  expect(usable()).toEqual(['In', 'Up', 'Done']);
  await userEvent.keyboard('new');
  await press('In');
  expect(outline()).toEqual(['1 Root', '2 One', '3 Deep', '2 Two', '3 new']);
  expect(usable()).toEqual(['Out', 'Done']);
  await press('Out');
  await press('Up');
  expect(outline()).toEqual(['1 Root', '2 One', '3 Deep', '2 new', '2 Two']);
  await press('Down');
  expect([isTyping(), field().value]).toEqual([true, 'new']);
  await press('Done');
  expect(isTyping()).toBe(false);
  expect(outline()).toEqual(['1 Root', '2 One', '3 Deep', '2 Two', '2 new']);
  await press('+Sub');
  await press('Done');
  expect(outline()).toHaveLength(5);
});

test('in the outline, the buttons stay when the keyboard leaves little room', async () => {
  await openMap(t('Root', t('One')));
  await userEvent.click(screen.getByRole('button', { name: 'Outline' }));
  await press('+Topic');
  resize(390, 250);
  expect(screen.queryByRole('banner')).toBeNull();
  expect(screen.queryByRole('tablist')).toBeNull();
  await press('Done');
  expect(screen.getByRole('tablist')).toBeVisible();
});
