import { strToU8 } from 'fflate';
import { newId } from '../edit/id.ts';
import type { StyleRef, Workbook } from './types.ts';

const BRANCH_COLORS = '#2F6FED #12A594 #E5793A #8E5BD6 #D6437A #7A9A01';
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
        theme: defaultTheme(),
      },
    ],
    entries: {
      'metadata.json': json({ dataStructureVersion: '2', layoutEngineVersion: '3', creator: { name: 'Mindmap', version: '1' } }),
      'manifest.json': json({ 'file-entries': { 'content.json': {}, 'metadata.json': {} } }),
    },
  };
}

function defaultTheme(): Record<string, unknown> {
  const style = (properties: Record<string, string>): StyleRef => ({ id: newId(), properties });
  const shape = (name: string) => ({ 'shape-class': `org.xmind.topicShape.${name}` });
  const curve = { 'line-class': 'org.xmind.branchConnection.curve' };
  return {
    map: style({ 'svg:fill': '#FFFFFF', 'multi-line-colors': BRANCH_COLORS }),
    centralTopic: style({
      ...shape('roundedRect'),
      ...curve,
      'svg:fill': '#1D2329',
      'fill-pattern': 'solid',
      'line-width': '3pt',
      'fo:font-size': '24pt',
      'fo:font-weight': '600',
      'fo:text-align': 'center',
    }),
    mainTopic: style({
      ...shape('roundedRect'),
      ...curve,
      'svg:fill': 'inherited',
      'fill-pattern': 'solid',
      'line-width': '2pt',
      'fo:font-size': '16pt',
      'fo:font-weight': '600',
    }),
    subTopic: style({ ...shape('underline'), ...curve, 'fill-pattern': 'none', 'fo:font-size': '14pt', 'fo:font-weight': '400' }),
    floatingTopic: style({
      ...shape('roundedRect'),
      ...curve,
      'svg:fill': '#E3E7EA',
      'fill-pattern': 'solid',
      'line-width': '2pt',
      'fo:font-size': '16pt',
      'fo:font-weight': '600',
    }),
  };
}
