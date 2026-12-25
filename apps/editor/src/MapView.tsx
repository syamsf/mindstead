import { drawBack, drawBrackets, drawEdge, drawFront, drawTabs, FADED, isWithin, partOf, titleOf, type ContentFlag, type Highlight, type Place, type Rect, type Scene, type SceneGroup, type SceneRelationship } from '@mindmap/core';
import { memo, useEffect, useMemo, useRef } from 'react';
import type { LinkState } from './links.ts';
import { Shapes } from './Shapes.tsx';
import { TopicNode } from './TopicNode.tsx';
import { usePointer, type DragPicture } from './usePointer.ts';
import { pan, zoomAt, type Viewport } from './viewport.ts';

const PIXELS_PER_LINE = 16; // for mice that report scrolling in lines

interface Props {
  scene: Scene;
  selection: string[];
  highlight: Highlight | null;
  viewport: Viewport;
  /** Whether a title is being typed, when Space is an ordinary character. */
  isTyping: boolean;
  /** The map can only be moved, and what is pressed is only told to `onSelect`. */
  isFixed: boolean;
  onViewport: (update: (v: Viewport) => Viewport) => void;
  onSelect: (keys: string[]) => void;
  onMove: (keys: string[], to: Place) => void;
  onEditTitle: (key: string) => void;
  onAddFloating: (center: { x: number; y: number }) => void;
  onTap?: () => void;
  /** The topic a relationship starts at, while the other one is being chosen. */
  relatingFrom: string | null;
  /** The key of the other topic, or null to give up. */
  onRelate: (key: string | null) => void;
  /** Must stay the same function, or every topic is drawn again. */
  onFold: (key: string, isFolded: boolean) => void;
  /** Called for the checkbox on a topic. Must stay the same function as well. */
  onTick: (key: string) => void;
  /** Called for an icon on a topic. Must stay the same function as well. */
  onFlag: (key: string, flag: ContentFlag) => void;
  /** For the topics being shown that have a link. */
  links: ReadonlyMap<string, LinkState>;
  /** The keys of topics with a mark around them. */
  outlined: ReadonlySet<string>;
  /** The topic that files would go to if they were let go now. */
  target: string | null;
}

