// Core data types for Chapra Designer. All lengths are in feet.
// The engine is plain TypeScript: no React, no Three.js.

export type Vec3 = [number, number, number]; // x = along the length, y = up, z = across the width

export type MaterialKind =
  | 'pillar'
  | 'bamboo'
  | 'binding'
  | 'chik'
  | 'kaani'
  | 'pankha'
  | 'sheet'
  | 'wire';

/** One stock size the shopkeeper can buy, with its per-piece rate and pieces in stock. */
export interface StockSize {
  id: string;
  /** Linear materials: length. Mats: stick length (along the structure). Sheets: one side. */
  a: number;
  /** Mats: mat length (down the slope). Sheets: the other side (older data may omit it: square). */
  b?: number;
  /** Wire and other named sizes. */
  label?: string;
  rate: number; // PKR per piece
  /** Availability set on the Rates tab: plenty (default), only this many, or none. */
  avail?: 'plenty' | 'none' | number;
  /** Older data: no longer used (stock is set with `avail`). */
  inventory?: number;
}

export interface Variety {
  id: string;
  kind: MaterialKind;
  nameEn: string;
  nameUr: string;
  sizes: StockSize[];
}

export interface Catalogue {
  varieties: Variety[];
  /** Reusable offcuts kept from earlier jobs (linear materials only). */
  offcuts: { varietyId: string; length: number }[];
}

export type TemplateKind = 'v' | 'single' | 'leanto';

export type CoverLayerKey = 'chik1' | 'plastic' | 'pankha' | 'kaani' | 'chik2';
export type LayerKey = 'pillars' | 'primary' | 'secondary' | CoverLayerKey | 'binding';

export interface LayerConfig {
  on: boolean;
  varietyId: string;
  /** Mats and sheets: which stock sizes the optimizer may use. Empty = all. */
  allowedSizes: string[];
  /** Mats: 'auto' lets the optimizer pick one mat over the ridge or one per slope. */
  /** auto = cheapest layout; fewest = fewest mats over the roof (then cheapest). Both try one mat over the ridge and one per slope. */
  acrossSlope: 'auto' | 'fewest';
}

/** One row of pillars. Anything left unset is worked out evenly from the rows around it. */
export interface RowSpec {
  /** Height of the pillar tops above ground (ft). */
  above?: number;
  /** In-ground depth for this row (ft). */
  inGround?: number;
  /** Distance from the previous row (ft). */
  gap?: number;
  /** Number of pillars in this row. */
  pillars?: number;
}

export type EdgeTreatment = 'wrap' | 'cut' | 'overlap';

export interface Settings {
  template: TemplateKind;
  length: number;
  width: number;
  /** V roof: centre row position as a fraction of the width (0.5 = symmetric). */
  centreRowPos: number;
  /** Lean-to: height on the wall where the roof is fixed. */
  wallHeight: number;
  /** Pillar rows from the front (A) to the back. See RowSpec. */
  rows: RowSpec[];
  /** true: the number of rows follows the width (rows ~10 ft apart) until the shopkeeper sets it. */
  rowsAuto: boolean;
  /** Old designs: pillar size per row (A, B, C). Converted to `rows` when loaded. */
  rowPillars?: string[];
  /** How deep pillars go into the ground, unless a row sets its own. */
  inGroundDepth: number;

  spacingMode: 'spacing' | 'count';
  spacing: number;
  count: number;

  secondarySpacing: number;
  /** How many secondary lines get a binding bamboo on top. Unset = every one. */
  bindingLines?: number;
  overhangSide: number;
  overhangEnd: number;

  joinOverlap: number; // bamboo overlap at a join
  coverOverlap: number; // chik/kaani seam overlap target
  sheetOverlap: number;
  ridgeCrossing: number;
  edgeTreatment: EdgeTreatment;
  edgeAllowance: number; // extra length at each edge for wrap / overlap

  layers: Record<Exclude<LayerKey, 'pillars'>, LayerConfig> & { pillars: { on: boolean; varietyId: string } };

  /** Lump sums for this job, entered in the estimate (PKR). */
  otherCosts: { wire: number; nails: number; labour: number };
  extra: number; // private "my extra", PKR
}

/** A manual edit, tied to a stable logical id such as "B3" (row B, pillar 3). */
export interface PillarOverride {
  dx?: number;
  dz?: number;
  removed?: boolean;
  stockId?: string;
  inGround?: number;
}

