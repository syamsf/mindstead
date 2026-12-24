import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';

export interface MenuItem {
  label: string;
  action: () => void;
  isEnabled?: boolean;
}

interface Props {
  label: string;
  items: MenuItem[];
  icon?: 'dots' | 'up';
  /** Where the focus goes after closing with a key or a choice. By default, back to the button. */
  onDone?: () => void;
}

const GAP = 6;

export function Menu({ label, items, icon = 'dots', onDone }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  /** Where the menu is on screen while it is open. It is not placed inside its surroundings, which could cut it off. */
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const isOpen = place !== null;

  useEffect(() => {
    if (!isOpen) return;
    menu.current!.querySelector<HTMLElement>('button:enabled')?.focus();
    function onPress(event: Event) {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !button.current?.contains(target)) setPlace(null);
    }
    const onScroll = (event: Event) => !menu.current?.contains(event.target as Node) && setPlace(null);
    window.addEventListener('pointerdown', onPress, { capture: true });
    window.addEventListener('scroll', onScroll, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', onPress, { capture: true });
      window.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, [isOpen]);

  function toggle() {
    if (isOpen) return close();
    const { left, right, top, bottom } = button.current!.getBoundingClientRect();
    const across = left > window.innerWidth / 2 ? { right: window.innerWidth - right } : { left };
    const along = top > window.innerHeight / 2 ? { bottom: window.innerHeight - top + GAP, maxHeight: top - 2 * GAP } : { top: bottom + GAP, maxHeight: window.innerHeight - bottom - 2 * GAP };
    setPlace({ ...across, ...along });
  }
  function close() {
    setPlace(null);
    if (onDone) onDone();
    else button.current!.focus();
  }
  function onKeyDown(event: KeyboardEvent) {
    const enabled = [...menu.current!.querySelectorAll<HTMLElement>('button:enabled')];
    const at = enabled.indexOf(document.activeElement as HTMLElement);
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) enabled.at((at + step) % enabled.length)!.focus();
    else if (event.key === 'Escape' || event.key === 'Tab') close();
    else return;
    event.preventDefault();
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className="menu-button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={toggle}
      >
        {icon === 'up' ? (
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2 6.5 5 3.5 8 6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <circle cx="8" cy="3" r="1.4" />
            <circle cx="8" cy="8" r="1.4" />
            <circle cx="8" cy="13" r="1.4" />
          </svg>
        )}
      </button>
      {place && (
        <div ref={menu} role="menu" aria-label={label} className="menu" style={place} onKeyDown={onKeyDown}>
          {items.map(({ label: name, action, isEnabled = true }) => (
            <button
              key={name}
              type="button"
              role="menuitem"
              disabled={!isEnabled}
              onClick={() => {
                close();
                action();
              }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
