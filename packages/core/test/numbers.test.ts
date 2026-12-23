import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, test } from 'vitest';
import { copyTopics, pasteTopics } from '../src/edit/clip.ts';
import { startHistory } from '../src/edit/history.ts';
import { duplicateSheet } from '../src/edit/sheets.ts';
import { buildScene, openXmind, saveXmind } from '../src/index.ts';
import { parseKeeping } from '../src/xmind/numbers.ts';

const HUGE = '"x":12345678901234567890,"y":[1e400,-1e400]';
const content = `[{"id":"s","rootTopic":{"id":"r","title":"r","children":{"attached":[{"id":"a","title":"a","width":1e400,${HUGE}}]}},${HUGE}}]`;
const opened = () => openXmind(zipSync({ 'content.json': strToU8(content) }));
const savedText = (workbook: Parameters<typeof saveXmind>[0]) => strFromU8(unzipSync(saveXmind(workbook))['content.json']!);
const count = (text: string) => text.split(HUGE).length - 1;

test('numbers JavaScript cannot hold are written back as they were', () => {
  expect(savedText(opened())).toBe(content);
});

test('copies keep them too', () => {
  const workbook = opened();
  const twoSheets = duplicateSheet(startHistory(workbook).present, 0)!.workbook;
  expect(count(savedText(twoSheets))).toBe(4);
  const pasted = pasteTopics(workbook, 0, 'r', copyTopics(workbook, 0, ['r.0']))!.workbook;
  expect(count(savedText(pasted))).toBe(3);
});

test('a map with such numbers can be drawn', () => {
  expect(buildScene(opened().sheets[0]!, text => text.length * 8).nodes).toHaveLength(2);
});

test('ordinary numbers stay numbers', () => {
  const text = '{"a":1.5,"b":-3e2,"c":9007199254740991,"d":0.1,"e":1e21,"id":"12345678901234567890 1e400"}';
  expect(parseKeeping(text)).toMatchObject({ a: 1.5, b: -300, c: 9007199254740991, d: 0.1, id: '12345678901234567890 1e400' });
  expect(() => parseKeeping('[1e400,')).toThrow(SyntaxError);
});
