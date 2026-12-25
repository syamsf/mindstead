/** Two ways to see the same map. */
export type View = 'map' | 'outline';

const STORED = 'view';

/** The view this device had last. Browsers can refuse to remember anything. */
export function rememberedView(): View {
  try {
    return localStorage.getItem(STORED) === 'outline' ? 'outline' : 'map';
  } catch {
    return 'map';
  }
}

export function rememberView(view: View): void {
  try {
    localStorage.setItem(STORED, view);
  } catch {
    // it opens as a map next time
  }
}

export function ViewSwitch({ view, onView }: { view: View; onView: (view: View) => void }) {
  const button = (label: string, value: View) => (
    <button type="button" aria-pressed={view === value} onClick={() => view !== value && onView(value)}>
      {label}
    </button>
  );
  return (
    <div className="view-switch" role="group" aria-label="View">
      {button('Map', 'map')}
      {button('Outline', 'outline')}
    </div>
  );
}
