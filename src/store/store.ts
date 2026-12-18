import { create } from 'zustand';
import { defaultCatalogue, migrateCatalogue, migrateDesign, newDesign } from '../engine/catalogue';
import { generate } from '../engine/generate';
import type { Catalogue, Design, EngineResult, LayerKey, PillarOverride, Settings } from '../engine/types';

export type Lang = 'en' | 'ur';
export type Screen = 'design' | 'estimate' | 'rates' | 'projects';

export interface SavedProject {
  id: string;
  name: string;
  savedAt: string;
  design: Design;
  /** Rates used when saved, so an old job shows what it cost then. */
  rates: Record<string, number>;
  total: number;
}

interface State {
  design: Design;
  catalogue: Catalogue;
  result: EngineResult;
  past: Design[];
  future: Design[];
  selected: string | null; // pillar id ("B3") or a layer key prefixed with "layer:"
  openLayer: LayerKey | 'project' | null;
  hidden: Partial<Record<LayerKey | 'dims', boolean>>;
  highlight: string[];
  lang: Lang;
  screen: Screen;
  ratesConfirmed: boolean;
  projectId: string | null;
  projects: SavedProject[];

  setSettings: (patch: Partial<Settings>) => void;
  setLayer: <K extends keyof Settings['layers']>(key: K, patch: Partial<Settings['layers'][K]>) => void;
  setPillar: (id: string, patch: PillarOverride | null) => void;
  setRowPillar: (row: number, stockId: string) => void;
  undo: () => void;
  redo: () => void;
  select: (id: string | null) => void;
  setOpenLayer: (l: State['openLayer']) => void;
  toggleHidden: (l: 'dims') => void;
  /** The Layers checkbox: switches a layer in or out of the design (3D view and estimate). */
  toggleLayer: (l: LayerKey) => void;
  setHighlight: (refs: string[]) => void;
  setLang: (l: Lang) => void;
  setScreen: (s: Screen) => void;
  confirmRates: () => void;
  setCatalogue: (c: Catalogue) => void;
  saveProject: (name: string) => void;
  openProject: (id: string) => void;
  deleteProject: (id: string) => void;
  newProject: () => void;
}

/** Layers from the top of the roof down to the ground. */
const LAYERS_TOP_DOWN: LayerKey[] = ['binding', 'chik2', 'kaani', 'pankha', 'plastic', 'chik1', 'secondary', 'primary', 'pillars'];

const KEY = 'chapra-designer-v1';
const load = (): Partial<Pick<State, 'design' | 'catalogue' | 'lang' | 'projects' | 'projectId'>> => {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};
const persist = (s: State) => {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ design: s.design, catalogue: s.catalogue, lang: s.lang, projects: s.projects, projectId: s.projectId }),
    );
  } catch {
    /* storage unavailable: keep working in memory */
  }
};

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const initial = load();
const startDesign = migrateDesign(initial.design ?? newDesign());
const startCat = migrateCatalogue(initial.catalogue ?? defaultCatalogue());

