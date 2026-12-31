import * as THREE from 'three';
import { mulberry32, makeGrainPack, packPorosity } from '../common.js';

// Module — Darcy Flow: pressure-driven flow through a grain pack.
// q = (K/µ)·ΔP/L with K from Kozeny–Carman: K = φ³d²/(180(1−φ)²).

const BOX = 5;
const NPART = 420;
const DARCY = 9.869e-13; // m² per darcy
const L_CORE = 0.1;      // 10 cm sample length
const RHO = 1000;

const mod = {
  id: 'darcy',
  title: 'Darcy Flow',
  icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M3 7h13M3 12h9M3 17h13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M14 4.5 18.5 7 14 9.5M10 9.5 14.5 12 10 14.5M14 14.5 18.5 17 14 19.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  blurb: 'Darcy’s 1856 law: flux is proportional to the pressure gradient, q = (K/µ)·ΔP/L. Permeability K belongs to the rock alone — finer grains mean tighter pores and slower flow, captured by the Kozeny–Carman relation. Tracers show the speed on a log scale. Watch them respond.',
  camera: { pos: [15, 8, 17], target: [0, 0, 0] },

  params: [
    { type: 'range', key: 'dp', label: 'Pressure drop ΔP', min: 5, max: 300, step: 5, value: 20, dp: 0, unit: 'kPa' },
    { type: 'range', key: 'mu', label: 'Viscosity µ', min: 0.5, max: 50, step: 0.5, value: 1, unit: 'mPa·s' },
    { type: 'range', key: 'd', label: 'Grain diameter', min: 0.1, max: 2, step: 0.05, value: 0.15, unit: 'mm' },
    { type: 'buttons', items: [{ key: 'repack', label: 'Re-pack grains' }] },
  ],

  readouts: [
    { key: 'k', label: 'Permeability K', hl: true },
    { key: 'q', label: 'Darcy flux q' },
    { key: 'qcore', label: 'Q (4 cm core)' },
    { key: 're', label: 'Reynolds number' },
  ],

  init(ctx) {
    this._seed = 1234;
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(2 * BOX, 2 * BOX, 2 * BOX)),
      new THREE.LineBasicMaterial({ color: 0x8ecbf2, transparent: true, opacity: 0.3 }),
    );
    edges.userData.noExport = true;
    ctx.group.add(edges);

    // inlet (high P, bright) and outlet (low P, dark) faces
    const face = (x, color, op) => {
      const p = new THREE.Mesh(
        new THREE.PlaneGeometry(2 * BOX, 2 * BOX),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false }),
      );
      p.rotation.y = Math.PI / 2;
      p.position.x = x;
      p.userData.noExport = true;
      ctx.group.add(p);
    };
    face(-BOX - 0.02, 0xeaf4fb, 0.10);
    face(BOX + 0.02, 0x0a2845, 0.32);

    this._grainGeo = new THREE.SphereGeometry(1, 18, 13);
    this._grainMat = new THREE.MeshPhysicalMaterial({
      color: 0xdcebf7, roughness: 0.3, transparent: true, opacity: 0.34, depthWrite: false,
    });
    this._mesh = null;

    // tracer particles
    this._ppos = new Float32Array(NPART * 3);
    const pgeo = new THREE.BufferGeometry();
    pgeo.setAttribute('position', new THREE.BufferAttribute(this._ppos, 3));
    this._points = new THREE.Points(pgeo, new THREE.PointsMaterial({
      color: 0x9fdcff, size: 0.16, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this._points.userData.noExport = true;
    ctx.group.add(this._points);
    const rng = mulberry32(99);
    for (let i = 0; i < NPART; i++) respawn(this._ppos, i, rng, true);
    this._rng = rng;

    rebuildPack(ctx, this);
    computeFlow(ctx, this);
  },

  onParam(ctx, key) {
    if (key === 'repack') { this._seed = (this._seed * 16807 + 7) % 2147483647; rebuildPack(ctx, this); }
    computeFlow(ctx, this);
  },

  update(ctx, dt) {
    const v = this._vScene ?? 2;
    const pos = this._ppos;
    const { centers, radii } = this._pack;
    const nG = radii.length;
    for (let i = 0; i < NPART; i++) {
      let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      x += v * dt;
      // steer around grains: radial push-out plus tangential slip
      for (let g = 0; g < nG; g++) {
        const dx = x - centers[g * 3], dy = y - centers[g * 3 + 1], dz = z - centers[g * 3 + 2];
        const r = radii[g] * 1.12;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < r * r && d2 > 1e-9) {
          const d = Math.sqrt(d2);
          const push = (r - d);
          y += dy / d * push;
          z += dz / d * push;
          x += Math.abs(dx) / d * push * 0.4; // ease forward around the grain
        }
      }
      if (x > BOX) respawn(pos, i, this._rng, false);
      else { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; }
      // keep inside the box laterally
      pos[i * 3 + 1] = Math.min(Math.max(pos[i * 3 + 1], -BOX), BOX);
      pos[i * 3 + 2] = Math.min(Math.max(pos[i * 3 + 2], -BOX), BOX);
    }
    this._points.geometry.attributes.position.needsUpdate = true;
  },

  dispose() {
    this._grainGeo?.dispose();
    this._grainMat?.dispose();
  },
};

