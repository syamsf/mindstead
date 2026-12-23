import { canonicalMarker, drawMarker, MARKER_GROUPS } from '@mindmap/core';
import { memo } from 'react';
import { Shapes } from '../Shapes.tsx';

export const MarkerIcon = memo(function MarkerIcon({ id }: { id: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <Shapes shapes={drawMarker(id, 0, 0, 16)} />
    </svg>
  );
});

export function MarkerPicker({ active, onToggle }: { active: string[]; onToggle: (id: string) => void }) {
  const pressed = new Set(active.map(canonicalMarker));
  return (
    <div className="marker-picker">
      {MARKER_GROUPS.map(({ id: group, name, markers }) => (
        <div key={group} role="group" aria-label={name}>
          <h3>{name}</h3>
          <div className="marker-grid">
            {markers.map(marker => (
              <button key={marker.id} type="button" aria-label={marker.name} aria-pressed={pressed.has(marker.id)} onClick={() => onToggle(marker.id)}>
                <MarkerIcon id={marker.id} />
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
