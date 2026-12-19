import type { RowSpec, Settings, StockSize, TemplateKind, Variety } from './types';

/** Rows are about this far apart when the app picks how many there are. */
export const ROW_STEP = 10;
export const MAX_ROWS = 13;

/** Index of the ridge row on a V roof (always the middle one), -1 otherwise. */
export const ridgeIndex = (template: TemplateKind, n: number) => (template === 'v' ? (n - 1) / 2 : -1);

/** Rows that set the roof shape: the two end rows and the ridge. The rest follow them evenly. */
export const isKeyRow = (template: TemplateKind, n: number, r: number) => r === 0 || r === n - 1 || r === ridgeIndex(template, n);

export const minRows = (template: TemplateKind) => (template === 'v' ? 3 : 2);

/** Make a row count valid for the template: V needs an odd number (a ridge in the middle). */
export function fixRowCount(template: TemplateKind, n: number): number {
  let k = Math.max(minRows(template), Math.min(MAX_ROWS, Math.round(n)));
  if (template === 'v' && k % 2 === 0) k = k + 1 > MAX_ROWS ? k - 1 : k + 1;
  return k;
}

/** How many rows the width needs, with rows at most ~10 ft apart. */
export function autoRowCount(template: TemplateKind, width: number, centreRowPos: number): number {
  const steps = (span: number) => Math.max(1, Math.ceil(span / ROW_STEP - 1e-9));
  if (template === 'v') {
    const left = width * clampPos(centreRowPos);
    const perSide = steps(Math.max(left, width - left));
    return fixRowCount(template, 2 * perSide + 1);
  }
  // Single slope: rows across the width. Lean-to: the wall is row A, then rows away from it.
  return fixRowCount(template, steps(width) + 1);
}

export const clampPos = (p: number) => Math.min(0.9, Math.max(0.1, p));

/** Default heights above ground of the rows that set the shape. */
function keyHeights(template: TemplateKind): { first: number; ridge: number; last: number } {
  switch (template) {
    case 'v':
      return { first: 8, ridge: 10, last: 8 };
    case 'single':
      return { first: 10, ridge: 0, last: 6 };
    case 'leanto':
      return { first: 0, ridge: 0, last: 6 }; // first row is the wall (wall height)
  }
}

/** Fresh rows for a template: key rows get heights, the rows between them follow evenly. */
export function defaultRows(template: TemplateKind, n: number): RowSpec[] {
  const k = keyHeights(template);
  const rows: RowSpec[] = Array.from({ length: n }, () => ({}));
  if (template !== 'leanto') rows[0].above = k.first;
  rows[n - 1].above = k.last;
  const ridge = ridgeIndex(template, n);
  if (ridge >= 0) rows[ridge].above = k.ridge;
  return rows;
}

/**
 * Change the number of rows, keeping the end rows and the ridge as they were.
 * Rows in between start fresh (even heights and spacing).
 */
export function resizeRows(template: TemplateKind, rows: RowSpec[], count: number): RowSpec[] {
  const n = fixRowCount(template, count);
  if (rows.length === n) return rows;
  const next = defaultRows(template, n);
  const old = rows.length;
  if (old) {
    next[0] = { ...rows[0], gap: undefined };
    next[n - 1] = { ...rows[old - 1], gap: undefined };
    const oR = ridgeIndex(template, old);
    const nR = ridgeIndex(template, n);
    if (oR >= 0 && nR >= 0 && Number.isInteger(oR)) next[nR] = { ...rows[oR], gap: undefined };
  }
  const fresh = defaultRows(template, n);
  next.forEach((r, i) => {
    if (isKeyRow(template, n, i) && r.above == null && !(template === 'leanto' && i === 0)) r.above = fresh[i].above;
  });
  return next;
}

/**
 * Keep the rows consistent with the other settings: the right count (automatic from the width
 * until the shopkeeper sets it), odd for V, and heights on the rows that set the shape.
 * Returns the same array when nothing needed changing.
 */
export function normalizeRows(s: Settings): RowSpec[] {
  let rows = s.rows?.length ? s.rows : defaultRows(s.template, autoRowCount(s.template, s.width, s.centreRowPos));
  const want = s.rowsAuto !== false ? autoRowCount(s.template, s.width, s.centreRowPos) : fixRowCount(s.template, rows.length);
  if (want !== rows.length) rows = resizeRows(s.template, rows, want);
  const n = rows.length;
  const fresh = defaultRows(s.template, n);
  if (rows.some((r, i) => isKeyRow(s.template, n, i) && r.above == null && fresh[i].above != null)) {
    rows = rows.map((r, i) => (isKeyRow(s.template, n, i) && r.above == null && fresh[i].above != null ? { ...r, above: fresh[i].above } : r));
  }
  return rows;
}

