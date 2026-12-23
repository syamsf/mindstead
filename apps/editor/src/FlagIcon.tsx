import type { ContentFlag } from '@mindmap/core';

/** Original line drawings on a 14 x 14 grid, with what each one means. */
const ICONS: Record<ContentFlag, { title: string; path: string }> = {
  note: { title: 'Has a note', path: 'M2 4h10M2 7h10M2 10h6' },
  label: { title: 'Has labels', path: 'M2 4h6l4 3-4 3H2z' },
  marker: { title: 'Has markers', path: 'M3 12V2h7l-2 2.5L10 7H3' },
  task: { title: 'Is a task', path: 'M2.5 2.5h9v9h-9zM4.5 7l2 2 3-4' },
  link: { title: 'Has a link', path: 'M6 3H3v8h8V8M8 2.5h3.5V6M11.5 2.5L6.5 7.5' },
  attachment: { title: 'Has an attached file', path: 'M10 5v5a3 3 0 0 1-6 0V4a2 2 0 0 1 4 0v5.5' },
  image: { title: 'Has an image', path: 'M2 3h10v8H2zM2 10l3-3 2 2 2-2 3 3M9 5.2v.1' },
  equation: { title: 'Has an equation', path: 'M2 8l1.5-1L6 12l2-10h4' },
  summary: { title: 'Has a summary', path: 'M4 2q3 0 3 2.5T10 7Q7 7 7 9.500T4 12' },
  boundary: { title: 'Has a boundary', path: 'M2 5V2h3M9 2h3v3M12 9v3H9M5 12H2V9' },
  relationship: { title: 'Is connected to another topic', path: 'M2 10Q7 1 12 8M12 8l-.5-3.500M12 8L8.700 7' },
  callout: { title: 'Has a callout', path: 'M2 3h10v6H8l-2 3V9H2z' },
  audio: { title: 'Has an audio note', path: 'M5 6V4a2 2 0 0 1 4 0v2a2 2 0 0 1-4 0M3 6.500a4 4 0 0 0 8 0M7 10.500V13' },
};

export function FlagIcon({ flag, x, y, color }: { flag: ContentFlag; x: number; y: number; color: string }) {
  const { title, path } = ICONS[flag];
  return (
    <g transform={`translate(${x} ${y})`} opacity={0.75}>
      <title>{title}</title>
      <rect width={14} height={14} fill="transparent" />
      <path d={path} fill="none" stroke={color} strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}
