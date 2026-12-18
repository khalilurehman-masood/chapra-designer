import { useState } from 'react';
import { findVariety, migrateCatalogue, pieceArea, sizeLabel } from '../engine/catalogue';
import { fmtFt } from '../engine/generate';
import type { Catalogue, LayerKey, StockSize } from '../engine/types';
import { useStore } from '../store/store';
import { Field, NumInput } from './controls';
import { LayerChecks } from './LayerChecks';
import { RateFields } from './RateFields';
import { StockCell } from './StockCell';
import { rs, useName, useT, type TKey } from './i18n';

// ---------- Rates ----------

export function RatesScreen({ gate }: { gate?: boolean }) {
  const t = useT();
  const name = useName();
  const cat = useStore((s) => s.catalogue);
  const setCatalogue = useStore((s) => s.setCatalogue);
  const confirm = useStore((s) => s.confirmRates);

  const update = (vid: string, sid: string, patch: Partial<StockSize>) => {
    const next: Catalogue = JSON.parse(JSON.stringify(cat));
    const size = next.varieties.find((v) => v.id === vid)!.sizes.find((z) => z.id === sid)!;
    Object.assign(size, patch);
    setCatalogue(next);
  };
  const addSize = (vid: string) => {
    const next: Catalogue = JSON.parse(JSON.stringify(cat));
    const v = next.varieties.find((x) => x.id === vid)!;
    const last = v.sizes[v.sizes.length - 1];
    v.sizes.push({ ...(last ?? { a: 10, rate: 0 }), id: `${vid}-${Date.now()}`, avail: 'plenty' });
    setCatalogue(next);
  };
  const removeSize = (vid: string, sid: string) => {
    const next: Catalogue = JSON.parse(JSON.stringify(cat));
    const v = next.varieties.find((x) => x.id === vid)!;
    if (v.sizes.length > 1) v.sizes = v.sizes.filter((z) => z.id !== sid);
    setCatalogue(next);
  };

  return (
    <div className="screen">
      {gate && <p className="intro">{t('ratesIntro')}</p>}
      <p className="note">{t('sampleRates')}</p>
      {cat.varieties
        .filter((v) => v.kind !== 'wire')
        .map((v) => {
          const byArea = v.kind === 'chik' || v.kind === 'kaani' || v.kind === 'pankha' || v.kind === 'sheet';
          return (
            <div key={v.id} className="card">
              <div className="card-title">{name(v)}</div>
              {/* One row per size: size, rate (per sq ft and per piece), in stock, remove. */}
              <div className={`rrow head ${byArea ? 'area' : ''}`}>
                <span>{t('size')} (ft)</span>
                {byArea && <span>{t('perSqFtShort')}</span>}
                <span>{t('rate')}</span>
                <span className="span2">{t('inStock')}</span>
                <span />
              </div>
              {v.sizes.map((z) => (
                <div key={z.id} className={`rrow ${byArea ? 'area' : ''} ${z.avail === 'none' ? 'off' : ''}`}>
                  <span className="dims" dir="ltr">
                    <NumInput value={z.a} step={1} onChange={(a) => update(v.id, z.id, { a })} />
                    {(z.b != null || v.kind === 'sheet') && (
                      <>
                        ×<NumInput value={z.b ?? z.a} step={1} onChange={(b) => update(v.id, z.id, { b })} />
                      </>
                    )}
                  </span>
                  <RateFields rate={z.rate} area={pieceArea(v, z)} onChange={(rate) => update(v.id, z.id, { rate })} />
                  <StockCell size={z} onChange={(avail) => update(v.id, z.id, { avail })} />
                  <button className="x" type="button" onClick={() => removeSize(v.id, z.id)} aria-label="remove">
                    ×
                  </button>
                </div>
              ))}
              <button type="button" className="link" onClick={() => addSize(v.id)}>
                + {t('addSize')}
              </button>
            </div>
          );
        })}
      {gate && (
        <button className="primary big" type="button" onClick={confirm}>
          {t('ratesOk')}
        </button>
      )}
    </div>
  );
}

// ---------- Estimate ----------

