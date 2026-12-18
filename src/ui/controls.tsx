import { useEffect, useState, type ReactNode } from 'react';
import { fmtFt } from '../engine/generate';

/** Parse feet/inches: "10", "10.5", "10'6", 10' 6", "10 6". Returns feet or null. */
export function parseFt(text: string): number | null {
  const t = text.trim().replace(/[″"]/g, '').replace(/[′’]/g, "'");
  if (!t) return null;
  const m = t.match(/^(-?\d+(?:\.\d+)?)\s*(?:'|ft)?\s*(\d+(?:\.\d+)?)?\s*(?:in)?$/i);
  if (!m) return null;
  const ft = parseFloat(m[1]);
  const inch = m[2] ? parseFloat(m[2]) : 0;
  if (m[2] && !t.includes("'") && !/\s/.test(t)) return null;
  return ft + inch / 12;
}

export function FtInput({ value, onChange, min = 0, max = 500 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  const [text, setText] = useState(fmtFt(value));
  const [bad, setBad] = useState(false);
  useEffect(() => setText(fmtFt(value)), [value]);
  const commit = () => {
    const v = parseFt(text);
    if (v == null || v < min || v > max) {
      setBad(true);
      return;
    }
    setBad(false);
    if (Math.abs(v - value) > 1e-6) onChange(Math.round(v * 1200) / 1200);
    else setText(fmtFt(value));
  };
  return (
    <input
      className={`num ${bad ? 'bad' : ''}`}
      inputMode="decimal"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      dir="ltr"
    />
  );
}

export function NumInput({ value, onChange, min = 0, step = 1 }: { value: number; onChange: (v: number) => void; min?: number; step?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <input
      className="num"
      inputMode="decimal"
      type="number"
      step={step}
      min={min}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const v = parseFloat(text);
        if (!isNaN(v) && v >= min) onChange(v);
        else setText(String(value));
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      dir="ltr"
    />
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.v} className={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)} type="button">
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" className={`toggle ${value ? 'on' : ''}`} onClick={() => onChange(!value)} aria-pressed={value}>
      <span />
    </button>
  );
}
