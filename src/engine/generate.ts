// The engine: design + catalogue in, components + quantities + cost out.
// Deterministic: the same input always gives the same output.

import { findSize, findVariety, sizeLabel } from './catalogue';
import { planSheets, planStrips, type Limits, type MatItem } from './cover';
import { cutStock, planRun, round2, type LinearStock } from './linear';
import { isKeyRow, normalizeRows, pickPillar, rowLayout } from './rows';
import type {
  Catalogue,
  CoverLayerKey,
  CoverPiece,
  CutPiece,
  Design,
  EngineResult,
  EstimateLine,
  JoinMarker,
  LayerKey,
  LayerPlan,
  PillarInfo,
  RowInfo,
  Quad,
  Rod,
  SpacingSuggestion,
  StockSize,
  Vec3,
  Warning,
} from './types';

export const ROW_LETTERS = 'ABCDEFGHIJKLM'.split('');
const R_PILLAR = 0.28;
const R_PRIMARY = 0.16;
const R_SECONDARY = 0.11;
const R_BINDING = 0.06;
const MIN_USEFUL_OFFCUT = 4; // ft; shorter leftovers count as waste
const LAYER_LIFT: Record<CoverLayerKey, number> = { chik1: 0.03, plastic: 0.07, pankha: 0.09, kaani: 0.11, chik2: 0.15 };

/** A point on the cross-section: z across the width, y height. */
interface P2 {
  z: number;
  y: number;
}

/** Polyline across the width, measured from its first point. */
class Path2 {
  pts: P2[];
  cum: number[];
  constructor(pts: P2[]) {
    this.pts = pts;
    this.cum = [0];
    for (let i = 1; i < pts.length; i++) {
      this.cum.push(this.cum[i - 1] + Math.hypot(pts[i].z - pts[i - 1].z, pts[i].y - pts[i - 1].y));
    }
  }
  get length() {
    return this.cum[this.cum.length - 1];
  }
  at(s: number): P2 {
    const L = this.length;
    const t = Math.max(0, Math.min(L, s));
    for (let i = 1; i < this.pts.length; i++) {
      if (t <= this.cum[i] + 1e-9 || i === this.pts.length - 1) {
        const seg = this.cum[i] - this.cum[i - 1] || 1;
        const f = (t - this.cum[i - 1]) / seg;
        const a = this.pts[i - 1];
        const b = this.pts[i];
        return { z: a.z + (b.z - a.z) * f, y: a.y + (b.y - a.y) * f };
      }
    }
    return this.pts[this.pts.length - 1];
  }
  /** Break points (vertex positions) strictly inside s0..s1. */
  breaks(s0: number, s1: number): number[] {
    return this.cum.filter((c) => c > s0 + 1e-9 && c < s1 - 1e-9);
  }
}

const extend = (from: P2, to: P2, by: number): P2 => {
  const d = Math.hypot(to.z - from.z, to.y - from.y) || 1;
  return { z: to.z + ((to.z - from.z) / d) * by, y: to.y + ((to.y - from.y) / d) * by };
};

/** Pieces of a size the shopkeeper can supply: Infinity (plenty), a number (few) or 0 (not available). */
export function limitOf(z: StockSize): number {
  if (z.avail === 'none') return 0;
  if (typeof z.avail === 'number') return Math.max(0, z.avail);
  return Infinity;
}

export function fmtFt(ft: number): string {
  const neg = ft < 0;
  let inches = Math.round(Math.abs(ft) * 12);
  const f = Math.floor(inches / 12);
  inches -= f * 12;
  return `${neg ? '-' : ''}${f}′${inches ? ` ${inches}″` : ''}`;
}

