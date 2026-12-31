import * as THREE from 'three';
import { mulberry32 } from '../common.js';

// Module 4 — Drainage & Imbibition: quasi-static invasion percolation on a
// 3D pore network, capillary-pressure hysteresis and capillary trapping.

const GAMMA = 0.03;       // N/m, oil–water
const SPACING = 2.3;      // scene units between lattice pores
const W_COL = new THREE.Color(0x1c4e80);  // water-filled (wetting)
const NW_COL = new THREE.Color(0xf4f8fc); // invaded non-wetting
const TR_COL = new THREE.Color(0xffd27d); // trapped non-wetting

let seed = 42;

const mod = {
  id: 'drainage',
  title: 'Drainage & Imbibition',
  icon: `<svg viewBox="0 0 24 24" fill="none"><circle cx="6" cy="6" r="2.2" stroke="currentColor" stroke-width="1.4"/><circle cx="18" cy="7" r="2.2" stroke="currentColor" stroke-width="1.4"/><circle cx="7" cy="17" r="2.2" stroke="currentColor" stroke-width="1.4"/><circle cx="17.5" cy="17.5" r="2.2" stroke="currentColor" stroke-width="1.4"/><path d="M8.2 6.4 15.8 6.9M6.3 8.2 6.8 14.8M9.1 16.6 15.3 17.3M16.7 9 17.4 15.3" stroke="currentColor" stroke-width="1.2"/></svg>`,
  blurb: 'Non-wetting fluid invades a water-filled pore network one throat at a time, always through the widest available throat (lowest entry pressure 2γ/r). Reverse it and water snaps back into the smallest pores first — stranding trapped ganglia. This hysteresis is why CO₂ stays put underground.',
  camera: { pos: [22, 15, 24], target: [0, 0, 0] },
  chart: { title: 'Capillary pressure vs water saturation' },

  params: [
    { type: 'range', key: 'n', label: 'Lattice size', min: 4, max: 9, step: 1, value: 7, dp: 0, fmt: v => `${v}³` },
    { type: 'range', key: 'speed', label: 'Invasion speed', min: 1, max: 30, step: 1, value: 6, dp: 0 },
    { type: 'toggle', key: 'showWater', label: 'Show water-filled pores', value: true },
    { type: 'buttons', items: [
      { key: 'drain', label: 'Drain' },
      { key: 'imbibe', label: 'Imbibe' },
      { key: 'reset', label: 'Reset' },
    ] },
  ],

  readouts: [
    { key: 'status', label: 'Status', hl: true },
    { key: 'sw', label: 'Water saturation Sw' },
    { key: 'pc', label: 'Capillary pressure' },
    { key: 'snwr', label: 'Trapped (residual)' },
  ],

  init(ctx) {
    this._net = null;
    this._mode = 'idle';
    buildNetwork(ctx, this);
  },

  onParam(ctx, key) {
    const self = this;
    if (key === 'n' || key === 'reset') { buildNetwork(ctx, self); return; }
    if (key === 'showWater') { repaintAll(ctx, self); return; }
    if (key === 'drain') {
      if (self._mode === 'idle' || self._mode === 'done-imb') startDrainage(self);
    }
    if (key === 'imbibe') {
      if (self._mode === 'done-drain' || self._mode === 'draining') startImbibition(self);
      else if (self._mode === 'idle') ctx.toast('Drain first — the network starts water-filled');
    }
  },

  update(ctx, dt) {
    const self = this;
    if (self._mode !== 'draining' && self._mode !== 'imbibing') return;
    self._owed = Math.min((self._owed || 0) + ctx.params.speed * dt * 60, 60);
    for (; self._owed >= 1; self._owed--) {
      if (self._mode === 'draining' && !stepDrainage(ctx, self)) break;
      if (self._mode === 'imbibing' && !stepImbibition(ctx, self)) break;
    }
    refreshReadouts(ctx, self);
    drawChart(ctx, self);
  },

  dispose() {},
};

// ── network construction ─────────────────────────────────────────────────

