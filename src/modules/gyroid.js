import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { mulberry32 } from '../common.js';

// Module: gyroid and other repeating (TPMS) structures, plus a random cell foam.
// gyroid f = sin x·cos y + sin y·cos z + sin z·cos x, level offset t, n cells.

// deterministic per-cell jitter for the Worley foam (no allocation, seedable)
function hashFoam(i, j, l, salt) {
  let n = (i * 374761393 + j * 668265263 + l * 2147483647 + salt * 982451653) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
// Worley F1−F2: distance to nearest minus 2nd-nearest jittered feature point.
// One feature point per 2π period (≡ one unit cell). Zero on Voronoi faces →
// |f|<t gives thin polyhedral cell walls: an irregular cellular foam.
function foamField(x, y, z) {
  const TP = 2 * Math.PI;
  const cx = x / TP, cy = y / TP, cz = z / TP;
  const ix = Math.floor(cx), iy = Math.floor(cy), iz = Math.floor(cz);
  let f1 = 1e9, f2 = 1e9;
  for (let di = -1; di <= 1; di++)
    for (let dj = -1; dj <= 1; dj++)
      for (let dk = -1; dk <= 1; dk++) {
        const gx = ix + di, gy = iy + dj, gz = iz + dk;
        const px = gx + 0.15 + 0.7 * hashFoam(gx, gy, gz, 0);
        const py = gy + 0.15 + 0.7 * hashFoam(gx, gy, gz, 1);
        const pz = gz + 0.15 + 0.7 * hashFoam(gx, gy, gz, 2);
        const dx = px - cx, dy = py - cy, dz = pz - cz;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
      }
  return f1 - f2; // ≤ 0, zero on a cell boundary
}

const PRESETS = {
  gyroid:   { name: 'Gyroid', fn: (x, y, z) => Math.sin(x) * Math.cos(y) + Math.sin(y) * Math.cos(z) + Math.sin(z) * Math.cos(x) },
  schwarzP: { name: 'Schwarz P', fn: (x, y, z) => Math.cos(x) + Math.cos(y) + Math.cos(z) },
  schwarzD: { name: 'Schwarz D', fn: (x, y, z) => Math.sin(x) * Math.sin(y) * Math.sin(z) + Math.sin(x) * Math.cos(y) * Math.cos(z) + Math.cos(x) * Math.sin(y) * Math.cos(z) + Math.cos(x) * Math.cos(y) * Math.sin(z) },
  foam:     { name: 'Random cell foam', fn: foamField, isFoam: true },
};

const RES_HI = 96;        // TPMS print-quality grid (cheap sin/cos field)
const RES_FOAM = 64;      // Worley foam grid — lighter, the field is expensive
let RES = RES_HI;         // active resolution
const HALF = 5.5;         // scene half-extent of the sample cube
const EDGE = 0.96;        // the sample stops just inside the grid, so its surface is closed

const mod = {
  id: 'gyroid',
  title: 'Gyroid & Foam',
  icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M3 9c3-4.5 6 4.5 9 0s6 4.5 9 0M3 15c3-4.5 6 4.5 9 0s6 4.5 9 0" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  blurb: 'Structures with a pore network you can design. Gyroid and Schwarz surfaces repeat in all directions; the foam has irregular cells. Wall offset t makes the walls thicker, which lowers the porosity. Type in two densities to match a real material.',
  camera: { pos: [13, 9, 15], target: [0, 0, 0] },
  chart: { title: 'Porosity vs wall offset t' },

  params: [
    { type: 'select', key: 'fit', label: 'Walls', value: 'none',
      options: [
        { value: 'none', label: 'Set by the wall offset' },
        { value: 'custom', label: 'Match the densities below' },
      ] },
    { type: 'range', key: 'rpC', label: 'Solid density ρs', min: 0.5, max: 9, step: 0.05, value: 2.65, unit: 'g/mL' },
    { type: 'range', key: 'rbC', label: 'Bulk density ρb', min: 0.05, max: 5, step: 0.05, value: 1.6, unit: 'g/mL' },
    { type: 'select', key: 'preset', label: 'Structure', value: 'gyroid',
      options: Object.entries(PRESETS).map(([v, p]) => ({ value: v, label: p.name })) },
    { type: 'select', key: 'solid', label: 'Solid type', value: 'sheet',
      options: [
        { value: 'sheet', label: 'Sheet (|f| < t) — printed walls' },
        { value: 'network', label: 'Network (f > t) — one labyrinth' },
      ] },
    { type: 'select', key: 'domain', label: 'Domain', value: 'sphere',
      options: [
        { value: 'sphere', label: 'Sphere — printable ball' },
        { value: 'cube', label: 'Cube — full sample' },
      ] },
    { type: 'range', key: 't', label: 'Wall offset t', min: 0.05, max: 1.3, step: 0.01, value: 0.45 },
    { type: 'range', key: 'cells', label: 'Cells across (view)', min: 1, max: 5, step: 1, value: 2, dp: 0 },
    { type: 'range', key: 'cellsize', label: 'Cell size · scale only', min: 5, max: 200, step: 5, value: 50, dp: 0, unit: 'µm' },
  ],

  readouts: [
    { key: 'phi', label: 'Porosity φ', hl: true },
    { key: 'fit', label: 'Target porosity' },
    { key: 'ssa', label: 'Pore surface' },
    { key: 'ssg', label: 'Per gram of solid' },
    { key: 'wall', label: 'Wall thickness ≈' },
    { key: 'wallprint', label: 'Printed wall ≈' },
  ],

  init(ctx) {
    // compute engine only — never added to the scene
    this._mc = null;
    this._mcRes = 0;
    ensureMC.call(this, ctx.params.preset === 'foam' ? RES_FOAM : RES_HI);

    this._mat = new THREE.MeshPhysicalMaterial({
      color: 0xdfeefb, roughness: 0.5, metalness: 0.06,
      clearcoat: 0.4, clearcoatRoughness: 0.4, side: THREE.DoubleSide,
    });
    this._mesh = null;

    const boxGeo = new THREE.BoxGeometry(2 * HALF * EDGE, 2 * HALF * EDGE, 2 * HALF * EDGE);
    this._boxEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(boxGeo),
      new THREE.LineBasicMaterial({ color: 0x8ecbf2, transparent: true, opacity: 0.3 }),
    );
    this._boxEdges.userData.noExport = true;
    ctx.group.add(this._boxEdges);
    boxGeo.dispose();

    const sphGeo = new THREE.SphereGeometry(HALF * EDGE, 28, 18);
    this._sphEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(sphGeo, 14),
      new THREE.LineBasicMaterial({ color: 0x8ecbf2, transparent: true, opacity: 0.16 }),
    );
    this._sphEdges.userData.noExport = true;
    ctx.group.add(this._sphEdges);
    sphGeo.dispose();

    this._sampleCache = null;
    this._fitWarn = null;
    rebuild(ctx, this);
    if (ctx.params.fit !== 'none') applyFit(ctx, this);
    syncControls(ctx, this);
  },

  onParam(ctx, key) {
    if (key === 'preset' || key === 'cells' || key === 'domain') this._sampleCache = null;
    if (key === 'cellsize') { updateReadouts(ctx, this); syncControls(ctx, this); return; }
    if (key === 't' && ctx.params.fit !== 'none') {
      ctx.params.fit = 'none';
      this.params.find(q => q.key === 'fit')._sync?.();
      this._phiTarget = null; this._fitWarn = null;
    }
    if (key === 'rbC' && ctx.params.fit !== 'custom') {
      ctx.params.fit = 'custom';
      this.params.find(q => q.key === 'fit')._sync?.();
    }
    const run = () => {
      if (ctx.params.fit !== 'none') applyFit(ctx, this);  // applyFit rebuilds once
      else { this._phiTarget = null; this._fitWarn = null; rebuild(ctx, this); }
      syncControls(ctx, this);
    };
    // Coalesce rapid slider drags. The ρ inputs always run a full solve+rebuild
    // (debounce on every preset); 't'/'cells' only need it for the costly foam.
    const heavy = key === 'rpC' || key === 'rbC'
      || (ctx.params.preset === 'foam' && (key === 't' || key === 'cells'));
    clearTimeout(this._debounce);
    if (heavy) this._debounce = setTimeout(run, 140);
    else run();
  },

  refresh(ctx) { if (this._mesh) updateReadouts(ctx, this); },

  update(ctx, dt) {
    if (this._mesh) this._mesh.rotation.y += dt * 0.06;
  },

  dispose() {
    clearTimeout(this._debounce);
    this._mc = null;
    this._mat?.dispose();
  },
};

