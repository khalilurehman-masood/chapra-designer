// Layout of mats (chik, kaani) and sheets (tarpal).
// Both are exact searches: the cheapest layout that obeys the laying rules and never uses more of a
// size than the shopkeeper has ("few: N"). Limits are carried in the search state, so a limited size
// is spent where it saves the most.

export interface MatItem {
  id: string;
  stick: number; // along the length of the structure
  mat: number; // across, down the slope
  rate: number;
}

export interface MatPiece {
  id: string;
  start: number; // x where the piece starts
  end: number; // x where it ends
}

export interface AlongPlan {
  pieces: MatPiece[];
  cost: number;
  overlaps: number[]; // overlap at each seam
  waste: number; // stick length hanging past the far edge
}

/** Pieces left of each limited size; sizes not in the map are unlimited. */
export type Limits = Map<string, number>;

export interface StripSpec {
  x0: number;
  x1: number;
  /** Mats long enough (down the slope) for this strip. */
  items: MatItem[];
}

type Seq = { id: string; stick: number }[];
interface StripRes {
  cost: number;
  count: number;
  waste: number;
  seqs: Seq[]; // one sequence per strip
  overlaps: number[][];
}

/**
 * Cover several strips (e.g. one per slope) with mats placed side by side along the length.
 * Every seam must have a bamboo line (`lines`) under it; overlap is at least `minOverlap`.
 * The limits are shared by all strips.
 */
function planStripsRaw(
  strips: StripSpec[],
  lines: number[],
  minOverlap: number,
  objective: 'cost' | 'count' = 'cost',
  limits: Limits = new Map(),
): { plans: AlongPlan[]; cost: number; count: number } | null {
  if (!strips.length || strips.some((s) => !s.items.length || s.x1 <= s.x0)) return null;
  const sortedLines = [...lines].sort((a, b) => a - b);
  const limitedIds = [...limits.keys()];
  const memo = new Map<string, StripRes | null>();
  const score = (r: StripRes) =>
    (objective === 'count' ? r.count * 1e9 : 0) + r.cost + 0.01 * (r.waste + r.overlaps.flat().reduce((a, o) => a + o, 0));

  const solve = (si: number, start: number, left: number[], depth: number): StripRes | null => {
    if (si === strips.length) return { cost: 0, count: 0, waste: 0, seqs: [], overlaps: [] };
    const key = `${si}|${Math.round(start * 100)}|${left.join(',')}`;
    if (memo.has(key)) return memo.get(key)!;
    if (depth > 80) return null;
    const { x1, items } = strips[si];
    let best: StripRes | null = null;
    for (const it of items) {
      const li = limitedIds.indexOf(it.id);
      if (li >= 0 && left[li] <= 0) continue; // none left of this size
      const nextLeft = li >= 0 ? left.map((n, i) => (i === li ? n - 1 : n)) : left;
      const end = start + it.stick;
      let cand: StripRes | null = null;
      if (end >= x1 - 1e-6) {
        // This strip is done; carry on with the next one.
        const rest = solve(si + 1, si + 1 < strips.length ? strips[si + 1].x0 : 0, nextLeft, depth + 1);
        if (rest) {
          cand = {
            cost: it.rate + rest.cost,
            count: 1 + rest.count,
            waste: end - x1 + rest.waste,
            seqs: [[{ id: it.id, stick: it.stick }], ...rest.seqs],
            overlaps: [[], ...rest.overlaps],
          };
        }
      } else {
        // The seam sits on the last bamboo line under this piece's far end.
        let line = -Infinity;
        for (const l of sortedLines) if (l <= end + 1e-6 && l > start + 1e-6) line = l;
        if (line === -Infinity) continue;
        const overlap = Math.max(minOverlap, end - line);
        const next = end - overlap;
        if (next <= start + 1e-6) continue;
        const rest = solve(si, next, nextLeft, depth + 1);
        if (rest) {
          cand = {
            cost: it.rate + rest.cost,
            count: 1 + rest.count,
            waste: rest.waste,
            seqs: [[{ id: it.id, stick: it.stick }, ...rest.seqs[0]], ...rest.seqs.slice(1)],
            overlaps: [[overlap, ...rest.overlaps[0]], ...rest.overlaps.slice(1)],
          };
        }
      }
      if (cand && (!best || score(cand) < score(best))) best = cand;
    }
    memo.set(key, best);
    return best;
  };

  const res = solve(0, strips[0].x0, limitedIds.map((id) => limits.get(id)!), 0);
  if (!res) return null;
  const plans: AlongPlan[] = res.seqs.map((seq, si) => {
    const pieces: MatPiece[] = [];
    let pos = strips[si].x0;
    seq.forEach((p, i) => {
      pieces.push({ id: p.id, start: pos, end: pos + p.stick });
      if (i < res.overlaps[si].length) pos = pos + p.stick - res.overlaps[si][i];
    });
    const last = pieces[pieces.length - 1];
    return { pieces, cost: 0, overlaps: res.overlaps[si], waste: last.end - strips[si].x1 };
  });
  // Per-strip cost, for display.
  const rate = new Map(strips.flatMap((s) => s.items.map((i) => [i.id, i.rate] as const)));
  for (const p of plans) p.cost = p.pieces.reduce((a, pc) => a + (rate.get(pc.id) ?? 0), 0);
  return { plans, cost: res.cost, count: res.count };
}

