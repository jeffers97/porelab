// Runs the real simulations with a stand-in for the page, and checks what they report.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import porespace from './modules/porespace.js';
import wettability from './modules/wettability.js';
import capillary from './modules/capillary.js';
import drainage from './modules/drainage.js';
import percolation from './modules/percolation.js';
import darcy from './modules/darcy.js';
import gyroid from './modules/gyroid.js';

function start(mod, changes = {}) {
  const out = {}, params = {};
  for (const p of mod.params) if (p.type !== 'buttons') params[p.key] = p.value;
  const ctx = {
    THREE, params: { ...params, ...changes }, group: new THREE.Group(), out,
    chart: { plot(o) { ctx.plotted = o; } }, setReadout(k, v) { out[k] = v; }, setEnabled() {}, toast() {}, exportSizeMm: () => 50,
  };
  mod.init(ctx);
  ctx.set = (k, v) => { ctx.params[k] = v; mod.onParam(ctx, k); };
  ctx.press = k => mod.onParam(ctx, k);
  ctx.num = k => parseFloat(out[k]);
  return ctx;
}
const run = (mod, ctx, done, max = 5000) => { for (let i = 0; i < max && !done(); i++) mod.update(ctx, 1 / 60, i / 60); };

it('pore space: more grain volume leaves less pore space', () => {
  const loose = start(porespace, { pack: 0.35 }).num('phi');
  const tight = start(porespace, { pack: 0.66 }).num('phi');
  expect(tight).toBeLessThan(loose);
  expect(tight).toBeGreaterThan(0);
  expect(loose).toBeLessThan(100);
});

describe('wettability', () => {
  it('a 90° drop is half a sphere', () => {
    const c = start(wettability, { theta: 90, vol: 30 });
    const r = Math.cbrt((30 * 3) / (2 * Math.PI));
    expect(c.num('a')).toBeCloseTo(r, 1);
    expect(c.num('h')).toBeCloseTo(r, 1);
  });
  it.each([30, 90, 150])('at %i° the surface arrow points along the drop, and the sideways pulls balance', theta => {
    const c = start(wettability, { theta });
    const arrows = wettability._arrows.children.filter(o => o.type === 'ArrowHelper');
    const pull = arrows.map(a => new THREE.Vector3(0, 1, 0).applyQuaternion(a.quaternion).multiplyScalar(a.line.scale.y + 0.45));
    expect(Math.sign(Math.round(pull[0].x * 100))).toBeCloseTo(-Math.sign(Math.round(Math.cos((theta * Math.PI) / 180) * 100)));
    expect(pull.reduce((s, v) => s + v.x, 0)).toBeCloseTo(0, 3);
    expect(c.out.regime).toBeTruthy();
  });
});

describe('capillary rise', () => {
  it('matches 2γcosθ/ρgr, and halving the tube doubles the rise', () => {
    const c = start(capillary, { r: 1, theta: 0 });
    expect(c.num('h')).toBeCloseTo((2 * 0.0728 * 1000) / (1000 * 9.81 * 0.001), 1);
    const wide = c.num('h');
    c.set('r', 0.5);
    expect(c.num('h') / wide).toBeCloseTo(2, 1);
  });
  it('mercury is pushed down', () => {
    const c = start(capillary);
    c.set('fluid', 'mercury');
    expect(c.num('h')).toBeLessThan(0);
  });
  it('the meniscus follows the contact angle', () => {
    const c = start(capillary);
    const before = capillary._edge;
    c.set('theta', 150);
    expect(before).toBeGreaterThan(0);
    expect(capillary._edge).toBeLessThan(0);
  });
});