function phiOf(ctx, self, tt) {
  const vals = self._sampleCache, mode = ctx.params.solid;
  let solid = 0;
  for (let i = 0; i < vals.length; i++) if (solidField(vals[i], tt, mode, ctx.params.preset) > 0) solid++;
  return 1 - solid / vals.length;
}

const T_MIN = 0.05, T_MAX = 1.3;
function applyFit(ctx, self) {
  ensureSamples(ctx, self);
  const rp = ctx.params.rpC, rb = ctx.params.rbC;
  if (rb >= rp * 0.95) {
    self._phiTarget = null;
    self._fitWarn = 'bulk must be below solid';
    rebuild(ctx, self);
    return;
  }
  const target = 1 - rb / rp; // φ = 1 − ρb/ρp
  // φ is monotonic-decreasing in t: most porous at T_MIN, densest at T_MAX
  const phiHi = phiOf(ctx, self, T_MIN), phiLo = phiOf(ctx, self, T_MAX);
  let bestT = ctx.params.t, bestErr = Infinity;
  for (let i = 0; i <= 125; i++) {
    const tt = T_MIN + (T_MAX - T_MIN) * i / 125;
    const err = Math.abs(phiOf(ctx, self, tt) - target);
    if (err < bestErr) { bestErr = err; bestT = tt; }
  }
  const prevWarn = self._fitWarn;
  if (target > phiHi + 0.005) self._fitWarn = `φ ${(target * 100).toFixed(0)}% too high — past model max ${(phiHi * 100).toFixed(0)}%`;
  else if (target < phiLo - 0.005) self._fitWarn = `φ ${(target * 100).toFixed(0)}% too low — below model min ${(phiLo * 100).toFixed(0)}%`;
  else self._fitWarn = null;
  if (self._fitWarn && self._fitWarn !== prevWarn) ctx.toast('Fit ' + self._fitWarn);
  ctx.params.t = Math.round(bestT * 100) / 100;
  self.params.find(q => q.key === 't')._sync?.();
  self._phiTarget = target;
  rebuild(ctx, self);
}

