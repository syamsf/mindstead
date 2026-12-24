import type { LayoutName, Scene } from '@mindmap/core';

const SHOWN: Record<LayoutName, string> = {
  balanced: 'a balanced map',
  logicRight: 'a logic chart',
  logicLeft: 'a logic chart',
  org: 'an org chart',
  tree: 'a tree',
  timeline: 'a timeline',
  fishbone: 'a fishbone',
};

/** 'org.xmind.ui.org-chart.up' as people would say it: org chart (up). */
function spoken(wanted: string): string {
  const [family, ...variant] = wanted.replace(/^org\.xmind\.ui\./, '').replaceAll('-', ' ').split('.');
  return variant.length > 0 ? `${family} (${variant.join(', ')})` : family!;
}

/** Says what is not drawn as the file wants it, or null if everything is. */
export function layoutNotice(unsupported: Scene['unsupported']): string | null {
  const [first, ...others] = unsupported;
  if (!first) return null;
  if (others.length === 0) {
    return `This sheet uses the layout “${spoken(first.wanted)}”, which is shown here as ${SHOWN[first.shown]}. The file keeps its own layout until you pick another.`;
  }
  const list = new Intl.ListFormat('en-GB').format(unsupported.map(({ wanted, shown }) => `“${spoken(wanted)}” as ${SHOWN[shown]}`));
  return `This sheet uses layouts that are shown here as others: ${list}. The file keeps its own layouts until you pick others.`;
}
