import { mix, readableOn } from '../style/color.ts';
import type { TopicSize } from '../text/measure.ts';
import type { Scene, SceneNode } from './build.ts';

/** How strongly covered topics show on the background. */
const STRENGTH = 0.17;

/**
 * The scene without anything that says what the topics `covered` hold. They keep their place and size.
 * With `hidesTitles`, boundaries and relationships lose their titles as well.
 */
export function coverScene(scene: Scene, covered: ReadonlySet<string>, hidesTitles: boolean): Scene {
  const fill = mix(readableOn(scene.background), scene.background, STRENGTH);
  return {
    ...scene,
    nodes: scene.nodes.map(node => (covered.has(node.key) ? coveredNode(node, fill) : alone(node))),
    ...(hidesTitles && {
      groups: scene.groups.map(group => ({ ...group, title: null, text: '' })),
      relationships: scene.relationships.map(line => ({ ...line, label: null })),
    }),
  };
}

function coveredNode(node: SceneNode, fill: string): SceneNode {
  const style: SceneNode['style'] = { ...node.style, fill, textColor: fill, borderColor: fill, borderWidth: 0, shape: 'roundedRect' };
  return { ...node, topic: {}, style, size: emptied(node.size), flags: [], canFold: false, hiddenCount: 0 };
}

const emptied = (size: TopicSize): TopicSize => ({ ...size, lines: [], pieces: null, image: null, icons: [], note: null, card: null, labels: [] });

/** A topic holds everything beneath it, which may be covered. */
function alone(node: SceneNode): SceneNode {
  const { children: _children, boundaries: _boundaries, summaries: _summaries, ...topic } = node.topic;
  return { ...node, topic };
}
