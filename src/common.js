// Shared helpers: seeded RNG and random grain packs.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng) {
  // Box–Muller
  const u = Math.max(rng(), 1e-9), v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Random grain pack in a cube: lognormal-ish radii, relaxation to reduce
// overlaps. box = half-extent of the cube. Returns {centers, radii}.
export function makeGrainPack({ count, spread = 0.3, box = 5, solidFraction = 0.56, rng }) {
  // mean radius so that total sphere volume ≈ solidFraction · boxVolume
  const boxVol = Math.pow(2 * box, 3);
  // E[r³] for r = r0·exp(s·g) is r0³·exp(4.5 s²)
  const r0 = Math.cbrt(solidFraction * boxVol / (count * (4 / 3) * Math.PI * Math.exp(4.5 * spread * spread)));

  const radii = new Float32Array(count);
  const centers = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    radii[i] = Math.min(Math.max(r0 * Math.exp(spread * gauss(rng)), r0 * 0.3), r0 * 3, box * 0.55);
    for (let k = 0; k < 3; k++) {
      const pad = Math.min(radii[i], box * 0.9);
      centers[i * 3 + k] = (rng() * 2 - 1) * (box - pad * 0.6);
    }
  }

  // pairwise relaxation — push overlapping grains apart, keep inside box
  for (let iter = 0; iter < 36; iter++) {
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const dx = centers[j * 3] - centers[i * 3];
        const dy = centers[j * 3 + 1] - centers[i * 3 + 1];
        const dz = centers[j * 3 + 2] - centers[i * 3 + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        const target = (radii[i] + radii[j]) * 0.94; // allow slight contact overlap
        if (d2 < target * target && d2 > 1e-12) {
          const d = Math.sqrt(d2);
          const push = (target - d) / d * 0.5;
          centers[i * 3] -= dx * push; centers[i * 3 + 1] -= dy * push; centers[i * 3 + 2] -= dz * push;
          centers[j * 3] += dx * push; centers[j * 3 + 1] += dy * push; centers[j * 3 + 2] += dz * push;
        }
      }
    }
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) {
        const lim = box - Math.min(radii[i] * 0.6, box * 0.5);
        centers[i * 3 + k] = Math.min(Math.max(centers[i * 3 + k], -lim), lim);
      }
    }
  }

  return { centers, radii };
}

// Monte-Carlo porosity of a grain pack inside its cube.
export function packPorosity({ centers, radii }, box, rng, samples = 16000) {
  const n = radii.length;
  let inside = 0;
  for (let s = 0; s < samples; s++) {
    const x = (rng() * 2 - 1) * box, y = (rng() * 2 - 1) * box, z = (rng() * 2 - 1) * box;
    for (let i = 0; i < n; i++) {
      const dx = x - centers[i * 3], dy = y - centers[i * 3 + 1], dz = z - centers[i * 3 + 2];
      if (dx * dx + dy * dy + dz * dz < radii[i] * radii[i]) { inside++; break; }
    }
  }
  return 1 - inside / samples;
}