/** One strip, no limits (kept for simple use and tests). */
export function planAlong(
  x0: number,
  x1: number,
  lines: number[],
  items: MatItem[],
  minOverlap: number,
  objective: 'cost' | 'count' = 'cost',
): AlongPlan | null {
  return planStrips([{ x0, x1, items }], lines, minOverlap, objective)?.plans[0] ?? null;
}

// ---------- Sheets ----------

export interface SheetSide {
  slopeLength: number; // along the slope, including overhang
  crossing: number; // extra length to carry over the ridge (0 if none)
}

/** One column of sheets running down every slope, all of one size and way round. */
export interface SheetColumn {
  sizeId: string;
  along: number; // sheet side along the length
  down: number; // sheet side down the slope
  start: number; // x where the column starts (from 0 at the start of the covered length)
  rowsPerSide: number[];
}

export interface SheetPlan {
  columns: SheetColumn[];
  count: number;
  cost: number;
  /** Pieces used of each size. */
  used: Map<string, number>;
}

/**
 * Cover the roof with columns of sheets laid across the length; in each column the sheets run down
 * every slope, upper over lower. Each column may use a different size (either way round), so a size
 * the shopkeeper has only a few of is used where it helps most. Exact search; cheapest wins, then
 * fewest sheets.
 */
