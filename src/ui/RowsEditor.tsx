import { fmtFt } from '../engine/generate';
import { fixRowCount, MAX_ROWS, minRows, resizeRows } from '../engine/rows';
import type { RowSpec } from '../engine/types';
import { useStore } from '../store/store';
import { Field } from './controls';
import { CountStepper, FtStepper } from './Stepper';
import { useT } from './i18n';

/**
 * Pillar rows: how many, and per row its height above ground, depth in the ground, distance from
 * the row before and number of pillars. Values not set by hand follow the rows around them evenly.
 */
export function RowsEditor() {
  const t = useT();
  const s = useStore((st) => st.design.settings);
  const info = useStore((st) => st.result.info);
  const set = useStore((st) => st.setSettings);
  const rows = s.rows;
  const n = rows.length;
  const isV = s.template === 'v';
  const ridge = info.ridgeRow;
  const bayPillars = info.bays + 1;

  const patchRow = (r: number, patch: Partial<RowSpec>) => {
    const next = rows.map((row, i) => (i === r ? clean({ ...row, ...patch }) : row));
    set({ rows: next });
  };
  // Set one gap; the other gaps on that side share the rest evenly. If every gap there would
  // then be set by hand, let the others go back to even so something can give.
  const setGap = (r: number, gap: number) => {
    const [a, b] = isV ? (r <= ridge ? [1, ridge] : [ridge + 1, n - 1]) : [1, n - 1];
    const next = rows.map((row, i) => (i === r ? { ...row, gap } : row));
    const others = Array.from({ length: b - a + 1 }, (_, k) => a + k).filter((i) => i !== r);
    if (others.length && others.every((i) => next[i].gap != null)) for (const i of others) next[i] = clean({ ...next[i], gap: undefined });
    set({ rows: next });
  };
  const changeCount = (v: number) => {
    const dir = Math.sign(v - n);
    if (!dir) return;
    const k = fixRowCount(s.template, n + dir * (isV ? 2 : 1));
    if (k !== n) set({ rows: resizeRows(s.template, rows, k), rowsAuto: false });
  };

  return (
    <div className="rows-editor">
      <Field label={t('rowsCount')}>
        <div className="row-inline">
          <CountStepper value={n} onChange={changeCount} min={minRows(s.template)} max={MAX_ROWS} />
          {!s.rowsAuto && (
            <button type="button" className="link" onClick={() => set({ rowsAuto: true })}>
              {t('rowsAuto')}
            </button>
          )}
        </div>
      </Field>
      <p className="note">{s.rowsAuto ? t('rowsAutoNote') : t('rowsManualNote')}</p>
      {info.rows.map((row, r) => (
        <div key={row.letter} className={`row-card${row.short ? ' warn' : ''}`}>
          <div className="row-card-head">
            <b>
              {t('row')} {row.letter}
            </b>
            {row.wall && <span className="tag">{t('wall')}</span>}
            {r === ridge && <span className="tag">{t('ridge')}</span>}
            {r > 0 && (
              <span className="muted small" dir="ltr">
                {fmtFt(row.z)} {t('fromFront')}
              </span>
            )}
          </div>
          {row.wall ? (
            <p className="note">
              {t('wallHeight')}: {fmtFt(s.wallHeight)}
            </p>
          ) : (
            <>
              <Field label={t('aboveGround')}>
                <div className="row-inline">
                  <FtStepper label={`${t('row')} ${row.letter} · ${t('aboveGround')}`} value={row.above} onChange={(above) => patchRow(r, { above })} min={3} max={30} step={0.5} presets={[6, 8, 10, 12]} />
                  {!row.key && (row.aboveSet ? <ResetBtn onClick={() => patchRow(r, { above: undefined })} label={t('even')} /> : <span className="tag soft">{t('even')}</span>)}
                </div>
              </Field>
              <Field label={t('inGround')}>
                <div className="row-inline">
                  <FtStepper label={`${t('row')} ${row.letter} · ${t('inGround')}`} value={row.inGroundWanted} onChange={(inGround) => patchRow(r, { inGround })} max={6} step={0.25} presets={[1, 1.5, 2, 3]} />
                  {rows[r].inGround != null && <ResetBtn onClick={() => patchRow(r, { inGround: undefined })} label={t('allRows')} />}
                </div>
              </Field>
            </>
          )}
          {r > 0 && (
            <Field label={`${t('gapFrom')} ${info.rows[r - 1].letter}`}>
              <div className="row-inline">
                <FtStepper label={`${info.rows[r - 1].letter} ↔ ${row.letter}`} value={row.gap} onChange={(g) => setGap(r, g)} min={1} max={s.width} step={0.5} />
                {row.gapSet ? <ResetBtn onClick={() => patchRow(r, { gap: undefined })} label={t('even')} /> : <span className="tag soft">{t('even')}</span>}
              </div>
            </Field>
          )}
          {!row.wall && (
            <>
              <Field label={t('pillarsInRow')}>
                <div className="row-inline">
                  <CountStepper value={row.pillars} onChange={(v) => patchRow(r, { pillars: v === bayPillars ? undefined : v })} min={2} max={80} />
                  {row.pillarsSet && <ResetBtn onClick={() => patchRow(r, { pillars: undefined })} label={t('equal')} />}
                </div>
              </Field>
              <p className={`note${row.short || row.inGround !== row.inGroundWanted ? ' hl' : ''}`} dir="auto">
                → {fmtFt(row.stockLength)} {t('pillarWord')} · ↑ {fmtFt(row.above)} · {t('inGround')} {fmtFt(row.inGround)}
                {row.short && ` · ${t('tooShort')}`}
              </p>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

function ResetBtn({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" className="link small" onClick={onClick}>
      ↺ {label}
    </button>
  );
}

/** Drop unset keys so a row with nothing set by hand is just {}. */
function clean(r: RowSpec): RowSpec {
  const out: RowSpec = {};
  for (const [k, v] of Object.entries(r)) if (v != null) (out as Record<string, number>)[k] = v;
  return out;
}