function buildNetwork(ctx, self) {
  // wipe previous meshes
  for (const k of ['_poreMesh', '_throatMesh', '_inletPlane', '_outletPlane']) {
    if (self[k]) { ctx.group.remove(self[k]); self[k].geometry?.dispose(); self[k].material?.dispose?.(); self[k] = null; }
  }

  seed = (seed * 48271 + 11) % 2147483647;
  const rng = mulberry32(seed);
  const n = ctx.params.n;
  const half = (n - 1) * SPACING / 2;

  const pores = [];   // {pos, r (µm), rd (display), state}
  const throats = []; // {a, b, r (µm), rd, state}
  const idx = (i, j, k) => i * n * n + j * n + k;

  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
    const jit = () => (rng() - 0.5) * SPACING * 0.34;
    pores.push({
      pos: new THREE.Vector3(i * SPACING - half + jit(), j * SPACING - half + jit(), k * SPACING - half + jit()),
      r: 18 + rng() * 42,         // 18–60 µm
      state: 0,                   // 0 water, 1 non-wetting, 2 trapped
      face0: i === 0, face1: i === n - 1,
      throats: [],
    });
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
    const a = idx(i, j, k);
    for (const [di, dj, dk] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
      if (i + di >= n || j + dj >= n || k + dk >= n) continue;
      const b = idx(i + di, j + dj, k + dk);
      if (rng() < 0.12) continue; // a little disorder: some bonds missing
      const r = Math.min(pores[a].r, pores[b].r) * (0.35 + rng() * 0.45); // throat narrower than pores
      const t = { a, b, r, state: 0 };
      throats.push(t);
      pores[a].throats.push(throats.length - 1);
      pores[b].throats.push(throats.length - 1);
    }
  }

  const totVol = pores.reduce((s, p) => s + p.r ** 3, 0);
  self._net = { n, pores, throats, totVol, invVol: 0, pcMax: 0, breakthrough: false };
  self._mode = 'idle';
  self._drainCurve = [[1, 0]];
  self._imbCurve = [];

  // meshes
  const sphGeo = new THREE.SphereGeometry(1, 14, 10);
  const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.05 });

  const pm = new THREE.InstancedMesh(sphGeo, mat, pores.length);
  const tm = new THREE.InstancedMesh(cylGeo, mat.clone(), throats.length);
  self._poreMesh = pm;
  self._throatMesh = tm;
  ctx.group.add(pm, tm);

  // throat static transforms
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  throats.forEach((t, ti) => {
    const pa = pores[t.a].pos, pb = pores[t.b].pos;
    dir.subVectors(pb, pa);
    const len = dir.length();
    q.setFromUnitVectors(up, dir.clone().normalize());
    const rd = t.r / 60 * 0.34 + 0.05;
    t._rd = rd; t._len = len;
    t._mid = pa.clone().add(pb).multiplyScalar(0.5);
    t._q = q.clone();
    m.compose(t._mid, t._q, new THREE.Vector3(rd, len, rd));
    tm.setMatrixAt(ti, m);
  });
  pores.forEach(p => { p._rd = p.r / 60 * 0.62 + 0.12; });

  // inlet / outlet planes
  const mkPlane = (x, color, op) => {
    const pl = new THREE.Mesh(
      new THREE.PlaneGeometry(2 * half + 3, 2 * half + 3),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false }),
    );
    pl.rotation.y = Math.PI / 2;
    pl.position.x = x;
    pl.userData.noExport = true;
    return pl;
  };
  self._inletPlane = mkPlane(-half - 1.6, 0xf4f8fc, 0.07);
  self._outletPlane = mkPlane(half + 1.6, 0x2f7fc1, 0.07);
  ctx.group.add(self._inletPlane, self._outletPlane);

  repaintAll(ctx, self);
  refreshReadouts(ctx, self);
  drawChart(ctx, self);
}

// ── drainage (invasion percolation, largest throat first) ────────────────

