export const DARK_TEXT = '#000000';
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

/** Also takes colors that let some of the background through, such as '#00000066'. */
export function parseSheerColor(value: unknown, background: string): string | null {
  const [, color, alpha] = /^(#[0-9a-f]{6})([0-9a-f]{2})$/i.exec(typeof value === 'string' ? value.trim() : '') ?? [];
  if (color === undefined) return parseColor(value);
  return mix(color.toLowerCase(), background, parseInt(alpha!, 16) / 255);
}

function channels(color: string): [number, number, number] {
  return [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16)) as [number, number, number];
}

function toHex(rgb: number[]): string {
  return `#${rgb.map(c => c.toString(16).padStart(2, '0')).join('')}`;
}

/** `color` laid over `background` at `strength`, 0 to 1. */
export function mix(color: string, background: string, strength: number): string {
  const under = channels(background);
  return toHex(channels(color).map((c, i) => Math.round(under[i]! + (c - under[i]!) * strength)));
}

/** The same hue and saturation at 20% lightness, which is how XMind colors text on a branch. */
export function darkShade(color: string): string {
  const rgb = channels(color).map(c => c / 255);
  const [max, min] = [Math.max(...rgb), Math.min(...rgb)];
  const range = max - min;
  const saturation = range === 0 ? 0 : range / (1 - Math.abs(max + min - 1));
  const low = 0.2 * (1 - saturation);
  // The small amount keeps exact values from falling to the next lower step.
  return toHex(rgb.map(c => Math.floor((low + (range === 0 ? 0 : ((c - min) / range) * 0.4 * saturation)) * 255 + 1e-6)));
}

/** WCAG relative luminance of a '#rrggbb' color, 0 (black) to 1 (white). */
function luminance(color: string): number {
  const channel = (start: number) => {
    const c = parseInt(color.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast of two colors, from 1 (the same) to 21 (black and white). */
export function contrast(a: string, b: string): number {
  const [darker, lighter] = [luminance(a), luminance(b)].sort((p, q) => p - q) as [number, number];
  return (lighter + 0.05) / (darker + 0.05);
}

/** The 0.3 cutoff matches XMind, which puts white text on saturated reds. */
export function readableOn(background: string): typeof DARK_TEXT | typeof LIGHT_TEXT {
  return luminance(background) < 0.3 ? LIGHT_TEXT : DARK_TEXT;
}
