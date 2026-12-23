import type { Drawn } from '@mindmap/core';

/** Shows shapes from the core. Their attributes already have the names React uses. */
export function Shapes({ shapes }: { shapes: Drawn[] }) {
  return shapes.map(({ tag: Tag, attributes, text, hint, children }, i) => (
    <Tag key={i} {...attributes}>
      {hint !== undefined && <title>{hint}</title>}
      {text}
      {children && <Shapes shapes={children} />}
    </Tag>
  ));
}