export interface Design {
  name: string;
  settings: Settings;
  pillarOverrides: Record<string, PillarOverride>;
}

// ---------- Engine output ----------

export interface Rod {
  id: string;
  layer: LayerKey;
  a: Vec3;
  b: Vec3;
  radius: number;
  /** For pillars: logical id ("B3"). For runs: run id. */
  ref: string;
}

export interface Quad {
  id: string;
  layer: CoverLayerKey;
  /** Four corners in order. */
  pts: [Vec3, Vec3, Vec3, Vec3];
  /** Draw order inside the layer (for laps); higher is on top. */
  order: number;
}

export interface JoinMarker {
  id: string;
  layer: LayerKey;
  pos: Vec3;
}

export interface PillarInfo {
  id: string; // "B3"
  row: number;
  index: number;
  x: number;
  z: number;
  stockId: string;
  stockLength: number;
  inGround: number;
  aboveGround: number;
  removed: boolean;
}

export type WarningCode =
  | 'spacing-uneven'
  | 'pillar-off-row'
  | 'override-orphaned'
  | 'cover-no-fit'
  | 'cover-overlap-large'
  | 'sheet-no-size'
  | 'stock-missing'
  | 'stock-short'
  | 'roof-too-flat';

export interface Warning {
  code: WarningCode;
  message: string;
  refs: string[];
}

export interface SpacingSuggestion {
  bays: number;
  spacing: number;
  pillarsPerRow: number;
}

export interface CutPiece {
  stockId: string;
  stockLength: number;
  fromInventory: boolean;
  fromOffcut: boolean;
  cuts: number[]; // lengths cut from this piece
  leftover: number;
}

export interface EstimateLine {
  varietyId: string;
  layer: LayerKey | 'wire';
  sizeId: string;
  sizeLabel: string;
  installed: string; // human description, e.g. "14 runs, 210 ft"
  needed: number; // pieces needed
  fromInventory: number;
  toBuy: number;
  rate: number;
  cost: number;
  /** Component ids this line came from (for highlighting in 3D). */
  componentRefs: string[];
}

export interface LayerPlan {
  layer: LayerKey;
  varietyId: string;
  summary: string;
  cutPlan: CutPiece[];
  offcuts: number[]; // reusable leftover lengths (>= minimum useful)
  waste: number; // ft (linear) or sq ft (covers)
}

/** One mat or sheet as laid, for size labels in the plan view. */
export interface CoverPiece {
  layer: CoverLayerKey;
  label: string; // e.g. "12 × 22"
  center: Vec3;
  /** Ends of the piece along the length, through its centre (to judge if the label fits). */
  a: Vec3;
  b: Vec3;
}

export interface EngineResult {
  pillars: PillarInfo[];
  rods: Rod[];
  quads: Quad[];
  coverPieces: CoverPiece[];
  /** Where pieces of a covering lie on top of each other (seam overlaps, ridge crossing). */
  overlaps: Quad[];
  joins: JoinMarker[];
  warnings: Warning[];
  suggestions: SpacingSuggestion[];
  lines: EstimateLine[];
  plans: LayerPlan[];
  materialTotal: number;
  /** Wire + nails + labour for this job. */
  otherTotal: number;
  finalTotal: number;
  /** Useful dimensions for display. */
  info: {
    bays: number;
    actualSpacing: number[];
    slopeLengths: number[];
    roofArea: number;
    /** Secondary lines across the length (per slope). */
    secondaryLines: number;
    /** Lines that have binding bamboo (per slope). */
    bindingLines: number;
    /** Each pillar row as built. */
    rows: RowInfo[];
    /** Index of the ridge row (V roof), -1 otherwise. */
    ridgeRow: number;
  };
}

export interface RowInfo {
  letter: string;
  z: number;
  gap: number;
  gapSet: boolean;
  above: number;
  aboveSet: boolean;
  /** Wanted in-ground depth, and the depth it really gets with the chosen pillar. */
  inGroundWanted: number;
  inGround: number;
  stockId: string;
  stockLength: number;
  /** No pillar in stock is long enough. */
  short: boolean;
  pillars: number;
  pillarsSet: boolean;
  wall: boolean;
  key: boolean;
}
