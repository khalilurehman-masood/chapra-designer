// "+" button that adds a new stock size to a material, from inside its layer section.
// Dimensions use steppers (no keyboard); only the rate uses the number keypad.

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { pieceArea, sizeLabel } from '../engine/catalogue';
import type { Catalogue, StockSize, Variety } from '../engine/types';
import { useStore } from '../store/store';
import { Field } from './controls';
import { RateFields } from './RateFields';
import { useName, useT } from './i18n';
import { CountStepper, FtStepper } from './Stepper';

/** Chip-styled "+" that opens the add-size sheet. `onAdded` gets the new size id. */
export function AddSizeButton({ varietyId, onAdded }: { varietyId: string; onAdded?: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const t = useT();
  return (
    <>
      <button type="button" className="chip add" onClick={() => setOpen(true)} aria-label={t('addSize')}>
        + {t('size')}
      </button>
      {open && <AddSizeSheet varietyId={varietyId} onClose={() => setOpen(false)} onAdded={onAdded} />}
    </>
  );
}

/** Read-only list of a material's sizes with the "+" at the end (for linear materials). */
export function SizeChips({ varietyId }: { varietyId: string }) {
  const t = useT();
  const v = useStore((s) => s.catalogue.varieties.find((x) => x.id === varietyId));
  if (!v) return null;
  return (
    <div className="field col">
      <span>{t('sizesAvailable')}</span>
      <div className="chips">
        {v.sizes.filter((z) => z.avail !== 'none').map((z) => (
          <span key={z.id} className="chip static">
            {sizeLabel(v, z)}
          </span>
        ))}
        <AddSizeButton varietyId={varietyId} />
      </div>
    </div>
  );
}

function AddSizeSheet({ varietyId, onClose, onAdded }: { varietyId: string; onClose: () => void; onAdded?: (id: string) => void }) {
  const t = useT();
  const name = useName();
  const cat = useStore((s) => s.catalogue);
  const setCatalogue = useStore((s) => s.setCatalogue);
  const v = cat.varieties.find((x) => x.id === varietyId) as Variety;
  const last = v.sizes[v.sizes.length - 1];
  const isMat = v.kind === 'chik' || v.kind === 'kaani' || v.kind === 'pankha';
  const isSheet = v.kind === 'sheet';
  const isWire = v.kind === 'wire';

  // Start from the largest existing size + 1 ft (a common next step), same rate as a guide.
  const [a, setA] = useState(last ? last.a + (isWire ? 1 : isMat ? 2 : 1) : 10);
  const [b, setB] = useState(last?.b ?? last?.a ?? 20);
  const [rate, setRate] = useState(last?.rate ?? 0);

  const exists = v.sizes.some((z) => Math.abs(z.a - a) < 1e-6 && (!(isMat || isSheet) || Math.abs((z.b ?? z.a) - b) < 1e-6));
  const preview: StockSize = { id: 'new', a, b: isMat || isSheet ? b : undefined, rate, avail: 'plenty', label: isWire ? `${a} kg` : undefined };

  const add = () => {
    if (exists) return;
    const next: Catalogue = JSON.parse(JSON.stringify(cat));
    const nv = next.varieties.find((x) => x.id === varietyId)!;
    const id = `${varietyId}-${Date.now()}`;
    nv.sizes.push({ ...preview, id });
    nv.sizes.sort((p, q) => p.a - q.a || (p.b ?? 0) - (q.b ?? 0));
    setCatalogue(next);
    onAdded?.(id);
    onClose();
  };

  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('addSize')}>
        <div className="sheet-head">
          <span className="sheet-title">
            {t('addSize')} · {name(v)}
          </span>
          <b className="sheet-value" dir="ltr">
            {sizeLabel(v, preview)}
          </b>
        </div>
        {isWire ? (
          <Field label="kg">
            <CountStepper value={a} onChange={setA} min={1} max={100} />
          </Field>
        ) : (
          <Field label={isMat ? t('stickLength') : isSheet ? t('sheetSide') : t('length')}>
            <FtStepper label={isMat ? t('stickLength') : t('length')} value={a} onChange={setA} min={1} max={60} step={1} inchStep={6} />
          </Field>
        )}
        {(isMat || isSheet) && (
          <Field label={isMat ? t('matLength') : t('sheetSide2')}>
            <FtStepper label={isMat ? t('matLength') : t('sheetSide2')} value={b} onChange={setB} min={2} max={60} step={1} inchStep={6} />
          </Field>
        )}
        <Field label={pieceArea(v, preview) ? `${t('perSqFt')} · ${t('rate')}` : t('rate')}>
          <RateFields rate={rate} area={pieceArea(v, preview)} onChange={setRate} />
        </Field>
        {exists && <p className="note warn-text">{t('sizeExists')}</p>}
        <div className="sheet-actions two">
          <button type="button" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="button" className="primary" onClick={add} disabled={exists}>
            {t('add')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
