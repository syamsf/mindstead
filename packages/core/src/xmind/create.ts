import { strToU8 } from 'fflate';
import { newId } from '../edit/id.ts';
import { themeEntries } from '../style/themes.ts';
import type { Workbook } from './types.ts';

const json = (value: unknown) => strToU8(JSON.stringify(value));

/** A map with one sheet and `title` in its middle. */
export function newWorkbook(title: string): Workbook {
  return {
    sheets: [
      {
        id: newId(),
        class: 'sheet',
        title: 'Sheet 1',
        rootTopic: { id: newId(), class: 'topic', title, structureClass: 'org.xmind.ui.map.clockwise' },
        theme: themeEntries('classic')!,
      },
    ],
    entries: {
      'metadata.json': json({ dataStructureVersion: '2', layoutEngineVersion: '3', creator: { name: 'Mindstead', version: '1' } }),
      'manifest.json': json({ 'file-entries': { 'content.json': {}, 'metadata.json': {} } }),
    },
  };
}