// grey out controls that don't apply to the current structure / fit mode
function syncControls(ctx, self) {
  ctx.setEnabled('solid', ctx.params.preset !== 'foam');   // foam is always walls
}

// porosity-sample cache: field values at random points inside the domain,
// used to invert φ(t) for the fit. Cached per preset/cells/domain.
function ensureSamples(ctx, self) {
  if (self._sampleCache) return;
  const preset = PRESETS[ctx.params.preset];
  const k = ctx.params.cells * 2 * Math.PI;
  const sph = ctx.params.domain === 'sphere';
  const rng = mulberry32(31415);
  const vals = new Float32Array(24000);
  for (let i = 0; i < vals.length; i++) {
    let u, v, w;
    do { u = rng() * 2 - 1; v = rng() * 2 - 1; w = rng() * 2 - 1; }
    while (sph && u * u + v * v + w * w > EDGE * EDGE);
    vals[i] = preset.fn((u + 1) / 2 * k, (v + 1) / 2 * k, (w + 1) / 2 * k);
  }
  self._sampleCache = vals;
}

// (re)create the marching-cubes engine at the requested resolution
function ensureMC(res) {
  if (this._mcRes === res && this._mc) return;
  this._mc = new MarchingCubes(res, new THREE.MeshBasicMaterial(), false, false, 1500000);
  this._mc.isolation = 0;
  this._mcRes = res;
  RES = res;
}

// signed solid field: positive inside the solid
function solidField(f, t, mode, preset) {
  if (preset === 'foam') return t - Math.abs(f); // foam: walls on cell boundaries
  return mode === 'sheet' ? t - Math.abs(f) : f - t;
}

function rebuild(ctx, self) {
  ensureMC.call(self, ctx.params.preset === 'foam' ? RES_FOAM : RES_HI);
  RES = self._mcRes;
  const preset = PRESETS[ctx.params.preset];
  const mode = ctx.params.solid;
  const t = ctx.params.t;
  const cells = ctx.params.cells;
  const k = cells * 2 * Math.PI; // field frequency across the domain

  // fill the marching-cubes field
  const mc = self._mc;
  mc.reset();
  const field = mc.field;
  const sphere = ctx.params.domain === 'sphere';
  for (let zi = 0; zi < RES; zi++) {
    const z = zi / (RES - 1) * k;
    const nz = zi / (RES - 1) * 2 - 1;
    for (let yi = 0; yi < RES; yi++) {
      const y = yi / (RES - 1) * k;
      const ny = yi / (RES - 1) * 2 - 1;
      const rowBase = zi * RES * RES + yi * RES;
      for (let xi = 0; xi < RES; xi++) {
        let v = solidField(preset.fn(xi / (RES - 1) * k, y, z), t, mode, ctx.params.preset);
        const nx = xi / (RES - 1) * 2 - 1;
        const out = sphere ? Math.sqrt(nx * nx + ny * ny + nz * nz) : Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz));
        v = Math.min(v, (EDGE - out) * 2);
        field[rowBase + xi] = v;
      }
    }
  }
  mc.update();

  // copy the live drawRange slice into a static geometry
  const src = mc.geometry;
  const count = src.drawRange.count === Infinity
    ? src.getAttribute('position').count
    : src.drawRange.count;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(src.getAttribute('position').array.slice(0, count * 3), 3));
  if (src.getAttribute('normal')) {
    geo.setAttribute('normal', new THREE.BufferAttribute(src.getAttribute('normal').array.slice(0, count * 3), 3));
  } else {
    geo.computeVertexNormals();
  }

  if (self._mesh) { ctx.group.remove(self._mesh); self._mesh.geometry.dispose(); }
  self._mesh = new THREE.Mesh(geo, self._mat);
  self._mesh.userData.spins = true;
  self._mesh.scale.setScalar(HALF); // MC geometry spans −1..1
  ctx.group.add(self._mesh);
  self._boxEdges.visible = !sphere;
  self._sphEdges.visible = sphere;

  ensureSamples(ctx, self);
  updateReadouts(ctx, self);
}

