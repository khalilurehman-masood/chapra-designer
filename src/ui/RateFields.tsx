import { useEffect, useState } from 'react';

/**
 * Rate of one piece, entered either per sq ft or as the piece's total; each updates the other.
 * The total (per piece) is what is stored. Materials sold by length show only the total.
 */
export function RateFields({ rate, area, onChange }: { rate: number; area: number | null; onChange: (rate: number) => void }) {
  const perSqFt = area ? rate / area : 0;
  const [psf, setPsf] = useState(fmt(perSqFt));
  const [tot, setTot] = useState(String(Math.round(rate)));
  useEffect(() => {
    setPsf(fmt(perSqFt));
    setTot(String(Math.round(rate)));
  }, [rate, area]); // eslint-disable-line react-hooks/exhaustive-deps

  const commitTotal = (text: string) => {
    const v = parseFloat(text);
    if (!isNaN(v) && v >= 0) onChange(Math.round(v));
    else setTot(String(Math.round(rate)));
  };
  const commitPsf = (text: string) => {
    const v = parseFloat(text);
    if (!isNaN(v) && v >= 0 && area) onChange(Math.round(v * area));
    else setPsf(fmt(perSqFt));
  };
  const box = (value: string, set: (s: string) => void, commit: (s: string) => void, live?: (s: string) => void) => (
    <input
      className="num"
      inputMode="decimal"
      type="number"
      min={0}
      dir="ltr"
      value={value}
      onChange={(e) => {
        set(e.target.value);
        live?.(e.target.value);
      }}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
  if (!area) return box(tot, setTot, commitTotal);
  return (
    <div className="rate-pair">
      {/* Typing in one box shows the other's value straight away; it is saved on leaving the box. */}
      {box(psf, setPsf, commitPsf, (s) => {
        const v = parseFloat(s);
        if (!isNaN(v)) setTot(String(Math.round(v * area)));
      })}
      {box(tot, setTot, commitTotal, (s) => {
        const v = parseFloat(s);
        if (!isNaN(v)) setPsf(fmt(v / area));
      })}
    </div>
  );
}

const fmt = (n: number) => (Math.round(n * 100) / 100).toString();
