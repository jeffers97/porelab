import * as THREE from 'three';
import { mulberry32, makeGrainPack, packPorosity } from '../common.js';

// Module 1 — Pore Space: random grain packs and porosity.

const BOX = 5;
let seed = 7;

const mod = {
  id: 'porespace',
  title: 'Pore Space',
  icon: `<svg viewBox="0 0 24 24" fill="none"><circle cx="8.5" cy="8.5" r="4.2" stroke="currentColor" stroke-width="1.5"/><circle cx="16.5" cy="11" r="2.8" stroke="currentColor" stroke-width="1.5"/><circle cx="10.5" cy="17" r="3.2" stroke="currentColor" stroke-width="1.5"/></svg>`,
  blurb: 'A porous medium is a solid with connected void space. Pack random grains in a box and measure the porosity φ — the void fraction that stores and transmits fluid. Sandstones sit around φ ≈ 0.1–0.3.',
  camera: { pos: [14, 9, 16], target: [0, 0, 0] },

  params: [
    { type: 'range', key: 'count', label: 'Grains', min: 40, max: 350, step: 1, value: 160, dp: 0 },
    { type: 'range', key: 'spread', label: 'Polydispersity', min: 0, max: 0.6, step: 0.01, value: 0.3 },
    { type: 'range', key: 'pack', label: 'Target fill', min: 0.35, max: 0.66, step: 0.01, value: 0.56 },
    { type: 'buttons', items: [{ key: 'repack', label: 'Re-pack grains' }] },
  ],

  readouts: [
    { key: 'phi', label: 'Porosity φ', hl: true },
    { key: 'rmean', label: 'Mean grain radius' },
    { key: 'nvis', label: 'Grains' },
  ],

  init(ctx) {
    // glass box outline
    const boxGeo = new THREE.BoxGeometry(2 * BOX, 2 * BOX, 2 * BOX);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(boxGeo),
      new THREE.LineBasicMaterial({ color: 0x8ecbf2, transparent: true, opacity: 0.35 }),
    );
    edges.userData.noExport = true;
    ctx.group.add(edges);
    boxGeo.dispose();

    const walls = new THREE.Mesh(
      new THREE.BoxGeometry(2 * BOX, 2 * BOX, 2 * BOX),
      new THREE.MeshPhysicalMaterial({
        color: 0x9fd1f2, transparent: true, opacity: 0.05,
        roughness: 0.1, side: THREE.BackSide, depthWrite: false,
      }),
    );
    walls.userData.noExport = true;
    ctx.group.add(walls);

    this._grainMat = new THREE.MeshStandardMaterial({
      color: 0xf2f6f9, roughness: 0.42, metalness: 0.04,
    });
    this._grainGeo = new THREE.SphereGeometry(1, 22, 16);
    this._mesh = null;
    rebuild(ctx, this);
  },

  onParam(ctx, key) {
    if (key === 'repack') seed = (seed * 16807 + 13) % 2147483647;
    rebuild(ctx, this);
  },

  dispose() {
    this._grainGeo?.dispose();
    this._grainMat?.dispose();
  },
};

function rebuild(ctx, self) {
  const rng = mulberry32(seed);
  const { count, spread, pack: solidFraction } = ctx.params;
  const pack = makeGrainPack({ count, spread, box: BOX, solidFraction, rng });

  if (self._mesh) { ctx.group.remove(self._mesh); self._mesh.dispose(); }
  const mesh = new THREE.InstancedMesh(self._grainGeo, self._grainMat, count);
  const m = new THREE.Matrix4();
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const r = pack.radii[i];
    m.makeScale(r, r, r);
    m.setPosition(pack.centers[i * 3], pack.centers[i * 3 + 1], pack.centers[i * 3 + 2]);
    mesh.setMatrixAt(i, m);
    // faint blue tint variation, like wet quartz
    col.setHSL(0.57, 0.18, 0.86 + 0.1 * (mulberry32(seed + i)() - 0.5));
    mesh.setColorAt(i, col);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  ctx.group.add(mesh);
  self._mesh = mesh;

  const phi = packPorosity(pack, BOX, mulberry32(seed ^ 0xbeef));
  let rsum = 0;
  for (const r of pack.radii) rsum += r;
  // display scale: box edge = 10 units ≡ 2 mm of rock
  const unit = 0.2; // mm per scene unit
  ctx.setReadout('phi', (phi * 100).toFixed(1) + ' %');
  ctx.setReadout('rmean', (rsum / count * unit * 1000).toFixed(0) + ' µm');
  ctx.setReadout('nvis', String(count));
}

export default mod;