const ORDER: (LayerKey | 'wire')[] = ['pillars', 'primary', 'secondary', 'chik1', 'plastic', 'pankha', 'kaani', 'chik2', 'binding', 'wire'];

/** The estimate itself (shown in the Estimate popup after the rates are confirmed). */
export function EstimateBody({ onShowIn3D }: { onShowIn3D: () => void }) {
  const t = useT();
  const name = useName();
  const result = useStore((s) => s.result);
  const cat = useStore((s) => s.catalogue);
  const s = useStore((st) => st.design.settings);
  const set = useStore((st) => st.setSettings);
  const setHighlight = useStore((st) => st.setHighlight);
  const [showPlan, setShowPlan] = useState(false);
  const stockWarnings = result.warnings.filter((w) => ['stock-short', 'cover-no-fit', 'sheet-no-size'].includes(w.code));

  const setCatalogue = useStore((st) => st.setCatalogue);
  const setRate = (vid: string, sid: string, rate: number) => {
    const next: Catalogue = JSON.parse(JSON.stringify(cat));
    const z = next.varieties.find((v) => v.id === vid)?.sizes.find((q) => q.id === sid);
    if (!z) return;
    z.rate = rate;
    setCatalogue(next);
  };
  // Rs per sq ft hint under the rate, for mats and tarpal.
  const perSq = (l: { varietyId: string; sizeId: string; rate: number }) => {
    const v = findVariety(cat, l.varietyId);
    const z = v?.sizes.find((q) => q.id === l.sizeId);
    if (!v || !z || !['chik', 'kaani', 'pankha', 'sheet'].includes(v.kind)) return '';
    const a = pieceArea(v, z);
    return a && a > 0 ? `${(l.rate / a).toFixed(1)} ${t('perSqFtShort')}` : '';
  };
  const lines = [...result.lines].sort((a, b) => ORDER.indexOf(a.layer) - ORDER.indexOf(b.layer));
  const layerTitle = (l: LayerKey | 'wire', varietyId: string) => {
    const v = findVariety(cat, varietyId);
    if (l === 'wire') return t('wire');
    if (l === 'primary' && s.layers.primary.varietyId === s.layers.secondary.varietyId) return `${t('primary')} + ${t('secondary')}${v ? ` · ${name(v)}` : ''}`;
    const lt = t(l as TKey);
    const vn = v ? name(v) : '';
    // Avoid "Kaani · Kaani": show the material name only when it adds something.
    return vn && !lt.toLowerCase().startsWith(vn.toLowerCase()) ? `${lt} · ${vn}` : lt;
  };

  return (
    <div className="screen modal-body">
      {stockWarnings.length > 0 && (
        <div className="warnbar">
          <b>⚠ {t('stockProblems')}</b>
          <ul>
            {stockWarnings.map((w, i) => (
              <li key={i}>{w.message}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="note">{t('tapToSee')}</p>
      {/* Frozen while the rows scroll: layer switches + column headings. */}
      <div className="est-sticky">
        <div className="card">
          <div className="card-title">{t('layers')}</div>
          <LayerChecks columns={2} />
        </div>
        <table className="tbl est est-head">
          <thead>
            <tr>
              <th>{t('item')}</th>
              <th className="c-pcs">{t('pcs')}</th>
              <th className="c-rate">{t('rate')}</th>
              <th className="c-cost">{t('cost')}</th>
            </tr>
          </thead>
        </table>
      </div>
      <table className="tbl est est-rows">
        <tbody>
          {lines.map((l, i) => (
            <tr
              key={i}
              className={l.componentRefs.length ? 'tap' : ''}
              onClick={() => {
                if (!l.componentRefs.length) return;
                setHighlight(l.componentRefs.map((r) => r.replace(/^pillar-/, '')));
                onShowIn3D();
              }}
            >
              <td>
                <div className="li-title">{layerTitle(l.layer, l.varietyId)}</div>
                <div className="muted" dir="ltr">
                  {l.sizeLabel}
                </div>
                <div className="muted small">{l.installed}</div>
              </td>
              <td className="c-pcs">
                <b>{l.needed}</b>
              </td>
              <td className="c-rate" onClick={(e) => e.stopPropagation()}>
                {l.layer === 'wire' ? (
                  <span dir="ltr">{rs(l.rate)}</span>
                ) : (
                  <NumInput value={l.rate} step={10} onChange={(rate) => setRate(l.varietyId, l.sizeId, rate)} />
                )}
                {perSq(l) && (
                  <div className="muted small" dir="ltr">
                    {perSq(l)}
                  </div>
                )}
              </td>
              <td className="c-cost" dir="ltr">
                {rs(l.cost)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="card">
        <div className="card-title">{t('otherCosts')}</div>
        {(['wire', 'nails', 'labour'] as const).map((k) => (
          <Field key={k} label={`${t(k === 'wire' ? 'wireAmt' : k)} (Rs)`}>
            <NumInput value={s.otherCosts?.[k] ?? 0} step={100} onChange={(v) => set({ otherCosts: { ...{ wire: 0, nails: 0, labour: 0 }, ...s.otherCosts, [k]: Math.round(v) } })} />
          </Field>
        ))}
      </div>

      <div className="totals">
        <div className="tot-row">
          <span>{t('materialTotal')}</span>
          <b dir="ltr">{rs(result.materialTotal)}</b>
        </div>
        {result.otherTotal > 0 && (
          <div className="tot-row">
            <span>{t('otherCosts')}</span>
            <b dir="ltr">{rs(result.otherTotal)}</b>
          </div>
        )}
        <div className="tot-row private">
          <span>{t('myExtra')}</span>
          <NumInput value={s.extra} step={500} onChange={(extra) => set({ extra })} />
        </div>
        <div className="tot-row final">
          <span>{t('finalFigure')}</span>
          <b dir="ltr">{rs(result.finalTotal)}</b>
        </div>
      </div>

      <button type="button" className="link" onClick={() => setShowPlan(!showPlan)}>
        {showPlan ? '−' : '+'} {t('cutPlan')}
      </button>
      {showPlan &&
        result.plans.map((p, i) => {
          const v = findVariety(cat, p.varietyId);
          return (
            <div key={i} className="card plan">
              <div className="card-title">{p.summary}</div>
              {p.cutPlan.length > 0 && (
                <ol className="cuts" dir="ltr">
                  {groupCuts(p.cutPlan).map((g, j) => (
                    <li key={j}>
                      {g.n} × {fmtFt(g.stock)} {g.tag && <span className="tag">offcut</span>} → {g.cuts}
                      {g.leftover > 0.01 && (
                        <span className="muted">
                          {' '}
                          ({t('leftover')} {fmtFt(g.leftover)})
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              <div className="muted small">
                {p.offcuts.length > 0 && `${t('offcutsReusable')}: ${p.offcuts.map(fmtFt).join(', ')} · `}
                {t('waste')}: {p.waste} {v?.kind === 'bamboo' || v?.kind === 'binding' ? 'ft' : 'sq ft'}
              </div>
            </div>
          );
        })}
      <p className="disclaimer">{t('disclaimer')}</p>
    </div>
  );
}

/** Rates check for only the items this design uses. */
export function RatesConfirm({ onConfirm }: { onConfirm: () => void }) {
  const t = useT();
  const name = useName();
  const cat = useStore((s) => s.catalogue);
  const lines = useStore((s) => s.result.lines);
  const setCatalogue = useStore((s) => s.setCatalogue);
  // Unique sizes in the design, grouped by material, in layer order (ground up).
  const used = new Map<string, string[]>();
  for (const l of [...lines].sort((a, b) => ORDER.indexOf(a.layer) - ORDER.indexOf(b.layer))) {
    const ids = used.get(l.varietyId) ?? [];
    if (!ids.includes(l.sizeId)) ids.push(l.sizeId);
    used.set(l.varietyId, ids);
  }
  const update = (vid: string, sid: string, patch: Partial<StockSize>) => {
    const next: Catalogue = JSON.parse(JSON.stringify(cat));
    Object.assign(next.varieties.find((v) => v.id === vid)!.sizes.find((z) => z.id === sid)!, patch);
    setCatalogue(next);
  };
  return (
    <div className="screen modal-body">
      <p className="intro">{t('ratesIntroUsed')}</p>
      {[...used].map(([vid, sids]) => {
        const v = findVariety(cat, vid);
        if (!v) return null;
        return (
          <div key={vid} className="card">
            <div className="card-title">{name(v)}</div>
            <table className="tbl">
              <thead>
                <tr>
                  <th>{t('size')}</th>
                  <th>
                    {v.kind === 'chik' || v.kind === 'kaani' || v.kind === 'pankha' || v.kind === 'sheet' ? (
                      <div className="rate-pair-head">
                        <span>{t('perSqFt')}</span>
                        <span>{t('rate')}</span>
                      </div>
                    ) : (
                      t('rate')
                    )}
                  </th>
                </tr>
              </thead>
              <tbody>
                {sids.map((sid) => {
                  const z = v.sizes.find((q) => q.id === sid);
                  if (!z) return null;
                  return (
                    <tr key={sid}>
                      <td dir="ltr">{sizeLabel(v, z)}</td>
                      <td>
                        <RateFields rate={z.rate} area={pieceArea(v, z)} onChange={(rate) => update(vid, sid, { rate })} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}
      <button className="primary big" type="button" onClick={onConfirm}>
        {t('ratesOk')}
      </button>
    </div>
  );
}

function groupCuts(bins: { stockLength: number; cuts: number[]; leftover: number; fromInventory: boolean; fromOffcut: boolean }[]) {
  const map = new Map<string, { n: number; stock: number; cuts: string; leftover: number; tag: string }>();
  for (const b of bins) {
    const cuts = b.cuts.map(fmtFt).join(' + ');
    const tag = b.fromInventory ? 'inv' : b.fromOffcut ? 'off' : '';
    const key = `${b.stockLength}|${cuts}|${tag}`;
    const g = map.get(key) ?? { n: 0, stock: b.stockLength, cuts, leftover: b.leftover, tag };
    g.n++;
    map.set(key, g);
  }
  return [...map.values()];
}

// ---------- Projects ----------

export function ProjectsScreen() {
  const t = useT();
  const st = useStore();
  const [nm, setNm] = useState(st.design.name);

  const exportBackup = () => {
    const blob = new Blob([JSON.stringify({ catalogue: st.catalogue, projects: st.projects, design: st.design }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `chapra-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  const restore = (file: File) => {
    file.text().then((txt) => {
      try {
        const data = JSON.parse(txt);
        if (data.catalogue) st.setCatalogue(migrateCatalogue(data.catalogue));
        if (Array.isArray(data.projects)) useStore.setState({ projects: data.projects });
      } catch {
        alert('Not a valid backup file');
      }
    });
  };

  return (
    <div className="screen">
      <div className="card">
        <Field label={t('saveAs')}>
          <input value={nm} onChange={(e) => setNm(e.target.value)} />
        </Field>
        <div className="row-btns">
          <button className="primary" type="button" onClick={() => st.saveProject(nm || 'Chapra')}>
            {t('save')}
          </button>
          <button type="button" onClick={st.newProject}>
            {t('newProject')}
          </button>
        </div>
      </div>
      <div className="card">
        <div className="card-title">{t('saved')}</div>
        {!st.projects.length && <p className="muted">{t('none')}</p>}
        {st.projects.map((p) => (
          <div key={p.id} className="proj-row">
            <div>
              <b>{p.name}</b>
              <div className="muted small" dir="ltr">
                {fmtFt(p.design.settings.length)} × {fmtFt(p.design.settings.width)} · {rs(p.total)} · {p.savedAt.slice(0, 10)}
              </div>
            </div>
            <div className="row-btns">
              <button type="button" onClick={() => st.openProject(p.id)}>
                {t('open')}
              </button>
              <button type="button" className="danger" onClick={() => st.deleteProject(p.id)}>
                {t('del')}
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="row-btns">
        <button type="button" onClick={exportBackup}>
          {t('backup')}
        </button>
        <label className="btn">
          {t('restoreBackup')}
          <input type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} />
        </label>
      </div>
    </div>
  );
}
