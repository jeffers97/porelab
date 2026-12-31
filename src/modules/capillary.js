import * as THREE from 'three';

// Module 3 — Capillary Rise: Young–Laplace pressure pulls fluid up a fine tube.
// h = 2γ·cosθ / (ρ·g·r). Scene: 1 unit = 2 mm of height; tube radius drawn ×6.

const G = 9.81;
const FLUIDS = {
  water:   { gamma: 0.0728, rho: 1000,  theta: 15,  color: 0x4fb3e8, name: 'Water on glass' },
  soap:    { gamma: 0.030,  rho: 1000,  theta: 10,  color: 0x7fd4e8, name: 'Soapy water' },
  mercury: { gamma: 0.485,  rho: 13546, theta: 140, color: 0xc9d2d9, name: 'Mercury (depression!)' },
};

const UNIT = 2;      // mm per scene unit (vertical, true scale)
const REX = 6;       // radius exaggeration for visibility
const TUBE_TOP = 42; // scene units
const LOWEST = -3;   // the drawn pool is only this deep

const mod = {
  id: 'capillary',
  title: 'Capillary Rise',
  icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M10 3v18M14 3v18" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M10 9.5c1-1.2 3-1.2 4 0" stroke="currentColor" stroke-width="1.5"/><path d="M4 16c1.2-.8 2.8-.8 4 0M16 16c1.2-.8 2.8-.8 4 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`,
  blurb: 'The curved meniscus sustains a pressure jump ΔP = 2γ·cosθ/r across it (Young–Laplace), hoisting fluid to h = 2γ·cosθ/(ρgr). Halve the tube radius and the column climbs twice as high — mercury, non-wetting, is pushed down instead.',
  camera: { pos: [18, 14, 26], target: [0, 9, 0] },

  params: [
    { type: 'range', key: 'r', label: 'Tube radius', min: 0.2, max: 2, step: 0.02, value: 0.5, unit: 'mm' },
    { type: 'range', key: 'theta', label: 'Contact angle θ', min: 0, max: 160, step: 1, value: 15, dp: 0, unit: '°' },
    { type: 'select', key: 'fluid', label: 'Fluid', value: 'water',
      options: Object.entries(FLUIDS).map(([v, f]) => ({ value: v, label: f.name })) },
  ],

  readouts: [
    { key: 'h', label: 'Rise height h', hl: true },
    { key: 'pc', label: 'Capillary pressure' },
    { key: 'bo', label: 'Bond number' },
    { key: 'note', label: 'Scale' },
  ],

  init(ctx) {
    // reservoir dish
    const dish = new THREE.Mesh(
      new THREE.CylinderGeometry(13, 13, 4.5, 48, 1, true),
      new THREE.MeshPhysicalMaterial({ color: 0xbfe1f7, roughness: 0.1, transparent: true, opacity: 0.16, side: THREE.DoubleSide }),
    );
    dish.position.y = -2.25;
    ctx.group.add(dish);

    this._poolMat = new THREE.MeshPhysicalMaterial({
      color: FLUIDS.water.color, transparent: true, opacity: 0.65,
      roughness: 0.08, clearcoat: 1,
    });
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(12.8, 12.8, 4, 48), this._poolMat);
    pool.position.y = -2.05;
    ctx.group.add(pool);

    this._tubeMat = new THREE.MeshPhysicalMaterial({
      color: 0xd8ecfa, roughness: 0.04, transparent: true, opacity: 0.18,
      side: THREE.DoubleSide, depthWrite: false,
    });
    this._colMat = this._poolMat.clone();
    this._colMat.opacity = 0.85;

    this._tube = null;       // glass tube mesh
    this._column = null;     // fluid column (unit-height cylinder, scaled)
    this._meniscus = null;   // lathe cap
    this._hCur = 0;          // animated height (scene units)
    this._hVel = 0;

    rebuildStatic(ctx, this);
    this.onParam(ctx, 'r');
  },

  onParam(ctx, key) {
    if (key === 'fluid') {
      const f = FLUIDS[ctx.params.fluid];
      ctx.params.theta = f.theta;
      // sync the θ slider to the preset
      
      for (const p of this.params) if (p.key === 'theta' && p._sync) p._sync();
      this._poolMat.color.set(f.color);
      this._colMat.color.set(f.color);
    }
    rebuildStatic(ctx, this);
    computeTarget(ctx, this);
  },

  update(ctx, dt) {
    // under-damped spring toward the equilibrium height — feels like fluid
    const k = 26, damp = 6.5;
    const acc = k * (this._hTarget - this._hCur) - damp * this._hVel;
    this._hVel += acc * dt;
    this._hCur += this._hVel * dt;
    placeColumn(this);
  },

  dispose() {},
};

