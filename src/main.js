// PoreLab: scene, controls, switching between simulations, chart and 3D export.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import porespace from './modules/porespace.js';
import wettability from './modules/wettability.js';
import capillary from './modules/capillary.js';
import drainage from './modules/drainage.js';
import percolation from './modules/percolation.js';
import darcy from './modules/darcy.js';
import gyroid from './modules/gyroid.js';
import './style.css';

const MODULES = [porespace, wettability, capillary, drainage, percolation, darcy, gyroid];

// ── renderer / scene ──────────────────────────────────────────────────────

const viewport = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x07203a, 0.012);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 600);
camera.position.set(16, 11, 18);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxDistance = 120;
controls.minDistance = 3;

scene.add(new THREE.HemisphereLight(0xcfe8fa, 0x0a2845, 1.05));
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(14, 22, 10);
scene.add(key);
const rim = new THREE.DirectionalLight(0x8ecbf2, 0.5);
rim.position.set(-16, 6, -14);
scene.add(rim);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ── chart helper ──────────────────────────────────────────────────────────

const chartWrap = document.getElementById('panel-chart-wrap');
const chartTitle = document.getElementById('chart-title');
const chartCanvas = document.getElementById('panel-chart');

const chart = {
  plot({ series = [], xlabel = '', ylabel = '', xrange, yrange }) {
    const c = chartCanvas, g = c.getContext('2d');
    const W = 300, H = 190, dpr = 2;
    if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const padL = 44, padB = 30, padT = 12, padR = 10;
    g.clearRect(0, 0, W, H);

    let xs = [], ys = [];
    for (const s of series) for (const [x, y] of s.points) { xs.push(x); ys.push(y); }
    if (!xs.length) { xs = [0, 1]; ys = [0, 1]; }
    const [x0, x1] = xrange || [Math.min(...xs), Math.max(...xs)];
    const [y0, y1] = yrange || [Math.min(...ys), Math.max(...ys)];
    const sx = x => padL + (x - x0) / (x1 - x0 || 1) * (W - padL - padR);
    const sy = y => H - padB - (y - y0) / (y1 - y0 || 1) * (H - padB - padT);

    g.strokeStyle = 'rgba(142,203,242,0.14)';
    g.fillStyle = 'rgba(159,192,216,0.85)';
    g.font = '12px sans-serif';
    g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const x = x0 + (x1 - x0) * i / 4, y = y0 + (y1 - y0) * i / 4;
      g.beginPath(); g.moveTo(sx(x), padT); g.lineTo(sx(x), H - padB); g.stroke();
      g.beginPath(); g.moveTo(padL, sy(y)); g.lineTo(W - padR, sy(y)); g.stroke();
      g.textAlign = 'center';
      g.fillText(fmtTick(x), sx(x), H - padB + 13);
      g.textAlign = 'right';
      g.fillText(fmtTick(y), padL - 5, sy(y) + 3);
    }
    g.textAlign = 'center';
    g.fillStyle = 'rgba(220,235,247,0.9)';
    g.fillText(xlabel, padL + (W - padL - padR) / 2, H - 5);
    g.save();
    g.translate(10, padT + (H - padB - padT) / 2);
    g.rotate(-Math.PI / 2);
    g.fillText(ylabel, 0, 0);
    g.restore();

    for (const s of series) {
      if (s.points.length < 2) continue;
      g.strokeStyle = s.color;
      g.lineWidth = 1.8;
      g.beginPath();
      s.points.forEach(([x, y], i) => i ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y)));
      g.stroke();
    }
    // legend
    let lx = padL + 8;
    for (const s of series) {
      if (!s.label) continue;
      g.fillStyle = s.color;
      g.fillRect(lx, padT + 2, 10, 3);
      g.fillStyle = 'rgba(220,235,247,0.9)';
      g.textAlign = 'left';
      g.fillText(s.label, lx + 14, padT + 7);
      lx += 14 + g.measureText(s.label).width + 14;
    }
  },
  clear() {
    chartCanvas.getContext('2d').clearRect(0, 0, chartCanvas.width, chartCanvas.height);
  },
};

function fmtTick(v) {
  const a = Math.abs(v);
  if (a >= 10000) return (v / 1000).toFixed(0) + 'k';
  if (a >= 100) return v.toFixed(0);
  if (a >= 1) return +v.toFixed(1);
  return +v.toFixed(2);
}

// ── UI builders ───────────────────────────────────────────────────────────

const panelTitle = document.getElementById('panel-title');
const panelBlurb = document.getElementById('panel-blurb');
const panelControls = document.getElementById('panel-controls');
const panelReadouts = document.getElementById('panel-readouts');

