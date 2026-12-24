import {
  addBoundary,
  addChild,
  addParent,
  addSibling,
  addSummary,
  boundariesOf,
  canMove,
  deleteTopics,
  isAcross,
  neighbor,
  ownerOf,
  parentKey,
  partOf,
  removePart,
  setFolded,
  shiftTopic,
  type Edit,
  type Scene,
  type Sheet,
} from '@mindmap/core';
import type { Command } from './keyboard.ts';

const EDITS = ['child', 'after', 'before', 'parent', 'shiftUp', 'shiftDown', 'shiftLeft', 'shiftRight', 'delete', 'fold', 'boundary', 'summary'] as const;
export type EditCommand = (typeof EDITS)[number];
export type SelectCommand = 'up' | 'down' | 'left' | 'right' | 'selectAll' | 'clear';

export function isEditCommand(command: Command): command is EditCommand {
  return (EDITS as readonly Command[]).includes(command);
}

export function isSelectCommand(command: Command): command is SelectCommand {
  return ['up', 'down', 'left', 'right', 'selectAll', 'clear'].includes(command);
}

/** The topic a command acts on when it can only act on one: the last one selected. */
const primary = (selection: string[]) => selection.at(-1);

/** The selected topics that a boundary or a summary can be put around. */
export function groupable(command: 'boundary' | 'summary', root: string, selection: string[]): string[] {
  // What is around the branch that is shown alone could not be seen.
  const topics = selection.filter(key => partOf(key) === null && (root === 'r' || key !== root));
  return command === 'boundary' ? topics : topics.filter(key => canMove(key) && key.includes('.'));
}

export function editFor(command: EditCommand, sheet: Sheet, scene: Scene, selection: string[]): Edit | null {
  const { root } = scene;
  const key = primary(selection) ?? root;
  const isRoot = key === root;
  if (partOf(key)) return command === 'delete' ? removePart(sheet, key) : null;
  // When only a branch is shown, its own topic has to stay in the center.
  const others = selection.filter(other => other !== root);
  switch (command) {
    case 'child':
      return addChild(sheet, key);
    case 'after':
    case 'before':
      return isRoot ? addChild(sheet, key) : addSibling(sheet, key, command);
    case 'parent':
      return isRoot ? null : addParent(sheet, key);
    case 'shiftUp':
    case 'shiftDown': {
      if (isRoot) return null;
      const isReversed = scene.nodes.find(node => node.key === key)?.reversed ?? false;
      return shiftTopic(sheet, key, (command === 'shiftUp') === isReversed ? 1 : -1);
    }
    case 'shiftLeft':
    case 'shiftRight': {
      const node = scene.nodes.find(each => each.key === key);
      const above = scene.nodes.find(each => each.key === parentKey(key));
      if (isRoot || !node || !above || !isAcross(above)) return null; // only where topics are side by side
      // Rows read from left to right, but lines lead away from their topic.
      const isBackwards = node.box.side === 'left' && above.box.flow !== 'row';
      return shiftTopic(sheet, key, (command === 'shiftRight') === isBackwards ? -1 : 1);
    }
    case 'delete':
      return deleteTopics(sheet, others);
    case 'fold':
      return setFolded(sheet, others, true) ?? setFolded(sheet, others, false);
    case 'boundary':
      return addBoundary(sheet, groupable(command, root, selection));
    case 'summary':
      return addSummary(sheet, groupable(command, root, selection));
  }
}

/** The next selection, or null to leave it as it is. */
export function selectionFor(command: SelectCommand, scene: Scene, selection: string[]): string[] | null {
  if (command === 'clear') return [];
  if (command === 'selectAll') return scene.nodes.map(node => node.key);
  const key = primary(selection);
  if (key === undefined) return [scene.root];
  const part = partOf(key);
  if (part) return [topicNear(scene, key)];
  const next = neighbor(scene, key, command);
  return next === null ? null : [next];
}

/** Where an arrow key leads from something that is no topic. */
function topicNear(scene: Scene, key: string): string {
  const part = partOf(key);
  if (part?.kind === 'relationship') return ownerOf(scene.relationships.find(each => each.key === key)?.from ?? scene.root);
  const owner = scene.nodes.find(node => node.key === part?.topic);
  if (!part || !owner) return scene.root;
  const boundary = boundariesOf(owner.topic).find(({ index }) => index === part.index);
  const first = boundary && `${owner.key}.${boundary.from}`;
  return first !== undefined && scene.nodes.some(node => node.key === first) ? first : owner.key;
}
