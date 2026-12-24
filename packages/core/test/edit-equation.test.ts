import { expect, test } from 'vitest';
import type { Topic, Workbook } from '../src/index.ts';
import { equationOf, removeEquation, setEquation } from '../src/edit/equation.ts';
import { setImage } from '../src/edit/images.ts';
import { buildScene } from '../src/scene/build.ts';
import { withoutUnused } from '../src/xmind/resources.ts';
import { deepFreeze, png } from './helpers.ts';

const picture = { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"/>', w: 20.4, h: 10 };
const workbook = (rootTopic: Topic): Workbook => deepFreeze({ sheets: [{ rootTopic }], entries: {} });
const filesIn = (map: Workbook) => Object.keys(map.entries);

test('an equation is a picture and the text it was made from', () => {
  const before = workbook({ title: 'root', extensions: [{ provider: 'other' }] });
  const { workbook: after, selection } = setEquation(before, 0, 'r', 'E = mc^2', picture)!;
  expect(selection).toEqual(['r']);
  const root = after.sheets[0]!.rootTopic;
  const [name] = filesIn(after);
  expect(root).toEqual({
    title: 'root',
    extensions: [{ provider: 'other' }, { provider: 'org.xmind.ui.mathJax', content: { content: 'E = mc^2' } }],
    image: { src: `xap:${name}`, width: 20.4, height: 10, isMathJaxImage: true },
  });
  expect(name).toMatch(/^resources\/[0-9a-f-]{36}\.svg$/);
  expect(new TextDecoder().decode(after.entries[name!])).toBe(picture.svg);
  expect(equationOf(root)).toBe('E = mc^2');
  expect(removeEquation(after.sheets[0]!, ['r'])!.sheet.rootTopic).toEqual({ title: 'root', extensions: [{ provider: 'other' }] });
  expect(removeEquation(before.sheets[0]!, ['r'])).toBeNull();
  expect(setEquation(before, 0, 'r.0', 'x', picture)).toBeNull();
});

test('a changed equation takes the place of the old one, and pictures and equations of each other', () => {
  const start = setImage(workbook({ title: 'root' }), 0, 'r', png(4, 4))!.workbook;
  const first = withoutUnused(setEquation(start, 0, 'r', 'a', picture)!.workbook, start);
  expect(filesIn(first)).toHaveLength(1);
  expect(filesIn(first)[0]).toMatch(/svg$/);
  const second = withoutUnused(setEquation(first, 0, 'r', 'b', picture)!.workbook, first);
  expect(filesIn(second)).toHaveLength(1);
  expect(second.sheets[0]!.rootTopic.extensions).toEqual([{ provider: 'org.xmind.ui.mathJax', content: { content: 'b' } }]);
  const third = withoutUnused(setImage(second, 0, 'r', png(4, 4))!.workbook, second);
  expect(filesIn(third)[0]).toMatch(/png$/);
  expect(equationOf(third.sheets[0]!.rootTopic)).toBeNull();
  expect(third.sheets[0]!.rootTopic).not.toHaveProperty('extensions');
});

test('removing an equation keeps a picture that is not from it', () => {
  const sheet = workbook({ title: 'root', image: { src: 'xap:resources/a.png' }, extensions: [{ provider: 'org.xmind.ui.mathJax', content: { content: 'x' } }] }).sheets[0]!;
  expect(removeEquation(sheet, ['r'])!.sheet.rootTopic).toEqual({ title: 'root', image: { src: 'xap:resources/a.png' } });
});

test('an equation without its picture is shown as text', () => {
  const extensions = [{ provider: 'org.xmind.ui.mathJax', content: { content: '\\frac{a}{b}' } }];
  const size = (topic: Topic) => buildScene({ rootTopic: topic }, text => text.length * 6).nodes[0]!.size;
  expect(size({ title: 'root', extensions }).note!.lines).toEqual(['\\frac{a}{b}']);
  expect(size({ title: 'root', extensions, notes: { plain: { content: 'n' } }, notesDisplay: 'block' }).note!.lines).toEqual(['\\frac{a}{b}', 'n']);
  expect(size({ title: 'root', extensions, image: { src: 'xap:x' } }).note).toBeNull();
  for (const content of [undefined, null, 5, {}, { content: 5 }, { content: ' ' }]) expect(equationOf({ extensions: [{ provider: 'org.xmind.ui.mathJax', content }] })).toBeNull();
  expect(equationOf({ extensions: [{ provider: 'org.xmind.ui.mathJax', content: 'x' }] })).toBe('x');
});