function buildControls(mod, ctx) {
  panelControls.innerHTML = '';
  for (const p of mod.params) {
    const div = document.createElement('div');
    div.className = 'ctl';

    div.dataset.key = p.key || '';
    if (p.type === 'range') {
      const fmt = p.fmt || (v => `${+(+v).toFixed(p.dp ?? 2)}${p.unit ? ' ' + p.unit : ''}`);
      div.innerHTML = `<label>${p.label}<output></output></label>
        <input type="range" aria-label="${p.label}" min="${p.min}" max="${p.max}" step="${p.step}">`;
      const input = div.querySelector('input');
      const out = div.querySelector('output');
      input.value = ctx.params[p.key];
      const paint = () => {
        out.textContent = fmt(+input.value);
        input.style.setProperty('--fill', ((+input.value - p.min) / (p.max - p.min) * 100) + '%');
      };
      paint();
      input.addEventListener('input', () => {
        ctx.params[p.key] = +input.value;
        paint();
        mod.onParam(ctx, p.key);
      });
      p._sync = () => { input.value = ctx.params[p.key]; paint(); };
    }

    else if (p.type === 'select') {
      div.innerHTML = `<label>${p.label}</label><select aria-label="${p.label}"></select>`;
      const sel = div.querySelector('select');
      for (const o of p.options) {
        const opt = document.createElement('option');
        opt.value = o.value; opt.textContent = o.label;
        sel.appendChild(opt);
      }
      sel.value = ctx.params[p.key];
      sel.addEventListener('change', () => {
        ctx.params[p.key] = sel.value;
        mod.onParam(ctx, p.key);
      });
      p._sync = () => { sel.value = ctx.params[p.key]; };
    }

    else if (p.type === 'toggle') {
      div.className = 'ctl ctl-toggle';
      div.innerHTML = `<span class="tlabel">${p.label}</span>
        <label class="switch"><input type="checkbox" aria-label="${p.label}"><i></i></label>`;
      const input = div.querySelector('input');
      input.checked = !!ctx.params[p.key];
      input.addEventListener('change', () => {
        ctx.params[p.key] = input.checked;
        mod.onParam(ctx, p.key);
      });
    }

    else if (p.type === 'buttons') {
      div.className = 'ctl ctl-btnrow';
      for (const b of p.items) {
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.type = 'button';
        btn.textContent = b.label;
        btn.addEventListener('click', () => mod.onParam(ctx, b.key));
        b._el = btn;
        div.appendChild(btn);
      }
    }

    panelControls.appendChild(div);
  }
}

function buildReadouts(mod) {
  panelReadouts.innerHTML = '';
  const map = {};
  for (const r of mod.readouts || []) {
    const dt = document.createElement('dt');
    dt.textContent = r.label;
    const dd = document.createElement('dd');
    if (r.hl) dd.className = 'hl';
    dd.textContent = '—';
    panelReadouts.append(dt, dd);
    map[r.key] = dd;
  }
  return map;
}

// ── module lifecycle ──────────────────────────────────────────────────────

let active = null;
let ctx = null;

function disposeGroup(root) {
  root.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
    }
  });
  root.clear();
}

function activate(mod) {
  if (active === mod) return;
  if (ctx) {
    active.dispose?.(ctx);
    disposeGroup(ctx.group);
    scene.remove(ctx.group);
  }
  active = mod;

  const group = new THREE.Group();
  scene.add(group);

  const params = {};
  for (const p of mod.params) {
    if (p.type === 'buttons') continue;
    params[p.key] = p.value;
  }

  let readoutEls = {};
  ctx = {
    THREE, scene, group, params, chart,
    setReadout(k, text) { if (readoutEls[k]) readoutEls[k].textContent = text; },
    setEnabled(key, on) {
      const el = panelControls.querySelector(`.ctl[data-key="${key}"]`);
      if (!el) return;
      el.classList.toggle('ctl-off', !on);
      el.querySelectorAll('input, select, button').forEach(c => { c.disabled = !on; });
    },
    exportSizeMm: () => +(document.getElementById('export-size')?.value) || 50,
    toast,
  };

  panelTitle.textContent = mod.title;
  panelBlurb.textContent = mod.blurb;
  buildControls(mod, ctx);
  readoutEls = buildReadouts(mod);

  if (mod.chart) {
    chartWrap.hidden = false;
    chartTitle.textContent = mod.chart.title;
    chart.clear();
  } else {
    chartWrap.hidden = true;
  }

  const cam = mod.camera || { pos: [16, 11, 18], target: [0, 0, 0] };
  controls.target.set(...cam.target);
  // Step back on tall screens so the whole sample fits.
  const back = Math.max(1, 1.05 / camera.aspect);
  scene.fog.density = 0.012 / back;
  camera.position.set(...cam.pos).sub(controls.target).multiplyScalar(back).add(controls.target);
  controls.update();

  mod.init(ctx);

  document.querySelectorAll('.modnav button').forEach(b =>
    b.classList.toggle('active', b.dataset.id === mod.id));
  const tab = nav.querySelector('.active');
  nav.scrollTo({ left: tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2 });
}

// ── module nav ────────────────────────────────────────────────────────────

const nav = document.getElementById('modnav');
for (const mod of MODULES) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.id = mod.id;
  btn.innerHTML = `${mod.icon}<span>${mod.title}</span>`;
  btn.setAttribute('aria-label', mod.title);
  btn.addEventListener('click', () => activate(mod));
  nav.appendChild(btn);
}

