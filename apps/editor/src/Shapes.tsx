import { missingImage, type AddressOf, type Drawn } from '@mindmap/core';
import { createContext, use } from 'react';

/** Where shapes on the screen get their pictures from. */
export const PictureAddress = createContext<AddressOf>(() => null);

/** Shows shapes from the core. Their attributes already have the names React uses. */
export function Shapes({ shapes }: { shapes: Drawn[] }) {
  return shapes.map((shape, i) => {
    if (shape.tag === 'image') return <Picture key={i} attributes={shape.attributes} />;
    const { tag: Tag, attributes, text, hint, children } = shape;
    return (
      <Tag key={i} {...attributes}>
        {hint !== undefined && <title>{hint}</title>}
        {text}
        {children && <Shapes shapes={children} />}
      </Tag>
    );
  });
}

function Picture({ attributes }: Pick<Drawn, 'attributes'>) {
  const address = use(PictureAddress)(String(attributes.href));
  return address === null ? <Shapes shapes={missingImage(attributes)} /> : <image {...attributes} href={address} />;
}