export const useStore = create<State>((set, get) => {
  /** Apply a change to the design document, record undo, regenerate. */
  const change = (fn: (d: Design) => void) => {
    const { design, catalogue, past } = get();
    const next = clone(design);
    fn(next);
    set({ design: next, past: [...past.slice(-80), design], future: [], result: generate(next, catalogue) });
    persist(get());
  };

  return {
    design: startDesign,
    catalogue: startCat,
    result: generate(startDesign, startCat),
    past: [],
    future: [],
    selected: null,
    openLayer: 'project',
    hidden: {},
    highlight: [],
    lang: initial.lang ?? 'en',
    screen: 'design',
    ratesConfirmed: false,
    projectId: initial.projectId ?? null,
    projects: initial.projects ?? [],

    setSettings: (patch) => change((d) => Object.assign(d.settings, patch)),
    setLayer: (key, patch) => change((d) => Object.assign(d.settings.layers[key], patch)),
    setPillar: (id, patch) =>
      change((d) => {
        if (patch === null) delete d.pillarOverrides[id];
        else {
          const merged = { ...(d.pillarOverrides[id] ?? {}), ...patch };
          for (const k of Object.keys(merged) as (keyof PillarOverride)[]) if (merged[k] === undefined) delete merged[k];
          if (Object.keys(merged).length) d.pillarOverrides[id] = merged;
          else delete d.pillarOverrides[id];
        }
      }),
    setRowPillar: (row, stockId) =>
      change((d) => {
        d.settings.rowPillars[row] = stockId;
        // A row-wide size change replaces per-pillar size edits in that row.
        const letter = 'ABCDE'[row];
        for (const id of Object.keys(d.pillarOverrides)) {
          if (id.startsWith(letter) && d.pillarOverrides[id].stockId) delete d.pillarOverrides[id].stockId;
        }
      }),
    undo: () => {
      const { past, design, future, catalogue } = get();
      if (!past.length) return;
      const prev = past[past.length - 1];
      set({ design: prev, past: past.slice(0, -1), future: [design, ...future], result: generate(prev, catalogue) });
      persist(get());
    },
    redo: () => {
      const { past, design, future, catalogue } = get();
      if (!future.length) return;
      const next = future[0];
      set({ design: next, past: [...past, design], future: future.slice(1), result: generate(next, catalogue) });
      persist(get());
    },
    select: (id) => {
      let openLayer = get().openLayer;
      if (id && !id.startsWith('layer:')) openLayer = 'pillars';
      else if (id) openLayer = id.slice(6) as LayerKey;
      set({ selected: id, openLayer, highlight: [] });
    },
    setOpenLayer: (l) => set({ openLayer: get().openLayer === l ? null : l }),
    toggleHidden: (l) => set({ hidden: { ...get().hidden, [l]: !get().hidden[l] } }),
    toggleLayer: (l) => {
      change((d) => {
        d.settings.layers[l].on = !d.settings.layers[l].on;
      });
      // Open the panel section of the topmost layer still switched on; the others collapse.
      const layers = get().design.settings.layers;
      const top = LAYERS_TOP_DOWN.find((k) => layers[k].on);
      set({ openLayer: top ?? get().openLayer });
    },
    setHighlight: (refs) => set({ highlight: refs }),
    setLang: (lang) => {
      set({ lang });
      persist(get());
    },
    setScreen: (screen) => set({ screen }),
    confirmRates: () => set({ ratesConfirmed: true }),
    setCatalogue: (catalogue) => {
      set({ catalogue, result: generate(get().design, catalogue) });
      persist(get());
    },
    saveProject: (name) => {
      const { design, catalogue, projects, projectId, result } = get();
      const rates: Record<string, number> = {};
      for (const v of catalogue.varieties) for (const z of v.sizes) rates[z.id] = z.rate;
      const id = projectId ?? `p${Date.now()}`;
      const entry: SavedProject = { id, name, savedAt: new Date().toISOString(), design: { ...clone(design), name }, rates, total: result.finalTotal };
      set({ projects: [entry, ...projects.filter((p) => p.id !== id)], projectId: id, design: { ...design, name } });
      persist(get());
    },
    openProject: (id) => {
      const p = get().projects.find((x) => x.id === id);
      if (!p) return;
      const design = migrateDesign(clone(p.design));
      set({ design, projectId: id, past: [], future: [], selected: null, result: generate(design, get().catalogue), screen: 'design' });
      persist(get());
    },
    deleteProject: (id) => {
      set({ projects: get().projects.filter((p) => p.id !== id), projectId: get().projectId === id ? null : get().projectId });
      persist(get());
    },
    newProject: () => {
      // A new project starts with the pillar spacing used last; the shopkeeper adjusts it per job.
      const prev = get().design.settings;
      const design = newDesign();
      Object.assign(design.settings, { spacingMode: prev.spacingMode, spacing: prev.spacing, count: prev.count });
      set({ design, projectId: null, past: [], future: [], selected: null, result: generate(design, get().catalogue), screen: 'design' });
      persist(get());
    },
  };
});
