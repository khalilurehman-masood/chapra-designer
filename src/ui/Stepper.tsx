// Keyboard-free number entry.
//  - FtStepper: [ − ] 8′ 6″ [ + ]. Hold a button to repeat (it speeds up). Tap the value to open
//    a wheel picker (feet + inches) with quick-pick chips and a keyboard fallback.
//  - CountStepper: the same for whole numbers.
// While a button is held the value changes on screen only; it is committed when the finger lifts,
// so one hold is one undo step and the engine is not rerun many times a second.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fmtFt } from '../engine/generate';
import { parseFt } from './controls';
import { useT } from './i18n';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const snap = (v: number, step: number) => Math.round(v / step) * step;
const toInches = (ft: number) => Math.round(ft * 12);

function useHoldRepeat(onTick: (dir: 1 | -1) => void, onEnd: () => void) {
  const timer = useRef<number | null>(null);
  const count = useRef(0);
  const stop = () => {
    if (timer.current != null) {
      window.clearTimeout(timer.current);
      timer.current = null;
      onEnd();
    }
  };
  const start = (dir: 1 | -1) => {
    count.current = 0;
    onTick(dir);
    const loop = (delay: number) => {
      timer.current = window.setTimeout(() => {
        count.current++;
        onTick(dir);
        loop(count.current > 12 ? 40 : count.current > 4 ? 90 : 160);
      }, delay);
    };
    loop(420);
  };
  useEffect(() => () => {
    if (timer.current != null) window.clearTimeout(timer.current);
  }, []);
  return { start, stop };
}

export interface FtStepperProps {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  /** Step of the − / + buttons, in feet (0.25 = 3″). */
  step?: number;
  /** Inches offered by the wheel (1 = every inch, 3 = 0, 3, 6, 9). */
  inchStep?: number;
  /** Quick-pick values in feet. */
  presets?: number[];
  label?: string;
}

export function FtStepper({ value, onChange, min = 0, max = 100, step = 1, inchStep = 1, presets = [], label = '' }: FtStepperProps) {
  const [live, setLive] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const shown = live ?? value;
  const liveRef = useRef<number | null>(null);
  const hold = useHoldRepeat(
    (dir) => {
      const base = liveRef.current ?? value;
      // Snap to the step grid first, so 8′ 1″ + 6″ goes to 8′ 6″, not 8′ 7″.
      const snapped = snap(base, step);
      const next = clamp(Math.abs(snapped - base) > 1e-6 && Math.sign(snapped - base) === dir ? snapped : snapped + dir * step, min, max);
      liveRef.current = next;
      setLive(next);
    },
    () => {
      const v = liveRef.current;
      liveRef.current = null;
      setLive(null);
      if (v != null && Math.abs(v - value) > 1e-6) onChange(Math.round(v * 1200) / 1200);
    },
  );
  const btn = (dir: 1 | -1) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      hold.start(dir);
    },
    onPointerUp: hold.stop,
    onPointerCancel: hold.stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    disabled: dir < 0 ? shown <= min + 1e-6 : shown >= max - 1e-6,
  });
  return (
    <div className="stepper ft" dir="ltr">
      <button type="button" className="step-btn" aria-label="decrease" {...btn(-1)}>
        −
      </button>
      <button type="button" className="step-val" onClick={() => setOpen(true)}>
        {fmtFt(shown)}
      </button>
      <button type="button" className="step-btn" aria-label="increase" {...btn(1)}>
        +
      </button>
      {open && (
        <WheelSheet
          title={label}
          value={value}
          min={min}
          max={max}
          inchStep={inchStep}
          presets={presets.filter((p) => p >= min - 1e-6 && p <= max + 1e-6)}
          onClose={() => setOpen(false)}
          onDone={(v) => {
            setOpen(false);
            if (Math.abs(v - value) > 1e-6) onChange(v);
          }}
        />
      )}
    </div>
  );
}

export function CountStepper({ value, onChange, min = 0, max = 999 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  const [live, setLive] = useState<number | null>(null);
  const liveRef = useRef<number | null>(null);
  const hold = useHoldRepeat(
    (dir) => {
      const next = clamp((liveRef.current ?? value) + dir, min, max);
      liveRef.current = next;
      setLive(next);
    },
    () => {
      const v = liveRef.current;
      liveRef.current = null;
      setLive(null);
      if (v != null && v !== value) onChange(v);
    },
  );
  const shown = live ?? value;
  const btn = (dir: 1 | -1) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      hold.start(dir);
    },
    onPointerUp: hold.stop,
    onPointerCancel: hold.stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    disabled: dir < 0 ? shown <= min : shown >= max,
  });
  return (
    <div className="stepper ft" dir="ltr">
      <button type="button" className="step-btn" aria-label="decrease" {...btn(-1)}>
        −
      </button>
      <span className="step-val static">{shown}</span>
      <button type="button" className="step-btn" aria-label="increase" {...btn(1)}>
        +
      </button>
    </div>
  );
}

