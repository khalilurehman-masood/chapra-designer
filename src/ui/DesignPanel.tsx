import { useEffect, useRef, type ReactNode } from 'react';
import { findVariety, sizeLabel, templateRowPillars } from '../engine/catalogue';
import { fmtFt, ROW_LETTERS } from '../engine/generate';
import type { CoverLayerKey, LayerKey, Settings, TemplateKind } from '../engine/types';
import { useStore } from '../store/store';
import { Field, Seg } from './controls';
import { CountStepper, FtStepper } from './Stepper';
import { AddSizeButton, SizeChips } from './AddSize';
import { useName, useT, type TKey } from './i18n';

type SectionKey = LayerKey | 'project';

function Section({ k, title, children, badge }: { k: SectionKey; title: string; children: ReactNode; badge?: ReactNode }) {
  const open = useStore((s) => s.openLayer === k);
  const off = useStore((s) => k !== 'project' && !s.design.settings.layers[k].on);
  const setOpen = useStore((s) => s.setOpenLayer);
  const ref = useRef<HTMLElement>(null);
  const first = useRef(true);
  // When this section opens, scroll the panel so it sits at the top (not on first load).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!open || !ref.current) return;
    const el = ref.current;
    const box = el.closest('.side') as HTMLElement | null;
    if (!box) return;
    // Wait a frame so the section above has finished collapsing.
    requestAnimationFrame(() => {
      const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 8;
      box.scrollTo({ top, behavior: 'smooth' });
    });
  }, [open]);
  return (
    <section ref={ref} className={`acc ${open ? 'open' : ''} ${off ? 'off' : ''}`}>
      <button className="acc-head" onClick={() => setOpen(k)} type="button">
        <span>{title}</span>
        {badge}
        <span className="chev">{open ? '−' : '+'}</span>
      </button>
      {open && <div className="acc-body">{children}</div>}
    </section>
  );
}