// ── export ────────────────────────────────────────────────────────────────

// Exporters don't expand InstancedMesh — bake instances into plain meshes.
function bakeExportGroup() {
  const baked = new THREE.Group();
  ctx.group.updateWorldMatrix(true, true);
  const m = new THREE.Matrix4();
  ctx.group.traverse(o => {
    if (o.visible === false || o.userData.noExport) return;
    if (o.isInstancedMesh) {
      const s = new THREE.Vector3();
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        s.setFromMatrixScale(m);
        if (s.x < 1e-3 && s.y < 1e-3) continue; // hidden instance
        const mesh = new THREE.Mesh(o.geometry.clone(), o.material);
        mesh.applyMatrix4(new THREE.Matrix4().multiplyMatrices(o.matrixWorld, m));
        baked.add(mesh);
      }
    } else if (o.isMesh) {
      const mesh = new THREE.Mesh(o.geometry.clone(), o.material);
      // A model that spins on screen is exported square to the axes.
      mesh.applyMatrix4(o.userData.spins ? new THREE.Matrix4().compose(o.position, new THREE.Quaternion(), o.scale) : o.matrixWorld);
      baked.add(mesh);
    }
  });
  return baked;
}

function download(data, filename, mime) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// Makes the longest side targetMm and centers the model. STL and OBJ have no
// units, so slicers read these as mm, and they expect z to be up.
function scaleToPrintSize(baked, targetMm, zUp) {
  const box = new THREE.Box3().setFromObject(baked, true);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const s = targetMm / (Math.max(size.x, size.y, size.z) || 1);
  const fit = new THREE.Matrix4().makeScale(s, s, s)
    .multiply(new THREE.Matrix4().makeRotationX(zUp ? Math.PI / 2 : 0))
    .multiply(new THREE.Matrix4().makeTranslation(box.getCenter(new THREE.Vector3()).negate()));
  for (const child of baked.children) child.applyMatrix4(fit);
  baked.updateMatrixWorld(true);
}

function exportModel(fmt) {
  const baked = bakeExportGroup();
  if (!baked.children.length) { toast('Nothing to export yet'); return; }
  const targetMm = +document.getElementById('export-size').value || 50;
  scaleToPrintSize(baked, targetMm, fmt !== 'glb');
  const name = `porelab-${active.id}-${targetMm}mm`;
  try {
    if (fmt === 'stl') {
      const dv = new STLExporter().parse(baked, { binary: true });
      download(dv, `${name}.stl`, 'model/stl');
      disposeGroup(baked);
    } else if (fmt === 'obj') {
      const txt = new OBJExporter().parse(baked);
      download(txt, `${name}.obj`, 'model/obj');
      disposeGroup(baked);
    } else if (fmt === 'glb') {
      // GLTFExporter is async — keep baked alive until it finishes reading it
      new GLTFExporter().parse(
        baked,
        buf => { download(buf, `${name}.glb`, 'model/gltf-binary'); disposeGroup(baked); },
        err => { console.error(err); toast('GLB export failed'); disposeGroup(baked); },
        { binary: true },
      );
    }
    toast(`Exporting ${fmt.toUpperCase()} · ${targetMm} mm…`);
  } catch (e) {
    console.error(e);
    toast('Export failed — see console');
    disposeGroup(baked);
  }
}

const exportBtn = document.getElementById('btn-export');
const exportMenu = document.getElementById('export-menu');
document.getElementById('export-size').addEventListener('change', () => { try { active?.refresh?.(ctx); } catch (e) { console.error(e); } });
exportBtn.addEventListener('click', e => {
  e.stopPropagation();
  exportMenu.hidden = !exportMenu.hidden;
});
exportMenu.querySelectorAll('button').forEach(b =>
  b.addEventListener('click', () => { exportMenu.hidden = true; exportModel(b.dataset.fmt); }));
document.addEventListener('click', () => { exportMenu.hidden = true; });

// ── toast / modal / mobile panel ──────────────────────────────────────────

const toastEl = document.getElementById('toast');
let toastTimer = null;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2400);
}

const about = document.getElementById('about');
document.getElementById('btn-about').addEventListener('click', () => { about.hidden = false; });
document.getElementById('btn-about-close').addEventListener('click', () => { about.hidden = true; });
about.addEventListener('click', e => { if (e.target === about) about.hidden = true; });

const panelBtn = document.getElementById('btn-panel');
panelBtn.addEventListener('click', () => {
  const open = document.getElementById('panel').classList.toggle('open');
  panelBtn.textContent = open ? 'Close' : 'Controls';
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { about.hidden = true; exportMenu.hidden = true; } });

// ── loop ──────────────────────────────────────────────────────────────────

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  try {
    active?.update?.(ctx, dt, t);
  } catch (e) {
    console.error(`[PoreLab] ${active?.id} update() failed:`, e);
  }
  controls.update();
  renderer.render(scene, camera);
});

activate(MODULES[0]);