function startDrainage(self) {
  const net = self._net;
  self._mode = 'draining';
  // frontier: throats reachable from the inlet reservoir. Inlet-face pores
  // are entered through their own largest throat radius (virtual inlet bond).
  net.frontier = new Set();
  net.pcMax = 0;
  net.breakthrough = false;
  self._drainCurve = [[1 - net.invVol / net.totVol, 0]];
  self._imbCurve = [];
  net.pores.forEach((p, pi) => { if (p.face0) net.frontier.add(-(pi + 1)); }); // negative = virtual inlet throat
}

function stepDrainage(ctx, self) {
  const net = self._net;
  // pick accessible event with the largest radius (lowest entry pressure)
  let best = null, bestR = -1;
  for (const f of net.frontier) {
    const r = f < 0 ? net.pores[-f - 1].r * 0.7 : net.throats[f].r;
    if (r > bestR) { bestR = r; best = f; }
  }
  if (best === null) { self._mode = 'done-drain'; return false; }

  let pore;
  if (best < 0) {
    pore = -best - 1;
  } else {
    const t = net.throats[best];
    t.state = 1;
    pore = net.pores[t.a].state === 1 ? t.b : t.a;
  }
  net.frontier.delete(best);
  const p = net.pores[pore];
  if (p.state === 1) return true; // already invaded via another path
  if (p.state === 0) net.invVol += p.r ** 3; // trapped pores already hold it
  p.state = 1;
  net.pcMax = Math.max(net.pcMax, 2 * GAMMA / (bestR * 1e-6));
  if (p.face1 && !net.breakthrough) { net.breakthrough = true; ctx.toast('Breakthrough! Non-wetting phase spans the sample'); }

  for (const ti of p.throats) {
    const t = net.throats[ti];
    if (t.state !== 1 && (net.pores[t.a].state === 1) !== (net.pores[t.b].state === 1)) net.frontier.add(ti);
  }
  // drop frontier throats that now connect two invaded pores
  for (const f of [...net.frontier]) {
    if (f >= 0) {
      const t = net.throats[f];
      if (net.pores[t.a].state === 1 && net.pores[t.b].state === 1) { t.state = 1; net.frontier.delete(f); }
    } else if (net.pores[-f - 1].state === 1) net.frontier.delete(f);
  }

  const sw = 1 - net.invVol / net.totVol;
  self._drainCurve.push([sw, net.pcMax]);
  paintPore(self, pore);
  for (const ti of p.throats) paintThroat(self, ti);
  return true;
}

// ── imbibition (smallest pores refill first, with trapping) ──────────────

function startImbibition(self) {
  self._mode = 'imbibing';
  self._imbCurve = [...(self._drainCurve.length ? [self._drainCurve.at(-1)] : [])];
}

// non-wetting pores connected to the outlet face can escape; others trap
function outletConnected(net) {
  const ok = new Uint8Array(net.pores.length);
  const stack = [];
  net.pores.forEach((p, pi) => { if (p.state === 1 && (p.face1 || p.face0)) { ok[pi] = 1; stack.push(pi); } });
  while (stack.length) {
    const pi = stack.pop();
    for (const ti of net.pores[pi].throats) {
      const t = net.throats[ti];
      if (t.state !== 1) continue;
      const o = t.a === pi ? t.b : t.a;
      if (!ok[o] && net.pores[o].state === 1) { ok[o] = 1; stack.push(o); }
    }
  }
  return ok;
}