export interface RowLayout {
  /** Position across the width (ft from the front). */
  z: number[];
  /** Height of the pillar tops above ground (the wall height for a lean-to's row A). */
  above: number[];
  /** True where the height was set by hand (or is a shape-setting row). */
  aboveSet: boolean[];
  /** Distance from the previous row (index 0 = 0). */
  gap: number[];
  gapSet: boolean[];
  ridge: number;
}

/**
 * Where the rows stand and how tall they are.
 * Spacing: gaps set by hand are kept; the rest share what is left evenly (on a V, separately on
 * each side of the ridge, so the ridge stays put). Heights: rows without a set height sit on a
 * straight line between the nearest rows that have one.
 */
export function rowLayout(s: Settings, rows: RowSpec[]): RowLayout {
  const n = rows.length;
  const W = s.width;
  const ridge = ridgeIndex(s.template, n);
  const segments: [number, number, number, number][] = []; // [first row, last row, z0, z1]
  if (ridge >= 0) {
    const rz = W * clampPos(s.centreRowPos);
    segments.push([0, ridge, 0, rz], [ridge, n - 1, rz, W]);
  } else segments.push([0, n - 1, 0, W]);

  const gap = new Array<number>(n).fill(0);
  const gapSet = rows.map((r, i) => i > 0 && r.gap != null && r.gap > 0);
  for (const [a, b, z0, z1] of segments) {
    const span = z1 - z0;
    const idx = Array.from({ length: b - a }, (_, k) => a + 1 + k);
    const fixed = idx.filter((i) => gapSet[i]);
    const free = idx.filter((i) => !gapSet[i]);
    const F = fixed.reduce((t, i) => t + (rows[i].gap ?? 0), 0);
    if (free.length && span - F >= 0.5 * free.length) {
      for (const i of fixed) gap[i] = rows[i].gap!;
      for (const i of free) gap[i] = (span - F) / free.length;
    } else {
      // Set gaps don't fit (or nothing is left to share): scale everything to the span.
      const total = F + free.length * (span / idx.length);
      for (const i of idx) gap[i] = ((gapSet[i] ? rows[i].gap! : span / idx.length) * span) / (total || 1);
    }
  }
  const z: number[] = [];
  gap.forEach((g, i) => z.push(i === 0 ? 0 : z[i - 1] + g));

  const aboveSet = rows.map((r, i) => (s.template === 'leanto' && i === 0) || r.above != null);
  const known = rows.map((r, i) => (s.template === 'leanto' && i === 0 ? s.wallHeight : r.above));
  const above = known.map((v, i) => {
    if (v != null) return v;
    let lo = i - 1;
    while (lo >= 0 && known[lo] == null) lo--;
    let hi = i + 1;
    while (hi < n && known[hi] == null) hi++;
    if (lo < 0 && hi >= n) return 8;
    if (lo < 0) return known[hi]!;
    if (hi >= n) return known[lo]!;
    const t = (z[i] - z[lo]) / (z[hi] - z[lo] || 1);
    return known[lo]! + t * (known[hi]! - known[lo]!);
  });
  return { z, above: above.map(r2), aboveSet, gap: gap.map(r2), gapSet, ridge };
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * The pillar for a row: the shortest size in stock that is at least above + in ground.
 * Any extra length goes into the ground. If none is long enough, the longest (marked short).
 */
export function pickPillar(v: Variety | undefined, above: number, inGround: number): { size?: StockSize; inGround: number; short: boolean } {
  if (!v || !v.sizes.length) return { inGround, short: true };
  const usable = v.sizes.filter((z) => z.avail !== 'none');
  const pool = usable.length ? usable : v.sizes;
  const need = above + inGround - 1e-6;
  const long = pool.filter((z) => z.a >= need).sort((a, b) => a.a - b.a || a.rate - b.rate);
  const size = long[0] ?? [...pool].sort((a, b) => b.a - a.a)[0];
  return { size, inGround: r2(size.a - above), short: !long.length };
}

/** Old designs stored one pillar size per row (A, B, C) and one in-ground depth. */
export function rowsFromLegacy(s: Settings & { rowPillars?: string[] }, len: (id: string) => number | undefined): RowSpec[] {
  const ids = s.rowPillars ?? [];
  const n = s.template === 'v' ? 3 : Math.max(2, ids.length || 3);
  return Array.from({ length: n }, (_, r) => {
    if (s.template === 'leanto' && r === 0) return {};
    const l = len(ids[r] ?? '');
    return l != null ? { above: r2(l - s.inGroundDepth) } : {};
  });
}
