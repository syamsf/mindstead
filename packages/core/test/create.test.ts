import { expect, test } from 'vitest';
import { buildScene, newWorkbook, openXmind, saveXmind } from '../src/index.ts';
import { addChild } from '../src/edit/topics.ts';

const measure = (text: string) => text.length * 8;

test('a new map has one sheet with its name in the middle', () => {
  const workbook = openXmind(saveXmind(newWorkbook('Holidays')));
  expect(workbook.sheets).toMatchObject([
    { title: 'Sheet 1', rootTopic: { title: 'Holidays', structureClass: 'org.xmind.ui.map.clockwise' } },
  ]);
  expect(Object.keys(workbook.entries).sort()).toEqual(['manifest.json', 'metadata.json']);
  expect(buildScene(workbook.sheets[0]!, measure).unsupported).toEqual([]);
  expect(newWorkbook('a').sheets[0]!.id).not.toBe(newWorkbook('a').sheets[0]!.id);
});

test('main topics of a new map take the branch colors in turn', () => {
  let sheet = newWorkbook('Holidays').sheets[0]!;
  for (let i = 0; i < 7; i++) sheet = addChild(sheet, 'r')!.sheet;
  const colors = ['#2f6fed', '#12a594', '#e5793a', '#8e5bd6', '#d6437a', '#7a9a01', '#2f6fed'];
  const { background, nodes } = buildScene(sheet, measure);
  expect(background).toBe('#ffffff');
  expect(nodes.filter(node => node.kind === 'main').map(node => node.style.lineColor.toLowerCase())).toEqual(colors);
});
