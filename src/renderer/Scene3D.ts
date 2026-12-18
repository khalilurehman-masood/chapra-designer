// 3D view of the construction. It only displays what the engine produced and reports
// taps and drags back; it never computes quantities. Plain Three.js, no React.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { fmtFt } from '../engine/generate';
import type { EngineResult, LayerKey, PillarInfo, PillarOverride, Quad, Rod, Vec3 } from '../engine/types';

export type ViewName = 'top' | 'front' | 'side' | '3d';

export interface SceneOptions {
  selected: string | null;
  hidden: Partial<Record<LayerKey | 'dims', boolean>>;
  highlight: string[];
  /** The pillar spacing the shopkeeper chose; a gap that differs is shown in orange. */
  targetSpacing: number;
  /** Lean-to: the first row is a wall. */
  wall: boolean;
  secondarySpacing: number;
  overrides: Record<string, PillarOverride>;
  pillarVariety: string;
  length: number;
  width: number;
  axisLock: boolean;
}

export interface SceneCallbacks {
  onSelect: (id: string | null) => void;
  onDragEnd: (pillarId: string, dx: number, dz: number) => void;
}

const COLORS: Record<string, number> = {
  'pillar-wood': 0x7a4e2a,
  'pillar-cement': 0x9a9a94,
  'pillar-iron': 0x4a4f57,
  primary: 0xb88a2e,
  secondary: 0xd2ab55,
  binding: 0x5a3a12,
  chik1: 0xcfae72,
  plastic: 0x5b9bd5,
  pankha: 0xc4a46a,
  kaani: 0xb79a5d,
  chik2: 0xa8854f,
};
const ACCENT = new THREE.Color(0xe8590c);
const HIGHLIGHT = new THREE.Color(0x1971c2);
const ROD_LAYERS: LayerKey[] = ['pillars', 'primary', 'secondary', 'binding'];
const QUAD_LAYERS: LayerKey[] = ['chik1', 'plastic', 'pankha', 'kaani', 'chik2'];
const SNAP = 0.5; // ft

