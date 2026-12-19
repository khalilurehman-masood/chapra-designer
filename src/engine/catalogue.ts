import { autoRowCount, defaultRows, rowsFromLegacy } from './rows';
import type { Catalogue, Design, Settings, StockSize, Variety } from './types';

// Sample catalogue so the app works out of the box.
// RATES ARE SAMPLE VALUES ONLY: the shopkeeper sets real ones on the Rates screen.

const lin = (id: string, a: number, rate: number): StockSize => ({ id, a, rate });
const mat = (id: string, a: number, b: number, rate: number): StockSize => ({ id, a, b, rate });

/** Ghabba bamboo (sample rates). */
const GHABBA = (): Variety => ({
  id: 'bamboo-ghabba', kind: 'bamboo', nameEn: 'Ghabba bamboo', nameUr: 'گھبہ بانس',
  sizes: [lin('g20', 20, 550), lin('g25', 25, 720), lin('g30', 30, 950)],
});

/** Pankha, two qualities (sample rates). 7 ft strands × 18 ft. */
const PANKHA = (): Variety[] => [
  { id: 'pankha-poch', kind: 'pankha', nameEn: 'Pankha Poch', nameUr: 'پنکھا پوچ', sizes: [mat('pp7x18', 7, 18, 420)] },
  { id: 'pankha-malir', kind: 'pankha', nameEn: 'Pankha Malir', nameUr: 'پنکھا ملیر', sizes: [mat('pm7x18', 7, 18, 380)] },
];

export const defaultCatalogue = (): Catalogue => ({
  varieties: [
    {
      id: 'pillar-wood', kind: 'pillar', nameEn: 'Wooden log', nameUr: 'لکڑی کا ستون',
      sizes: [lin('pw8', 8, 1200), lin('pw10', 10, 1500), lin('pw12', 12, 1900)],
    },
    {
      id: 'pillar-cement', kind: 'pillar', nameEn: 'Cement pillar', nameUr: 'سیمنٹ کا ستون',
      sizes: [lin('pc8', 8, 1800), lin('pc10', 10, 2200), lin('pc12', 12, 2700)],
    },
    {
      id: 'bamboo', kind: 'bamboo', nameEn: 'Golden bamboo', nameUr: 'گولڈن بانس',
      sizes: [lin('b20', 20, 450), lin('b25', 25, 600), lin('b30', 30, 800)],
    },
    GHABBA(),
    {
      id: 'binding', kind: 'binding', nameEn: 'Binding bamboo', nameUr: 'باندھنے والا بانس',
      sizes: [lin('bb22', 22, 180), lin('bb25', 25, 210), lin('bb28', 28, 240)],
    },
    {
      id: 'chik-good', kind: 'chik', nameEn: 'Chik (good)', nameUr: 'چک (اچھی)',
      sizes: [
        mat('cg8x20', 8, 20, 900), mat('cg10x20', 10, 20, 1100), mat('cg12x22', 12, 22, 1450),
        mat('cg14x22', 14, 22, 1650), mat('cg16x22', 16, 22, 1850),
      ],
    },
    {
      id: 'chik-low', kind: 'chik', nameEn: 'Chik (low)', nameUr: 'چک (سستی)',
      sizes: [
        mat('cl8x20', 8, 20, 600), mat('cl10x20', 10, 20, 750), mat('cl12x22', 12, 22, 950),
        mat('cl14x22', 14, 22, 1100), mat('cl16x22', 16, 22, 1250),
      ],
    },
    ...PANKHA(),
    {
      id: 'kaani', kind: 'kaani', nameEn: 'Kaani', nameUr: 'کانی',
      sizes: [mat('k7x18', 7, 18, 500), mat('k7x22', 7, 22, 600), mat('k8x18', 8, 18, 560), mat('k8x22', 8, 22, 680)],
    },
    {
      id: 'plastic', kind: 'sheet', nameEn: 'Tarpal', nameUr: 'ترپال',
      sizes: [mat('ps12', 12, 12, 900), mat('ps12x18', 12, 18, 1300), mat('ps15', 15, 15, 1350), mat('ps18', 18, 18, 1900)],
    },
  ],
  offcuts: [],
});

export const defaultSettings = (): Settings => ({
  template: 'v',
  length: 40,
  width: 20,
  centreRowPos: 0.5,
  wallHeight: 10,
  rows: defaultRows('v', 3),
  rowsAuto: true,
  inGroundDepth: 2,

  spacingMode: 'spacing',
  spacing: 8,
  count: 6,

  secondarySpacing: 2,
  overhangSide: 1.5,
  overhangEnd: 1,

  joinOverlap: 2,
  coverOverlap: 1,
  sheetOverlap: 1,
  ridgeCrossing: 1,
  edgeTreatment: 'wrap',
  edgeAllowance: 0.5,

  layers: {
    pillars: { on: true, varietyId: 'pillar-wood' },
    primary: { on: true, varietyId: 'bamboo', allowedSizes: [], acrossSlope: 'auto' },
    secondary: { on: true, varietyId: 'bamboo', allowedSizes: [], acrossSlope: 'auto' },
    chik1: { on: true, varietyId: 'chik-good', allowedSizes: [], acrossSlope: 'auto' },
    plastic: { on: true, varietyId: 'plastic', allowedSizes: [], acrossSlope: 'auto' },
    pankha: { on: true, varietyId: 'pankha-poch', allowedSizes: [], acrossSlope: 'auto' },
    kaani: { on: false, varietyId: 'kaani', allowedSizes: [], acrossSlope: 'auto' },
    chik2: { on: true, varietyId: 'chik-low', allowedSizes: [], acrossSlope: 'auto' },
    binding: { on: true, varietyId: 'binding', allowedSizes: [], acrossSlope: 'auto' },
  },

  otherCosts: { wire: 0, nails: 0, labour: 0 },
  extra: 0,
});

