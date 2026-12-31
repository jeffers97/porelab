import * as THREE from 'three';

// Module 2 — Wettability: sessile droplet, contact angle, Young's equation.

const FLUIDS = {
  water:   { gamma: 72.8, color: 0x4fb3e8, name: 'Water',   metal: false },
  oil:     { gamma: 27.0, color: 0xd9c178, name: 'Light oil', metal: false },
  mercury: { gamma: 485,  color: 0xcfd6dc, name: 'Mercury', metal: true },
};

const mod = {
  id: 'wettability',
  title: 'Wettability',
  icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 4.5c2.8 3.4 5.5 6.2 5.5 9.3a5.5 5.5 0 0 1-11 0c0-3.1 2.7-5.9 5.5-9.3Z" stroke="currentColor" stroke-width="1.5"/><path d="M3 20.5h18" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  blurb: 'Where fluid meets solid, the contact angle θ sets who clings to the rock. Young’s equation balances the three interfacial tensions: γsv = γsl + γlv·cos θ. Low θ — wetting; high θ — non-wetting. Gravity is left out, so big drops look rounder than real ones.',
  camera: { pos: [0.5, 7, 14], target: [0, 1.4, 0] },

  params: [
    { type: 'range', key: 'theta', label: 'Contact angle θ', min: 10, max: 170, step: 1, value: 55, dp: 0, unit: '°' },
    { type: 'range', key: 'vol', label: 'Droplet volume', min: 2, max: 90, step: 1, value: 30, dp: 0, unit: 'µL' },
    { type: 'select', key: 'fluid', label: 'Fluid', value: 'water',
      options: Object.entries(FLUIDS).map(([v, f]) => ({ value: v, label: f.name })) },
    { type: 'toggle', key: 'vectors', label: 'Show tension vectors', value: true },
  ],

  readouts: [
    { key: 'regime', label: 'Regime', hl: true },
    { key: 'a', label: 'Contact radius' },
    { key: 'h', label: 'Cap height' },
    { key: 'wadh', label: 'Work of adhesion' },
  ],

  init(ctx) {
    // substrate slab
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(26, 0.7, 26),
      new THREE.MeshStandardMaterial({ color: 0x163a5e, roughness: 0.55, metalness: 0.15 }),
    );
    slab.position.y = -0.35;
    ctx.group.add(slab);

    const grid = new THREE.GridHelper(26, 26, 0x2f6da8, 0x1c4a78);
    grid.material.transparent = true;
    grid.material.opacity = 0.4;
    grid.position.y = 0.005;
    grid.userData.noExport = true;
    ctx.group.add(grid);

    this._drop = new THREE.Group();
    ctx.group.add(this._drop);
    this._arrows = new THREE.Group();
    this._arrows.userData.noExport = true;
    ctx.group.add(this._arrows);

    rebuild(ctx, this);
  },

  onParam(ctx) { rebuild(ctx, this); },

  dispose() {},
};

function clearGroup(g) {
  for (const o of [...g.children]) {
    o.geometry?.dispose();
    o.material?.dispose?.();
    g.remove(o);
  }
}

function rebuild(ctx, self) {
  const th = ctx.params.theta * Math.PI / 180;
  const V = ctx.params.vol; // µL = mm³; 1 scene unit = 1 mm
  const fluid = FLUIDS[ctx.params.fluid];

  // spherical-cap volume: V = (π/3)·R³·(2 − 3cosθ + cos³θ)  →  R
  const c = Math.cos(th);
  const R = Math.cbrt(3 * V / (Math.PI * (2 - 3 * c + c * c * c)));
  const a = R * Math.sin(th);          // contact radius
  const h = R * (1 - c);               // cap height

  clearGroup(self._drop);
  clearGroup(self._arrows);

  const mat = fluid.metal
    ? new THREE.MeshStandardMaterial({ color: fluid.color, metalness: 1, roughness: 0.18 })
    : new THREE.MeshPhysicalMaterial({
        color: fluid.color, transparent: true, opacity: 0.78,
        roughness: 0.06, transmission: 0.35, thickness: h,
        clearcoat: 1, clearcoatRoughness: 0.08,
      });

  // cap surface: sphere from pole down to polar angle θ, rim dropped to y=0
  const cap = new THREE.Mesh(new THREE.SphereGeometry(R, 56, 36, 0, Math.PI * 2, 0, th), mat);
  cap.position.y = -R * c;
  self._drop.add(cap);

  // close the base so exports are printable
  const base = new THREE.Mesh(new THREE.CircleGeometry(a, 56), mat);
  base.rotation.x = Math.PI / 2;
  base.position.y = 0.001;
  self._drop.add(base);

  // contact-angle arc at the contact line (x = a)
  const arcPts = [];
  for (let i = 0; i <= 24; i++) {
    const ang = Math.PI - th + (th * i / 24); // from liquid tangent up to substrate
    arcPts.push(new THREE.Vector3(a + 1.1 * Math.cos(ang), 1.1 * Math.sin(ang), 0));
  }
  const arc = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(arcPts),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }),
  );
  arc.userData.noExport = true;
  self._arrows.add(arc);

  if (ctx.params.vectors) {
    const o = new THREE.Vector3(a, 0.02, 0);
    const mk = (dir, len, color) =>
      self._arrows.add(new THREE.ArrowHelper(dir.normalize(), o, len, color, 0.45, 0.22));
    // Lengths follow Young's equation, so the sideways pulls balance: γsv = γsl + γlv·cosθ.
    const lv = 2.4;
    const sl = Math.max(0.7, 0.7 - lv * c);
    const sv = sl + lv * c;
    mk(new THREE.Vector3(-c, Math.sin(th), 0), lv, 0xffffff); // γlv, along the liquid surface
    mk(new THREE.Vector3(1, 0, 0), sv, 0x8ecbf2);             // γsv, away from the drop
    mk(new THREE.Vector3(-1, 0, 0), sl, 0x2f7fc1);            // γsl, under the drop
  }

  const deg = ctx.params.theta;
  const regime =
    deg < 50 ? 'Strongly wetting' :
    deg < 80 ? 'Wetting' :
    deg <= 100 ? 'Intermediate-wet' :
    deg <= 130 ? 'Non-wetting' : 'Strongly non-wetting';
  ctx.setReadout('regime', regime);
  ctx.setReadout('a', a.toFixed(2) + ' mm');
  ctx.setReadout('h', h.toFixed(2) + ' mm');
  ctx.setReadout('wadh', (fluid.gamma * (1 + Math.cos(th))).toFixed(0) + ' mJ/m²');
}

export default mod;
