import { linkOf, type Topic } from '@mindmap/core';

export interface LinkState {
  /** What a click does, or why it does nothing. */
  label: string;
  /** Whether the topic it leads to is gone. */
  isBroken: boolean;
}

/** `titleOfId` gives the title of a topic anywhere in the map, or undefined if there is none with this id. */
export function linkState(topic: Topic, titleOfId: (id: string) => string | undefined): LinkState | null {
  const link = linkOf(topic);
  switch (link?.kind) {
    case undefined:
      return null;
    case 'web':
      return { label: `Open ${link.address}`, isBroken: false };
    case 'file':
      return { label: 'This file is on a computer and cannot be opened from the browser.', isBroken: false };
    case 'other':
      return { label: 'This kind of link cannot be opened here.', isBroken: false };
    case 'topic': {
      const title = titleOfId(link.id);
      if (title === undefined) return { label: 'The topic this leads to was deleted.', isBroken: true };
      return { label: title.trim() === '' ? 'Go to the linked topic' : `Go to “${title}”`, isBroken: false };
    }
  }
}
