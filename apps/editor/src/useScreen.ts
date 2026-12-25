import { useLayoutEffect, useSyncExternalStore } from 'react';

const PHONE_WIDTH = 700;
/** No tablet is as narrow as this, whichever way it is held. */
const PHONE_SIDE = 500;
/** From these widths on, the header has room for all buttons, and for all that add or undo something. */
const ALL_BUTTONS = 1420;
const ALL_TOOLS = 1090;
/** Less than this can be missing for other reasons than a keyboard. */
const KEYBOARD = 80;

/** Not by the height of the window, because a keyboard makes that small on a tablet as well. */
function isPhone(): boolean {
  if (window.innerWidth < PHONE_WIDTH) return true;
  return Math.min(window.screen.width, window.screen.height) < PHONE_SIDE && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
}

/** Which of the header's buttons are in its menu instead, because there is no room for them. */
export type Tucked = 'none' | 'some' | 'most';
const tucked = (): Tucked => (window.innerWidth >= ALL_BUTTONS ? 'none' : window.innerWidth >= ALL_TOOLS ? 'some' : 'most');

/** What can be seen of the page, without counting that someone zoomed in to read something. */
function visibleHeight(): number {
  const seen = window.visualViewport;
  return seen ? Math.round(seen.height * seen.scale) : window.innerHeight;
}

function watch(onChange: () => void): () => void {
  const seen = window.visualViewport;
  window.addEventListener('resize', onChange);
  seen?.addEventListener('resize', onChange);
  return () => {
    window.removeEventListener('resize', onChange);
    seen?.removeEventListener('resize', onChange);
  };
}

/** Whether the page is arranged for a phone, how much of its height the keyboard leaves, and what the header of a computer has room for. */
export function useScreen(): { isPhone: boolean; height: number; tucked: Tucked } {
  return { isPhone: useSyncExternalStore(watch, isPhone), height: useSyncExternalStore(watch, visibleHeight), tucked: useSyncExternalStore(watch, tucked) };
}

/** Tells the style sheet the same. Used once, for the whole page. */
export function useScreenStyles(): void {
  const { isPhone: isOnPhone } = useScreen();
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('phone', isOnPhone);
  }, [isOnPhone]);

  useLayoutEffect(() => {
    /** iPhones lay their keyboard over the page and move the page up beneath it. */
    function follow() {
      const { style } = document.documentElement;
      const height = visibleHeight();
      const isCovered = window.innerHeight - height > KEYBOARD;
      style.setProperty('--height', isCovered ? `${height}px` : '');
      style.setProperty('--top', isCovered ? `${Math.round(window.visualViewport!.offsetTop)}px` : '');
    }
    follow();
    const seen = window.visualViewport;
    const stop = watch(follow);
    seen?.addEventListener('scroll', follow);
    return () => {
      stop();
      seen?.removeEventListener('scroll', follow);
    };
  }, []);
}
