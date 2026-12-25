import { outlineRows, type Sheet, type Topic } from '@mindmap/core';
import { expect, test } from 'vitest';
import { outlineStep } from '../src/outlineKeys.ts';

const t = (title: string, ...attached: Topic[]): Topic => ({ title, ...(attached.length > 0 && { children: { attached } }) });
const sheet: Sheet = { rootTopic: t('root', t('a', t('a0')), { ...t('b', t('b0')), branch: 'folded' }, t('c')) };
const rows = outlineRows(sheet);

test('up and down go from line to line, and stop at the ends', () => {
  expect(outlineStep('down', rows, 'r.0')).toEqual({ select: 'r.0.0' });
  expect(outlineStep('down', rows, 'r.0.0')).toEqual({ select: 'r.1' });
  expect(outlineStep('up', rows, 'r.1')).toEqual({ select: 'r.0.0' });
  expect(outlineStep('up', rows, 'r')).toBeNull();
  expect(outlineStep('down', rows, 'r.2')).toBeNull();
});

test('left collapses, or goes to the topic above', () => {
  expect(outlineStep('left', rows, 'r.0')).toEqual({ fold: 'r.0', isFolded: true });
  expect(outlineStep('left', rows, 'r.0.0')).toEqual({ select: 'r.0' });
  expect(outlineStep('left', rows, 'r.1')).toEqual({ select: 'r' });
  expect(outlineStep('left', rows, 'r')).toBeNull();
});

test('right expands, or goes to the first topic beneath', () => {
  expect(outlineStep('right', rows, 'r.1')).toEqual({ fold: 'r.1', isFolded: false });
  expect(outlineStep('right', rows, 'r.0')).toEqual({ select: 'r.0.0' });
  expect(outlineStep('right', rows, 'r')).toEqual({ select: 'r.0' });
  expect(outlineStep('right', rows, 'r.2')).toBeNull();
});

test('with nothing selected, each of them selects the first line', () => {
  for (const command of ['up', 'down', 'left', 'right'] as const) expect(outlineStep(command, rows, undefined)).toEqual({ select: 'r' });
  expect(outlineStep('delete', rows, 'r.0')).toBeUndefined();
});