export function MapView({ scene, highlight, outlined, onFold, onTick, onFlag, target, links, ...props }: Props) {
  const { selection, viewport, onViewport, relatingFrom } = props;
  const svg = useRef<SVGSVGElement>(null);
  const { picture, aim, isSpaceHeld, handlers } = usePointer({ view: svg, scene, ...props });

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

  const start = relatingFrom === null ? undefined : scene.nodes.find(node => node.key === relatingFrom);
  const targeted = target === null ? undefined : scene.nodes.find(node => node.key === target);

  return (
    <svg ref={svg} className="map" data-space={isSpaceHeld} data-choosing={start !== undefined} style={{ background: scene.background }} {...handlers}>
      <g role="tree" aria-label="Topics" aria-multiselectable="true" transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.scale})`}>
        <SceneContent scene={scene} selected={selected} faded={faded} highlight={highlight} outlined={outlined} isFixed={props.isFixed} onFold={onFold} onTick={onTick} onFlag={onFlag} links={links} />
        {targeted && <rect className="drop-target" {...outlineOf(targeted.box)} />}
      </g>
      {start && aim && (
        <g className="drag" transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.scale})`}>
          <path className="aim" d={`M${start.box.x + start.box.w / 2} ${start.box.y + start.box.h / 2}L${aim.x} ${aim.y}`} />
        </g>
      )}
      {picture && (
        <g className="drag" transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.scale})`}>
          <Drag scene={scene} picture={picture} scale={viewport.scale} />
        </g>
      )}
    </svg>
  );
}

interface ContentProps extends Pick<Props, 'scene' | 'highlight' | 'outlined' | 'isFixed' | 'onFold' | 'onTick' | 'onFlag' | 'links'> {
  selected: ReadonlySet<string>;
  faded: ReadonlySet<string>;
}

/** Separate so that panning and zooming do not redraw every topic. */
const SceneContent = memo(function SceneContent({ scene, selected, faded, highlight, outlined, isFixed, onFold, onTick, onFlag, links }: ContentProps) {
  return (
    <>
      <Shapes shapes={drawBack(scene, highlight)} />
      {scene.edges.map(edge => (
        <g key={edge.key} className={faded.has(edge.key) ? 'faded' : undefined} opacity={highlight?.faded.has(edge.key) ? FADED : undefined}>
          <Shapes shapes={[drawEdge(edge)]} />
        </g>
      ))}
      <Shapes shapes={drawTabs(scene, highlight)} />
      <Shapes shapes={drawBrackets(scene, highlight)} />
      {scene.groups.map((group, i) => group.kind === 'boundary' && <Frame key={`${group.key} ${i}`} group={group} isSelected={selected.has(group.key)} />)}
      {scene.relationships.map(line => (
        <Line key={line.key} scene={scene} line={line} isSelected={selected.has(line.key)} />
      ))}
      {scene.nodes.map(node => (
        <TopicNode
          key={node.key}
          node={node}
          background={scene.background}
          isSelected={selected.has(node.key)}
          isOutlined={outlined.has(node.key)}
          isFaded={faded.has(node.key)}
          isDimmed={highlight?.faded.has(node.key) ?? false}
          isHolding={highlight?.holding.has(node.key) ?? false}
          isFixed={isFixed}
          link={links.get(node.key) ?? null}
          onFold={onFold}
          onTick={onTick}
          onFlag={onFlag}
        />
      ))}
      <g className="front">
        <Shapes shapes={drawFront(scene, highlight)} />
      </g>
    </>
  );
});

/** Takes clicks on the line and the title of a boundary. What is inside belongs to the map. */
function Frame({ group: { key, rect, title, text }, isSelected }: { group: SceneGroup; isSelected: boolean }) {
  const { x, y, w, h } = rect;
  return (
    <g data-part={key} role="group" aria-label={text ? `Boundary “${text}”` : 'Boundary'}>
      <rect className="part-line" x={x} y={y} width={w} height={h} rx={8} />
      {title && <rect className="part-tab" x={title.x} y={title.y} width={title.w} height={title.h} />}
      {isSelected && <rect className="selection" {...outlineOf(rect)} />}
    </g>
  );
}

/** Takes clicks on a relationship. It is beneath the topics, so that it never takes a click meant for one of them. */
function Line({ scene, line: { key, from, to, d, label }, isSelected }: { scene: Scene; line: SceneRelationship; isSelected: boolean }) {
  const nameOf = (end: string) => (partOf(end) ? 'a boundary' : `“${titleOf(scene.nodes.find(node => node.key === end)?.topic)}”`);
  const name = label ? ` “${label.lines.join(' ')}”` : '';
  return (
    <g data-part={key} role="group" aria-label={`Relationship${name} from ${nameOf(from)} to ${nameOf(to)}`}>
      {isSelected && <path className="selection-line" d={d} />}
      <path className="part-line" d={d} />
      {label && <rect className="part-tab" x={label.rect.x} y={label.rect.y} width={label.rect.w} height={label.rect.h} />}
      {isSelected && label && <rect className="selection" {...outlineOf(label.rect)} />}
    </g>
  );
}

function Drag({ scene, picture, scale }: { scene: Scene; picture: DragPicture; scale: number }) {
  if (picture.kind === 'box') {
    const { x, y, w, h } = picture.rect;
    return <rect className="selection-box" x={x} y={y} width={w} height={h} />;
  }
  const boxOf = (key: string) => scene.nodes.find(node => node.key === key)?.box;
  const { keys, moved, drop } = picture;
  const held = boxOf(keys[0]!);
  const outline = held && { ...held, x: held.x + moved.x, y: held.y + moved.y };
  const parent = drop && 'parent' in drop.to ? boxOf(drop.to.parent) : undefined;
  const isDetaching = drop !== null && 'floating' in drop.to && keys.some(key => key.startsWith('r'));
  const into = drop?.into === undefined ? undefined : boxOf(drop.into);
  return (
    <>
      {keys.map(key => {
        const box = boxOf(key);
        return box && <rect key={key} className="dragged" x={box.x + moved.x} y={box.y + moved.y} width={box.w} height={box.h} rx={8} />;
      })}
      {outline && parent && <path className="drop-parent" d={joining(parent, outline)} />}
      {outline && isDetaching && (
        <text className="drop-hint" x={outline.x + outline.w / 2} y={outline.y + outline.h + 18 / scale} fontSize={12 / scale}>
          Release to detach
        </text>
      )}
      {into && <rect className="drop-mark" {...outlineOf(into)} />}
      {drop?.line && <path className="drop-mark" d={`M${drop.line.x1} ${drop.line.y1}L${drop.line.x2} ${drop.line.y2}`} />}
    </>
  );
}

const outlineOf = ({ x, y, w, h }: Rect) => ({ x: x - 3, y: y - 3, width: w + 6, height: h + 6, rx: 11 });

/** A line between the sides of two boxes that face each other. */
function joining(from: Rect, to: Rect): string {
  const isRight = to.x + to.w / 2 >= from.x + from.w / 2;
  const [start, end] = isRight ? [from.x + from.w, to.x] : [from.x, to.x + to.w];
  return `M${start} ${from.y + from.h / 2}L${end} ${to.y + to.h / 2}`;
}
