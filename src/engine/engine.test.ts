import { describe, expect, it } from 'vitest';
import { defaultCatalogue, newDesign } from './catalogue';
import { planAlong, planSheets } from './cover';
import { generate, pickEven } from './generate';
import { cutStock, planRun } from './linear';

const bamboo = [
  { id: 'b20', length: 20, rate: 450, limit: Infinity },
  { id: 'b25', length: 25, rate: 600, limit: Infinity },
  { id: 'b30', length: 30, rate: 800, limit: Infinity },
];

describe('linear optimizer', () => {
  it('keeps a short run as one piece', () => {
    expect(planRun(18, bamboo, 2)).toEqual({ pieces: [18], joins: [] });
  });
  it('joins a long run with the cheapest chain', () => {
    const p = planRun(42, bamboo, 2)!;
    // 20 + 25 with 2 ft overlap = 43 >= 42, cost 1050 (cheapest two-piece chain)
    expect(p.pieces.length).toBe(2);
    expect(p.pieces.reduce((a, b) => a + b, 0) - 2).toBeCloseTo(42);
    expect(p.joins.length).toBe(1);
  });
  it('fits two rafters into one longer bamboo when that is cheaper', () => {
    const inv = new Map<string, number>();
    const { bins } = cutStock(Array(14).fill(10.4), bamboo, [], inv);
    // 25 ft holds two 10.4 ft pieces: 7 x 600 = 4200, cheaper than 14 x 450
    const cost = bins.reduce((a, b) => a + bamboo.find((s) => s.id === b.stockId)!.rate, 0);
    expect(cost).toBe(4200);
  });
  it('never uses more of a size than is available', () => {
    const limited = bamboo.map((b) => (b.id === 'b25' ? { ...b, limit: 2 } : b));
    const { bins } = cutStock(Array(14).fill(10.4), limited, [], new Map());
    expect(bins.filter((b) => b.stockId === 'b25').length).toBeLessThanOrEqual(2);
    expect(bins.reduce((a, b) => a + b.cuts.length, 0)).toBe(14);
  });
});

describe('mats along the length', () => {
  it('puts every seam over a bamboo line with at least the target overlap', () => {
    const lines = Array.from({ length: 22 }, (_, i) => -1 + i * 2);
    const plan = planAlong(-1.5, 41.5, lines, [
      { id: 'a', stick: 12, mat: 22, rate: 1450 },
      { id: 'b', stick: 16, mat: 22, rate: 1850 },
    ], 1)!;
    expect(plan).not.toBeNull();
    for (let i = 0; i < plan.pieces.length - 1; i++) {
      const end = plan.pieces[i].end;
      const nextStart = plan.pieces[i + 1].start;
      expect(end - nextStart).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(lines.some((l) => l >= nextStart - 1e-9 && l <= end + 1e-9)).toBe(true);
    }
    expect(plan.pieces.at(-1)!.end).toBeGreaterThanOrEqual(41.5);
  });
});

describe('fewest mats', () => {
  it('uses fewer or equal mats than cheapest, never more', () => {
    const cat = defaultCatalogue();
    const cheap = newDesign();
    const few = newDesign();
    few.settings.layers.chik1.acrossSlope = 'fewest';
    const n = (d: ReturnType<typeof newDesign>) =>
      generate(d, cat).lines.filter((l) => l.layer === 'chik1').reduce((a, l) => a + l.needed, 0);
    expect(n(few)).toBeLessThanOrEqual(n(cheap));
  });
  it('lays one mat over the ridge when a long enough mat exists', () => {
    const cat = defaultCatalogue();
    cat.varieties.find((v) => v.id === 'chik-good')!.sizes.push({ id: 'cg16x26', a: 16, b: 26, rate: 2600, inventory: 0 });
    const d = newDesign();
    d.settings.layers.chik1.acrossSlope = 'fewest';
    const lines = generate(d, cat).lines.filter((l) => l.layer === 'chik1');
    expect(lines.every((l) => l.installed.startsWith('one mat over the roof'))).toBe(true);
  });
});

describe('sheets', () => {
  it('picks the cheapest size and counts rows per side', () => {
    const p = planSheets(42, [{ slopeLength: 12, crossing: 1 }, { slopeLength: 12, crossing: 0 }], [
      { id: 's12', a: 12, b: 12, rate: 900 },
      { id: 's15', a: 15, b: 15, rate: 1350 },
    ], 1)!;
    expect(p.count).toBe(p.columns.reduce((a, c) => a + c.rowsPerSide.reduce((x, y) => x + y, 0), 0));
  });
});

