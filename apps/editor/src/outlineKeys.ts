import { parentKey, type OutlineRow } from '@mindmap/core';
import type { Command } from './keyboard.ts';

export type OutlineStep = { select: string } | { fold: string; isFolded: boolean };

/** What an arrow key does in the outline. Null if it leads nowhere, and undefined for all other commands. */
export function outlineStep(command: Command, rows: OutlineRow[], key: string | undefined): OutlineStep | null | undefined {
  if (command !== 'up' && command !== 'down' && command !== 'left' && command !== 'right') return undefined;
  const at = rows.findIndex(row => row.key === key);
  const [row, next] = [rows[at], rows[at + 1]];
  if (!row) return rows[0] ? { select: rows[0].key } : null;
  const go = (to: OutlineRow | undefined) => (to ? { select: to.key } : null);
  switch (command) {
    case 'up':
      return go(rows[at - 1]);
    case 'down':
      return go(next);
    case 'left':
      if (row.canFold && row.hiddenCount === 0) return { fold: row.key, isFolded: true };
      return go(rows.find(each => each.key === parentKey(row.key)));
    case 'right':
      if (row.hiddenCount > 0) return { fold: row.key, isFolded: false };
      return next && next.depth > row.depth ? go(next) : null;
  }
}
