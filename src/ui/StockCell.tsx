import { useEffect, useState } from 'react';
import type { StockSize } from '../engine/types';
import { useT } from './i18n';

/**
 * In-stock control for one size: ticked = plenty (default), ticked with a number = only that many,
 * unticked = not available. The optimizer never goes beyond what is set here.
 */
export function StockCell({ size, onChange }: { size: StockSize; onChange: (avail: StockSize['avail']) => void }) {
  const t = useT();
  const on = size.avail !== 'none';
  const few = typeof size.avail === 'number' ? size.avail : null;
  const [text, setText] = useState(few == null ? '' : String(few));
  useEffect(() => setText(few == null ? '' : String(few)), [few]);
  const commit = () => {
    const n = parseInt(text, 10);
    if (!text.trim()) onChange('plenty');
    else if (!isNaN(n) && n > 0) onChange(n);
    else if (!isNaN(n) && n === 0) onChange('none');
    else setText(few == null ? '' : String(few));
  };
  return (
    <div className={`stock-cell ${on ? '' : 'off'}`}>
      <input type="checkbox" checked={on} onChange={() => onChange(on ? 'none' : 'plenty')} aria-label={t('inStock')} />
      {!on && <span />}
      {on && (
        <input
          className="num"
          type="number"
          inputMode="numeric"
          min={0}
          dir="ltr"
          placeholder={t('plenty')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      )}
    </div>
  );
}