function respawn(pos, i, rng, anywhere) {
  pos[i * 3] = anywhere ? (rng() * 2 - 1) * BOX : -BOX;
  pos[i * 3 + 1] = (rng() * 2 - 1) * BOX * 0.96;
  pos[i * 3 + 2] = (rng() * 2 - 1) * BOX * 0.96;
}

function rebuildPack(ctx, self) {
  const rng = mulberry32(self._seed);
  const count = 70;
  self._pack = makeGrainPack({ count, spread: 0.22, box: BOX, solidFraction: 0.52, rng });
  self._phi = packPorosity(self._pack, BOX, mulberry32(self._seed ^ 0xabc));

  if (self._mesh) { ctx.group.remove(self._mesh); self._mesh.dispose(); }
  const mesh = new THREE.InstancedMesh(self._grainGeo, self._grainMat, count);
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const r = self._pack.radii[i];
    m.makeScale(r, r, r);
    m.setPosition(self._pack.centers[i * 3], self._pack.centers[i * 3 + 1], self._pack.centers[i * 3 + 2]);
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
  ctx.group.add(mesh);
  self._mesh = mesh;
}

function computeFlow(ctx, self) {
  const phi = self._phi;
  const d = ctx.params.d / 1000;              // m
  const dp = ctx.params.dp * 1000;            // Pa
  const mu = ctx.params.mu / 1000;            // Pa·s

  const K = (phi ** 3) * d * d / (180 * (1 - phi) ** 2);  // m², Kozeny–Carman
  const q = (K / mu) * (dp / L_CORE);                     // m/s Darcy flux
  const vPore = q / phi;                                  // interstitial velocity
  const re = RHO * q * d / mu;
  const area = Math.PI * 0.02 * 0.02;                     // 4 cm core
  const Q = q * area;                                     // m³/s

  // map interstitial velocity to a watchable scene speed (log response)
  self._vScene = Math.min(Math.max(1.2 * Math.log10(1 + vPore * 1e4), 0.15), 12);

  const kD = K / DARCY;
  ctx.setReadout('k', kD >= 1 ? kD.toFixed(1) + ' D' : (kD * 1000).toFixed(0) + ' mD');
  ctx.setReadout('q', fmtVel(q));
  ctx.setReadout('qcore', (Q * 1e6 * 60).toFixed(1) + ' mL/min');
  ctx.setReadout('re', re < 0.01 ? re.toExponential(1) : re.toFixed(2) + (re > 10 ? ' ⚠ non-Darcy' : ''));
}

function fmtVel(q) {
  const mmps = q * 1000;
  if (mmps >= 1) return mmps.toFixed(1) + ' mm/s';
  if (mmps >= 1e-3) return (mmps * 1000).toFixed(1) + ' µm/s';
  return mmps.toExponential(1) + ' mm/s';
}

export default mod;
