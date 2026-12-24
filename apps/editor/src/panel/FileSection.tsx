import { attachmentOf, removeImage, setImageWidth, setLink, titleOf, type Workbook } from '@mindmap/core';
import { useRef } from 'react';
import type { SectionProps } from '../Panel.tsx';
import { NumberField, Row } from './fields.tsx';
import { Section } from './Section.tsx';

/** What the panel can do with files, which are kept next to the sheets. */
export interface FileActions {
  entries: Workbook['entries'];
  /** Puts a picture on the topic at this key. */
  onPicture: (key: string, file: File) => void;
  /** Adds the files beneath the topic at this key. */
  onAttach: (key: string, files: File[]) => void;
  /** Hands out the file attached to the topic at this key. */
  onSaveFile: (key: string) => void;
}

const [MIN_WIDTH, MAX_WIDTH] = [16, 1200];

export function FileSection({ nodes, onEdit, entries, onPicture, onAttach, onSaveFile }: SectionProps & FileActions) {
  const only = nodes.length === 1 ? nodes[0]! : null;
  const pictured = nodes.filter(node => node.size.image && !node.size.image.isEquation).map(node => node.key);
  const image = only && pictured.length === 1 ? only.size.image : null;
  const attachment = only && attachmentOf(only.topic, entries);
  return (
    <Section title="Picture and files" id="files">
      <Row label="Picture">
        {only && <FileButton label="Picture file" text={image ? 'Replace…' : 'Add…'} accept="image/*" onFiles={([file]) => file && onPicture(only.key, file)} />}
        {pictured.length > 0 && (
          <button type="button" className="small" aria-label="Remove picture" onClick={() => onEdit(sheet => removeImage(sheet, pictured))}>
            Remove
          </button>
        )}
        {!only && pictured.length === 0 && <span className="quiet">Select one topic</span>}
      </Row>
      {only && image && (
        <Row label="Width">
          <NumberField
            label="Width"
            min={MIN_WIDTH}
            max={MAX_WIDTH}
            step={10}
            value={Math.round(image.rect.w)}
            onChange={width => onEdit(sheet => setImageWidth(sheet, only.key, width))}
          />
          <span className="quiet">px</span>
        </Row>
      )}
      {only && (
        <Row label="Files">
          {attachment && (
            <button type="button" className="small one-line" title={titleOf(only.topic)} onClick={() => onSaveFile(only.key)}>
              Save {attachment.name}
            </button>
          )}
          {attachment && (
            <button type="button" className="small" aria-label="Remove file" onClick={() => onEdit(sheet => setLink(sheet, [only.key], null))}>
              Remove
            </button>
          )}
          <FileButton label="Files to attach" text="Attach files…" isMultiple onFiles={files => onAttach(only.key, files)} />
        </Row>
      )}
    </Section>
  );
}

interface FileButtonProps {
  /** What the field for the files is called. */
  label: string;
  text: string;
  accept?: string;
  isMultiple?: boolean;
  onFiles: (files: File[]) => void;
}

function FileButton({ label, text, accept, isMultiple = false, onFiles }: FileButtonProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="small" onClick={() => input.current!.click()}>
        {text}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        aria-label={label}
        accept={accept}
        multiple={isMultiple}
        onChange={event => {
          const files = [...(event.target.files ?? [])];
          event.target.value = ''; // so that the same file can be chosen again
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}
