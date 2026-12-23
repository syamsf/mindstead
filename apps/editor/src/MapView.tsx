import type { Scene } from '@mindmap/core';
import { memo, useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import { TopicNode } from './TopicNode.tsx';
import { pan, zoomAt, type Viewport } from './viewport.ts';

const PIXELS_PER_LINE = 16; // for mice that report scrolling in lines

interface Props {
  scene: Scene;
  selection: ReadonlySet<string>;
  /** A press on a topic, or on empty canvas (null). `isAdding` is true with Shift or Ctrl held. */
  onPick: (key: string | null, isAdding: boolean) => void;
  onEditTitle: (key: string) => void;
  viewport: Viewport;
  onViewport: (update: (v: Viewport) => Viewport) => void;
}

export function MapView({ scene, selection, onPick, onEditTitle, viewport, onViewport }: Props) {
  const svg = useRef<SVGSVGElement>(null);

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

  const last = useRef<{ x: number; y: number } | null>(null);
  function onPointerDown(event: PointerEvent<SVGSVGElement>) {
    if (event.button > 1 || !event.isPrimary) return;
    last.current = { x: event.clientX, y: event.clientY };
    onPick(topicKeyOf(event), event.shiftKey || event.ctrlKey || event.metaKey);
  }
  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    if (!last.current || !event.isPrimary) return;
    // Only now, because capturing takes later click events away from the topic that was pressed.
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const dx = event.clientX - last.current.x;
    const dy = event.clientY - last.current.y;
    last.current = { x: event.clientX, y: event.clientY };
    onViewport(v => pan(v, dx, dy));
  }
  function onPointerEnd() {
    last.current = null;
  }

  function onDoubleClick(event: MouseEvent) {
    const key = topicKeyOf(event);
    if (key !== null) onEditTitle(key);
  }

  return (
    <svg
      ref={svg}
      onDoubleClick={onDoubleClick}
      className="map"
      style={{ background: scene.background }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      <g role="tree" aria-label="Topics" aria-multiselectable="true" transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.scale})`}>
        <SceneContent scene={scene} selection={selection} />
      </g>
    </svg>
  );
}

/** Separate so that panning and zooming do not redraw every topic. */
const SceneContent = memo(function SceneContent({ scene, selection }: Pick<Props, 'scene' | 'selection'>) {
  return (
    <>
      {scene.edges.map(edge => (
        <path key={edge.key} d={edge.d} fill="none" stroke={edge.color} strokeWidth={edge.width} />
      ))}
      {scene.nodes.map(node => (
        <TopicNode key={node.key} node={node} background={scene.background} isSelected={selection.has(node.key)} />
      ))}
    </>
  );
});

function topicKeyOf(event: { target: EventTarget }): string | null {
  return (event.target as Element).closest('[data-key]')?.getAttribute('data-key') ?? null;
}
