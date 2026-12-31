import * as THREE from 'three';
import { mulberry32 } from '../common.js';

// Module — Percolation: site percolation on a simple cubic lattice.
// Sites carry quenched random values; occupied where r_i < p. Watch isolated
// clusters suddenly merge into a spanning cluster at pc ≈ 0.3116.

const PC_SITE = 0.3116; // site percolation threshold, simple cubic lattice
const SPAN_COL = new THREE.Color(0xffffff);
const ISO_COLS = [0x2f6da8, 0x1c4e80, 0x3f87c4, 0x174067, 0x265d96].map(c => new THREE.Color(c));

let seed = 1717;

const mod = {
  id: 'percolation',
  title: 'Percolation',
  icon: `<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.4"/><rect x="9.5" y="9.5" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.4"/><rect x="16" y="3" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.4"/><rect x="16" y="16" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.4"/><rect x="3" y="16" width="5" height="5" rx="1" stroke="currentColor" stroke-width="1.4" opacity="0.4"/><path d="M8 5.5h8M5.5 8v8M12 14.5v3M14.5 12h1.5M18.5 8v8" stroke="currentColor" stroke-width="1.3"/></svg>`,
  blurb: 'Fill lattice sites at random with probability p. Below pc ≈ 0.312 only isolated islands exist; cross it and a single spanning cluster abruptly connects the whole sample — the phase transition that decides whether a pore network conducts at all. Drainage is exactly this game played by capillary pressure.',
  camera: { pos: [22, 15, 25], target: [0, 0, 0] },
  chart: { title: 'Spanning-cluster strength vs p' },

  params: [
    { type: 'range', key: 'p', label: 'Occupation probability p', min: 0, max: 0.7, step: 0.005, value: 0.25 },
    { type: 'range', key: 'n', label: 'Lattice size', min: 8, max: 20, step: 1, value: 14, dp: 0, fmt: v => `${v}³` },
    { type: 'toggle', key: 'spanOnly', label: 'Spanning cluster only', value: false },
    { type: 'buttons', items: [
      { key: 'sweep', label: 'Sweep p →' },
      { key: 'reseed', label: 'New sample' },
    ] },
  ],

  readouts: [
    { key: 'span', label: 'Spanning?', hl: true },
    { key: 'pinf', label: 'Spanning fraction P∞' },
    { key: 'nclust', label: 'Clusters' },
    { key: 'pc', label: 'Threshold pc (site, cubic)' },
  ],

  init(ctx) {
    this._mesh = null;
    this._sweeping = false;
    this._sweepData = [];
    buildLattice(ctx, this);
  },

  onParam(ctx, key) {
    if (key === 'n' || key === 'reseed') {
      if (key === 'reseed') seed = (seed * 48271 + 3) % 2147483647;
      this._sweeping = false;
      this._sweepData = [];
      buildLattice(ctx, this);
      return;
    }
    if (key === 'sweep') {
      this._sweeping = true;
      this._sweepData = [];
      ctx.params.p = 0;
      return;
    }
    this._sweeping = false;
    recompute(ctx, this);
  },

  update(ctx, dt) {
    if (!this._sweeping) return;
    ctx.params.p = Math.min(ctx.params.p + dt * 0.045, 0.7);
    this.params.find(q => q.key === 'p')._sync?.();
    recompute(ctx, this, true);
    if (ctx.params.p >= 0.7) {
      this._sweeping = false;
      ctx.toast('Sweep complete — see the transition at pc ≈ 0.312');
    }
  },

  dispose() {},
};

// ── lattice + union-find ──────────────────────────────────────────────────

