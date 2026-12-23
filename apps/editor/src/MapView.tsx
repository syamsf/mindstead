import { isWithin, type Place, type Scene } from '@mindmap/core';
import { memo, useEffect, useMemo, useRef } from 'react';
import { TopicNode } from './TopicNode.tsx';
import { usePointer, type DragPicture } from './usePointer.ts';
import { pan, zoomAt, type Viewport } from './viewport.ts';

const PIXELS_PER_LINE = 16; // for mice that report scrolling in lines

interface Props {
  scene: Scene;
  selection: string[];
  viewport: Viewport;
  /** Whether a title is being typed, when Space is an ordinary character. */
  isTyping: boolean;
  onViewport: (update: (v: Viewport) => Viewport) => void;
  onSelect: (keys: string[]) => void;
  onMove: (keys: string[], to: Place) => void;
  onEditTitle: (key: string) => void;
  onAddFloating: (center: { x: number; y: number }) => void;
  /** Must stay the same function, or every topic is drawn again. */
  onFold: (key: string, isFolded: boolean) => void;
}

export function MapView({ scene, onFold, ...props }: Props) {
  const { selection, viewport, onViewport } = props;
  const svg = useRef<SVGSVGElement>(null);
  const { picture, isSpaceHeld, handlers } = usePointer({ view: svg, scene, ...props });

  useEffect(() => {
    const element = svg.current?.parentElement; // so that it also works over the title field
    if (!element) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? PIXELS_PER_LINE : 1;
      const dx = event.deltaX * unit;
      const dy = event.deltaY * unit;
      if (event.ctrlKey || event.metaKey) {
        // Trackpad pinches arrive as Ctrl+wheel with small steps, mouse wheels with large ones.
        const step = Math.max(-25, Math.min(25, dy));
        const { left, top } = element!.getBoundingClientRect();
        const point = { x: event.clientX - left, y: event.clientY - top };
        onViewport(v => zoomAt(v, point, Math.exp(-step * 0.01)));
      } else {
        onViewport(v => pan(v, -dx, -dy));
      }
    }
    // React's onWheel is passive and cannot stop the browser from zooming the whole page.
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [onViewport]);

  const selected = useMemo(() => new Set(selection), [selection]);
  const dragged = picture?.kind === 'topics' ? picture.keys : null;
  const faded = useMemo(() => {
    const keys = scene.nodes.map(node => node.key);
    return new Set(dragged && keys.filter(key => dragged.some(top => isWithin(key, top))));
  }, [scene, dragged]);

  return (
    <svg ref={svg} className="map" data-space={isSpaceHeld} style={{ background: scene.background }} {...handlers}>
      <g role="tree" aria-label="Topics" aria-multiselectable="true" transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.scale})`}>
        <SceneContent scene={scene} selected={selected} faded={faded} onFold={onFold} />
      </g>
      {picture && (
        <g className="drag" transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.scale})`}>
          <Drag scene={scene} picture={picture} />
        </g>
      )}
    </svg>
  );
}

interface ContentProps extends Pick<Props, 'scene' | 'onFold'> {
  selected: ReadonlySet<string>;
  faded: ReadonlySet<string>;
}

/** Separate so that panning and zooming do not redraw every topic. */
const SceneContent = memo(function SceneContent({ scene, selected, faded, onFold }: ContentProps) {
  return (
    <>
      {scene.edges.map(edge => (
        <path
          key={edge.key}
          d={edge.d}
          stroke={edge.color}
          strokeWidth={edge.width}
          fill="none"
          className={faded.has(edge.key) ? 'faded' : undefined}
        />
      ))}
      {scene.nodes.map(node => (
        <TopicNode
          key={node.key}
          node={node}
          background={scene.background}
          isSelected={selected.has(node.key)}
          isFaded={faded.has(node.key)}
          onFold={onFold}
        />
      ))}
    </>
  );
});

function Drag({ scene, picture }: { scene: Scene; picture: DragPicture }) {
  if (picture.kind === 'box') {
    const { x, y, w, h } = picture.rect;
    return <rect className="selection-box" x={x} y={y} width={w} height={h} />;
  }
  const boxOf = (key: string) => scene.nodes.find(node => node.key === key)?.box;
  const { keys, moved, drop } = picture;
  const into = drop?.into === undefined ? undefined : boxOf(drop.into);
  return (
    <>
      {keys.map(key => {
        const box = boxOf(key);
        return box && <rect key={key} className="dragged" x={box.x + moved.x} y={box.y + moved.y} width={box.w} height={box.h} rx={8} />;
      })}
      {into && <rect className="drop-mark" x={into.x - 3} y={into.y - 3} width={into.w + 6} height={into.h + 6} rx={11} />}
      {drop?.line && <path className="drop-mark" d={`M${drop.line.x1} ${drop.line.y}H${drop.line.x2}`} />}
    </>
  );
}