describe('drainage and imbibition', () => {
  const c = start(drainage, { n: 6, speed: 30 });
  const idle = () => drainage._mode.startsWith('done');
  const held = () => drainage._net.pores.reduce((s, p) => s + (p.state ? p.r ** 3 : 0), 0);
  it('starts full of water, drains, then traps some on the way back', () => {
    expect(c.num('sw')).toBe(100);
    c.press('drain');
    run(drainage, c, idle);
    expect(c.num('sw')).toBeLessThan(10);
    c.press('imbibe');
    drainage._mode === 'imbibing' && run(drainage, c, idle);
    expect(c.num('snwr')).toBeGreaterThan(0);
    expect(c.num('snwr') + c.num('sw')).toBeCloseTo(100, 0);
  });
  it('a second drainage counts trapped pores once', () => {
    c.press('drain');
    run(drainage, c, idle);
    expect(drainage._net.invVol / held()).toBeCloseTo(1, 6);
    expect(drainage._net.invVol).toBeLessThanOrEqual(drainage._net.totVol * 1.000001);
  });
  it('needs more pressure to drain than to fill', () => {
    const top = s => Math.max(...s.points.map(p => p[1]));
    c.press('imbibe');
    run(drainage, c, idle);
    const [drain, fill] = c.plotted.series;
    expect(top({ points: drain.points })).toBeGreaterThan(fill.points.at(-1)[1]);
  });
});

it('percolation: islands below the threshold, one spanning cluster above it', () => {
  const c = start(percolation, { n: 20 });
  c.set('p', 0.2);
  expect(c.out.span).toBe('no');
  c.set('p', 0.45);
  expect(c.out.span).toMatch(/^YES/);
  expect(c.num('pinf')).toBeGreaterThan(35);
});

describe('Darcy flow', () => {
  it('flow doubles with pressure and halves with viscosity', () => {
    const c = start(darcy, { dp: 100, mu: 2, d: 0.5 });
    const q = c.num('qcore');
    c.set('dp', 200);
    expect(c.num('qcore') / q).toBeCloseTo(2, 1);
    c.set('mu', 4);
    expect(c.num('qcore') / q).toBeCloseTo(1, 1);
  });
  it('permeability grows with the square of grain size', () => {
    const c = start(darcy, { d: 0.5 }), k = c.num('k');
    c.set('d', 1);
    expect(c.num('k') / k).toBeCloseTo(4, 1);
  });
});

describe('gyroid and foam', () => {
  const edges = () => {
    const p = gyroid._mesh.geometry.getAttribute('position').array, seen = new Map();
    const key = i => [0, 1, 2].map(k => Math.round(p[i * 3 + k] * 1e5)).join();
    for (let t = 0; t < p.length / 3; t += 3) {
      const v = [key(t), key(t + 1), key(t + 2)];
      if (new Set(v).size < 3) continue;
      for (let k = 0; k < 3; k++) { const e = [v[k], v[(k + 1) % 3]].sort().join('|'); seen.set(e, (seen.get(e) || 0) + 1); }
    }
    return [...seen.values()].filter(n => n % 2).length / seen.size;
  };
  it.each(['sphere', 'cube'])('a %s has no open edges', domain => {
    start(gyroid, { domain });
    expect(edges()).toBeLessThan(0.0005);
  });
  it('a gyroid network at t = 0 is half solid', () => {
    const c = start(gyroid, { solid: 'network', domain: 'cube', t: 0 });
    expect(c.num('phi')).toBeCloseTo(50, -1);
  });
  it('finds walls that match two densities', () => {
    const c = start(gyroid);
    c.set('fit', 'custom');
    expect(c.num('phi')).toBeCloseTo((1 - 1.6 / 2.65) * 100, -0.5);
  });
  it('reports the pore surface of a gyroid correctly', () => {
    // A gyroid sheet has two sides, each about 3.09 per cell², so about 6.2 / cell size for thin walls.
    const c = start(gyroid, { t: 0.1, cells: 3, cellsize: 100, domain: 'cube' });
    expect(c.num('ssa') * 100 / 6.18).toBeGreaterThan(0.9);
    expect(c.num('ssa') * 100 / 6.18).toBeLessThan(1.1);
  });
});
