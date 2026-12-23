export const DARK_TEXT = '#1d2329';
export const LIGHT_TEXT = '#ffffff';

/**
 * Accepts only plain hex colors. Values come from untrusted files and end up in SVG
 * attributes, where something like url(...) could fetch from the network.
 */
export function parseColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())?.[1]?.toLowerCase();
  if (!hex) return null;
  return hex.length === 3 ? `#${[...hex].map(c => c + c).join('')}` : `#${hex}`;
}

/** WCAG relative luminance of a '#rrggbb' color, 0 (black) to 1 (white). */
function luminance(color: string): number {
  const channel = (start: number) => {
    const c = parseInt(color.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** The 0.3 cutoff matches XMind, which puts white text on saturated reds. */
export function readableOn(background: string): typeof DARK_TEXT | typeof LIGHT_TEXT {
  return luminance(background) < 0.3 ? LIGHT_TEXT : DARK_TEXT;
}