function rebuildStatic(ctx, self) {
  const rd = ctx.params.r * REX / UNIT; // displayed tube radius, scene units

  for (const k of ['_tube', '_column', '_meniscus']) {
    if (self[k]) { ctx.group.remove(self[k]); self[k].geometry.dispose(); self[k] = null; }
  }

  self._tube = new THREE.Mesh(
    new THREE.CylinderGeometry(rd + 0.16, rd + 0.16, TUBE_TOP + 3.6, 40, 1, true),
    self._tubeMat,
  );
  self._tube.position.y = (TUBE_TOP - 3.6) / 2;
  ctx.group.add(self._tube);

  self._column = new THREE.Mesh(new THREE.CylinderGeometry(rd, rd, 1, 40), self._colMat);
  ctx.group.add(self._column);

  // meniscus: spherical cap, curvature radius R = r/|cosθ|
  const th = ctx.params.theta * Math.PI / 180;
  const cos = Math.cos(th);
  const sign = cos >= 0 ? 1 : -1; // concave up (wetting) vs convex (non-wetting)
  const Rc = Math.abs(cos) < 0.05 ? rd * 20 : rd / Math.abs(cos);
  self._edge = sign * (Rc - Math.sqrt(Math.max(Rc * Rc - rd * rd, 0))); // meniscus height at the wall
  const pts = [];
  for (let i = 0; i <= 20; i++) {
    const x = rd * i / 20;
    const sag = Rc - Math.sqrt(Math.max(Rc * Rc - x * x, 0));
    pts.push(new THREE.Vector2(x, sign * sag));
  }
  self._meniscus = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), self._colMat);
  ctx.group.add(self._meniscus);
}

function computeTarget(ctx, self) {
  const f = FLUIDS[ctx.params.fluid];
  const r = ctx.params.r / 1000; // m
  const th = ctx.params.theta * Math.PI / 180;
  const h = 2 * f.gamma * Math.cos(th) / (f.rho * G * r); // m
  const hmm = h * 1000;
  const pc = 2 * f.gamma * Math.cos(th) / r; // Pa
  const bo = f.rho * G * r * r / f.gamma;

  self._hTarget = Math.min(Math.max(hmm / UNIT, LOWEST), TUBE_TOP - 4);

  ctx.setReadout('h', (hmm >= 0 ? '+' : '') + hmm.toFixed(1) + ' mm');
  ctx.setReadout('pc', pc.toFixed(0) + ' Pa');
  ctx.setReadout('bo', bo.toExponential(1));
  ctx.setReadout('note', hmm / UNIT < LOWEST ? 'deeper than drawn' : `height ×1 · radius ×${REX}`);
}

function placeColumn(self) {
  if (!self._column) return;
  const h = self._hCur;
  const bottom = -3.8;
  const len = Math.max(h + Math.min(self._edge, 0) - bottom, 0.01); // a bulging meniscus sits on top
  self._column.scale.y = len;
  self._column.position.y = bottom + len / 2;
  self._meniscus.position.y = h;
}

export default mod;
