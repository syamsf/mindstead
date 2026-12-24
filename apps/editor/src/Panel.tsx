import type { Edit, SceneNode, Sheet } from '@mindmap/core';
import { useRef, type ReactNode } from 'react';
import { ColorSection } from './panel/ColorSection.tsx';
import { ContentSection } from './panel/ContentSection.tsx';
import { FileSection, type FileActions } from './panel/FileSection.tsx';
import { LinkSection, type LinkActions } from './panel/LinkSection.tsx';
import { StyleSection } from './panel/StyleSection.tsx';

export interface SectionProps {
  sheet: Sheet;
  /** The selected topics. */
  nodes: SceneNode[];
  /** Changes with the same `merge` mark in a row are one step to undo. */
  onEdit: (change: (sheet: Sheet) => Edit | null, merge?: string) => void;
  /** Gives the focus back to the map. */
  onDone: () => void;
}

interface Props extends SectionProps {
  files: FileActions;
  links: LinkActions;
  /** Shown whether or not topics are selected. */
  children?: ReactNode;
}

export function Panel({ children, files, links, ...props }: Props) {
  const { nodes, onDone } = props;
  /** After a choice with the mouse, keys should act on the map again. With the keyboard, one choice can follow another. */
  const isMouse = useRef(false);
  const chooses = (target: EventTarget) =>
    target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && target.type === 'checkbox');
  return (
    <aside
      className="panel"
      aria-label="Topic options"
      onPointerDownCapture={() => (isMouse.current = true)}
      onKeyDownCapture={() => (isMouse.current = false)}
      onKeyDown={event => event.key === 'Escape' && onDone()}
      onChange={event => isMouse.current && chooses(event.target) && onDone()}
    >
      {nodes.some(node => node.kind !== 'central') && <ColorSection {...props} />}
      {nodes.length > 0 && (
        <>
          <StyleSection {...props} />
          <ContentSection key={nodes.map(node => node.key).join(' ')} {...props} />
          {nodes.every(node => !node.flags.includes('attachment')) && <LinkSection key={`link ${nodes.map(node => node.key).join(' ')}`} {...props} {...links} />}
          <FileSection key={`files ${nodes.map(node => node.key).join(' ')}`} {...props} {...files} />
        </>
      )}
      {children}
    </aside>
  );
}

const STORED = 'panel';
/** Narrower windows start without the panel. */
const ROOM = 800;

/** Browsers can refuse to remember anything. */
export function wasPanelOpen(): boolean {
  try {
    const stored = localStorage.getItem(STORED);
    if (stored !== null) return stored !== 'closed';
  } catch {
    // as if nothing had been stored
  }
  return window.innerWidth >= ROOM;
}

export function rememberPanel(isOpen: boolean): void {
  try {
    localStorage.setItem(STORED, isOpen ? 'open' : 'closed');
  } catch {
    // it opens as usual next time
  }
}