function buildLattice(ctx, self) {
  if (self._mesh) {
    ctx.group.remove(self._mesh);
    self._mesh.geometry.dispose();
    self._mesh.material.dispose();
    self._mesh.dispose();
    self._mesh = null;
  }
  if (self._edges) { ctx.group.remove(self._edges); self._edges.geometry.dispose(); self._edges.material.dispose(); self._edges = null; }

  const n = ctx.params.n;
  const rng = mulberry32(seed);
  self._rvals = new Float32Array(n * n * n);
  for (let i = 0; i < self._rvals.length; i++) self._rvals[i] = rng();

  const spacing = 18 / n;
  self._spacing = spacing;
  const cube = new THREE.BoxGeometry(spacing * 0.86, spacing * 0.86, spacing * 0.86);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.08 });
  self._mesh = new THREE.InstancedMesh(cube, mat, n * n * n);
  ctx.group.add(self._mesh);

  const half = (n - 1) * spacing / 2;
  const m = new THREE.Matrix4();
  let i = 0;
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) {
    m.makeScale(1e-5, 1e-5, 1e-5);
    m.setPosition(x * spacing - half, y * spacing - half, z * spacing - half);
    self._mesh.setMatrixAt(i++, m);
  }

  const ext = n * spacing;
  const boxGeo = new THREE.BoxGeometry(ext, ext, ext);
  self._edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(boxGeo),
    new THREE.LineBasicMaterial({ color: 0x8ecbf2, transparent: true, opacity: 0.3 }),
  );
  self._edges.userData.noExport = true;
  ctx.group.add(self._edges);
  boxGeo.dispose();

  recompute(ctx, self);
}

function recompute(ctx, self, recordSweep = false) {
  const n = ctx.params.n;
  const p = ctx.params.p;
  const rv = self._rvals;
  const N = n * n * n;
  const idx = (x, y, z) => x * n * n + y * n + z;

  // union-find with two virtual nodes: N = bottom face (y=0), N+1 = top face
  const parent = new Int32Array(N + 2);
  for (let i = 0; i < N + 2; i++) parent[i] = i;
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };

  const occ = i => rv[i] < p;
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) {
    const i = idx(x, y, z);
    if (!occ(i)) continue;
    if (y === 0) union(i, N);
    if (y === n - 1) union(i, N + 1);
    if (x + 1 < n && occ(idx(x + 1, y, z))) union(i, idx(x + 1, y, z));
    if (y + 1 < n && occ(idx(x, y + 1, z))) union(i, idx(x, y + 1, z));
    if (z + 1 < n && occ(idx(x, y, z + 1))) union(i, idx(x, y, z + 1));
  }

  const spanRoot = find(N) === find(N + 1) ? find(N) : -1;
  const roots = new Map();
  let nOcc = 0, nSpan = 0;
  for (let i = 0; i < N; i++) {
    if (!occ(i)) continue;
    nOcc++;
    const r = find(i);
    if (r === spanRoot) nSpan++;
    else roots.set(r, (roots.get(r) || 0) + 1);
  }

  // paint
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const spacing = self._spacing;
  const half = (n - 1) * spacing / 2;
  let i = 0;
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++, i++) {
    const on = occ(i);
    const r = on ? find(i) : -1;
    const isSpan = on && spanRoot >= 0 && r === spanRoot;
    const show = on && (!ctx.params.spanOnly || isSpan);
    const s = show ? 1 : 1e-5;
    v.set(x * spacing - half, y * spacing - half, z * spacing - half);
    m.makeScale(s, s, s);
    m.setPosition(v);
    self._mesh.setMatrixAt(i, m);
    self._mesh.setColorAt(i, isSpan ? SPAN_COL : ISO_COLS[r >= 0 ? r % ISO_COLS.length : 0]);
  }
  self._mesh.instanceMatrix.needsUpdate = true;
  if (self._mesh.instanceColor) self._mesh.instanceColor.needsUpdate = true;

  const pinf = nOcc ? nSpan / N : 0;
  ctx.setReadout('span', spanRoot >= 0 ? 'YES — spans the sample' : 'no');
  ctx.setReadout('pinf', (pinf * 100).toFixed(1) + ' %');
  ctx.setReadout('nclust', String(roots.size + (spanRoot >= 0 ? 1 : 0)));
  ctx.setReadout('pc', PC_SITE.toFixed(4));

  if (recordSweep) self._sweepData.push([p, pinf]);
  drawChart(ctx, self, p, pinf);
}

function drawChart(ctx, self, p, pinf) {
  ctx.chart.plot({
    series: [
      { points: [[PC_SITE, 0], [PC_SITE, 0.7]], color: 'rgba(255,210,125,0.7)', label: 'pc' },
      { points: self._sweepData.length > 1 ? self._sweepData : [[0, 0]], color: '#f4f8fc', label: 'P∞(p)' },
      { points: [[p, 0], [p, pinf]], color: '#62b6e8', label: 'now' },
    ],
    xlabel: 'p', ylabel: 'P∞', xrange: [0, 0.7], yrange: [0, 0.7],
  });
}

export default mod;