export function generate(design: Design, cat: Catalogue): EngineResult {
  const s = design.settings;
  const warnings: Warning[] = [];
  const rods: Rod[] = [];
  const quads: Quad[] = [];
  const coverPieces: CoverPiece[] = [];
  const overlaps: Quad[] = [];
  const joins: JoinMarker[] = [];
  const lines: EstimateLine[] = [];
  const plans: LayerPlan[] = [];
  // How many pieces of each size this design has taken so far (to respect "few: N" limits).
  const used = new Map<string, number>();
  const take = (id: string, n: number) => used.set(id, (used.get(id) ?? 0) + n);
  /** Pieces still allowed of a size: Infinity when plenty, 0 when not available. */
  const leftOf = (z: StockSize) => limitOf(z) - (used.get(z.id) ?? 0);

  const L = Math.max(1, s.length);

  // ---------- Pillar positions along the length ----------
  let xs: number[];
  const suggestions: SpacingSuggestion[] = [];
  if (s.spacingMode === 'count') {
    const n = Math.max(2, Math.round(s.count));
    xs = Array.from({ length: n }, (_, i) => (L * i) / (n - 1));
  } else {
    const sp = Math.max(1, s.spacing);
    const bays = Math.max(1, Math.ceil(L / sp - 1e-9));
    xs = Array.from({ length: bays }, (_, i) => i * sp);
    xs.push(L);
    const last = L - (bays - 1) * sp;
    if (Math.abs(last - sp) > 0.01) {
      warnings.push({
        code: 'spacing-uneven',
        message: `Spacing ${fmtFt(sp)} does not divide ${fmtFt(L)}: the last bay is ${fmtFt(last)}.`,
        refs: [],
      });
      const cands = new Set([Math.floor(L / sp), Math.ceil(L / sp)]);
      for (const b of cands) {
        if (b < 1) continue;
        suggestions.push({ bays: b, spacing: round2(L / b), pillarsPerRow: b + 1 });
      }
    }
  }
  const baySpacings = xs.slice(1).map((x, i) => round2(x - xs[i]));

  // ---------- Rows and cross-section profile ----------
  const pillarVariety = findVariety(cat, s.layers.pillars.varietyId);
  const rowSpecs = normalizeRows(s);
  const nRows = rowSpecs.length;
  const layout = rowLayout(s, rowSpecs);
  const rowZ = layout.z;
  const rowTop = layout.above;
  const isWall = (row: number) => s.template === 'leanto' && row === 0;
  const stockLen = (id: string) => findSize(cat, id)?.size.a;
  // Each row: the shortest pillar in stock that covers above + in ground (extra goes in the ground).
  const rowInfo: RowInfo[] = rowSpecs.map((spec, r) => {
    const wanted = spec.inGround ?? s.inGroundDepth;
    const pick = isWall(r) ? { size: undefined, inGround: 0, short: false } : pickPillar(pillarVariety, rowTop[r], wanted);
    if (!isWall(r) && pick.short) {
      warnings.push({
        code: 'stock-short',
        message: pick.size
          ? `Row ${ROW_LETTERS[r]} needs a ${fmtFt(rowTop[r] + wanted)} pillar; the longest is ${fmtFt(pick.size.a)} (only ${fmtFt(Math.max(0, pick.inGround))} in the ground).`
          : `Row ${ROW_LETTERS[r]}: no pillar size is set up.`,
        refs: [],
      });
    }
    return {
      letter: ROW_LETTERS[r],
      z: round2(rowZ[r]),
      gap: layout.gap[r],
      gapSet: layout.gapSet[r],
      above: rowTop[r],
      aboveSet: layout.aboveSet[r],
      inGroundWanted: wanted,
      inGround: pick.inGround,
      stockId: pick.size?.id ?? '',
      stockLength: pick.size?.a ?? 0,
      short: pick.short,
      pillars: 0, // filled below
      pillarsSet: spec.pillars != null,
      wall: isWall(r),
      key: isKeyRow(s.template, nRows, r),
    };
  });

  // Cross path from one eave edge to the other (with side overhangs), and the slopes (top → bottom).
  const rowPts: P2[] = rowZ.map((z, i) => ({ z, y: rowTop[i] }));
  const hasWall = s.template === 'leanto';
  const startPt = hasWall ? rowPts[0] : extend(rowPts[1], rowPts[0], s.overhangSide);
  const endPt = extend(rowPts[rowPts.length - 2], rowPts[rowPts.length - 1], s.overhangSide);
  const crossPath = new Path2([startPt, ...rowPts, endPt]);
  let slopes: Path2[];
  let ridgeRow = -1;
  if (s.template === 'v') {
    ridgeRow = layout.ridge;
    slopes = [
      new Path2([...rowPts.slice(0, ridgeRow + 1).reverse(), startPt]),
      new Path2([...rowPts.slice(ridgeRow), endPt]),
    ];
  } else {
    // Single slope / lean-to: one slope from the high side to the low side.
    const pts = [startPt, ...rowPts.slice(hasWall ? 1 : 0), endPt];
    if (pts[0].y < pts[pts.length - 1].y) pts.reverse();
    slopes = [new Path2(pts)];
  }
  const rise = Math.max(...rowTop) - Math.min(...rowTop);
  if (rise < 0.5) {
    warnings.push({ code: 'roof-too-flat', message: 'The roof is almost flat: water may not run off.', refs: [] });
  }

  // ---------- Pillars ----------
  const pillars: PillarInfo[] = [];
  const validIds = new Set<string>();
  rowZ.forEach((z, r) => {
    if (isWall(r)) return;
    // Same pillars as the bays give, unless this row has its own count (spread evenly).
    const want = rowSpecs[r].pillars;
    const rowXs = want != null && Math.max(2, Math.round(want)) !== xs.length ? evenly(L, Math.max(2, Math.round(want))) : xs;
    rowInfo[r].pillars = rowXs.length;
    rowXs.forEach((x, i) => {
      const id = `${ROW_LETTERS[r]}${i + 1}`;
      validIds.add(id);
      const o = design.pillarOverrides[id] ?? {};
      const stockId = o.stockId ?? rowInfo[r].stockId;
      const len = stockLen(stockId) ?? rowInfo[r].stockLength ?? 8;
      // A different size on one pillar keeps its top level with the row: the difference goes in the ground.
      const inGround = o.inGround ?? (o.stockId ? round2(len - rowTop[r]) : rowInfo[r].inGround);
      const p: PillarInfo = {
        id,
        row: r,
        index: i,
        x: x + (o.dx ?? 0),
        z: z + (o.dz ?? 0),
        stockId,
        stockLength: len,
        inGround,
        aboveGround: len - inGround,
        removed: !!o.removed,
      };
      pillars.push(p);
      if (p.removed) return;
      if (Math.abs(o.dz ?? 0) > 0.25) {
        warnings.push({ code: 'pillar-off-row', message: `Pillar ${id} is off its row and not under the primary bamboo.`, refs: [id] });
      }
      if (Math.abs(p.aboveGround - rowTop[r]) > 0.05) {
        warnings.push({
          code: 'pillar-off-row',
          message: `Pillar ${id} stands ${fmtFt(p.aboveGround)} but its row is at ${fmtFt(rowTop[r])}.`,
          refs: [id],
        });
      }
      if (s.layers.pillars.on !== false) rods.push({ id: `pillar-${id}`, layer: 'pillars', a: [p.x, -inGround, p.z], b: [p.x, p.aboveGround, p.z], radius: R_PILLAR, ref: id });
    });
  });
  for (const id of Object.keys(design.pillarOverrides)) {
    if (!validIds.has(id)) {
      warnings.push({ code: 'override-orphaned', message: `Your edit to pillar ${id} no longer applies: that pillar no longer exists.`, refs: [id] });
    }
  }
  // Pillar estimate lines.
  if (pillarVariety && s.layers.pillars.on !== false) {
    const byStock = new Map<string, string[]>();
    for (const p of pillars) if (!p.removed) byStock.set(p.stockId, [...(byStock.get(p.stockId) ?? []), p.id]);
    for (const [stockId, ids] of byStock) {
      const f = findSize(cat, stockId);
      if (!f) continue;
      const left = leftOf(f.size);
      if (ids.length > left) {
        warnings.push({
          code: 'stock-short',
          message: `${f.variety.nameEn} ${sizeLabel(f.variety, f.size)}: the design needs ${ids.length}, you have ${Math.max(0, left)}.`,
          refs: ids,
        });
      }
      take(stockId, ids.length);
      lines.push({
        varietyId: f.variety.id,
        layer: 'pillars',
        sizeId: stockId,
        sizeLabel: sizeLabel(f.variety, f.size),
        installed: (() => {
          const ps = pillars.filter((p) => !p.removed && p.stockId === stockId);
          const rowsUsed = [...new Set(ps.map((p) => ROW_LETTERS[p.row]))].join(', ');
          const ups = [...new Set(ps.map((p) => fmtFt(p.aboveGround)))].join(' / ');
          return `${ids.length} pillars (row ${rowsUsed}), ${ups} above ground`;
        })(),
        needed: ids.length,
        fromInventory: 0,
        toBuy: ids.length,
        rate: f.size.rate,
        cost: ids.length * f.size.rate,
        componentRefs: ids.map((i) => `pillar-${i}`),
      });
    }
  }

  // ---------- Runs (linear bamboo) ----------
  const x0 = -s.overhangEnd;
  const x1 = L + s.overhangEnd;
  const runLen = x1 - x0;
  const yPrimary = (r: number) => rowTop[r] + R_PRIMARY;
  const ySecBase = R_PRIMARY * 2 + R_SECONDARY;

  interface Run {
    id: string;
    layer: LayerKey;
    length: number;
    /** Point at distance d along the run. */
    at: (d: number) => Vec3;
    radius: number;
  }
  const primaryRuns: Run[] = s.layers.primary.on
    ? rowZ.map((z, r) => ({
        id: `primary-${ROW_LETTERS[r]}`,
        layer: 'primary' as const,
        length: runLen,
        at: (d: number): Vec3 => [x0 + d, yPrimary(r), z],
        radius: R_PRIMARY,
      }))
    : [];

  // Secondary lines every `secondarySpacing`, from end to end; last one at the far end.
  const secXs: number[] = [];
  const ss = Math.max(0.5, s.secondarySpacing);
  for (let x = x0; x < x1 - 0.05; x += ss) secXs.push(round2(x));
  secXs.push(round2(x1));

  const slopeRuns = (layer: LayerKey, lift: number, radius: number, xsUse: number[] = secXs): Run[] =>
    slopes.flatMap((sl, si) =>
      xsUse.map((x, xi) => ({
        id: `${layer}-${si + 1}-${xi + 1}`,
        layer,
        length: sl.length,
        at: (d: number): Vec3 => {
          const p = sl.at(d);
          return [x, p.y + lift, p.z];
        },
        radius,
      })),
    );
  const secondaryRuns = s.layers.secondary.on ? slopeRuns('secondary', ySecBase, R_SECONDARY) : [];
  const coverTop = ySecBase + R_SECONDARY;
  const bindXs = pickEven(secXs, s.bindingLines);
  const bindingRuns =
    s.layers.binding.on ? slopeRuns('binding', coverTop + LAYER_LIFT.chik2 + 0.05 + R_BINDING, R_BINDING, bindXs) : [];

  const doLinear = (varietyId: string, groups: { layer: LayerKey; runs: Run[] }[]) => {
    const variety = findVariety(cat, varietyId);
    const runs = groups.flatMap((g) => g.runs);
    if (!runs.length) return;
    if (!variety || !variety.sizes.length) {
      warnings.push({ code: 'stock-missing', message: `No sizes for ${varietyId}.`, refs: [] });
      return;
    }
    const stocks: LinearStock[] = variety.sizes
      .map((z) => ({ id: z.id, length: z.a, rate: z.rate, limit: leftOf(z) }))
      .filter((z) => z.limit > 0);
    if (!stocks.length) {
      warnings.push({ code: 'stock-short', message: `${variety.nameEn}: no size is available.`, refs: [] });
      return;
    }
    // Plan the joins with all available sizes; if a limited long size runs out while cutting,
    // plan again without it for long runs (shorter pieces, more joins), until everything fits.
    let chainStocks = stocks;
    let chains = runs.map((run) => planRun(run.length, chainStocks, s.joinOverlap));
    let cut = cutStock(chains.flatMap((c) => c?.pieces ?? []), stocks, cat.offcuts.filter((o) => o.varietyId === varietyId).map((o) => o.length), new Map(used));
    while (cut.unplaced.length && chainStocks.length > 1) {
      const longest = Math.max(...chainStocks.map((c) => c.length));
      chainStocks = chainStocks.filter((c) => c.length < longest);
      chains = runs.map((run) => planRun(run.length, chainStocks, s.joinOverlap));
      cut = cutStock(chains.flatMap((c) => c?.pieces ?? []), stocks, cat.offcuts.filter((o) => o.varietyId === varietyId).map((o) => o.length), new Map(used));
    }
    runs.forEach((run, ri) => {
      const plan = chains[ri];
      if (!plan) return;
      // Draw each piece of the chain as its own rod, slightly offset so laps are visible.
      let pos = 0;
      plan.pieces.forEach((len, i) => {
        const a = run.at(pos);
        const b = run.at(pos + len);
        const off = plan.pieces.length > 1 ? (i % 2 ? 1 : -1) * run.radius * 0.5 : 0;
        rods.push({
          id: `${run.id}-${i + 1}`,
          layer: run.layer,
          a: [a[0], a[1] + off, a[2]],
          b: [b[0], b[1] + off, b[2]],
          radius: run.radius,
          ref: run.id,
        });
        pos += len - s.joinOverlap;
      });
      plan.joins.forEach((j, i) => joins.push({ id: `${run.id}-j${i + 1}`, layer: run.layer, pos: run.at(j) }));
    });
    const { bins, unplaced } = cut;
    for (const b of bins) if (!b.fromOffcut) take(b.stockId, 1);
    if (unplaced.length) {
      warnings.push({
        code: 'stock-short',
        message: `${variety.nameEn}: not enough pieces available for ${unplaced.length} cut(s) (${unplaced.map(fmtFt).join(', ')}).`,
        refs: [],
      });
    }
    const layerName = groups.map((g) => g.layer).join(' + ');
    const totalLen = runs.reduce((a, r) => a + r.length, 0);
    plans.push({
      layer: groups[0].layer,
      varietyId,
      summary: `${variety.nameEn} (${layerName}): ${runs.length} runs, ${Math.round(totalLen)} ft in place`,
      cutPlan: bins,
      offcuts: bins.map((b) => b.leftover).filter((l) => l >= MIN_USEFUL_OFFCUT),
      waste: round2(bins.reduce((a, b) => a + (b.leftover < MIN_USEFUL_OFFCUT ? b.leftover : 0), 0)),
    });
    pushLinearLines(variety.id, groups[0].layer, bins, runs, totalLen);
  };

  const pushLinearLines = (varietyId: string, layer: LayerKey, bins: CutPiece[], runs: Run[], totalLen: number) => {
    const variety = findVariety(cat, varietyId)!;
    const count = new Map<string, number>();
    for (const b of bins) if (!b.fromOffcut) count.set(b.stockId, (count.get(b.stockId) ?? 0) + 1);
    for (const [stockId, n] of count) {
      const size = variety.sizes.find((z) => z.id === stockId)!;
      lines.push({
        varietyId,
        layer,
        sizeId: stockId,
        sizeLabel: sizeLabel(variety, size),
        installed: `${runs.length} runs, ${Math.round(totalLen)} ft`,
        needed: n,
        fromInventory: 0,
        toBuy: n,
        rate: size.rate,
        cost: n * size.rate,
        componentRefs: runs.map((r) => r.id),
      });
    }
  };

  // Primary + secondary share one pool when they use the same bamboo variety.
  if (s.layers.primary.varietyId === s.layers.secondary.varietyId) {
    doLinear(s.layers.primary.varietyId, [
      { layer: 'primary', runs: primaryRuns },
      { layer: 'secondary', runs: secondaryRuns },
    ]);
  } else {
    doLinear(s.layers.primary.varietyId, [{ layer: 'primary', runs: primaryRuns }]);
    doLinear(s.layers.secondary.varietyId, [{ layer: 'secondary', runs: secondaryRuns }]);
  }
  doLinear(s.layers.binding.varietyId, [{ layer: 'binding', runs: bindingRuns }]);

  // ---------- Coverings ----------
  const edge = s.edgeTreatment === 'cut' ? 0 : s.edgeAllowance;
  /** Record a piece's size label at its centre. */
  const pieceLabel = (layer: CoverLayerKey, label: string, path: Path2, s0: number, s1: number, xa: number, xb: number, lift: number) => {
    const p = path.at((s0 + s1) / 2);
    const y = p.y + lift + 0.05;
    coverPieces.push({ layer, label, center: [(xa + xb) / 2, y, p.z], a: [xa, y, p.z], b: [xb, y, p.z] });
  };
  const quadOnPath = (
    layer: CoverLayerKey,
    id: string,
    path: Path2,
    s0: number,
    s1: number,
    xa: number,
    xb: number,
    lift: number,
    order: number,
    into: Quad[] = quads,
  ) => {
    if (s1 <= s0 + 1e-6 || xb <= xa + 1e-6) return;
    const cuts = [s0, ...path.breaks(s0, s1), s1];
    for (let i = 0; i < cuts.length - 1; i++) {
      const p = path.at(cuts[i]);
      const q = path.at(cuts[i + 1]);
      into.push({
        id: `${id}-${i}`,
        layer,
        order,
        pts: [
          [xa, p.y + lift, p.z],
          [xb, p.y + lift, p.z],
          [xb, q.y + lift, q.z],
          [xa, q.y + lift, q.z],
        ],
      });
    }
  };

  const doMats = (key: CoverLayerKey) => {
    const cfg = s.layers[key];
    if (!cfg.on) return;
    const variety = findVariety(cat, cfg.varietyId);
    if (!variety) return;
    const allowed = variety.sizes.filter(
      (z) => z.b != null && (!cfg.allowedSizes.length || cfg.allowedSizes.includes(z.id)) && leftOf(z) > 0,
    );
    const items: MatItem[] = allowed.map((z) => ({ id: z.id, stick: z.a, mat: z.b!, rate: z.rate }));
    // "few: N" sizes: the search may use at most what is left of them.
    const limits: Limits = new Map(allowed.filter((z) => Number.isFinite(leftOf(z))).map((z) => [z.id, leftOf(z)]));
    const lift = coverTop + LAYER_LIFT[key];

    // Strips across the slope: one mat over the whole cross path, or one per part split at a primary row.
    type Strip = { path: Path2; s0: number; s1: number; width: number };
    const oneStrip: Strip[] = [{ path: crossPath, s0: 0, s1: crossPath.length, width: crossPath.length + 2 * edge }];
    // Split on the ridge (V) or the row nearest the middle. Cross path point r + 1 is row r.
    const splitRow = ridgeRow >= 0 ? ridgeRow : Math.max(1, Math.min(nRows - 2, Math.round((nRows - 1) / 2)));
    const splitS = crossPath.cum[splitRow + 1];
    const half = s.coverOverlap / 2;
    const splitStrips: Strip[] = [
      { path: crossPath, s0: 0, s1: splitS + half, width: splitS + half + edge },
      { path: crossPath, s0: splitS - half, s1: crossPath.length, width: crossPath.length - splitS + half + edge },
    ];
    const ax0 = x0 - edge;
    const ax1 = x1 + edge;
    // Older saved projects may still say 'one' (now "fewest") or 'split' (removed: now cheapest).
    const fewest = (cfg.acrossSlope as string) === 'fewest' || (cfg.acrossSlope as string) === 'one';
    const options: Strip[][] = nRows >= 3 ? [oneStrip, splitStrips] : [oneStrip];

    type Plans = NonNullable<ReturnType<typeof planStrips>>['plans'];
    let best: { strips: Strip[]; plans: Plans; cost: number; count: number } | null = null;
    for (const opt of options) {
      // Both strips are solved together so a limited size is shared between the slopes.
      const r = planStrips(
        opt.map((st) => ({ x0: ax0, x1: ax1, items: items.filter((i) => i.mat >= st.width - 1e-6) })),
        secXs,
        s.coverOverlap,
        fewest ? 'count' : 'cost',
        limits,
      );
      if (!r) continue;
      const plansOk = r.plans;
      const cost = r.cost;
      const count = r.count;
      const better = !best || (fewest ? count < best.count || (count === best.count && cost < best.cost) : cost < best.cost);
      if (better) best = { strips: opt, plans: plansOk, cost, count };
    }
    if (!best) {
      warnings.push({
        code: 'cover-no-fit',
        message: `${variety.nameEn}: no available size is long enough, or not enough pieces are available, to cover the roof (${fmtFt(splitS + half + edge)} down each slope).`,
        refs: [],
      });
      return;
    }
    const counts = new Map<string, number>();
    let order = 0;
    // Overlap where the mats of two strips meet (one per slope).
    if (best.strips.length === 2) {
      quadOnPath(key, `${key}-ov-across`, crossPath, best.strips[1].s0, best.strips[0].s1, ax0, ax1, lift + 0.02, 0, overlaps);
    }
    best.strips.forEach((st, si) => {
      const pcs = best!.plans[si].pieces;
      pcs.forEach((pc, pi) => {
        counts.set(pc.id, (counts.get(pc.id) ?? 0) + 1);
        quadOnPath(key, `${key}-${si}-${pi}`, st.path, st.s0, st.s1, pc.start, pc.end, lift + pi * 0.004 + si * 0.002, order++);
        const z = variety.sizes.find((q) => q.id === pc.id)!;
        pieceLabel(key, `${z.a} × ${z.b}`, st.path, st.s0, st.s1, pc.start, pc.end, lift);
        // Seam overlap with the next piece along the length.
        if (pi < pcs.length - 1) quadOnPath(key, `${key}-ov-${si}-${pi}`, st.path, st.s0, st.s1, pcs[pi + 1].start, pc.end, lift + 0.02, 0, overlaps);
      });
      const big = best!.plans[si].overlaps.filter((o) => o > 2 * s.coverOverlap + 1e-6);
      if (big.length) {
        warnings.push({
          code: 'cover-overlap-large',
          message: `${variety.nameEn}: ${big.length} seam(s) overlap more than ${fmtFt(2 * s.coverOverlap)} (largest ${fmtFt(Math.max(...big))}).`,
          refs: [key],
        });
      }
    });
    for (const [id, n] of counts) {
      const size = variety.sizes.find((z) => z.id === id)!;
      take(id, n);
      lines.push({
        varietyId: variety.id,
        layer: key,
        sizeId: id,
        sizeLabel: sizeLabel(variety, size),
        installed: `${best.strips.length === 1 ? 'one mat over the roof' : 'one mat per slope'}, ${best.plans[0].pieces.length} along the length`,
        needed: n,
        fromInventory: 0,
        toBuy: n,
        rate: size.rate,
        cost: n * size.rate,
        componentRefs: [key],
      });
    }
    const coveredArea = runLen * crossPath.length;
    const boughtArea = [...counts].reduce((a, [id, n]) => {
      const z = variety.sizes.find((q) => q.id === id)!;
      return a + n * z.a * (z.b ?? 0);
    }, 0);
    plans.push({
      layer: key,
      varietyId: variety.id,
      summary: `${variety.nameEn}: ${[...counts.values()].reduce((a, b) => a + b, 0)} mats; seams on secondary bamboo`,
      cutPlan: [],
      offcuts: [],
      waste: round2(Math.max(0, boughtArea - coveredArea)),
    });
  };

  const doSheets = () => {
    const cfg = s.layers.plastic;
    if (!cfg.on) return;
    const variety = findVariety(cat, cfg.varietyId);
    if (!variety) return;
    const avail = variety.sizes.filter((z) => (!cfg.allowedSizes.length || cfg.allowedSizes.includes(z.id)) && leftOf(z) > 0);
    const sizes = avail.map((z) => ({ id: z.id, a: z.a, b: z.b ?? z.a, rate: z.rate }));
    const limits: Limits = new Map(avail.filter((z) => Number.isFinite(leftOf(z))).map((z) => [z.id, leftOf(z)]));
    const sides = slopes.map((sl, i) => ({ slopeLength: sl.length + edge, crossing: ridgeRow >= 0 && i === 0 ? s.ridgeCrossing : 0 }));
    const alongLen = runLen + 2 * edge;
    const plan = planSheets(alongLen, sides, sizes, s.sheetOverlap, limits);
    if (!plan) {
      warnings.push({
        code: 'sheet-no-size',
        message: `${variety.nameEn}: no available size (or not enough pieces) to cover the roof with a ${fmtFt(s.sheetOverlap)} overlap.`,
        refs: [],
      });
      return;
    }
    const lift = coverTop + LAYER_LIFT.plastic;
    // Each column of sheets runs down every slope; columns may use different sizes.
    plan.columns.forEach((col, c) => {
      const xa = x0 - edge + col.start;
      const xb = Math.min(x1 + edge, xa + col.along);
      const stepDown = col.down - s.sheetOverlap;
      slopes.forEach((sl, si) => {
        const rows = col.rowsPerSide[si];
        const crossing = sides[si].crossing;
        for (let r = 0; r < rows; r++) {
          // Row 0 is the top row. Lower rows are drawn first so upper sheets lap over them.
          const sTop = r * stepDown - crossing;
          const sBot = Math.min(sl.length + edge, sTop + col.down);
          quadOnPath('plastic', `plastic-${c}-${si}-${r}`, sl, Math.max(0, sTop), sBot, xa, xb, lift + (rows - r) * 0.003, (rows - r) * 1000 + c);
          pieceLabel('plastic', `${col.along} × ${col.down}`, sl, Math.max(0, sTop), sBot, xa, xb, lift);
        }
        // Overlap between rows down the slope.
        for (let r = 0; r < rows - 1; r++) {
          const s0 = (r + 1) * stepDown - crossing;
          quadOnPath('plastic', `plastic-ov-r-${c}-${si}-${r}`, sl, Math.max(0, s0), Math.max(0, s0 + s.sheetOverlap), xa, xb, lift + 0.03, 0, overlaps);
        }
        // Overlap with the next column along the length.
        if (c < plan.columns.length - 1) {
          const nx = x0 - edge + plan.columns[c + 1].start;
          quadOnPath('plastic', `plastic-ov-c-${c}-${si}`, sl, 0, sl.length + edge, nx, xb, lift + 0.03, 0, overlaps);
        }
      });
    });
    // Ridge crossing: the top sheets of the first side lie over the other side's top.
    if (ridgeRow >= 0 && s.ridgeCrossing > 0 && slopes[1]) {
      quadOnPath('plastic', `plastic-ov-ridge`, slopes[1], 0, s.ridgeCrossing, x0 - edge, x1 + edge, lift + 0.03, 0, overlaps);
    }
    for (const [id, n] of plan.used) {
      const size = variety.sizes.find((z) => z.id === id)!;
      take(id, n);
      const cols = plan.columns.filter((col) => col.sizeId === id);
      lines.push({
        varietyId: variety.id,
        layer: 'plastic',
        sizeId: id,
        sizeLabel: sizeLabel(variety, size),
        installed: `${cols.length} column(s) across the length, ${cols[0].rowsPerSide.join(' + ')} down the slope each`,
        needed: n,
        fromInventory: 0,
        toBuy: n,
        rate: size.rate,
        cost: n * size.rate,
        componentRefs: ['plastic'],
      });
    }
    const bought = plan.columns.reduce((a, col) => a + col.along * col.down * col.rowsPerSide.reduce((x, y) => x + y, 0), 0);
    plans.push({
      layer: 'plastic',
      varietyId: variety.id,
      summary: `${variety.nameEn}: ${plan.count} sheets in ${plan.columns.length} columns (${plan.columns.map((c) => `${c.along} × ${c.down}`).join(', ')}); upper sheets lap over lower${ridgeRow >= 0 ? `, ridge covered by ${fmtFt(s.ridgeCrossing)}` : ''}`,
      cutPlan: [],
      offcuts: [],
      waste: round2(bought - alongLen * slopes.reduce((a, sl) => a + sl.length + edge, 0)),
    });
  };

  doMats('chik1');
  doSheets();
  doMats('pankha'); // just above the tarpal
  doMats('kaani');
  doMats('chik2');

  const materialTotal = lines.reduce((a, l) => a + l.cost, 0);
  // Wire, nails and labour: lump sums the shopkeeper enters for this job.
  const oc = s.otherCosts ?? { wire: 0, nails: 0, labour: 0 };
  const otherTotal = (oc.wire || 0) + (oc.nails || 0) + (oc.labour || 0);
  return {
    pillars,
    rods,
    quads,
    coverPieces,
    overlaps,
    joins,
    warnings,
    suggestions,
    lines,
    plans,
    materialTotal,
    otherTotal,
    finalTotal: materialTotal + otherTotal + (s.extra || 0),
    info: {
      bays: xs.length - 1,
      actualSpacing: baySpacings,
      slopeLengths: slopes.map((sl) => round2(sl.length)),
      roofArea: round2(runLen * crossPath.length),
      secondaryLines: secXs.length,
      bindingLines: bindXs.length,
      rows: rowInfo,
      ridgeRow,
    },
  };
}

/**
 * Choose `count` of the given positions, spread as evenly as possible and always keeping
 * both ends (binding has to sit on a secondary, so it can only go where one is).
 */
export function pickEven(xs: number[], count?: number): number[] {
  const n = xs.length;
  if (count == null || count >= n) return xs;
  const k = Math.max(1, Math.round(count));
  if (k === 1) return [xs[Math.floor((n - 1) / 2)]];
  const first = xs[0];
  const last = xs[n - 1];
  const out: number[] = [];
  let from = 0;
  for (let i = 0; i < k; i++) {
    // Ideal spot by distance, then the nearest secondary not used yet (keeps order).
    const target = first + ((last - first) * i) / (k - 1);
    const maxIdx = n - (k - i); // leave room for the rest
    let best = from;
    for (let j = from; j <= maxIdx; j++) if (Math.abs(xs[j] - target) < Math.abs(xs[best] - target)) best = j;
    out.push(xs[best]);
    from = best + 1;
  }
  return out;
}

/** n positions spread evenly from 0 to L (both ends included). */
function evenly(L: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => round2((L * i) / (n - 1)));
}
