import { buildScene, drawEdge, drawOutline, hardToRead, setLayout, setTheme, setTopicStyle, themeOf, THEMES, type Scene } from '@mindmap/core';
import { memo, useMemo } from 'react';
import type { SectionProps } from '../Panel.tsx';
import { Shapes } from '../Shapes.tsx';
import { estimate, sample } from './LayoutPicker.tsx';
import { Pictures } from './Pictures.tsx';
import { Section } from './Section.tsx';

const CHOICES = THEMES.map(({ id, name }) => ({ value: id, name }));

export function ThemeSection({ sheet, onEdit }: Pick<SectionProps, 'sheet' | 'onEdit'>) {
  const lost = useMemo(() => hardToRead(sheet), [sheet]);
  return (
    <Section title="Theme" id="theme">
      <Pictures label="Theme" choices={CHOICES} value={themeOf(sheet) ?? undefined} onChoose={id => onEdit(current => setTheme(current, id))} picture={id => <Picture id={id} />} />
      {lost.length > 0 && (
        <>
          <p>Some topics have colors of their own that are hard to read on this theme.</p>
          <button type="button" className="small" onClick={() => onEdit(current => setTopicStyle(current, hardToRead(current), { textColor: null }))}>
            Reset those
          </button>
        </>
      )}
    </Section>
  );
}

const drawn = new Map<string, Scene>();

/** The same seven topics in each theme. */
function sampleIn(id: string): Scene {
  let scene = drawn.get(id);
  if (!scene) {
    const { sheet } = setLayout(setTheme({ rootTopic: sample(1, 1, 1) }, id)!.sheet, ['r'], 'logicRight')!;
    drawn.set(id, (scene = buildScene(sheet, estimate)));
  }
  return scene;
}

const Picture = memo(function Picture({ id }: { id: string }) {
  const scene = sampleIn(id);
  const { x, y, w, h } = scene.bounds;
  const margin = 24;
  return (
    <svg className="theme-picture" viewBox={`${x - margin} ${y - margin} ${w + 2 * margin} ${h + 2 * margin}`} style={{ background: scene.background }} aria-hidden="true">
      <Shapes shapes={scene.edges.map(edge => drawEdge({ ...edge, width: 2 * edge.width }))} />
      <Shapes shapes={scene.nodes.flatMap(node => drawOutline(node, scene))} />
      {scene.nodes.map(({ key, box, size: { title }, style }) => (
        <rect key={key} x={box.x + title.x} y={box.y + title.y + title.h * 0.35} width={title.w} height={title.h * 0.3} fill={style.textColor} opacity={0.6} />
      ))}
    </svg>
  );
});