function stripeTexture(): THREE.Texture {
  // Thin parallel sticks: the stripes run along the length (u), like real chik.
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 4, 64);
  for (let y = 0; y < 64; y += 8) {
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.fillRect(0, y, 4, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  return t;
}

export class Scene3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private root = new THREE.Group();
  private labelLayer: HTMLDivElement;
  private labels: { el: HTMLDivElement; pos: THREE.Vector3 }[] = [];
  private rodMeshes = new Map<LayerKey, { mesh: THREE.InstancedMesh; rods: Rod[] }>();
  private pillarHit: THREE.InstancedMesh | null = null;
  private quadMeshes: THREE.Object3D[] = [];
  /** Pillar-to-pillar distance lines and their labels. */
  private dimLines = new Map<string, THREE.LineSegments>();
  private dims: (DimSpec & { el: HTMLDivElement })[] = [];
  private secEaveZ = new Map<string, number>();
  /** Coloured overlap areas of each covering, shown in the plan view. */
  private overlapMeshes = new Map<LayerKey, THREE.Mesh>();
  private rowZ = new Map<number, number>();
  private result: EngineResult | null = null;
  private opts: SceneOptions | null = null;
  private raycaster = new THREE.Raycaster();
  private ground: THREE.Mesh;
  private grid: THREE.GridHelper | null = null;
  private stripes = stripeTexture();
  private unitCyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false);
  private drag: { id: string; pillar: PillarInfo; start: THREE.Vector3; baseX: number; baseZ: number; dx: number; dz: number } | null = null;
  private down: { x: number; y: number; t: number } | null = null;
  private raf = 0;
  private fitted = false;
  private ro: ResizeObserver;

  constructor(private el: HTMLElement, private cb: SceneCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0xeef1ee);
    el.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.touchAction = 'none';

    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'labels3d';
    el.appendChild(this.labelLayer);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.5, 2000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04; // see limitTilt()
    this.controls.minDistance = 3;
    this.controls.maxDistance = 400;
    this.controls.screenSpacePanning = true;
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    this.controls.addEventListener('change', () => {
      this.limitTilt();
      this.requestRender();
    });

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a7a, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(40, 80, 60);
    this.scene.add(sun);

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(600, 600),
      new THREE.MeshLambertMaterial({ color: 0xc9cfbd, transparent: true, opacity: 0.82, depthWrite: false }),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.scene.add(this.ground);
    this.scene.add(this.root);

    // Capture phase on the container runs before OrbitControls, so a drag on the selected
    // pillar can switch the camera off before it starts rotating.
    el.addEventListener('pointerdown', this.onDown, true);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    this.resize();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.el.removeEventListener('pointerdown', this.onDown, true);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labelLayer.remove();
  }

  private resize() {
    const w = this.el.clientWidth || 1;
    const h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  requestRender() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      // Labels first: they also decide how the distance lines are drawn this frame.
      this.camera.updateMatrixWorld();
      this.placeLabels();
      this.renderer.render(this.scene, this.camera);
    });
  }

  /** Draw a new engine result. */
  update(result: EngineResult, opts: SceneOptions) {
    this.result = result;
    this.opts = opts;
    this.build();
    if (!this.fitted) {
      this.setView('3d');
      this.fitted = true;
    }
    this.requestRender();
  }

  /**
   * Looking up from the ground: below the horizon the camera stays at least ~1 ft above the
   * ground by sliding in toward the orbit centre (like walking in under the roof) instead of
   * sinking. Rotating back up returns it to the distance you had.
   */
  private limitTilt() {
    if (this.lifting) return;
    const FLOOR = 1; // ft above ground
    const t = this.controls.target;
    const cam = this.camera.position;
    const minD = this.controls.minDistance;
    const room = t.y - FLOOR;
    // Steepest look-up that still keeps the camera above the ground at the closest zoom.
    this.controls.maxPolarAngle = room > 0 ? Math.max(Math.PI / 2 - 0.04, Math.min(Math.PI - 0.15, Math.acos(Math.max(-1, -room / minD)))) : Math.PI / 2 - 0.04;
    const d = cam.distanceTo(t);
    // A distance change we did not make is the user zooming: that becomes their distance.
    if (this.pulledTo == null || Math.abs(d - this.pulledTo) > 0.01) this.userDist = d;
    const cosp = Math.cos(this.controls.getPolarAngle());
    let want = this.userDist;
    if (cosp < 0 && room > 0) want = Math.max(minD, Math.min(want, room / -cosp));
    this.pulledTo = want < this.userDist - 1e-3 ? want : null;
    if (Math.abs(want - d) < 1e-3) return;
    cam.sub(t).setLength(want).add(t);
    this.lifting = true;
    this.controls.update();
    this.lifting = false;
  }
  private lifting = false;
  private userDist = 0;
  private pulledTo: number | null = null;

  /** Change only selection/visibility/highlight (no rebuild of geometry needed, but cheap enough). */
  setView(v: ViewName) {
    if (!this.opts) return;
    const { length: L, width: W } = this.opts;
    const c = new THREE.Vector3(L / 2, 5, W / 2);
    const d = Math.max(L, W) * 1.35 + 10;
    const pos = {
      top: new THREE.Vector3(c.x, d * 1.25, c.z + 0.01),
      front: new THREE.Vector3(c.x, 6, c.z + d),
      side: new THREE.Vector3(c.x + d, 6, c.z),
      '3d': new THREE.Vector3(c.x + d * 0.55, d * 0.55, c.z + d * 0.85),
    }[v];
    this.camera.position.copy(pos);
    this.controls.target.copy(c);
    this.pulledTo = null;
    this.controls.update();
    this.requestRender();
  }

  private clear() {
    for (const { mesh } of this.rodMeshes.values()) {
      this.root.remove(mesh);
      mesh.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.rodMeshes.clear();
    if (this.pillarHit) {
      this.root.remove(this.pillarHit);
      this.pillarHit.dispose();
      this.pillarHit = null;
    }
    for (const o of this.quadMeshes) {
      this.root.remove(o);
      o.traverse((n) => {
        const m = n as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose?.();
      });
    }
    this.quadMeshes = [];
    for (const l of this.dimLines.values()) {
      this.root.remove(l);
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
    this.dimLines.clear();
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.dispose();
    }
  }

  private build() {
    const r = this.result!;
    const o = this.opts!;
    this.clear();

    const size = Math.ceil(Math.max(o.length, o.width) / 2) * 2 + 8;
    this.grid = new THREE.GridHelper(size, size / 2, 0x9aa38c, 0xb3baa6);
    this.grid.position.set(o.length / 2, 0.01, o.width / 2);
    this.scene.add(this.grid);

    // Rods: one instanced mesh per layer.
    for (const layer of ROD_LAYERS) {
      const rods = r.rods.filter((x) => x.layer === layer);
      if (!rods.length) continue;
      const color = layer === 'pillars' ? COLORS[o.pillarVariety] ?? COLORS['pillar-wood'] : COLORS[layer];
      const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const mesh = new THREE.InstancedMesh(this.unitCyl, mat, rods.length);
      const base = new THREE.Color(color);
      rods.forEach((rod, i) => {
        mesh.setMatrixAt(i, rodMatrix(rod.a, rod.b, rod.radius));
        const hl = o.highlight.includes(rod.ref) || o.highlight.includes(rod.id);
        const sel = layer === 'pillars' ? rod.ref === o.selected : o.selected === `layer:${layer}`;
        mesh.setColorAt(i, sel ? ACCENT : hl ? HIGHLIGHT : base);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.visible = !o.hidden[layer];
      mesh.userData.layer = layer;
      this.root.add(mesh);
      this.rodMeshes.set(layer, { mesh, rods });
    }

    // Larger invisible touch targets for pillars.
    const pr = this.rodMeshes.get('pillars');
    if (pr && !o.hidden.pillars) {
      const hit = new THREE.InstancedMesh(
        this.unitCyl,
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
        pr.rods.length,
      );
      pr.rods.forEach((rod, i) => hit.setMatrixAt(i, rodMatrix([rod.a[0], 0, rod.a[2]], rod.b, 1.0)));
      hit.instanceMatrix.needsUpdate = true;
      this.pillarHit = hit;
      this.root.add(hit);
    }

    // Coverings: one merged mesh per layer, plus outlines so each piece and lap is visible.
    for (const layer of QUAD_LAYERS) {
      const qs = r.quads.filter((q) => q.layer === layer).sort((a, b) => a.order - b.order);
      if (!qs.length || o.hidden[layer]) continue;
      const hl = o.highlight.includes(layer) || o.selected === `layer:${layer}`;
      const group = new THREE.Group();
      group.userData.layer = layer;
      const isSheet = layer === 'plastic';
      const mat = new THREE.MeshLambertMaterial({
        color: COLORS[layer],
        map: isSheet ? null : this.stripes,
        side: THREE.DoubleSide,
        transparent: isSheet,
        opacity: isSheet ? 0.5 : 1,
        emissive: hl ? HIGHLIGHT : new THREE.Color(0x000000),
        emissiveIntensity: hl ? 0.45 : 0,
        polygonOffset: true,
        polygonOffsetFactor: -QUAD_LAYERS.indexOf(layer) - 1,
      });
      const mesh = new THREE.Mesh(quadGeometry(qs), mat);
      mesh.userData.layer = layer;
      group.add(mesh);
      const lines = new THREE.LineSegments(
        outlineGeometry(qs),
        new THREE.LineBasicMaterial({ color: new THREE.Color(COLORS[layer]).multiplyScalar(0.55) }),
      );
      group.add(lines);
      this.root.add(group);
      this.quadMeshes.push(group);
    }

    // Join markers.
    if (r.joins.length) {
      const jm = new THREE.InstancedMesh(new THREE.SphereGeometry(0.32, 10, 8), new THREE.MeshBasicMaterial({ color: 0xd9480f }), r.joins.length);
      const m = new THREE.Matrix4();
      r.joins.forEach((j, i) => jm.setMatrixAt(i, m.makeTranslation(j.pos[0], j.pos[1], j.pos[2])));
      jm.visible = !o.hidden[r.joins[0].layer];
      this.root.add(jm);
      this.quadMeshes.push(jm);
    }

    this.buildLabels();
  }

  private buildLabels() {
    this.labelLayer.innerHTML = '';
    this.labels = [];
    const r = this.result!;
    const o = this.opts!;
    const add = (text: string, pos: Vec3, cls = '') => {
      const el = document.createElement('div');
      el.className = `lbl ${cls}`;
      el.textContent = text;
      this.labelLayer.appendChild(el);
      this.labels.push({ el, pos: new THREE.Vector3(...pos) });
    };
    add(`${fmtFt(o.length)}`, [o.length / 2, 0, o.width + 6], 'dim');
    add(`${fmtFt(o.width)}`, [o.length + 6, 0, o.width / 2], 'dim');
    const p = r.pillars.find((x) => x.id === o.selected);
    if (p && !p.removed) {
      // One label above the pillar keeps the ground free for the distance labels.
      add(`${p.id} · ↑ ${fmtFt(p.aboveGround)} · ↓ ${fmtFt(p.inGround)}`, [p.x, p.aboveGround + 1.2, p.z], 'sel');
    }
    this.buildDims();
  }

  // ---------- Pillar distances ----------
  // Dotted lines on the ground join neighbouring pillars in each row (and the rows to each
  // other at the ends), with the distance in feet and inches at the middle. To keep a phone
  // screen readable, labels show for one row at a time: the selected pillar's row, otherwise
  // the row nearest the camera; in the Top view every row is labelled like a plan drawing.

  /** Distance segments for the current pillars; `moved` replaces one pillar's position during a drag. */
  private dimSpecs(moved?: { id: string; x: number; z: number }) {
    const r = this.result!;
    const live = r.pillars
      .filter((p) => !p.removed)
      .map((p) => (moved && p.id === moved.id ? { ...p, x: moved.x, z: moved.z } : p));
    const rows = [...new Set(live.map((p) => p.row))].sort();
    const specs: DimSpec[] = [];
    const y = 0.06;
    this.rowZ.clear();
    for (const row of rows) {
      const ps = live.filter((p) => p.row === row).sort((a, b) => a.x - b.x || a.id.localeCompare(b.id));
      this.rowZ.set(row, ps.reduce((s, p) => s + p.z, 0) / ps.length);
      for (let i = 0; i < ps.length - 1; i++) {
        specs.push({ layer: 'pillars', group: `row${row}`, a: new THREE.Vector3(ps[i].x, y, ps[i].z), b: new THREE.Vector3(ps[i + 1].x, y, ps[i + 1].z), ids: [ps[i].id, ps[i + 1].id] });
      }
    }
    // Across the rows, at both ends: the straight distance between rows, drawn just outside
    // the end pillars so it never runs through a pillar.
    for (const end of [0, 1]) {
      const ends = rows.map((row) => {
        const ps = live.filter((p) => p.row === row).sort((a, b) => a.x - b.x);
        return end === 0 ? ps[0] : ps[ps.length - 1];
      });
      if (!ends.length) continue;
      const x = end === 0 ? Math.min(...ends.map((p) => p.x)) - 1.2 : Math.max(...ends.map((p) => p.x)) + 1.2;
      const zs = ends.map((p) => this.rowZ.get(p.row) ?? p.z);
      // Lean-to: also measure from the wall (z = 0) to the first pillar row.
      if (this.opts?.wall) specs.push({ layer: 'pillars', group: `end${end}`, a: new THREE.Vector3(x, y, 0), b: new THREE.Vector3(x, y, zs[0]), ids: [] });
      for (let i = 0; i < ends.length - 1; i++) {
        specs.push({ layer: 'pillars', group: `end${end}`, a: new THREE.Vector3(x, y, zs[i]), b: new THREE.Vector3(x, y, zs[i + 1]), ids: [] });
      }
    }
    specs.push(...this.lineSpecs('secondary'), ...this.lineSpecs('binding'), ...this.primarySpecs(), ...this.pieceSpecs());
    return specs;
  }

  /** Primary bamboo (plan view): the length of each piece, labelled at its middle. */
  private primarySpecs(): DimSpec[] {
    return this.result!.rods
      .filter((r) => r.layer === 'primary')
      .map((r) => ({
        layer: 'primary' as const,
        group: `pri-${r.ref}`,
        kind: 'piece' as const,
        a: new THREE.Vector3(...r.a),
        b: new THREE.Vector3(...r.b),
        ids: [],
      }));
  }

  /** Mats and sheets (plan view): the size of each piece at its centre. */
  private pieceSpecs(): DimSpec[] {
    return this.result!.coverPieces.map((p) => ({
      layer: p.layer,
      group: `pc-${p.layer}`,
      kind: 'piece' as const,
      text: p.label,
      a: new THREE.Vector3(...p.a),
      b: new THREE.Vector3(...p.b),
      ids: [],
    }));
  }

  /**
   * Secondary bamboo spacing: a dotted line along the eave (low edge) of each slope, a short
   * tick at every secondary, and the gap between neighbours. Lifted a little above the roof
   * edge so the coverings don't hide it.
   */
  private lineSpecs(layer: 'secondary' | 'binding'): DimSpec[] {
    const o = this.opts;
    if (layer === 'secondary') this.secEaveZ.clear();
    if (!o) return [];
    // Eave end of each secondary run = its lowest end point (runs joined in pieces share a ref).
    const eave = new Map<string, Vec3>();
    for (const rod of this.result!.rods) {
      if (rod.layer !== layer) continue;
      for (const p of [rod.a, rod.b]) {
        const cur = eave.get(rod.ref);
        if (!cur || p[1] < cur[1]) eave.set(rod.ref, p);
      }
    }
    const bySlope = new Map<string, Vec3[]>();
    for (const [ref, p] of eave) {
      const slope = ref.split('-')[1]; // secondary-<slope>-<index>
      bySlope.set(slope, [...(bySlope.get(slope) ?? []), p]);
    }
    const specs: DimSpec[] = [];
    const lift = 0.7;
    for (const [slope, pts] of bySlope) {
      const group = `${layer === 'secondary' ? 'sec' : 'bin'}${slope}`;
      pts.sort((a, b) => a[0] - b[0]);
      if (layer === 'secondary') this.secEaveZ.set(group, pts.reduce((s, p) => s + p[2], 0) / pts.length);
      const at = (p: Vec3) => new THREE.Vector3(p[0], p[1] + lift, p[2]);
      // Secondaries follow the set spacing; binding (maybe on fewer lines) uses its most common gap.
      const ref = layer === 'secondary' ? o.secondarySpacing : commonGap(pts);
      let regular = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const len = pts[i + 1][0] - pts[i][0];
        const uneven = Math.abs(len - ref) > 0.05;
        if (!uneven) regular++;
        specs.push({ layer, group, kind: 'gap', uneven, a: at(pts[i]), b: at(pts[i + 1]), ids: [] });
      }
      for (const p of pts) {
        const base = at(p);
        specs.push({ layer, group, kind: 'tick', a: base.clone().setY(base.y - 0.35), b: base.clone().setY(base.y + 0.35), ids: [] });
      }
      // Shown instead of the individual gaps when they are too small on screen to label.
      const mid = at(pts[0]).add(at(pts[pts.length - 1])).multiplyScalar(0.5);
      specs.push({ layer, group, kind: 'summary', text: `↔ ${fmtFt(ref)} × ${regular}`, a: mid, b: mid.clone(), ids: [] });
    }
    return specs;
  }

  private buildDims() {
    for (const l of this.dimLines.values()) {
      this.root.remove(l);
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
    this.dimLines.clear();
    for (const m of this.overlapMeshes.values()) {
      this.root.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.overlapMeshes.clear();
    for (const d of this.dims) d.el.remove();
    this.dims = [];
    if (!this.result || this.opts?.hidden.dims) return;
    for (const layer of QUAD_LAYERS) {
      const qs = this.result.overlaps.filter((q) => q.layer === layer);
      if (!qs.length) continue;
      const m = new THREE.Mesh(
        quadGeometry(qs),
        new THREE.MeshBasicMaterial({ color: 0xe8590c, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthTest: false }),
      );
      m.renderOrder = 9;
      m.visible = false;
      this.overlapMeshes.set(layer, m);
      this.root.add(m);
    }
    const specs = this.dimSpecs();
    const groups = [...new Set(specs.filter((s) => s.kind !== 'piece' && s.kind !== 'summary').map((s) => s.group))];
    for (const g of groups) {
      const line = new THREE.LineSegments(
        new THREE.BufferGeometry(),
        new THREE.LineDashedMaterial({ color: 0x2b3329, dashSize: 0.45, gapSize: 0.35, transparent: true, opacity: 0.5, depthTest: false }),
      );
      line.renderOrder = 10;
      this.dimLines.set(g, line);
      this.root.add(line);
    }
    for (const s of specs) {
      const el = document.createElement('div');
      el.className = `lbl dimseg${s.kind === 'summary' ? ' summary' : ''}${s.layer === 'secondary' || s.layer === 'binding' ? ' sec' : ''}${s.kind === 'piece' ? ' piece' : ''}`;
      this.labelLayer.appendChild(el);
      this.dims.push({ ...s, el });
    }
    this.applyDims(specs);
  }

  /** Write segment positions into the lines and labels (also used live while dragging). */
  private applyDims(specs: DimSpec[]) {
    const o = this.opts!;
    const byGroup = new Map<string, number[]>();
    specs.forEach((s, i) => {
      const arr = byGroup.get(s.group) ?? [];
      if (s.kind !== 'summary' && s.kind !== 'piece') arr.push(s.a.x, s.a.y, s.a.z, s.b.x, s.b.y, s.b.z);
      byGroup.set(s.group, arr);
      const d = this.dims[i];
      if (!d) return;
      d.a.copy(s.a);
      d.b.copy(s.b);
      d.ids = s.ids;
      const len = s.a.distanceTo(s.b);
      d.el.textContent = s.text ?? (s.kind === 'tick' ? '' : fmtFt(len));
      const isRow = s.group.startsWith('row');
      d.el.classList.toggle('warn', isRow && Math.abs(len - o.targetSpacing) > 0.05);
    });
    for (const [g, arr] of byGroup) {
      const line = this.dimLines.get(g);
      if (!line) continue;
      line.geometry.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      line.geometry.computeBoundingSphere();
      line.computeLineDistances();
    }
  }

  private placeLabels() {
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    const v = new THREE.Vector3();
    for (const l of this.labels) {
      v.copy(l.pos).project(this.camera);
      const hidden = v.z > 1;
      l.el.style.display = hidden ? 'none' : '';
      l.el.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
    }
    if (!this.dims.length || !this.result || !this.opts) return;
    const o = this.opts;
    const topView = this.controls.getPolarAngle() < 0.45;
    const sel = this.result.pillars.find((p) => p.id === o.selected);
    let activeRow = sel ? sel.row : -1;
    if (activeRow < 0) {
      let best = Infinity;
      for (const [row, z] of this.rowZ) {
        const dz = Math.abs(this.camera.position.z - z);
        if (dz < best) {
          best = dz;
          activeRow = row;
        }
      }
    }
    const activeEnd = this.camera.position.x < o.length / 2 ? 'end0' : 'end1';
    // Secondary spacing: the slope whose eave is nearest the camera; every slope in the Top view
    // or when the secondary layer is selected.
    let activeSec = '';
    let bestSec = Infinity;
    for (const [g, z] of this.secEaveZ) {
      const dz = Math.abs(this.camera.position.z - z);
      if (dz < bestSec) {
        bestSec = dz;
        activeSec = g;
      }
    }
    // Plan view: measure only the topmost layer that is ticked and present.
    const present = new Set<LayerKey>([...this.result.rods.map((r) => r.layer), ...this.result.quads.map((q) => q.layer)]);
    const topLayer = topView ? TOP_ORDER.find((l) => present.has(l) && !o.hidden[l]) ?? 'pillars' : null;
    const groupLayer = new Map(this.dims.map((d) => [d.group, d.layer]));
    const shown = (g: string) => {
      const layer = groupLayer.get(g);
      if (!layer || !present.has(layer)) return false;
      if (topLayer) return layer === topLayer;
      // 3D: pillar distances for the near row and end, secondary spacing on the near slope.
      if (layer === 'pillars') return g === `row${activeRow}` || g === activeEnd;
      if (layer === 'secondary') return !o.hidden.secondary && (g === activeSec || o.selected === 'layer:secondary');
      return false;
    };
    for (const [g, line] of this.dimLines) {
      const m = line.material as THREE.LineDashedMaterial;
      const on = shown(g);
      line.visible = on || (!topLayer && groupLayer.get(g) === 'pillars' && present.has('pillars'));
      m.opacity = on ? 0.95 : 0.35;
      // In the plan view the lines show through the roof; in 3D the roof hides them as it should.
      m.depthTest = !topView;
    }
    for (const [layer, mesh] of this.overlapMeshes) mesh.visible = topLayer === layer;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const anyFits = new Set<string>();
    const visible = (d: (typeof this.dims)[number]) => {
      if (d.kind === 'tick') return false;
      a.copy(d.a).project(this.camera);
      b.copy(d.b).project(this.camera);
      if (!shown(d.group) || a.z > 1 || b.z > 1) return false;
      if (d.kind === 'summary') return !anyFits.has(d.group);
      if (d.kind === 'piece') {
        if (!d.text) d.el.textContent = fmtFt(d.a.distanceTo(d.b));
        const room = Math.hypot(((b.x - a.x) / 2) * w, ((b.y - a.y) / 2) * h);
        return room > 10 + 7 * (d.el.textContent?.length ?? 2);
      }
      const px = Math.hypot(((b.x - a.x) / 2) * w, ((b.y - a.y) / 2) * h);
      // Hide a label when its segment is too short on screen to hold it.
      const fits = px > 14 + 7 * (d.el.textContent?.length ?? 2);
      if (fits && d.kind === 'gap' && !d.uneven) anyFits.add(d.group);
      const touchesSel = !!o.selected && d.ids.includes(o.selected);
      return fits || touchesSel || !!d.uneven;
    };
    // Gaps first, so each slope knows whether its summary label is needed.
    const ordered = [...this.dims.filter((d) => d.kind !== 'summary'), ...this.dims.filter((d) => d.kind === 'summary')];
    for (const d of ordered) {
      const ok = visible(d);
      d.el.style.display = ok ? '' : 'none';
      if (!ok) continue;
      v.copy(d.a).add(d.b).multiplyScalar(0.5).project(this.camera);
      d.el.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
    }
  }

  // ---------- Interaction ----------

  private ndc(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  }

  private pickPillar(e: PointerEvent): string | null {
    const pr = this.rodMeshes.get('pillars');
    if (!pr || !this.pillarHit) return null;
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    const hits = this.raycaster.intersectObject(this.pillarHit);
    if (!hits.length || hits[0].instanceId == null) return null;
    return pr.rods[hits[0].instanceId].ref;
  }

  private pickLayer(e: PointerEvent): LayerKey | null {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    const targets: THREE.Object3D[] = [];
    for (const [layer, { mesh }] of this.rodMeshes) if (layer !== 'pillars' && mesh.visible) targets.push(mesh);
    for (const g of this.quadMeshes) targets.push(g);
    const hits = this.raycaster.intersectObjects(targets, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.layer) o = o.parent;
      if (o) return o.userData.layer as LayerKey;
    }
    return null;
  }

  private groundPoint(e: PointerEvent): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p : null;
  }

  private onDown = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    this.down = { x: e.clientX, y: e.clientY, t: performance.now() };
    const o = this.opts;
    if (!o?.selected || o.selected.startsWith('layer:')) return;
    const id = this.pickPillar(e);
    if (id && id === o.selected) {
      const pillar = this.result!.pillars.find((p) => p.id === id)!;
      const ov = o.overrides[id] ?? {};
      const start = this.groundPoint(e);
      if (!start) return;
      this.controls.enabled = false;
      this.drag = { id, pillar, start, baseX: pillar.x - (ov.dx ?? 0), baseZ: pillar.z - (ov.dz ?? 0), dx: ov.dx ?? 0, dz: ov.dz ?? 0 };
      this.buildLabels();
    }
  };

  private onMove = (e: PointerEvent) => {
    if (!this.drag) return;
    const g = this.groundPoint(e);
    if (!g) return;
    const d = this.drag;
    const snap = (n: number) => Math.round(n / SNAP) * SNAP;
    const nx = snap(d.pillar.x + (g.x - d.start.x));
    const nz = this.opts!.axisLock ? d.pillar.z : snap(d.pillar.z + (g.z - d.start.z));
    d.dx = nx - d.baseX;
    d.dz = nz - d.baseZ;
    // Move the pillar directly in the scene; the store is only updated when the finger lifts.
    const pr = this.rodMeshes.get('pillars')!;
    const i = pr.rods.findIndex((x) => x.ref === d.id);
    const rod = pr.rods[i];
    pr.mesh.setMatrixAt(i, rodMatrix([nx, rod.a[1], nz], [nx, rod.b[1], nz], rod.radius));
    pr.mesh.instanceMatrix.needsUpdate = true;
    // The dotted distance lines follow the pillar live.
    if (this.dims.length) this.applyDims(this.dimSpecs({ id: d.id, x: nx, z: nz }));
    const sel = this.labels.find((l) => l.el.classList.contains('sel'));
    if (sel) sel.pos.set(nx, d.pillar.aboveGround + 1.2, nz);
    this.requestRender();
  };

  private onUp = (e: PointerEvent) => {
    if (this.drag) {
      const d = this.drag;
      this.drag = null;
      this.controls.enabled = true;
      const moved = Math.abs(d.dx - (this.opts!.overrides[d.id]?.dx ?? 0)) > 1e-6 || Math.abs(d.dz - (this.opts!.overrides[d.id]?.dz ?? 0)) > 1e-6;
      if (moved) this.cb.onDragEnd(d.id, d.dx, d.dz);
      else this.buildLabels();
      this.down = null;
      return;
    }
    const dn = this.down;
    this.down = null;
    if (!dn || e.target !== this.renderer.domElement) return;
    const tap = Math.hypot(e.clientX - dn.x, e.clientY - dn.y) < 8 && performance.now() - dn.t < 600;
    if (!tap) return;
    const id = this.pickPillar(e);
    if (id) return this.cb.onSelect(id);
    const layer = this.pickLayer(e);
    this.cb.onSelect(layer ? `layer:${layer}` : null);
  };
}

