import type { Edit, SceneGroup, SceneNode, SceneRelationship, Sheet } from '@mindmap/core';
import { useRef, type ReactNode, type Ref } from 'react';
import { ColorSection } from './panel/ColorSection.tsx';
import { ContentSection } from './panel/ContentSection.tsx';
import { EquationSection, type EquationActions } from './panel/EquationSection.tsx';
import { FileSection, type FileActions } from './panel/FileSection.tsx';
import { BracketSection, PartSection } from './panel/GroupSection.tsx';
import { LayoutSection } from './panel/LayoutPicker.tsx';
import { LinkSection, type LinkActions } from './panel/LinkSection.tsx';
import { NoteSection } from './panel/NoteSection.tsx';
import { SheetSection } from './panel/SheetSection.tsx';
import { StyleSection } from './panel/StyleSection.tsx';
import { ThemeSection } from './panel/ThemePicker.tsx';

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
  /** The key of the topic in the center, whose layout is that of everything in view. */
  root: string;
  /** Like `onEdit`, for changes that move topics to other places. */
  onLayout: (change: (sheet: Sheet) => Edit | null) => void;
  /** The boundaries and brackets on the map. */
  groups: SceneGroup[];
  /** The selected boundary or relationship. */
  part: SceneGroup | SceneRelationship | null;
  onRemovePart: () => void;
  files: FileActions;
  links: LinkActions;
  equations: EquationActions;
  /** The field for the note, while there is one. */
  noteField: Ref<{ focus: () => void }>;
  /** Shown whether or not topics are selected. */
  children?: ReactNode;
}

export function Panel({ children, files, links, equations, noteField, groups, part, onRemovePart, root, onLayout, ...props }: Props) {
  const { sheet, nodes, onDone } = props;
  const isAboutSheet = nodes.length === 0 && part === null;
  /** After a choice with the mouse, keys should act on the map again. With the keyboard, one choice can follow another. */
  const isMouse = useRef(false);
  function onChange({ target }: { target: EventTarget }) {
    if (!isMouse.current) return;
    if (target instanceof HTMLInputElement && target.type === 'checkbox') onDone();
    // Chrome gives the focus back to the field when the list closes, which is right after this.
    if (target instanceof HTMLSelectElement) setTimeout(onDone);
  }
  // With the ids, because the topic that takes the place of a deleted one has its key.
  const chosen = nodes.map(({ key, topic }) => `${key} ${topic.id}`).join(' ');
  const brackets = groups.filter(({ leadsTo }) => leadsTo !== null && nodes.some(node => node.key === leadsTo));
  return (
    <aside
      className="panel"
      aria-label={isAboutSheet ? 'Sheet options' : 'Topic options'}
      onPointerDownCapture={() => (isMouse.current = true)}
      onKeyDownCapture={() => (isMouse.current = false)}
      onKeyDown={event => event.key === 'Escape' && onDone()}
      onChange={onChange}
    >
      {isAboutSheet && (
        <>
          <LayoutSection sheet={sheet} keys={[root]} onLayout={onLayout} />
          <ThemeSection {...props} />
          <SheetSection {...props} />
        </>
      )}
      {part && <PartSection key={part.key} {...props} part={part} onRemove={onRemovePart} />}
      {brackets.length > 0 && <BracketSection {...props} groups={brackets} />}
      {nodes.some(node => node.kind !== 'central') && <ColorSection {...props} />}
      {nodes.length > 0 && (
        <>
          <StyleSection {...props} />
          <LayoutSection sheet={sheet} keys={nodes.map(node => node.key)} onLayout={onLayout} />
          <ContentSection key={chosen} {...props} />
          <NoteSection key={`note ${chosen}`} {...props} field={noteField} />
          {nodes.every(node => !node.flags.includes('attachment')) && <LinkSection key={`link ${chosen}`} {...props} {...links} />}
          <FileSection key={`files ${chosen}`} {...props} {...files} />
          <EquationSection key={`equation ${chosen}`} {...props} {...equations} />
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
