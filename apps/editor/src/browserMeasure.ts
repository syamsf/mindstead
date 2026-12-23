import type { MeasureText } from '@mindmap/core';

export interface BrowserMeasure extends MeasureText {
  /** Forgets all widths, for when a font has arrived since they were measured. */
  forget(): void;
}

/** Measures text with the browser's own fonts. Widths are remembered per font. */
export function createBrowserMeasure(): BrowserMeasure {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('This browser cannot measure text');
  const caches = new Map<string, Map<string, number>>();

  const measure: MeasureText = (text, { family, size, weight, italic }) => {
    const font = `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`;
    let widths = caches.get(font);
    if (!widths) caches.set(font, (widths = new Map()));
    let width = widths.get(text);
    if (width === undefined) {
      context.font = font;
      width = context.measureText(text).width;
      widths.set(text, width);
    }
    return width;
  };
  return Object.assign(measure, { forget: () => caches.clear() });
}

/**
 * Loads the parts of the bundled font that `text` needs. It is split by writing system,
 * and text measured before its part arrives would get a box of the wrong size.
 */
export async function loadFonts(text: string): Promise<void> {
  // Italic letters come in files of their own. If either kind fails to load, the system font
  // is used instead, for both measuring and drawing.
  await Promise.allSettled(['', 'italic '].map(style => document.fonts.load(`${style}400 16px "Inter Variable"`, text)));
}

/** Calls `listener` whenever fonts have arrived. Typing can bring in a writing system the map did not use before. */
export function onFontsLoaded(listener: () => void): () => void {
  document.fonts.addEventListener('loadingdone', listener);
  return () => document.fonts.removeEventListener('loadingdone', listener);
}