export function DesignPanel() {
  const t = useT();
  const name = useName();
  const s = useStore((st) => st.design.settings);
  const overrides = useStore((st) => st.design.pillarOverrides);
  const cat = useStore((st) => st.catalogue);
  const result = useStore((st) => st.result);
  const selected = useStore((st) => st.selected);
  const set = useStore((st) => st.setSettings);
  const secLines = Math.max(1, result.info.secondaryLines ?? 1);
  const setLayer = useStore((st) => st.setLayer);
  const setPillar = useStore((st) => st.setPillar);
  const setRowPillar = useStore((st) => st.setRowPillar);

  const varietiesOf = (kind: string) => cat.varieties.filter((v) => v.kind === kind);
  const pillarVar = findVariety(cat, s.layers.pillars.varietyId);
  const sel = result.pillars.find((p) => p.id === selected);

  const changeTemplate = (tpl: TemplateKind) => set({ template: tpl, rowPillars: templateRowPillars(tpl, pillarVar) });
  const changePillarVariety = (id: string) => {
    const v = findVariety(cat, id);
    // Keep the same lengths in the new variety where possible.
    const rowPillars = s.rowPillars.map((sid) => {
      if (!sid) return sid;
      const len = pillarVar?.sizes.find((z) => z.id === sid)?.a;
      return v?.sizes.find((z) => z.a === len)?.id ?? v?.sizes[0]?.id ?? sid;
    });
    useStore.getState().setSettings({ rowPillars, layers: { ...s.layers, pillars: { on: true, varietyId: id } } } as Partial<Settings>);
  };

  const varietySelect = (key: Exclude<LayerKey, 'pillars'>, kind: string) => (
    <Field label={t('material')}>
      <select value={s.layers[key].varietyId} onChange={(e) => setLayer(key, { varietyId: e.target.value, allowedSizes: [] })}>
        {varietiesOf(kind).map((v) => (
          <option key={v.id} value={v.id}>
            {name(v)}
          </option>
        ))}
      </select>
    </Field>
  );


  const coverSection = (key: CoverLayerKey, kind: string) => {
    const cfg = s.layers[key];
    const v = findVariety(cat, cfg.varietyId);
    const lines = result.lines.filter((l) => l.layer === key);
    const badge = cfg.on ? <span className="badge">{lines.reduce((a, l) => a + l.needed, 0)}</span> : undefined;
    return (
      <Section k={key} title={t(key as TKey)} badge={badge}>
        {varietySelect(key, kind)}
        <div className="field col">
          <span>{t('sizesAllowed')}</span>
          <div className="chips">
            {v?.sizes.filter((z) => z.avail !== 'none').map((z) => {
              const on = !cfg.allowedSizes.length || cfg.allowedSizes.includes(z.id);
              return (
                <button
                  key={z.id}
                  type="button"
                  className={`chip ${on ? 'on' : ''}`}
                  onClick={() => {
                    const all = v.sizes.map((q) => q.id);
                    const cur = cfg.allowedSizes.length ? cfg.allowedSizes : all;
                    const next = on ? cur.filter((x) => x !== z.id) : [...cur, z.id];
                    if (next.length) setLayer(key, { allowedSizes: next.length === all.length ? [] : next });
                  }}
                >
                  {sizeLabel(v, z)}
                </button>
              );
            })}
            <AddSizeButton
              varietyId={cfg.varietyId}
              onAdded={(id) => cfg.allowedSizes.length && setLayer(key, { allowedSizes: [...cfg.allowedSizes, id] })}
            />
          </div>
        </div>
        {key !== 'plastic' && (
          <Field label={t('acrossSlope')}>
            <Seg
              value={['fewest', 'one'].includes(cfg.acrossSlope as string) ? 'fewest' : 'auto'}
              onChange={(acrossSlope) => setLayer(key, { acrossSlope })}
              options={[
                { v: 'auto', label: t('auto') },
                { v: 'fewest', label: t('fewestMats') },
              ]}
            />
          </Field>
        )}
        {key === 'plastic' ? (
          <>
            <Field label={t('sheetOverlap')}>
              <FtStepper label={t('sheetOverlap')} value={s.sheetOverlap} onChange={(sheetOverlap) => set({ sheetOverlap })} max={4} step={0.25} presets={[0.5, 1, 1.5]} />
            </Field>
            {s.template === 'v' && (
              <Field label={t('ridgeCrossing')}>
                <FtStepper label={t('ridgeCrossing')} value={s.ridgeCrossing} onChange={(ridgeCrossing) => set({ ridgeCrossing })} max={4} step={0.25} presets={[0.5, 1, 1.5, 2]} />
              </Field>
            )}
          </>
        ) : (
          <Field label={t('seamOverlap')}>
            <FtStepper label={t('seamOverlap')} value={s.coverOverlap} onChange={(coverOverlap) => set({ coverOverlap })} min={0.25} max={4} step={0.25} presets={[0.5, 1, 1.5]} />
          </Field>
        )}
        <p className="note">{lines.map((l) => `${l.needed} × ${l.sizeLabel}`).join(', ')}</p>
      </Section>
    );
  };

  const rowCount = 3;
  return (
    <div className="panel">
      <Section k="project" title={t('project')}>
        <Field label={t('template')}>
          <select value={s.template} onChange={(e) => changeTemplate(e.target.value as TemplateKind)}>
            <option value="v">{t('tplV')}</option>
            <option value="single">{t('tplSingle')}</option>
            <option value="leanto">{t('tplLeanto')}</option>
          </select>
        </Field>
        <Field label={t('length')}>
          <FtStepper label={t('length')} value={s.length} onChange={(length) => set({ length })} min={4} max={300} step={1} presets={[20, 30, 40, 50, 60]} />
        </Field>
        <Field label={t('width')}>
          <FtStepper label={t('width')} value={s.width} onChange={(width) => set({ width })} min={4} max={120} step={1} presets={[10, 15, 20, 25, 30]} />
        </Field>
        {s.template === 'v' && (
          <Field label={t('centrePos')}>
            <div className="slider-read">
              <input
                type="range"
                min={Math.ceil(s.width * 0.2 * 2) / 2}
                max={Math.floor(s.width * 0.8 * 2) / 2}
                step={0.5}
                value={Math.round(s.centreRowPos * s.width * 2) / 2}
                onChange={(e) => set({ centreRowPos: parseFloat(e.target.value) / s.width })}
              />
              <span dir="ltr">
                A ↔ B {fmtFt(Math.round(s.centreRowPos * s.width * 2) / 2)}
              </span>
            </div>
          </Field>
        )}
        {s.template === 'leanto' && (
          <Field label={t('wallHeight')}>
            <FtStepper label={t('wallHeight')} value={s.wallHeight} onChange={(wallHeight) => set({ wallHeight })} min={4} max={30} step={0.5} presets={[8, 9, 10, 11, 12]} />
          </Field>
        )}
        <Field label={t('overhangSide')}>
          <FtStepper label={t('overhangSide')} value={s.overhangSide} onChange={(overhangSide) => set({ overhangSide })} max={6} step={0.25} presets={[0, 1, 1.5, 2]} />
        </Field>
        <Field label={t('overhangEnd')}>
          <FtStepper label={t('overhangEnd')} value={s.overhangEnd} onChange={(overhangEnd) => set({ overhangEnd })} max={6} step={0.25} presets={[0, 1, 1.5, 2]} />
        </Field>
        <Field label={t('edge')}>
          <Seg
            value={s.edgeTreatment}
            onChange={(edgeTreatment) => set({ edgeTreatment })}
            options={[
              { v: 'wrap', label: t('wrap') },
              { v: 'cut', label: t('cut') },
              { v: 'overlap', label: t('overlap') },
            ]}
          />
        </Field>
        {s.edgeTreatment !== 'cut' && (
          <Field label={t('allowance')}>
            <FtStepper label={t('allowance')} value={s.edgeAllowance} onChange={(edgeAllowance) => set({ edgeAllowance })} max={4} step={0.25} presets={[0, 0.5, 1]} />
          </Field>
        )}
        <p className="note">
          {t('roofArea')}: {Math.round(result.info.roofArea)} sq ft · {result.info.slopeLengths.map(fmtFt).join(' + ')}
        </p>
      </Section>

      <Section k="pillars" title={t('pillars')} badge={<span className="badge">{result.pillars.filter((p) => !p.removed).length}</span>}>
        {sel && (
          <div className="selected-box">
            <div className="sel-title">
              {t('selectedPillar')}: <b>{sel.id}</b>
            </div>
            <Field label={`${t('position')} (${t('along')})`}>
              <FtStepper label={`${sel.id} · ${t('along')}`} value={sel.x} onChange={(x) => setPillar(sel.id, { dx: x - (sel.x - (overrides[sel.id]?.dx ?? 0)) })} min={0} max={s.length} step={0.5} />
            </Field>
            <Field label={`${t('position')} (${t('across')})`}>
              <FtStepper label={`${sel.id} · ${t('across')}`} value={sel.z} onChange={(z) => setPillar(sel.id, { dz: z - (sel.z - (overrides[sel.id]?.dz ?? 0)) })} min={0} max={s.width} step={0.5} />
            </Field>
            <Field label={t('size')}>
              <select value={sel.stockId} onChange={(e) => setPillar(sel.id, { stockId: e.target.value })}>
                {pillarVar?.sizes.filter((z) => z.avail !== 'none' || z.id === sel.stockId).map((z) => (
                  <option key={z.id} value={z.id}>
                    {sizeLabel(pillarVar, z)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('inGround')}>
              <FtStepper label={`${sel.id} · ${t('inGround')}`} value={sel.inGround} onChange={(inGround) => setPillar(sel.id, { inGround })} max={sel.stockLength - 1} step={0.25} presets={[1.5, 2, 2.5, 3]} />
            </Field>
            <p className="note">
              {t('aboveGround')}: {fmtFt(sel.aboveGround)} · {t('inGround')}: {fmtFt(sel.inGround)}
            </p>
            <div className="row-btns">
              <button type="button" onClick={() => setPillar(sel.id, { removed: !sel.removed })}>
                {sel.removed ? t('restore') : t('remove')}
              </button>
              <button type="button" onClick={() => setPillar(sel.id, null)} disabled={!overrides[sel.id]}>
                {t('reset')}
              </button>
            </div>
          </div>
        )}
        <Field label={t('material')}>
          <select value={s.layers.pillars.varietyId} onChange={(e) => changePillarVariety(e.target.value)}>
            {varietiesOf('pillar').map((v) => (
              <option key={v.id} value={v.id}>
                {name(v)}
              </option>
            ))}
          </select>
        </Field>
        <SizeChips varietyId={s.layers.pillars.varietyId} />
        {Array.from({ length: rowCount }, (_, r) =>
          s.template === 'leanto' && r === 0 ? (
            <Field key={r} label={`${t('rowSize')} A`}>
              <span className="muted">{t('wall')}</span>
            </Field>
          ) : (
            <Field key={r} label={`${t('rowSize')} ${ROW_LETTERS[r]}`}>
              <select value={s.rowPillars[r]} onChange={(e) => setRowPillar(r, e.target.value)}>
                {pillarVar?.sizes.filter((z) => z.avail !== 'none' || z.id === s.rowPillars[r]).map((z) => (
                  <option key={z.id} value={z.id}>
                    {sizeLabel(pillarVar, z)} → ↑ {fmtFt(z.a - s.inGroundDepth)}
                  </option>
                ))}
              </select>
            </Field>
          ),
        )}
        <Field label={t('inGround')}>
          <FtStepper label={t('inGround')} value={s.inGroundDepth} onChange={(inGroundDepth) => set({ inGroundDepth })} max={6} step={0.25} presets={[1.5, 2, 2.5, 3]} />
        </Field>
        <Field label={t('spacingMode')}>
          <Seg
            value={s.spacingMode}
            onChange={(spacingMode) => set({ spacingMode })}
            options={[
              { v: 'spacing', label: t('bySpacing') },
              { v: 'count', label: t('byCount') },
            ]}
          />
        </Field>
        {s.spacingMode === 'spacing' ? (
          <Field label={t('spacing')}>
            <FtStepper label={t('spacing')} value={s.spacing} onChange={(spacing) => set({ spacing })} min={2} max={40} step={0.5} presets={[6, 7, 8, 9, 10]} />
          </Field>
        ) : (
          <Field label={t('count')}>
            <CountStepper value={s.count} onChange={(count) => set({ count })} min={2} max={60} />
          </Field>
        )}
        <p className="note">
          {t('bayList')}: {result.info.actualSpacing.map(fmtFt).join(' · ')}
        </p>
        {result.suggestions.length > 0 && (
          <div className="suggest">
            <div className="suggest-title">{t('suggestions')}</div>
            {result.suggestions.map((sg) => (
              <div key={sg.bays} className="suggest-row">
                <span>
                  {sg.bays} {t('bays')} × {fmtFt(sg.spacing)} · {sg.pillarsPerRow}/{t('count').toLowerCase()}
                </span>
                <button type="button" onClick={() => set({ spacingMode: 'count', count: sg.pillarsPerRow })}>
                  {t('apply')}
                </button>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section k="primary" title={t('primary')} badge={<span className="badge">{result.joins.filter((j) => j.layer === 'primary').length} {t('joins')}</span>}>
        {varietySelect('primary', 'bamboo')}
        <SizeChips varietyId={s.layers.primary.varietyId} />
        <Field label={t('joinOverlap')}>
          <FtStepper label={t('joinOverlap')} value={s.joinOverlap} onChange={(joinOverlap) => set({ joinOverlap })} min={0.5} max={6} step={0.25} presets={[1, 1.5, 2, 3]} />
        </Field>
      </Section>

      <Section k="secondary" title={t('secondary')}>
        {varietySelect('secondary', 'bamboo')}
        <SizeChips varietyId={s.layers.secondary.varietyId} />
        <Field label={t('secSpacing')}>
          <FtStepper label={t('secondary')} value={s.secondarySpacing} onChange={(secondarySpacing) => set({ secondarySpacing })} min={0.5} max={8} step={0.25} presets={[1.5, 2, 2.5, 3]} />
        </Field>
      </Section>

      {coverSection('chik1', 'chik')}
      {coverSection('plastic', 'sheet')}
      {coverSection('pankha', 'pankha')}
      {coverSection('kaani', 'kaani')}
      {coverSection('chik2', 'chik')}

      <Section k="binding" title={t('binding')}>
        {varietySelect('binding', 'binding')}
        <SizeChips varietyId={s.layers.binding.varietyId} />
        <Field label={`${t('bindingLines')} (${t('ofN')} ${secLines})`}>
          <div className="row-inline">
            <CountStepper
              value={Math.min(s.bindingLines ?? secLines, secLines)}
              min={1}
              max={secLines}
              onChange={(v) => set({ bindingLines: v >= secLines ? undefined : v })}
            />
            {s.bindingLines != null && s.bindingLines < secLines && (
              <button type="button" className="link" onClick={() => set({ bindingLines: undefined })}>
                {t('allLines')}
              </button>
            )}
          </div>
        </Field>
      </Section>
    </div>
  );
}

export function WarningsBar() {
  const t = useT();
  const warnings = useStore((s) => s.result.warnings);
  const select = useStore((s) => s.select);
  if (!warnings.length) return <div className="warnbar ok">✓ {t('noWarnings')}</div>;
  return (
    <details className="warnbar">
      <summary>
        ⚠ {warnings.length} {t('warnings')}
      </summary>
      <ul>
        {warnings.map((w, i) => (
          <li key={i} onClick={() => w.refs[0] && /^[A-E]\d+$/.test(w.refs[0]) && select(w.refs[0])}>
            {w.message}
          </li>
        ))}
      </ul>
    </details>
  );
}
