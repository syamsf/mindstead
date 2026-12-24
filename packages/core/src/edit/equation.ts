import { strToU8 } from 'fflate';
import { EQUATION_PROVIDER, equationOf } from '../topic/content.ts';
import { replaceTopic, topicAt } from '../topic/path.ts';
import { isObject } from '../xmind/guards.ts';
import { addResources } from '../xmind/resources.ts';
import type { Sheet, Workbook } from '../xmind/types.ts';
import { changeTopics } from './content.ts';
import { newId } from './id.ts';
import { withoutEquation, withoutImage, type FileEdit } from './images.ts';
import type { Edit } from './topics.ts';

export { equationOf };

/** Puts an equation on a topic, in the place of any picture it has. `latex` is what `picture` was made from. */
export function setEquation(workbook: Workbook, sheetIndex: number, key: string, latex: string, picture: { svg: string; w: number; h: number }): FileEdit | null {
  const sheet = workbook.sheets[sheetIndex];
  if (!sheet || !topicAt(sheet, key)) return null;
  const name = `resources/${newId()}.svg`;
  const image = { src: `xap:${name}`, width: picture.w, height: picture.h, isMathJaxImage: true };
  const next = replaceTopic(sheet, key, topic => {
    const rest = withoutEquation(withoutImage(topic));
    const others = Array.isArray(rest.extensions) ? rest.extensions : [];
    return { ...rest, extensions: [...others, { provider: EQUATION_PROVIDER, content: { content: latex } }], image };
  });
  const { entries } = addResources(workbook.entries, { [name]: strToU8(picture.svg) });
  return { workbook: { ...workbook, sheets: workbook.sheets.with(sheetIndex, next), entries }, selection: [key] };
}

export function removeEquation(sheet: Sheet, keys: string[]): Edit | null {
  return changeTopics(sheet, keys, topic => {
    if (equationOf(topic) === null) return topic;
    const isItsPicture = isObject(topic.image) && topic.image.isMathJaxImage === true;
    return withoutEquation(isItsPicture ? withoutImage(topic) : topic);
  });
}
