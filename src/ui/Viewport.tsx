import { useEffect, useRef, useState } from 'react';
import { Scene3D } from '../renderer/Scene3D';
import { useStore } from '../store/store';
import { useT } from './i18n';
import { EstimateModal } from './EstimateModal';
import { LayerChecks } from './LayerChecks';


export function Viewport({ visible }: { visible: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene3D | null>(null);
  const t = useT();
  const [axisLock, setAxisLock] = useState(true);
  const [showLayers, setShowLayers] = useState(false);
  const [showEstimate, setShowEstimate] = useState(false);
  const result = useStore((s) => s.result);
  const design = useStore((s) => s.design);
  const selected = useStore((s) => s.selected);
  const hidden = useStore((s) => s.hidden);
  const highlight = useStore((s) => s.highlight);
  const toggleHidden = useStore((s) => s.toggleHidden);

  useEffect(() => {
    const s = new Scene3D(host.current!, {
      onSelect: (id) => useStore.getState().select(id),
      onDragEnd: (id, dx, dz) => useStore.getState().setPillar(id, { dx: Math.abs(dx) < 1e-6 ? undefined : dx, dz: Math.abs(dz) < 1e-6 ? undefined : dz }),
    });
    scene.current = s;
    return () => s.dispose();
  }, []);

  useEffect(() => {
    scene.current?.update(result, {
      selected,
      hidden,
      highlight,
      overrides: design.pillarOverrides,
      pillarVariety: design.settings.layers.pillars.varietyId,
      length: design.settings.length,
      width: design.settings.width,
      axisLock,
      targetSpacing:
        design.settings.spacingMode === 'count'
          ? design.settings.length / Math.max(1, Math.round(design.settings.count) - 1)
          : design.settings.spacing,
      wall: design.settings.template === 'leanto',
      secondarySpacing: design.settings.secondarySpacing,
    });
  }, [result, selected, hidden, highlight, design, axisLock]);

  // No view buttons: reframe the 3D view whenever the size or template changes.
  const { length, width, template } = design.settings;
  const sized = useRef(false);
  useEffect(() => {
    if (!sized.current) {
      sized.current = true;
      return;
    }
    scene.current?.setView('3d');
  }, [length, width, template]);

  return (
    <div className={`viewport ${visible ? '' : 'offscreen'}`}>
      <div ref={host} className="canvas-host" />
      <div className="view-buttons">
        <button className={showLayers ? 'on' : ''} onClick={() => setShowLayers(!showLayers)}>
          {t('layers')}
        </button>
        <button className={hidden.dims ? '' : 'on'} onClick={() => toggleHidden('dims')} aria-pressed={!hidden.dims}>
          ↔ {t('dims')}
        </button>
        <button className="est-btn" onClick={() => setShowEstimate(true)}>
          {t('estimate')}
        </button>
      </div>
      {showLayers && (
        <div className="layer-toggles">
          <LayerChecks />
        </div>
      )}
      {selected && !selected.startsWith('layer:') && (
        <label className="axis-lock">
          <input type="checkbox" checked={axisLock} onChange={(e) => setAxisLock(e.target.checked)} /> {t('axisLock')}
        </label>
      )}
      {showEstimate && <EstimateModal onClose={() => setShowEstimate(false)} />}
    </div>
  );
}
