import { cleanAddress, linkOf, setLink } from '@mindmap/core';
import type { LinkState } from '../links.ts';
import type { SectionProps } from '../Panel.tsx';
import { common, useDraft } from './fields.tsx';
import { Section } from './Section.tsx';

export interface LinkActions {
  /** What the link on the topic at this key does. */
  stateOf: (key: string) => LinkState | null;
  onFollow: (key: string) => void;
  /** Lets the person choose a topic for these to link to. */
  onChooseTopic: (keys: string[]) => void;
  /** Tells about an address that was not kept. */
  onProblem: (text: string) => void;
}

/** Needs a React key made of the selected topics, so that a half-typed address stays with them. */
export function LinkSection({ nodes, onEdit, stateOf, onFollow, onChooseTopic, onProblem }: SectionProps & LinkActions) {
  const keys = nodes.map(node => node.key);
  const links = nodes.map(node => linkOf(node.topic));
  const state = nodes.length === 1 ? stateOf(keys[0]!) : null;
  const kind = common(links.map(link => link?.kind));
  const address = common(links.map(link => (link === null || link.kind === 'topic' ? '' : link.address)));
  const isOpened = kind === 'web' || (kind === 'topic' && state?.isBroken === false);
  /** Gives false for a text that is no address. */
  function enter(text: string): boolean {
    // Several links stay as they are when nothing takes their place.
    if (text === (address ?? '')) return true;
    const clean = text.trim() === '' ? null : cleanAddress(text);
    if (clean === null && text.trim() !== '') return false;
    if (clean !== null || address !== undefined) onEdit(sheet => setLink(sheet, keys, clean));
    return true;
  }
  const { draft, change, finish, onKeyDown } = useDraft(text => {
    if (!enter(text)) onProblem(`“${text}” was not kept as a link. Links start with http, https, mailto or tel.`);
  }, enter);

  return (
    <Section title="Link" id="link">
      {kind !== 'topic' && (
        <input
          type="text"
          inputMode="url"
          aria-label="Web address"
          placeholder={address === undefined ? 'Mixed' : 'Web address'}
          autoComplete="off"
          spellCheck={false}
          value={draft ?? address ?? ''}
          onChange={event => change(event.target.value)}
          onBlur={finish}
          onKeyDown={onKeyDown}
        />
      )}
      {state && !isOpened && <p className="quiet wrapping">{state.label}</p>}
      <div className="row-fields">
        {state && isOpened && (
          <button type="button" className="small one-line" title={state.label} onClick={() => onFollow(keys[0]!)}>
            {kind === 'web' ? 'Open' : state.label}
          </button>
        )}
        <button type="button" className="small" onClick={() => onChooseTopic(keys)}>
          Choose a topic…
        </button>
        {links.some(link => link !== null) && (
          <button type="button" className="small" aria-label="Remove link" onClick={() => onEdit(sheet => setLink(sheet, keys.filter((_, i) => links[i]), null))}>
            Remove
          </button>
        )}
      </div>
    </Section>
  );
}