describe('tarpal', () => {
  it('tries a rectangular sheet both ways round', () => {
    const sides = [{ slopeLength: 12, crossing: 0 }];
    const p = planSheets(30, sides, [{ id: 'r', a: 12, b: 30, rate: 1000 }], 1)!;
    // 30 along x 12 down: 1 col x 1 row = 1 sheet; the other way needs 3 x 1.
    expect(p.count).toBe(1);
    expect(p.columns[0].along).toBe(30);
  });
  it('adds wire, nails and labour to the final figure', () => {
    const d = newDesign();
    d.settings.otherCosts = { wire: 2000, nails: 500, labour: 15000 };
    d.settings.extra = 1000;
    const r = generate(d, defaultCatalogue());
    expect(r.otherTotal).toBe(17500);
    expect(r.finalTotal).toBe(r.materialTotal + 17500 + 1000);
  });
});

describe('availability', () => {
  const sizeOf = (cat: ReturnType<typeof defaultCatalogue>, id: string) =>
    cat.varieties.flatMap((v) => v.sizes).find((z) => z.id === id)!;
  const used = (r: ReturnType<typeof generate>, id: string) => r.lines.filter((l) => l.sizeId === id).reduce((a, l) => a + l.needed, 0);

  it('prices every piece at its rate', () => {
    const r = generate(newDesign(), defaultCatalogue());
    for (const l of r.lines) expect(l.cost).toBe(l.needed * l.rate);
  });
  it('never suggests a size that is not available', () => {
    const cat = defaultCatalogue();
    const base = generate(newDesign(), cat);
    const top = base.lines.find((l) => l.layer === 'chik1')!.sizeId;
    sizeOf(cat, top).avail = 'none';
    expect(used(generate(newDesign(), cat), top)).toBe(0);
  });
  it('uses a few-only size at most that many times, and is still cheapest within that', () => {
    const cat = defaultCatalogue();
    const base = generate(newDesign(), cat);
    const line = base.lines.filter((l) => l.layer === 'chik1').sort((a, b) => b.needed - a.needed)[0];
    const limit = Math.max(1, line.needed - 2);
    sizeOf(cat, line.sizeId).avail = limit;
    const r = generate(newDesign(), cat);
    expect(used(r, line.sizeId)).toBeLessThanOrEqual(limit);
    const cost = (x: ReturnType<typeof generate>) => x.lines.filter((l) => l.layer === 'chik1').reduce((a, l) => a + l.cost, 0);
    expect(cost(r)).toBeGreaterThanOrEqual(cost(base)); // a limit can only cost the same or more
  });
  it('limits tarpal and mixes sizes when one runs short', () => {
    const cat = defaultCatalogue();
    const base = generate(newDesign(), cat);
    const line = base.lines.find((l) => l.layer === 'plastic')!;
    sizeOf(cat, line.sizeId).avail = 2;
    const r = generate(newDesign(), cat);
    expect(used(r, line.sizeId)).toBeLessThanOrEqual(2);
    expect(r.lines.some((l) => l.layer === 'plastic')).toBe(true);
  });
  it('limits bamboo and warns about pillars it cannot supply', () => {
    const cat = defaultCatalogue();
    sizeOf(cat, 'b25').avail = 3;
    sizeOf(cat, 'pw12').avail = 2;
    const r = generate(newDesign(), cat);
    expect(used(r, 'b25')).toBeLessThanOrEqual(3);
    expect(r.warnings.some((w) => w.code === 'stock-short' && w.message.includes('needs 6'))).toBe(true);
  });
});

describe('bamboo types', () => {
  it('uses Golden on primary and Ghabba on secondary, each at its own rates', () => {
    const d = newDesign();
    d.settings.layers.secondary.varietyId = 'bamboo-ghabba';
    const r = generate(d, defaultCatalogue());
    const prim = r.lines.filter((l) => l.layer === 'primary');
    const sec = r.lines.filter((l) => l.layer === 'secondary');
    expect(prim.every((l) => l.varietyId === 'bamboo')).toBe(true);
    expect(sec.length).toBeGreaterThan(0);
    expect(sec.every((l) => l.varietyId === 'bamboo-ghabba' && l.sizeId.startsWith('g'))).toBe(true);
  });
});