function updateReadouts(ctx, self) {
  const mode = ctx.params.solid;
  const t = ctx.params.t;
  const vals = self._sampleCache;

  const phiAt = tt => {
    let solid = 0;
    for (let i = 0; i < vals.length; i++) {
      if (solidField(vals[i], tt, mode, ctx.params.preset) > 0) solid++;
    }
    return 1 - solid / vals.length;
  };

  const phi = phiAt(t);
  const curve = [];
  for (let i = 0; i <= 26; i++) {
    const tt = 0.05 + (1.3 - 0.05) * i / 26;
    curve.push([tt, phiAt(tt)]);
  }

  // surface area of the isosurface mesh, converted to physical units
  const pos = self._mesh.geometry.getAttribute('position');
  let area = 0; // in MC units (domain −1..1, edge length 2)
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    // Skip the outer skin: it's where the sample was cut, not a pore wall.
    const reach = p => (ctx.params.domain === 'sphere' ? p.length() : Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)));
    if (Math.min(reach(a), reach(b), reach(c)) > EDGE - 0.035) continue;
    b.sub(a); c.sub(a);
    area += b.cross(c).length() / 2;
  }
  const edgeUm = ctx.params.cells * ctx.params.cellsize;   // physical edge, µm
  // A_phys = area · (edgeUm/2)²; V_phys = edgeUm³; S_v = A/V  [1/µm] = [m²/cm³]
  const domVol = ctx.params.domain === 'sphere' ? Math.PI / 6 * EDGE ** 3 : EDGE ** 3;
  const svUm = area * (edgeUm / 2) ** 2 / (edgeUm ** 3 * domVol);
  const rhoC = ctx.params.rpC;
  const ssg = svUm / (rhoC * (1 - phi)); // m²/cm³ ÷ (g/cm³ of solid) → m²/g

  // Wall thickness ≈ 2t/|∇f|. TPMS fields run over 2π per cell with |∇f| ≈ 1.5;
  // the foam field is already in cells, with a slope of about 2 at a wall.
  const isFoam = ctx.params.preset === 'foam';
  const wallUm = isFoam ? t * ctx.params.cellsize
    : mode === 'sheet' ? (2 * t / 1.5) * (ctx.params.cellsize / (2 * Math.PI))
    : NaN;

  // printed wall thickness: model wall scaled by (export size / sample edge)
  const exportMm = ctx.exportSizeMm();
  const objEdgeUm = edgeUm * EDGE; // longest dim
  const wallPrintMm = isNaN(wallUm) ? NaN : wallUm * exportMm / objEdgeUm;

  ctx.setReadout('phi', (phi * 100).toFixed(1) + ' %');
  ctx.setReadout('fit', self._fitWarn
    ? '' + self._fitWarn
    : self._phiTarget
      ? (self._phiTarget * 100).toFixed(1) + ' %'
      : '—');
  ctx.setReadout('ssa', svUm.toFixed(3) + ' m²/cm³');
  ctx.setReadout('ssg', ssg.toFixed(3) + ' m²/g');
  ctx.setReadout('wall', isNaN(wallUm) ? '—' : wallUm.toFixed(1) + ' µm');
  ctx.setReadout('wallprint', isNaN(wallPrintMm) ? '—'
    : `${wallPrintMm.toFixed(2)} mm @ ${exportMm} mm` + (wallPrintMm < 0.4 ? ' thin' : ''));

  ctx.chart.plot({
    series: [
      { points: curve, color: '#f4f8fc', label: 'φ(t)' },
      { points: [[t, 0], [t, phi]], color: '#62b6e8', label: 'now' },
      ...(self._phiTarget
        ? [{ points: [[0, self._phiTarget], [1.35, self._phiTarget]], color: 'rgba(255,210,125,0.85)', label: 'target' }]
        : []),
    ],
    xlabel: 'wall offset t', ylabel: 'φ', xrange: [0, 1.35], yrange: [0, 1],
  });
}

export default mod;