function stepImbibition(ctx, self) {
  const net = self._net;
  const ok = outletConnected(net);

  // wetting films are everywhere: any escapable nw pore can snap off —
  // smallest pore (highest snap-off pressure) goes first
  let best = -1, bestR = Infinity;
  net.pores.forEach((p, pi) => {
    if (p.state === 1 && ok[pi] && p.r < bestR) { bestR = p.r; best = pi; }
  });

  if (best < 0) {
    // everything still non-wetting is stranded
    let trapped = 0;
    net.pores.forEach((p, pi) => {
      if (p.state === 1) { p.state = 2; trapped++; paintPore(self, pi); }
    });
    net.throats.forEach((t, ti) => {
      if (t.state === 1 && (net.pores[t.a].state === 2 || net.pores[t.b].state === 2)) { t.state = 2; paintThroat(self, ti); }
    });
    self._mode = 'done-imb';
    if (trapped) ctx.toast(`${trapped} pores trapped — capillary trapping`);
    return false;
  }

  const p = net.pores[best];
  p.state = 0;
  net.invVol -= p.r ** 3;
  for (const ti of p.throats) {
    const t = net.throats[ti];
    if (t.state === 1) t.state = 0;
    paintThroat(self, ti);
  }
  paintPore(self, best);
  const sw = 1 - net.invVol / net.totVol;
  self._imbCurve.push([sw, 2 * GAMMA / (bestR * 1e-6)]);
  return true;
}

// ── painting / readouts / chart ───────────────────────────────────────────

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();

function paintPore(self, pi) {
  const net = self._net;
  const p = net.pores[pi];
  const hidden = p.state === 0 && !self._showWater;
  const s = hidden ? 1e-5 : p._rd;
  _m.makeScale(s, s, s);
  _m.setPosition(p.pos);
  self._poreMesh.setMatrixAt(pi, _m);
  self._poreMesh.setColorAt(pi, p.state === 0 ? W_COL : p.state === 1 ? NW_COL : TR_COL);
  self._poreMesh.instanceMatrix.needsUpdate = true;
  self._poreMesh.instanceColor.needsUpdate = true;
}

function paintThroat(self, ti) {
  const net = self._net;
  const t = net.throats[ti];
  const wet = t.state === 0;
  const hidden = wet && !self._showWater;
  _v.set(hidden ? 1e-5 : t._rd, hidden ? 1e-5 : t._len, hidden ? 1e-5 : t._rd);
  _m.compose(t._mid, t._q, _v);
  self._throatMesh.setMatrixAt(ti, _m);
  self._throatMesh.setColorAt(ti, t.state === 0 ? W_COL : t.state === 1 ? NW_COL : TR_COL);
  self._throatMesh.instanceMatrix.needsUpdate = true;
  self._throatMesh.instanceColor.needsUpdate = true;
}

function repaintAll(ctx, self) {
  self._showWater = ctx.params.showWater;
  const net = self._net;
  net.pores.forEach((_, pi) => paintPore(self, pi));
  net.throats.forEach((_, ti) => paintThroat(self, ti));
}

function refreshReadouts(ctx, self) {
  const net = self._net;
  const sw = Math.max(1 - net.invVol / net.totVol, 0);
  const status = {
    idle: 'Water-saturated', draining: net.breakthrough ? 'Draining · breakthrough' : 'Draining…',
    'done-drain': 'Drainage complete', imbibing: 'Imbibing…', 'done-imb': 'Imbibition complete',
  }[self._mode] || '—';
  ctx.setReadout('status', status);
  ctx.setReadout('sw', (sw * 100).toFixed(1) + ' %');
  const lastPc = self._mode.includes('imb')
    ? (self._imbCurve.at(-1)?.[1] ?? 0)
    : net.pcMax;
  ctx.setReadout('pc', (lastPc / 1000).toFixed(2) + ' kPa');
  const trapped = net.pores.reduce((s, p) => s + (p.state === 2 ? p.r ** 3 : 0), 0);
  ctx.setReadout('snwr', (trapped / net.totVol * 100).toFixed(1) + ' %');
}

function drawChart(ctx, self) {
  ctx.chart.plot({
    series: [
      { points: self._drainCurve.map(([s, p]) => [s, p / 1000]), color: '#f4f8fc', label: 'drainage' },
      { points: self._imbCurve.map(([s, p]) => [s, p / 1000]), color: '#62b6e8', label: 'imbibition' },
    ],
    xlabel: 'Sw', ylabel: 'Pc (kPa)', xrange: [0, 1],
  });
}

export default mod;