// ---------- Wheel picker ----------

const ITEM_H = 44;

function Wheel({ items, index, onIndex }: { items: string[]; index: number; onIndex: (i: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const settle = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && Math.round(el.scrollTop / ITEM_H) !== index) el.scrollTop = index * ITEM_H;
  }, [index]);
  return (
    <div className="wheel">
      <div
        className="wheel-scroll"
        ref={ref}
        onScroll={() => {
          if (settle.current) window.clearTimeout(settle.current);
          settle.current = window.setTimeout(() => {
            const el = ref.current;
            if (!el) return;
            const i = clamp(Math.round(el.scrollTop / ITEM_H), 0, items.length - 1);
            if (i !== index) onIndex(i);
          }, 90);
        }}
      >
        <div style={{ height: ITEM_H * 2 }} />
        {items.map((it, i) => (
          <div
            key={i}
            className={`wheel-item ${i === index ? 'on' : ''}`}
            onClick={() => {
              ref.current?.scrollTo({ top: i * ITEM_H, behavior: 'smooth' });
              onIndex(i);
            }}
          >
            {it}
          </div>
        ))}
        <div style={{ height: ITEM_H * 2 }} />
      </div>
      <div className="wheel-band" />
    </div>
  );
}

function WheelSheet(props: {
  title: string;
  value: number;
  min: number;
  max: number;
  inchStep: number;
  presets: number[];
  onClose: () => void;
  onDone: (v: number) => void;
}) {
  const t = useT();
  const { min, max, inchStep } = props;
  const minFt = Math.floor(min + 1e-9);
  const maxFt = Math.floor(max + 1e-9);
  const feet = Array.from({ length: maxFt - minFt + 1 }, (_, i) => minFt + i);
  const inches = Array.from({ length: Math.ceil(12 / inchStep) }, (_, i) => i * inchStep);

  const start = toInches(props.value);
  const [ft, setFt] = useState(clamp(Math.floor(start / 12), minFt, maxFt));
  const [inch, setInch] = useState(snap(start % 12, inchStep) % 12);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState(fmtFt(props.value));
  const total = clamp(ft + inch / 12, min, max);

  const pick = (v: number) => {
    const i = toInches(v);
    setFt(clamp(Math.floor(i / 12), minFt, maxFt));
    setInch(snap(i % 12, inchStep) % 12);
  };

  return createPortal(
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={props.title}>
        <div className="sheet-head">
          <span className="sheet-title">{props.title}</span>
          <b className="sheet-value" dir="ltr">
            {fmtFt(total)}
          </b>
        </div>
        {props.presets.length > 0 && (
          <div className="chips sheet-chips" dir="ltr">
            {props.presets.map((p) => (
              <button key={p} type="button" className={`chip ${Math.abs(p - total) < 1e-6 ? 'on' : ''}`} onClick={() => pick(p)}>
                {fmtFt(p)}
              </button>
            ))}
          </div>
        )}
        {typing ? (
          <input
            className="num sheet-input"
            autoFocus
            dir="ltr"
            inputMode="decimal"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              const v = parseFt(e.target.value);
              if (v != null) pick(clamp(v, min, max));
            }}
          />
        ) : (
          <div className="wheels" dir="ltr">
            <Wheel items={feet.map((f) => `${f}′`)} index={feet.indexOf(ft)} onIndex={(i) => setFt(feet[i])} />
            <Wheel items={inches.map((n) => `${n}″`)} index={Math.max(0, inches.indexOf(inch))} onIndex={(i) => setInch(inches[i])} />
          </div>
        )}
        <div className="sheet-actions">
          <button type="button" className="kbd" onClick={() => setTyping(!typing)} aria-label="keyboard">
            {typing ? '◎' : '⌨'}
          </button>
          <button type="button" onClick={props.onClose}>
            {t('cancel')}
          </button>
          <button type="button" className="primary" onClick={() => props.onDone(Math.round(total * 1200) / 1200)}>
            {t('done')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