describe('pankha', () => {
  it('is laid above the tarpal with 7 x 18 mats, in either quality', () => {
    for (const q of ['pankha-poch', 'pankha-malir']) {
      const d = newDesign();
      d.settings.layers.pankha.varietyId = q;
      const r = generate(d, defaultCatalogue());
      const lines = r.lines.filter((l) => l.layer === 'pankha');
      expect(lines.length).toBe(1);
      expect(lines[0].varietyId).toBe(q);
      expect(lines[0].sizeLabel).toBe('7 × 18 ft');
      const y = (layer: string) => Math.min(...r.quads.filter((x) => x.layer === layer).map((x) => x.pts[0][1]));
      expect(y('pankha')).toBeGreaterThan(y('plastic'));
      expect(y('pankha')).toBeLessThan(y('kaani'));
    }
  });
  it('lets either chik layer use either chik', () => {
    const d = newDesign();
    d.settings.layers.chik1.varietyId = 'chik-low';
    d.settings.layers.chik2.varietyId = 'chik-good';
    const r = generate(d, defaultCatalogue());
    expect(r.lines.filter((l) => l.layer === 'chik1').every((l) => l.varietyId === 'chik-low')).toBe(true);
    expect(r.lines.filter((l) => l.layer === 'chik2').every((l) => l.varietyId === 'chik-good')).toBe(true);
  });
});

describe('whole design', () => {
  it('generates the default V roof with costs and no missing stock', () => {
    const r = generate(newDesign(), defaultCatalogue());
    expect(r.pillars.length).toBe(3 * 6); // 40 ft at 8 ft = 5 bays, 6 pillars per row
    expect(r.materialTotal).toBeGreaterThan(0);
    expect(r.warnings.filter((w) => w.code === 'stock-missing')).toEqual([]);
    expect(r.lines.some((l) => l.layer === 'chik1')).toBe(true);
    expect(r.lines.some((l) => l.layer === 'plastic')).toBe(true);
  });
  it('suggests equal spacing when it does not divide', () => {
    const d = newDesign();
    d.settings.spacing = 9;
    const r = generate(d, defaultCatalogue());
    expect(r.warnings.some((w) => w.code === 'spacing-uneven')).toBe(true);
    expect(r.suggestions.map((s) => s.bays).sort()).toEqual([4, 5]);
  });
  it('flags an orphaned pillar edit', () => {
    const d = newDesign();
    d.pillarOverrides['A9'] = { dx: 1 };
    const r = generate(d, defaultCatalogue());
    expect(r.warnings.some((w) => w.code === 'override-orphaned')).toBe(true);
  });
  it('works for single slope and lean-to', () => {
    for (const t of ['single', 'leanto'] as const) {
      const d = newDesign();
      d.settings.template = t;
      d.settings.rowPillars = t === 'single' ? ['pw12', 'pw10', 'pw8'] : ['', 'pw10', 'pw8'];
      const r = generate(d, defaultCatalogue());
      expect(r.materialTotal).toBeGreaterThan(0);
      if (t === 'leanto') expect(r.pillars.every((p) => p.row > 0)).toBe(true);
    }
  });
  it('is deterministic', () => {
    const a = generate(newDesign(), defaultCatalogue());
    const b = generate(newDesign(), defaultCatalogue());
    expect(a.materialTotal).toBe(b.materialTotal);
  });
});

describe('binding lines', () => {
  it('pickEven keeps both ends and spreads evenly', () => {
    const xs = [0, 2, 4, 6, 8, 10, 12, 14, 16];
    expect(pickEven(xs)).toEqual(xs);
    expect(pickEven(xs, 3)).toEqual([0, 8, 16]);
    expect(pickEven(xs, 5)).toEqual([0, 4, 8, 12, 16]);
    expect(pickEven(xs, 2)).toEqual([0, 16]);
    expect(pickEven(xs, 4).length).toBe(4);
    expect(new Set(pickEven(xs, 8)).size).toBe(8);
    expect(pickEven(xs, 99)).toEqual(xs);
  });
  it('fewer binding lines means less binding bamboo', () => {
    const cat = defaultCatalogue();
    const d = newDesign();
    const all = generate(d, cat);
    const fewer = generate({ ...d, settings: { ...d.settings, bindingLines: 4 } }, cat);
    const runs = (r: typeof all) => new Set(r.rods.filter((x) => x.layer === 'binding').map((x) => x.ref)).size;
    expect(fewer.info.bindingLines).toBe(4);
    expect(runs(fewer)).toBe(4 * all.info.slopeLengths.length);
    expect(runs(all)).toBe(all.info.secondaryLines * all.info.slopeLengths.length);
    const cost = (r: typeof all) => r.lines.filter((l) => l.layer === 'binding').reduce((a, l) => a + l.cost, 0);
    expect(cost(fewer)).toBeLessThan(cost(all));
  });
});