export const newDesign = (name = 'New chapra'): Design => ({
  name,
  settings: defaultSettings(),
  pillarOverrides: {},
});

export function findVariety(cat: Catalogue, id: string): Variety | undefined {
  return cat.varieties.find((v) => v.id === id);
}

export function findSize(cat: Catalogue, sizeId: string): { variety: Variety; size: StockSize } | undefined {
  for (const variety of cat.varieties) {
    const size = variety.sizes.find((s) => s.id === sizeId);
    if (size) return { variety, size };
  }
  return undefined;
}

export function sizeLabel(v: Variety, s: StockSize): string {
  if (s.label) return s.label;
  if (v.kind === 'sheet') return `${s.a} × ${s.b ?? s.a} ft`;
  if (s.b != null) return `${s.a} × ${s.b} ft`;
  return `${s.a} ft`;
}

/** Area of one piece in sq ft (mats and sheets), or null for materials sold by length. */
export function pieceArea(v: Variety, s: StockSize): number | null {
  if (v.kind === 'chik' || v.kind === 'kaani' || v.kind === 'pankha') return s.a * (s.b ?? 0) || null;
  if (v.kind === 'sheet') return s.a * (s.b ?? s.a);
  return null;
}

/** Bring older saved data up to date (renamed tarpal, removed wire sizes and iron pillars, added Ghabba bamboo). */
export function migrateCatalogue(c: Catalogue): Catalogue {
  for (const v of c.varieties) {
    if (v.id === 'plastic' && v.nameEn === 'Plastic sheet') {
      v.nameEn = 'Tarpal';
      v.nameUr = 'ترپال';
    }
    if (v.kind === 'sheet') for (const s of v.sizes) if (s.b == null) s.b = s.a;
    if (v.id === 'bamboo' && v.nameEn === 'Bamboo') {
      v.nameEn = 'Golden bamboo';
      v.nameUr = 'گولڈن بانس';
    }
  }
  // Pankha (two qualities): add before kaani if this catalogue predates it.
  if (!c.varieties.some((v) => v.kind === 'pankha')) {
    const i = c.varieties.findIndex((v) => v.kind === 'kaani');
    c.varieties.splice(i >= 0 ? i : c.varieties.length, 0, ...PANKHA());
  }
  // Two bamboo types: add Ghabba next to Golden if this catalogue predates it.
  if (!c.varieties.some((v) => v.id === 'bamboo-ghabba')) {
    const i = c.varieties.findIndex((v) => v.id === 'bamboo');
    c.varieties.splice(i >= 0 ? i + 1 : c.varieties.length, 0, GHABBA());
  }
  // Wire is now an amount in the estimate; iron pillars are not used for now.
  c.varieties = c.varieties.filter((v) => v.kind !== 'wire' && v.id !== 'pillar-iron');
  return c;
}

/** A saved design that used iron pillars switches to wooden logs of the same lengths. */
export function migrateDesign(d: Design): Design {
  const s = d.settings;
  if (!s.otherCosts) s.otherCosts = { wire: 0, nails: 0, labour: 0 };
  if (!s.layers.pankha) s.layers.pankha = { on: true, varietyId: 'pankha-poch', allowedSizes: [], acrossSlope: 'auto' };
  if (s.layers.pillars.varietyId === 'pillar-iron') {
    s.layers.pillars.varietyId = 'pillar-wood';
    if (s.rowPillars) s.rowPillars = s.rowPillars.map((id) => (id.startsWith('pi') ? id.replace(/^pi/, 'pw') : id));
    for (const o of Object.values(d.pillarOverrides)) if (o.stockId?.startsWith('pi')) o.stockId = o.stockId.replace(/^pi/, 'pw');
  }
  // One pillar size per row (A, B, C) → rows with their height above ground. Same roof as before.
  if (!s.rows?.length) {
    const len = (id: string) => findSize(defaultCatalogue(), id)?.size.a ?? (id ? Number(id.replace(/\D/g, '')) || undefined : undefined);
    s.rows = rowsFromLegacy(s, len);
    s.rowsAuto = autoRowCount(s.template, s.width, s.centreRowPos) === s.rows.length;
    delete s.rowPillars;
  }
  return d;
}