function rodMatrix(a: Vec3, b: Vec3, radius: number): THREE.Matrix4 {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length() || 0.001;
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return new THREE.Matrix4().compose(va.add(vb).multiplyScalar(0.5), q, new THREE.Vector3(radius, len, radius));
}

function quadGeometry(qs: Quad[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (const q of qs) {
    const [a, b, c, d] = q.pts;
    const along = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const across = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const U = along / 4;
    const V = across / 1.2;
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    uv.push(0, 0, U, 0, U, V, 0, 0, U, V, 0, V);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function outlineGeometry(qs: Quad[]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const q of qs) {
    const p = q.pts;
    for (let i = 0; i < 4; i++) pos.push(...p[i], ...p[(i + 1) % 4]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** Layers from top to bottom: the plan view measures the first one that is shown. */
const TOP_ORDER: LayerKey[] = ['binding', 'chik2', 'kaani', 'pankha', 'plastic', 'chik1', 'secondary', 'primary', 'pillars'];

interface DimSpec {
  layer: LayerKey;
  group: string;
  a: THREE.Vector3;
  b: THREE.Vector3;
  ids: string[];
  /** gap / tick / summary: bamboo line spacing; piece: a size or length label with no line. */
  kind?: 'gap' | 'tick' | 'summary' | 'piece';
  uneven?: boolean;
  text?: string;
}

/** Most common gap between neighbouring points along x (to 0.05 ft). */
function commonGap(pts: Vec3[]): number {
  const counts = new Map<number, number>();
  for (let i = 0; i < pts.length - 1; i++) {
    const g = Math.round((pts[i + 1][0] - pts[i][0]) / 0.05) * 0.05;
    counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  let best = 0;
  let n = -1;
  for (const [g, c] of counts) if (c > n || (c === n && g > best)) [best, n] = [g, c];
  return best;
}
