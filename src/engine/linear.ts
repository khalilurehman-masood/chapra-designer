// Optimizer for linear materials sold in fixed lengths (bamboo, binding bamboo).
// Two steps:
//  1. planRun: a run longer than the longest stock piece is split into a chain of
//     pieces joined with an overlap. The cheapest chain is found by exact enumeration
//     (few stock sizes, few pieces per run).
//  2. cutStock: all pieces of all runs of one variety are cut from stock. Each new stock
//     piece is chosen by looking at how well it would be filled (cost per foot used), never
//     beyond a size's "few: N" limit, and every stock piece is then downsized to the cheapest
//     one that still holds its cuts. This is a strong heuristic, not a proof of the minimum.

import type { CutPiece } from './types';

export interface LinearStock {
  id: string;
  length: number;
  rate: number;
  /** Most pieces of this size that may be used (Infinity = plenty). */
  limit: number;
}

export interface ChainPlan {
  /** Lengths of the pieces in the chain, in order along the run. The last may be trimmed. */
  pieces: number[];
  /** Join centres measured from the run start. */
  joins: number[];
}

const EPS = 1e-6;

/** Split a run of length `run` into the cheapest chain of stock pieces with `overlap` at each join. */
export function planRun(run: number, stocks: LinearStock[], overlap: number): ChainPlan | null {
  if (stocks.length === 0 || run <= 0) return null;
  const maxLen = Math.max(...stocks.map((s) => s.length));
  if (run <= maxLen + EPS) return { pieces: [run], joins: [] };
  if (maxLen <= overlap + EPS) return null;

  const kMin = Math.ceil((run - overlap) / (maxLen - overlap) - EPS);
  const sorted = [...stocks].sort((a, b) => a.length - b.length);
  let best: { combo: LinearStock[]; cost: number; surplus: number } | null = null;

  // Enumerate multisets of stock pieces of size k (k = kMin and kMin + 1).
  for (let k = kMin; k <= kMin + 1; k++) {
    const combo: LinearStock[] = [];
    const rec = (startIdx: number) => {
      if (combo.length === k) {
        const total = combo.reduce((s, c) => s + c.length, 0) - (k - 1) * overlap;
        if (total + EPS < run) return;
        const cost = combo.reduce((s, c) => s + c.rate, 0);
        const surplus = total - run;
        if (!best || cost < best.cost - EPS || (Math.abs(cost - best.cost) < EPS && surplus < best.surplus)) {
          best = { combo: [...combo], cost, surplus };
        }
        return;
      }
      for (let i = startIdx; i < sorted.length; i++) {
        combo.push(sorted[i]);
        rec(i);
        combo.pop();
      }
    };
    rec(0);
  }
  if (!best) return null;
  const b = best as { combo: LinearStock[]; cost: number; surplus: number };
  // Longest pieces first; the shortest piece is trimmed by the surplus and goes last.
  const lens = b.combo.map((c) => c.length).sort((x, y) => y - x);
  lens[lens.length - 1] -= b.surplus;
  const joins: number[] = [];
  let pos = 0;
  for (let i = 0; i < lens.length - 1; i++) {
    pos += lens[i] - (i === 0 ? 0 : overlap);
    joins.push(pos - overlap / 2);
  }
  return { pieces: lens.map(round2), joins: joins.map(round2) };
}

interface Bin {
  stockId: string;
  length: number;
  rate: number;
  fromOffcut: boolean;
  cuts: number[];
  used: number;
}

/**
 * Cut `items` (piece lengths) from stock at minimum cost, never using more of a stock size than its
 * limit allows. `used` counts pieces already taken by other layers and is updated.
 * Items that fit no available stock are returned as `unplaced`.
 */
export function cutStock(
  items: number[],
  stocks: LinearStock[],
  offcuts: number[],
  used: Map<string, number>,
): { bins: CutPiece[]; unplaced: number[] } {
  const remaining = [...items].sort((a, b) => b - a);
  const bins: Bin[] = offcuts
    .filter((l) => l > 0)
    .map((l) => ({ stockId: 'offcut', length: l, rate: 0, fromOffcut: true, cuts: [], used: 0 }));
  const unplaced: number[] = [];
  const left = (s: LinearStock) => s.limit - (used.get(s.id) ?? 0);
  const take = (id: string, n: number) => used.set(id, (used.get(id) ?? 0) + n);

  while (remaining.length) {
    const item = remaining.shift()!;
    // Best fit into an already open piece.
    let target: Bin | null = null;
    for (const bin of bins) {
      const free = bin.length - bin.used;
      if (free + EPS >= item && (!target || free < target.length - target.used)) target = bin;
    }
    if (target) {
      target.cuts.push(item);
      target.used += item;
      continue;
    }
    // Open a new stock piece: the one with the lowest cost per foot it would actually use.
    let bestStock: LinearStock | null = null;
    let bestRatio = Infinity;
    for (const s of stocks) {
      if (s.length + EPS < item || left(s) <= 0) continue;
      let fill = item;
      for (const other of remaining) if (fill + other <= s.length + EPS) fill += other;
      const ratio = s.rate / fill + s.length * 1e-6; // tie-break: shorter stock
      if (ratio < bestRatio) {
        bestRatio = ratio;
        bestStock = s;
      }
    }
    if (!bestStock) {
      unplaced.push(item);
      continue;
    }
    take(bestStock.id, 1);
    bins.push({ stockId: bestStock.id, length: bestStock.length, rate: bestStock.rate, fromOffcut: false, cuts: [item], used: item });
  }

  // Downsize each piece to the cheapest stock that still holds its cuts (and has pieces left).
  for (const bin of bins) {
    if (bin.fromOffcut) continue;
    let best: LinearStock | null = null;
    for (const s of stocks) {
      if (s.length + EPS < bin.used) continue;
      if (s.id !== bin.stockId && left(s) <= 0) continue;
      if (!best || s.rate < best.rate - EPS || (Math.abs(s.rate - best.rate) < EPS && s.length < best.length)) best = s;
    }
    if (best && best.id !== bin.stockId && best.rate < bin.rate - EPS) {
      take(bin.stockId, -1);
      take(best.id, 1);
      bin.stockId = best.id;
      bin.length = best.length;
      bin.rate = best.rate;
    }
  }

  return {
    bins: bins
      .filter((b) => b.cuts.length > 0)
      .map((b) => ({
        stockId: b.stockId,
        stockLength: b.length,
        fromInventory: false,
        fromOffcut: b.fromOffcut,
        cuts: b.cuts.map(round2),
        leftover: round2(b.length - b.used),
      })),
    unplaced,
  };
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