function planSheetsRaw(
  alongLength: number,
  sides: SheetSide[],
  sizes: { id: string; a: number; b: number; rate: number }[],
  overlap: number,
  limits: Limits = new Map(),
): SheetPlan | null {
  const rows = (len: number, side: number) => Math.max(1, Math.ceil((len - overlap) / (side - overlap) - 1e-9));
  type Opt = { id: string; along: number; down: number; rowsPerSide: number[]; pieces: number; cost: number };
  const opts: Opt[] = [];
  for (const s of sizes) {
    const ways = s.a === s.b ? [[s.a, s.b]] : [[s.a, s.b], [s.b, s.a]];
    for (const [along, down] of ways) {
      if (along - overlap <= 0 || down - overlap <= 0) continue;
      const rowsPerSide = sides.map((sd) => rows(sd.slopeLength + sd.crossing, down));
      const pieces = rowsPerSide.reduce((x, y) => x + y, 0);
      opts.push({ id: s.id, along, down, rowsPerSide, pieces, cost: pieces * s.rate });
    }
  }
  if (!opts.length) return null;
  const limitedIds = [...limits.keys()];
  type Res = { cost: number; count: number; cols: { o: Opt; start: number }[] } | null;
  const memo = new Map<string, Res>();
  const solve = (start: number, left: number[], depth: number): Res => {
    const key = `${Math.round(start * 100)}|${left.join(',')}`;
    if (memo.has(key)) return memo.get(key)!;
    if (depth > 80) return null;
    let best: Res = null;
    for (const o of opts) {
      const li = limitedIds.indexOf(o.id);
      if (li >= 0 && left[li] < o.pieces) continue;
      const nextLeft = li >= 0 ? left.map((n, i) => (i === li ? n - o.pieces : n)) : left;
      const end = start + o.along;
      let cand: Res;
      if (end >= alongLength - 1e-6) cand = { cost: o.cost, count: o.pieces, cols: [{ o, start }] };
      else {
        const rest = solve(end - overlap, nextLeft, depth + 1);
        cand = rest && { cost: o.cost + rest.cost, count: o.pieces + rest.count, cols: [{ o, start }, ...rest.cols] };
      }
      if (cand && (!best || cand.cost < best.cost - 1e-6 || (Math.abs(cand.cost - best.cost) < 1e-6 && cand.count < best.count))) best = cand;
    }
    memo.set(key, best);
    return best;
  };
  const res = solve(0, limitedIds.map((id) => limits.get(id)!), 0);
  if (!res) return null;
  const used = new Map<string, number>();
  for (const c of res.cols) used.set(c.o.id, (used.get(c.o.id) ?? 0) + c.o.pieces);
  return {
    columns: res.cols.map((c) => ({ sizeId: c.o.id, along: c.o.along, down: c.o.down, start: c.start, rowsPerSide: c.o.rowsPerSide })),
    count: res.count,
    cost: res.cost,
    used,
  };
}

// ---------- Limits, added only where needed ----------
// Solving with every limit in the search state is slow when many sizes are limited. Instead: solve
// with no limits; if the answer uses more of some size than allowed, add just that limit and solve
// again; repeat. Each added limit only removes layouts that break it, so the first answer that
// respects every limit is the cheapest one that does: the result is still exact.

function withLimits<R>(limits: Limits, solve: (active: Limits) => R | null, usedOf: (r: R) => Map<string, number>): R | null {
  const active: Limits = new Map();
  for (let i = 0; i <= limits.size; i++) {
    const r = solve(active);
    if (!r) return null;
    const broken = [...usedOf(r)].filter(([id, n]) => limits.has(id) && !active.has(id) && n > limits.get(id)!);
    if (!broken.length) return r;
    for (const [id] of broken) active.set(id, limits.get(id)!);
  }
  return solve(new Map(limits));
}

/**
 * Cover several strips (e.g. one per slope) with mats placed side by side along the length.
 * Every seam must have a bamboo line (`lines`) under it; overlap is at least `minOverlap`.
 * "few: N" limits are shared by all strips. Exact.
 */
export function planStrips(
  strips: StripSpec[],
  lines: number[],
  minOverlap: number,
  objective: 'cost' | 'count' = 'cost',
  limits: Limits = new Map(),
): { plans: AlongPlan[]; cost: number; count: number } | null {
  return withLimits(
    limits,
    (active) => planStripsRaw(strips, lines, minOverlap, objective, active),
    (r) => {
      const m = new Map<string, number>();
      for (const p of r.plans) for (const pc of p.pieces) m.set(pc.id, (m.get(pc.id) ?? 0) + 1);
      return m;
    },
  );
}

/**
 * Cover the roof with columns of sheets laid across the length; in each column the sheets run down
 * every slope, upper over lower. Each column may use a different size (either way round), so a size
 * the shopkeeper has only a few of is used where it helps most. Exact; cheapest, then fewest sheets.
 */
export function planSheets(
  alongLength: number,
  sides: SheetSide[],
  sizes: { id: string; a: number; b: number; rate: number }[],
  overlap: number,
  limits: Limits = new Map(),
): SheetPlan | null {
  return withLimits(limits, (active) => planSheetsRaw(alongLength, sides, sizes, overlap, active), (r) => r.used);
}
