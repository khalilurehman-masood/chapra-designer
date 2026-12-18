import type { LayerKey } from '../engine/types';
import { useStore } from '../store/store';
import { useT } from './i18n';

/** Layers from the ground up. */
export const LAYERS_GROUND_UP: LayerKey[] = ['pillars', 'primary', 'secondary', 'chik1', 'plastic', 'pankha', 'kaani', 'chik2', 'binding'];

/** The layer switches, shared by the Layers menu and the estimate. Unticked layers are greyed. */
export function LayerChecks({ columns = 1 }: { columns?: 1 | 2 }) {
  const t = useT();
  const layers = useStore((s) => s.design.settings.layers);
  const toggle = useStore((s) => s.toggleLayer);
  return (
    <div className={`layer-checks cols-${columns}`}>
      {LAYERS_GROUND_UP.map((l) => (
        <label key={l} className={layers[l].on ? '' : 'off'}>
          <input type="checkbox" checked={layers[l].on} onChange={() => toggle(l)} /> {t(l)}
        </label>
      ))}
    </div>
  );
}
