import {
  addChild,
  addParent,
  addSibling,
  deleteTopics,
  neighbor,
  setFolded,
  shiftTopic,
  type Edit,
  type Scene,
  type Sheet,
} from '@mindmap/core';
import type { Command } from './keyboard.ts';

export type EditCommand = 'child' | 'after' | 'before' | 'parent' | 'shiftUp' | 'shiftDown' | 'delete' | 'fold';
export type SelectCommand = 'up' | 'down' | 'left' | 'right' | 'selectAll' | 'clear';

export function isEditCommand(command: Command): command is EditCommand {
  return ['child', 'after', 'before', 'parent', 'shiftUp', 'shiftDown', 'delete', 'fold'].includes(command);
}

export function isSelectCommand(command: Command): command is SelectCommand {
  return ['up', 'down', 'left', 'right', 'selectAll', 'clear'].includes(command);
}

/** The topic a command acts on when it can only act on one: the last one selected. */
const primary = (selection: string[]) => selection.at(-1);

export function editFor(command: EditCommand, sheet: Sheet, scene: Scene, selection: string[]): Edit | null {
  const { root } = scene;
  const key = primary(selection) ?? root;
  const isRoot = key === root;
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
    case 'delete':
      return deleteTopics(sheet, others);
    case 'fold':
      return setFolded(sheet, others, true) ?? setFolded(sheet, others, false);
  }
}

/** The next selection, or null to leave it as it is. */
export function selectionFor(command: SelectCommand, scene: Scene, selection: string[]): string[] | null {
  if (command === 'clear') return [];
  if (command === 'selectAll') return scene.nodes.map(node => node.key);
  const key = primary(selection);
  if (key === undefined) return [scene.root];
  const next = neighbor(scene, key, command);
  return next === null ? null : [next];
}
