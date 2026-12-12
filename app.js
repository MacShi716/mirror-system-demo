import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#c');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  $('#loading').style.display = 'none'; $('#fail').style.display = 'block'; throw e;
}
const isTouch = matchMedia('(pointer:coarse)').matches;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isTouch ? 1.75 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;

/* ---------- helpers ---------- */
const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
const box = (w, h, d, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (t) => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));

function radialTex(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  stops.forEach(([o, col]) => gr.addColorStop(o, col)); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const glowTex = radialTex([[0, 'rgba(255,255,255,1)'], [.25, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]);
const ringTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.lineWidth = 7; g.strokeStyle = '#fff'; g.shadowColor = 'rgba(255,255,255,.9)'; g.shadowBlur = 10; g.beginPath(); g.arc(64, 64, 48, 0, 7); g.stroke(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const beamTex = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 8; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 128, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 8); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const blobTex = radialTex([[0, 'rgba(0,0,0,.45)'], [1, 'rgba(0,0,0,0)']]);

/* ---------- device screen: abstract light only (no icons / no fake UI) ---------- */
class Screen {
  constructor(w, h) {
    this.w = w; this.h = h;
    this.cv = document.createElement('canvas'); this.cv.width = 128; this.cv.height = Math.round(128 * h / w);
    this.ctx = this.cv.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.L = { awake: 0, lamp: 0, curtain: 0, speaker: 0, ac: 0 };
    this.T = { awake: 0, lamp: 0, curtain: 0, speaker: 0, ac: 0 };
    this.ripples = []; this.t = 0; this.draw();
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: this.tex }));
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x7fe8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.halo.scale.set(w * 2.6, h * 2.6, 1); this.halo.position.z = .05; this.mesh.add(this.halo);
  }
  ripple(u, v) { this.ripples.push({ u, v, t: 0 }); this.T.awake = Math.max(this.T.awake, 1); }
  update(dt) {
    this.t += dt; let busy = this.ripples.length > 0;
    for (const k in this.L) { const n = damp(this.L[k], this.T[k], 7, dt); if (Math.abs(n - this.L[k]) > .002) busy = true; this.L[k] = n; }
    if (this.L.speaker > .02) busy = true;
    for (const r of this.ripples) r.t += dt / 0.9;
    this.ripples = this.ripples.filter((r) => r.t < 1);
    if (busy || this._wasBusy) { this.draw(); this._wasBusy = busy; }
    const a = Math.max(this.L.awake, this.L.lamp * .6, this.L.curtain * .6, this.L.speaker * .6, this.L.ac * .6);
    this.halo.material.opacity = a * (night ? .5 : .22);
  }
  draw() {
    const { ctx, cv, L } = this; const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, `rgb(${lerp(6, 18, L.awake) | 0},${lerp(8, 44, L.awake) | 0},${lerp(12, 66, L.awake) | 0})`);
    g.addColorStop(1, `rgb(${lerp(6, 10, L.awake) | 0},${lerp(8, 26, L.awake) | 0},${lerp(12, 48, L.awake) | 0})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    if (L.lamp > .01) { const r = ctx.createRadialGradient(W * .25, H * .32, 0, W * .25, H * .32, W * .62); r.addColorStop(0, `rgba(255,190,90,${.95 * L.lamp})`); r.addColorStop(1, 'rgba(255,150,40,0)'); ctx.fillStyle = r; ctx.fillRect(0, 0, W, H); }
    if (L.curtain > .01) { const bw = W * (.12 + .5 * L.curtain); const x = W / 2 - bw / 2; const l = ctx.createLinearGradient(x, 0, x + bw, 0); l.addColorStop(0, 'rgba(90,190,255,0)'); l.addColorStop(.5, `rgba(120,215,255,${.85 * L.curtain})`); l.addColorStop(1, 'rgba(90,190,255,0)'); ctx.fillStyle = l; ctx.fillRect(x, 0, bw, H); }
    if (L.ac > .01) { const gr = ctx.createLinearGradient(0, 0, 0, H * .45); gr.addColorStop(0, `rgba(120,220,255,${.8 * L.ac})`); gr.addColorStop(1, 'rgba(120,220,255,0)'); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H * .45); }
    if (L.speaker > .01) { ctx.lineWidth = 3; for (let i = 0; i < 3; i++) { const p = ((this.t * .8 + i / 3) % 1); ctx.strokeStyle = `rgba(190,130,255,${(1 - p) * .9 * L.speaker})`; ctx.beginPath(); ctx.arc(W * .74, H * .68, 6 + p * W * .5, 0, 7); ctx.stroke(); } }
    for (const r of this.ripples) {
      const R = 4 + r.t * W * .75, a = 1 - r.t, cx = r.u * W, cy = (1 - r.v) * H;
      const f = ctx.createRadialGradient(cx, cy, 0, cx, cy, R); f.addColorStop(0, `rgba(160,240,255,${.7 * a})`); f.addColorStop(1, 'rgba(160,240,255,0)'); ctx.fillStyle = f; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = `rgba(210,250,255,${a})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    this.tex.needsUpdate = true;
  }
}


/* ======================================================================
   Procedural 3D fine-modeling upgrade: PBR room, props, mirror assemblies
   ====================================================================== */
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
let shadowDirty = 4;
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .6, metalness: 0, ...o });
let _seed = 7; const rnd = () => (_seed = (_seed * 16807) % 2147483647) / 2147483647;
function cvTex(w, h, draw, srgb = true, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); } return t;
}
function rrShape(w, h, r) { const s = new THREE.Shape(); const x = -w / 2, y = -h / 2; r = Math.max(.0005, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4));
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; }
// rounded + bevelled box, shape in XY, depth along Z, outer size ~ w*h*d
function rboxGeo(w, h, d, r, bev) { const b = Math.min(bev != null ? bev : r * .5, d * .3, w * .2, h * .2);
  const g = new THREE.ExtrudeGeometry(rrShape(w - 2 * b, h - 2 * b, Math.max(r - b, .001)), { depth: Math.max(d - 2 * b, .0005), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, 0, -(d - 2 * b) / 2); g.computeVertexNormals(); return g; }
const rbox = (w, h, d, r, mat, bev) => new THREE.Mesh(rboxGeo(w, h, d, r, bev), mat);
// flat slab: w (x) * d (z) footprint, t thick (y)
const slab = (w, d, t, r, mat, bev) => { const m = rbox(w, d, t, r, mat, bev); m.rotation.x = -Math.PI / 2; return m; };
// frame with a hole (mitered look) in XY, depth along Z
function frameGeo(ow, oh, iw, ih, d, bev = .008, ir = 0) { const s = rrShape(ow, oh, .004); s.holes.push(rrShape(iw, ih, ir || .002));
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(d - 2 * bev, .001), bevelEnabled: true, bevelThickness: bev, bevelSize: bev * .7, bevelSegments: 2, curveSegments: 24 }); g.translate(0, 0, -(d - 2 * bev) / 2); g.computeVertexNormals(); return g; }
const cyl = (rt, rb, h, mat, seg = 24) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
const lathe = (pts, mat, seg = 40) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg), mat);
const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };

/* ---------- procedural textures (CanvasTexture: albedo / roughness / bump) ---------- */
const TX = {};
{ // wood-plank floor
  _seed = 11; const planks = []; const W = 1024, ROWS = 8, RH = W / ROWS;
  for (let r = 0; r < ROWS; r++) { let x = -rnd() * 300; while (x < W) { const len = 260 + rnd() * 340; planks.push({ x, y: r * RH, w: len, h: RH, tone: rnd(), s: rnd() * 1000 }); x += len; } }
  TX.floor = cvTex(W, W, (g) => { for (const p of planks) { const l = 34 + p.tone * 12, hh = 26 + p.tone * 8; g.fillStyle = 'hsl(' + hh + ',42%,' + l + '%)'; g.fillRect(p.x, p.y, p.w, p.h);
      for (let i = 0; i < 26; i++) { const yy = p.y + 4 + rnd() * (p.h - 8); g.strokeStyle = 'rgba(' + (rnd() < .5 ? '60,35,15' : '255,230,190') + ',' + (.05 + rnd() * .09) + ')'; g.lineWidth = .6 + rnd() * 1.6; g.beginPath(); for (let x = p.x; x <= p.x + p.w; x += 16) g.lineTo(x, yy + Math.sin((x + p.s) * .012 + i) * 2.4); g.stroke(); }
      if (rnd() < .35) { const kx = p.x + 40 + rnd() * (p.w - 80), ky = p.y + p.h * (.3 + rnd() * .4); const kg = g.createRadialGradient(kx, ky, 0, kx, ky, 9); kg.addColorStop(0, 'rgba(50,25,10,.55)'); kg.addColorStop(1, 'rgba(50,25,10,0)'); g.fillStyle = kg; g.fillRect(kx - 12, ky - 8, 24, 16); }
      g.fillStyle = 'rgba(30,16,6,.75)'; g.fillRect(p.x, p.y, 2, p.h); g.fillRect(p.x, p.y, p.w, 2); } }, true, [2.2, 3.4]);
  _seed = 11; const pl2 = []; for (let r = 0; r < ROWS; r++) { let x = -rnd() * 300; while (x < W) { const len = 260 + rnd() * 340; pl2.push({ x, y: r * RH, w: len, h: RH, v: rnd() }); x += len; } }
  TX.floorRough = cvTex(W, W, (g) => { for (const p of pl2) { const v = 120 + p.v * 70 | 0; g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; g.fillRect(p.x, p.y, p.w, p.h); } }, false, [2.2, 3.4]);
  TX.floorBump = cvTex(W, W, (g) => { g.fillStyle = '#888'; g.fillRect(0, 0, W, W); g.fillStyle = '#222'; for (const p of pl2) { g.fillRect(p.x, p.y, 3, p.h); g.fillRect(p.x, p.y, p.w, 3); } }, false, [2.2, 3.4]);
}
TX.plaster = cvTex(512, 512, (g) => { g.fillStyle = '#f4ece2'; g.fillRect(0, 0, 512, 512); _seed = 5; for (let i = 0; i < 9000; i++) { const a = rnd() * .06; g.fillStyle = rnd() < .5 ? 'rgba(120,100,80,' + a + ')' : 'rgba(255,255,255,' + a * 1.4 + ')'; g.fillRect(rnd() * 512, rnd() * 512, 1 + rnd() * 3, 1 + rnd() * 3); } }, true, [4, 2]);
TX.plasterBump = cvTex(256, 256, (g) => { g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256); _seed = 9; for (let i = 0; i < 5000; i++) { const v = 100 + rnd() * 60 | 0; g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; g.fillRect(rnd() * 256, rnd() * 256, 2, 2); } }, false, [8, 4]);
function woodTex(base, rep, dark) { return cvTex(1024, 256, (g, W, H) => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, base[0]); gr.addColorStop(.5, base[1]); gr.addColorStop(1, base[0]); g.fillStyle = gr; g.fillRect(0, 0, W, H); _seed = 21;
  for (let i = 0; i < 90; i++) { const y = rnd() * H, amp = 2 + rnd() * 6, f = .004 + rnd() * .01; g.strokeStyle = 'rgba(' + dark + ',' + (.06 + rnd() * .16) + ')'; g.lineWidth = .5 + rnd() * 2; g.beginPath(); for (let x = 0; x <= W; x += 12) g.lineTo(x, y + Math.sin(x * f + i) * amp + Math.sin(x * f * 3.1) * amp * .3); g.stroke(); } }, true, rep); }
TX.oak = woodTex(['#b98656', '#c99a68'], [.24, .8], '70,40,15');
TX.walnut = woodTex(['#5b3a24', '#6f4a2f'], [1, 1], '25,12,5');
TX.walnutFrame = woodTex(['#5b3a24', '#6f4a2f'], [3, 3], '25,12,5');
TX.felt = cvTex(512, 256, (g, W, H) => { g.fillStyle = '#3c4350'; g.fillRect(0, 0, W, H); _seed = 3; for (let i = 0; i < 7000; i++) { g.fillStyle = 'rgba(' + (rnd() < .5 ? '0,0,0' : '255,255,255') + ',' + rnd() * .07 + ')'; g.fillRect(rnd() * W, rnd() * H, 1.5, 1.5); }
  g.strokeStyle = 'rgba(220,225,235,.55)'; g.lineWidth = 2; g.setLineDash([9, 6]); g.strokeRect(12, 12, W - 24, H - 24); }, true, [1 / 2.5, 1 / .9]);
TX.art = cvTex(256, 320, (g, W, H) => { g.fillStyle = '#f3ead8'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#1f4e79'; g.fillRect(24, 170, 208, 120); g.fillStyle = '#e0a526'; g.beginPath(); g.arc(150, 120, 62, 0, 7); g.fill();
  g.fillStyle = '#c8442f'; g.beginPath(); g.moveTo(40, 290); g.lineTo(120, 150); g.lineTo(200, 290); g.fill();
  g.strokeStyle = '#1b1b1b'; g.lineWidth = 6; g.beginPath(); g.moveTo(24, 60); g.lineTo(232, 60); g.stroke(); g.fillStyle = '#2f8f83'; g.fillRect(30, 76, 50, 50); });
TX.fabric = cvTex(256, 256, (g, W, H) => { g.fillStyle = '#d98c6f'; g.fillRect(0, 0, W, H); for (let y = 0; y < H; y += 2) { g.fillStyle = 'rgba(120,50,30,' + (y % 4 ? .08 : .14) + ')'; g.fillRect(0, y, W, 1); } for (let x = 0; x < W; x += 2) { g.fillStyle = 'rgba(255,230,210,.07)'; g.fillRect(x, 0, 1, H); } }, true, [3, 3]);
TX.sofa = cvTex(256, 256, (g, W, H) => { g.fillStyle = '#6d7ea8'; g.fillRect(0, 0, W, H); _seed = 2; for (let i = 0; i < 6000; i++) { g.fillStyle = 'rgba(' + (rnd() < .5 ? '20,25,50' : '220,230,255') + ',' + rnd() * .1 + ')'; g.fillRect(rnd() * W, rnd() * H, 2, 1); } }, true, [3, 3]);
TX.grille = cvTex(256, 256, (g, W, H) => { g.fillStyle = '#3a3e48'; g.fillRect(0, 0, W, H); g.fillStyle = '#23262d'; for (let y = 4; y < H; y += 8) for (let x = (y / 8 % 2) * 4 + 4; x < W; x += 8) { g.beginPath(); g.arc(x, y, 2.2, 0, 7); g.fill(); } }, true, [6, 3]);
TX.keys = cvTex(512, 192, (g, W, H) => { g.fillStyle = '#9aa1ab'; g.fillRect(0, 0, W, H); g.fillStyle = '#262a31'; const rows = [14, 14, 13, 12, 10];
  rows.forEach((n, r) => { const kw = (W - 20) / 14.5; let x = 10 + (14 - n) * kw / 2; for (let i = 0; i < n; i++) { const w = (r === 4 && i === 4) ? kw * 4 : kw - 4; g.beginPath(); g.roundRect ? g.roundRect(x, 8 + r * 36, w, 30, 5) : g.rect(x, 8 + r * 36, w, 30); g.fill(); x += (r === 4 && i === 4) ? kw * 4 + 4 : kw; } }); });
TX.cork = cvTex(128, 128, (g, W, H) => { g.fillStyle = '#b98a58'; g.fillRect(0, 0, W, H); _seed = 4; for (let i = 0; i < 1600; i++) { g.fillStyle = 'rgba(' + (rnd() < .5 ? '90,55,25' : '240,200,150') + ',' + rnd() * .5 + ')'; g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2); } });
TX.rug = cvTex(512, 512, (g, W) => { g.fillStyle = '#3f7f86'; g.fillRect(0, 0, W, W); const c = W / 2; [['#f2d9a0', 232, 10], ['#2f646a', 200, 30], ['#e9eef0', 150, 4], ['#d98c6f', 110, 14], ['#f2d9a0', 60, 6]].forEach(([col, r, lw]) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.arc(c, c, r, 0, 7); g.stroke(); });
  _seed = 8; for (let i = 0; i < 8000; i++) { g.fillStyle = 'rgba(0,0,0,' + rnd() * .08 + ')'; g.fillRect(rnd() * W, rnd() * W, 1.5, 1.5); } });
TX.steam = cvTex(64, 128, (g) => { for (let i = 0; i < 9; i++) { const y = 120 - i * 13, x = 32 + Math.sin(i * .9) * 10; const r = g.createRadialGradient(x, y, 0, x, y, 14); r.addColorStop(0, 'rgba(255,255,255,' + (.35 - i * .03) + ')'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 128); } });

TX.brushed = cvTex(256, 64, (g, W, H) => { g.fillStyle = '#b9bdc3'; g.fillRect(0, 0, W, H); _seed = 31; for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(' + (rnd() < .5 ? '60,64,70' : '255,255,255') + ',' + rnd() * .18 + ')'; g.fillRect(0, rnd() * H, W, .6 + rnd()); } }, true, [2, 1]);
TX.clockFace = cvTex(256, 256, (g, W) => { const c = W / 2; g.fillStyle = '#f6f2ea'; g.fillRect(0, 0, W, W); g.strokeStyle = '#1e2228'; g.lineCap = 'round';
  for (let i = 0; i < 60; i++) { const a = i / 60 * Math.PI * 2, big = i % 5 === 0; g.lineWidth = big ? 7 : 2.5; const r0 = big ? 90 : 104, r1 = 116; g.beginPath(); g.moveTo(c + Math.sin(a) * r0, c - Math.cos(a) * r0); g.lineTo(c + Math.sin(a) * r1, c - Math.cos(a) * r1); g.stroke(); }
  g.fillStyle = '#c79a4b'; g.beginPath(); g.arc(c, c - 62, 7, 0, 7); g.fill(); });
TX.rainbow = cvTex(64, 256, (g, W, H) => { const gr = g.createLinearGradient(0, 0, W, 0); ['#ff3b3b', '#ff9a2e', '#ffe53b', '#3bff6a', '#3bc8ff', '#5b5bff', '#c23bff'].forEach((c, i) => gr.addColorStop(i / 6, c)); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'destination-in'; const m = g.createLinearGradient(0, 0, 0, H); m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(.5, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = m; g.fillRect(0, 0, W, H); });
TX.fan = cvTex(256, 128, (g, W, H) => { const C = ['#ff3b3b', '#ff9a2e', '#ffe53b', '#3bff6a', '#3bc8ff', '#5b5bff', '#c23bff']; C.forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H * i / 7); g.lineTo(W, H * (i + 1) / 7); g.closePath(); g.fill(); });
  g.globalCompositeOperation = 'destination-in'; const m = g.createLinearGradient(0, 0, W, 0); m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(.25, 'rgba(0,0,0,.9)'); m.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = m; g.fillRect(0, 0, W, H); });

/* ---------- world (built twice: the real room and the mirror copy) ---------- */
let night = false;
const PALETTE = {
  day: { bg: 0xdfe8ee, wall: 0xffffff, floor: 0xffffff, hemi: [0xf4f8ff, 0x8a7a68, 1.15], sun: [0xfff0da, 2.6], sky: 0x9fd4f0, lamp: 1.6, exp: 1.0 },
  night: { bg: 0x070b16, wall: 0x9ea6b8, floor: 0xa7a3aa, hemi: [0x5b6fa8, 0x241d2c, .45], sun: [0x7f96d8, .55], sky: 0x0a1230, lamp: 5.5, exp: 1.1 },
};
const RH = 4.6, ZB = -3.5, ZF = 16, ZM = (ZB + ZF) / 2, DESK_Z = -1.9, TOP = .812, devY = .822;
const FOOT = [[-1.75, -.35, .2, .2], [-.65, -.12, .5, .37], [.6, -.17, .42, .24], [1.25, 0, .22, .17], [1.8, -.32, .24, .24], [0, -.5, .2, .15]];
const PROPS = { cube: { name: '魔方', r: .17, home: [-1.65, .3] }, cup: { name: '茶杯', r: .15, home: [.15, .3] }, frame: { name: '相框', r: .2, home: [1.35, -.45] }, clock: { name: '摆钟', r: .16, home: [-1.2, .45], extra: true }, plant: { name: '盆栽', r: .15, home: [.6, .3], extra: true }, prism: { name: '棱镜', r: .13, home: [1.65, .3], extra: true } };
const PBR_ONLY = [];
const MOVE_ACT = { moveCup: 'cup', moveFrame: 'frame', moveClock: 'clock', movePlant: 'plant', movePrism: 'prism' };
const STICK = { U: 0xf4f4f0, D: 0xffd51f, F: 0x1fa34a, B: 0x1f5fd6, R: 0xd8282d, L: 0xff7a1a };

function buildWorld(isMirror) {
  const scene = new THREE.Scene();
  const root = new THREE.Group(); scene.add(root);
  if (isMirror) root.scale.x = -1;
  const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1); sun.position.set(isMirror ? 4.5 : -4.5, 7.5, 5.5); scene.add(sun); sun.target.position.set(0, .6, -1.6); scene.add(sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); const sc = sun.shadow.camera; sc.left = -6.5; sc.right = 6.5; sc.top = 5; sc.bottom = -4; sc.near = 1; sc.far = 22; sun.shadow.bias = -.0004; sun.shadow.normalBias = .025; sun.shadow.radius = 4;
  const wallMat = std(0xffffff, { map: TX.plaster, bumpMap: TX.plasterBump, bumpScale: .6, roughness: .94 });
  const floorMat = std(0xffffff, { map: TX.floor, roughnessMap: TX.floorRough, bumpMap: TX.floorBump, bumpScale: 1.2, roughness: .55 });
  const trimMat = std(0xf7f4ee, { roughness: .45 });
  const skirtMat = trimMat;
  const D = ZF - ZB;
  const floor = at(new THREE.Mesh(new THREE.PlaneGeometry(12, D), floorMat), 0, 0, ZM); floor.rotation.x = -Math.PI / 2; root.add(floor);
  root.add(at(new THREE.Mesh(new THREE.PlaneGeometry(12, RH), wallMat), 0, RH / 2, ZB));
  const lw = at(new THREE.Mesh(new THREE.PlaneGeometry(D, RH), wallMat), -6, RH / 2, ZM); lw.rotation.y = Math.PI / 2; root.add(lw);
  const rw = at(new THREE.Mesh(new THREE.PlaneGeometry(D, RH), wallMat), 6, RH / 2, ZM); rw.rotation.y = -Math.PI / 2; root.add(rw);
  const ceil = at(new THREE.Mesh(new THREE.PlaneGeometry(12, D), std(0xf6f3ee, { roughness: .95, emissive: 0x8a857c, emissiveIntensity: .55 })), 0, RH, ZM); ceil.rotation.x = Math.PI / 2; ceil.userData.noCast = true; root.add(ceil);
  // baseboards (踢脚线) + ceiling trim
  root.add(at(new THREE.Mesh(new THREE.BoxGeometry(12, .16, .035), trimMat), 0, .08, ZB + .018), at(new THREE.Mesh(new THREE.BoxGeometry(12, .025, .05), trimMat), 0, .17, ZB + .025));
  for (const s of [-1, 1]) { root.add(at(new THREE.Mesh(new THREE.BoxGeometry(.035, .16, D), trimMat), s * 5.982, .08, ZM), at(new THREE.Mesh(new THREE.BoxGeometry(.05, .025, D), trimMat), s * 5.975, .17, ZM));
    root.add(at(new THREE.Mesh(new THREE.BoxGeometry(.07, .1, D), trimMat), s * 5.965, RH - .05, ZM), at(new THREE.Mesh(new THREE.BoxGeometry(.12, .03, D), trimMat), s * 5.94, RH - .115, ZM)); }
  root.add(at(new THREE.Mesh(new THREE.BoxGeometry(12, .1, .07), trimMat), 0, RH - .05, ZB + .035), at(new THREE.Mesh(new THREE.BoxGeometry(12, .03, .12), trimMat), 0, RH - .115, ZB + .06));
  // rug
  const rug = at(new THREE.Mesh(new THREE.CircleGeometry(2.1, 64), std(0xffffff, { map: TX.rug, roughness: 1 })), 0, .006, .2); rug.rotation.x = -Math.PI / 2; rug.scale.y = .62; root.add(rug);

  /* desk */
  const desk = new THREE.Group(); desk.position.set(0, 0, DESK_Z); root.add(desk);
  const oak = std(0xffffff, { map: TX.oak, roughness: .42 }); const oakDark = std(0xd9c2a6, { map: TX.oak, roughness: .5 });
  const metal = std(0xc9ccd2, { metalness: 1, roughness: .28 }); const blackMetal = std(0x2a2d33, { metalness: .8, roughness: .4 });
  desk.add(at(slab(4.2, 1.25, .045, .06, oak, .014), 0, TOP - .0225, 0));
  for (const [x, z] of [[-1.98, -.52], [-1.98, .52]]) { const leg = at(rbox(.07, .07, TOP - .045, .01, blackMetal), x, (TOP - .045) / 2, z); leg.rotation.x = Math.PI / 2; desk.add(leg); }
  desk.add(at(new THREE.Mesh(new THREE.BoxGeometry(.04, .04, 1.04), blackMetal), -1.98, .14, 0), at(new THREE.Mesh(new THREE.BoxGeometry(3.3, .04, .04), blackMetal), -.3, .62, -.56));
  const carc = at(rbox(.72, TOP - .05, 1.12, .012, oakDark), 1.68, (TOP - .05) / 2, 0); desk.add(carc);
  for (const [y, h] of [[.2, .32], [.56, .3]]) { desk.add(at(rbox(.64, h, .03, .012, oak), 1.68, y, .57)); const bar = at(cyl(.011, .011, .28, metal, 12), 1.68, y + h * .15, .615); bar.rotation.z = Math.PI / 2; desk.add(bar); for (const dx of [-.12, .12]) { const so = at(cyl(.008, .008, .04, metal, 8), 1.68 + dx, y + h * .15, .597); so.rotation.x = Math.PI / 2; desk.add(so); } }
  desk.add(at(slab(2.5, .9, .012, .05, std(0xffffff, { map: TX.felt, roughness: .95 }), .003), -.4, TOP + .006, .0));

  /* plant + sofa (decor) */
  const plant = new THREE.Group(); plant.position.set(5.1, 0, -2.75); root.add(plant);
  plant.add(lathe([[0, 0], [.2, 0], [.23, .05], [.27, .46], [.3, .5], [.27, .52], [.24, .48], [0, .48]], std(0xc9704f, { roughness: .8 }), 32));
  plant.add(at(cyl(.24, .24, .02, std(0x3b2a1e, { roughness: 1 })), 0, .47, 0));
  const leafM = std(0x2f8a4e, { roughness: .55, side: THREE.DoubleSide }), leafM2 = std(0x3fa463, { roughness: .55, side: THREE.DoubleSide });
  _seed = 13; for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2 + rnd(); const st = new THREE.Group(); st.position.y = .48; st.rotation.y = a; plant.add(st);
    const tilt = .35 + rnd() * .55, len = .5 + rnd() * .45; const stem = at(cyl(.008, .01, len, std(0x3d6b2c), 6), 0, len / 2, 0); const sg = new THREE.Group(); sg.rotation.z = tilt; sg.add(stem); st.add(sg);
    const leaf = at(new THREE.Mesh(new THREE.SphereGeometry(.12, 12, 8), i % 2 ? leafM : leafM2), 0, len + .08, 0); leaf.scale.set(.9, 1.5, .22); sg.add(leaf); }
  const sofa = new THREE.Group(); sofa.position.set(4.95, 0, .9); sofa.rotation.y = -Math.PI / 2; root.add(sofa);
  const sm = std(0xffffff, { map: TX.sofa, roughness: .9 });
  sofa.add(at(rbox(2.3, .3, .95, .06, sm), 0, .32, 0), at(rbox(2.3, .62, .24, .08, sm), 0, .74, -.36), at(rbox(.24, .52, .95, .08, sm), -1.12, .52, 0), at(rbox(.24, .52, .95, .08, sm), 1.12, .52, 0));
  for (const x of [-.5, .5]) sofa.add(at(rbox(.98, .14, .72, .06, sm), x, .54, .08), at(rbox(.9, .48, .14, .07, sm), x, .82, -.2));
  for (const [x, z] of [[-1.05, -.38], [1.05, -.38], [-1.05, .38], [1.05, .38]]) sofa.add(at(cyl(.025, .018, .17, oakDark, 10), x, .085, z));

  const things = {}; const proxies = []; const screens = []; const props = {};
  const addProxy = (key, g, cx, cy, cz, sx, sy, sz) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), new THREE.MeshBasicMaterial({ color: 0x7fe8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.set(cx, cy, cz); m.userData.key = key; m.userData.proxy = true; g.add(m); proxies.push(m);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0xbff6ff, transparent: true, opacity: 0 })); m.add(e); m.userData.edge = e; return m;
  };

  /* 台灯: weighted base, jointed arm, bevelled shade, glowing bulb + real light */
  {
    const g = new THREE.Group(); g.position.set(-1.75, devY, -.35); desk.add(g);
    const lm = std(0x2c3038, { metalness: .7, roughness: .35 }), brass = std(0xc9a25a, { metalness: 1, roughness: .3 });
    g.add(lathe([[0, 0], [.16, 0], [.175, .012], [.17, .04], [.12, .055], [.04, .06], [0, .06]], lm, 40));
    const joint = (r) => new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), brass);
    const armA = new THREE.Group(); armA.position.y = .07; armA.rotation.z = -.22; g.add(armA); armA.add(joint(.028));
    armA.add(at(cyl(.014, .014, .68, lm, 12), 0, .34, 0), at(cyl(.004, .004, .6, metal, 6), .03, .34, 0));
    const armB = new THREE.Group(); armB.position.y = .68; armB.rotation.z = -1.3; armA.add(armB); armB.add(joint(.026));
    armB.add(at(cyl(.012, .012, .34, lm, 12), 0, .17, 0));
    const head = new THREE.Group(); head.position.y = .34; head.rotation.z = -1.0; armB.add(head); head.add(joint(.024));
    const shadeMat = std(0x2f6f73, { metalness: .4, roughness: .4, side: THREE.DoubleSide, emissive: 0xffb84d, emissiveIntensity: 0 });
    head.add(lathe([[.03, .01], [.045, .03], [.06, .07], [.12, .19], [.135, .205], [.128, .21]], shadeMat, 36));
    const bulb = at(new THREE.Mesh(new THREE.SphereGeometry(.045, 16, 12), new THREE.MeshBasicMaterial({ color: 0x555555 })), 0, .13, 0); head.add(bulb);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffc468, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); glow.position.y = .16; glow.scale.set(.9, .9, 1); head.add(glow);
    const pl = new THREE.PointLight(0xffb866, 0, 0, 2); pl.position.set(0, .2, 0); head.add(pl);
    const t = { key: 'lamp', name: '台灯', group: g, state: false, level: 0, lv: 0, kick: 0,
      apply(on, uv, level) { this.level = level != null ? level : (on ? 1 : 0); this.state = this.level > 0; this.kick = reduced ? 0 : 1; },
      update(dt) { this.lv = damp(this.lv, this.level, 9, dt); this.kick = Math.max(0, this.kick - dt * 2.2);
        shadeMat.emissiveIntensity = this.lv * .35; bulb.material.color.setRGB(lerp(.33, 1, this.lv), lerp(.33, .88, this.lv), lerp(.33, .6, this.lv));
        glow.material.opacity = this.lv * (night ? .9 : .5); pl.intensity = this.lv * PALETTE[night ? 'night' : 'day'].lamp * (isMirror ? .8 : 1);
        armB.rotation.z = -1.3 + Math.sin(this.kick * Math.PI) * .09; head.rotation.z = -1.0 - Math.sin(this.kick * Math.PI) * .12; },
      pos() { return bulb.getWorldPosition(new THREE.Vector3()); } };
    things.lamp = t; addProxy('lamp', g, .25, .45, 0, .75, .9, .45);
  }
  /* window: frame, sill, mullions, rod, pleated curtains */
  {
    const g = new THREE.Group(); g.position.set(3.4, 2.3, ZB + .01); root.add(g);
    const skyMat = new THREE.MeshBasicMaterial({ color: 0x9fd4f0 }); g.add(new THREE.Mesh(new THREE.PlaneGeometry(1.36, 1.86), skyMat));
    const sc2 = document.createElement('canvas'); sc2.width = 64; sc2.height = 112; const sx = sc2.getContext('2d'); _seed = 17; for (let i = 0; i < 30; i++) { const a = rnd(), b = rnd(); sx.fillStyle = 'rgba(255,255,255,' + (.4 + .5 * rnd()) + ')'; sx.fillRect(a * 64, b * 112, 1.5, 1.5); }
    const stars = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 1.86), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc2), transparent: true, opacity: 0 })); stars.position.z = .002; g.add(stars);
    const glass = at(new THREE.Mesh(new THREE.PlaneGeometry(1.36, 1.86), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: .12, roughness: .05, metalness: 0 })), 0, 0, .03); glass.userData.noCast = true; g.add(glass);
    const fm = std(0xfbfaf7, { roughness: .4 });
    g.add(at(new THREE.Mesh(frameGeo(1.56, 2.06, 1.36, 1.86, .1, .012), fm), 0, 0, .05));
    g.add(at(new THREE.Mesh(new THREE.BoxGeometry(.045, 1.86, .05), fm), 0, 0, .04), at(new THREE.Mesh(new THREE.BoxGeometry(1.36, .045, .05), fm), 0, .2, .04));
    g.add(at(rbox(1.78, .05, .24, .01, fm), 0, -1.06, .12), at(new THREE.Mesh(new THREE.BoxGeometry(1.6, .08, .03), fm), 0, -1.12, .02));
    const rod = at(cyl(.016, .016, 2.1, blackMetal, 10), 0, 1.2, .26); rod.rotation.z = Math.PI / 2; g.add(rod);
    for (const s of [-1, 1]) { g.add(at(new THREE.Mesh(new THREE.SphereGeometry(.035, 12, 8), blackMetal), s * 1.07, 1.2, .26), at(cyl(.008, .008, .25, blackMetal, 6), s * .95, 1.2, .13)); g.children[g.children.length - 1].rotation.x = Math.PI / 2; }
    const cmat = std(0xffffff, { map: TX.fabric, side: THREE.DoubleSide, roughness: .92 });
    const mk = (s) => { const geo = new THREE.PlaneGeometry(1, 2.36, 40, 6); const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, Math.sin((x + .5) * Math.PI * 9) * .05 * (1 + (1.18 - y) * .08)); } geo.computeVertexNormals(); const m = new THREE.Mesh(geo, cmat); m.position.set(0, -.02, .26); m.userData.s = s; g.add(m); return m; };
    const pa = mk(-1), pb = mk(1);
    const t = { key: 'curtain', name: '窗帘', group: g, state: false, o: 0, kick: 0,
      apply(open) { this.state = open; this.kick = reduced ? 0 : 1; },
      update(dt) { this.o = damp(this.o, this.state ? 1 : 0, 4.5, dt); this.kick = Math.max(0, this.kick - dt * 2);
        const w = .84 * (1 - .74 * this.o); for (const m of [pa, pb]) { m.scale.x = w; m.position.x = m.userData.s * (.86 - w / 2); }
        skyMat.color.setHex(PALETTE[night ? 'night' : 'day'].sky); stars.material.opacity = night ? 1 : 0; },
      pos() { return new THREE.Vector3(0, 0, .3).applyMatrix4(g.matrixWorld); } };
    t.pa = pa; t.pb = pb; t.apply(false); t.o = 0;
    things.curtain = t; addProxy('curtain', g, 0, .05, .25, 1.75, 2.4, .3);
  }
  /* 空调: rounded body, front panel, louvers, LED */
  {
    const g = new THREE.Group(); g.position.set(-1.35, 3.95, ZB + .16); root.add(g);
    g.add(rbox(1.3, .36, .28, .07, std(0xf4f6f8, { roughness: .35 })));
    g.add(at(rbox(1.24, .22, .02, .03, std(0xfbfcfd, { roughness: .2 })), 0, .045, .14));
    for (let i = 0; i < 5; i++) g.add(at(new THREE.Mesh(new THREE.BoxGeometry(1.1, .008, .03), std(0xc9cfd5)), 0, -.1 - i * .012, .125));
    const flap = at(new THREE.Mesh(new THREE.BoxGeometry(1.12, .035, .012), std(0xe3e7ea)), 0, -.15, .15); g.add(flap);
    const ledM = new THREE.MeshBasicMaterial({ color: 0x333344 }); const led = at(new THREE.Mesh(new THREE.CircleGeometry(.018, 16), ledM), .5, .05, .152); g.add(led);
    const flows = []; for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(1.0, .07), new THREE.MeshBasicMaterial({ color: 0x8fdcff, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); f.rotation.x = -.9; g.add(f); flows.push(f); }
    const t = { key: 'ac', name: '空调', group: g, state: false, lv: 0, ph: 0, kick: 0,
      apply(on) { this.state = on; this.kick = reduced ? 0 : 1; },
      update(dt) { this.lv = damp(this.lv, this.state ? 1 : 0, 6, dt); this.ph += dt; this.kick = Math.max(0, this.kick - dt * 2.4);
        ledM.color.setRGB(.2 + .2 * this.lv, .2 + .7 * this.lv, .27 + .73 * this.lv); flap.rotation.x = this.lv * .7; flap.position.z = .15 + this.lv * .02;
        flows.forEach((f, i) => { const p = (this.ph * .6 + i / 4) % 1; f.position.set(0, -.22 - p * .85, .2 + p * .5); f.scale.x = 1 + p * .5; f.material.opacity = this.lv * (1 - p) * .6; });
        g.scale.setScalar(1 + Math.sin(this.kick * Math.PI) * .05); },
      pos() { return new THREE.Vector3(0, 0, .2).applyMatrix4(g.matrixWorld); } };
    things.ac = t; addProxy('ac', g, 0, -.2, .15, 1.45, .8, .5);
  }
  /* devices on the desk */
  const alu = std(0xb8bdc4, { metalness: .85, roughness: .32 }), graphite = std(0x2a2e36, { metalness: .5, roughness: .35 }), bezel = std(0x0d0f13, { roughness: .2 });
  const mkDevice = (key, name, x, z, build, sw, sh, proxy) => {
    const g = new THREE.Group(); g.position.set(x, devY, z); desk.add(g);
    const scr = new Screen(sw, sh); screens.push(scr); const part = build(g, scr);
    const t = { key, name, group: g, screen: scr, state: false, kick: 0,
      apply(on, uv) { this.state = on; scr.T.awake = on ? 1 : 0; if (on) scr.ripple(uv ? uv.x : .5, uv ? uv.y : .5); else scr.ripples.length = 0; this.kick = reduced ? 0 : 1; },
      tap(uv) { scr.ripple(uv ? uv.x : .5, uv ? uv.y : .5); this.kick = reduced ? 0 : Math.max(this.kick, .7); },
      update(dt) { this.kick = Math.max(0, this.kick - dt * 2.6); g.position.y = devY + Math.sin(this.kick * Math.PI) * .03; scr.update(dt); },
      pos() { return new THREE.Vector3(0, part.h, 0).applyMatrix4(g.matrixWorld); } };
    things[key] = t; addProxy(key, g, proxy[0], proxy[1], proxy[2], proxy[3], proxy[4], proxy[5]); return t;
  };
  mkDevice('laptop', '电脑', -.65, -.05, (g, s) => {
    g.add(at(slab(.95, .66, .026, .03, alu, .006), 0, .013, 0));
    const kb = at(new THREE.Mesh(new THREE.PlaneGeometry(.8, .28), std(0xffffff, { map: TX.keys, roughness: .6 })), 0, .0265, -.09); kb.rotation.x = -Math.PI / 2; g.add(kb);
    const tp = at(new THREE.Mesh(new THREE.PlaneGeometry(.3, .17), std(0xa8adb4, { metalness: .6, roughness: .25 })), 0, .0265, .19); tp.rotation.x = -Math.PI / 2; g.add(tp);
    const hinge = at(cyl(.012, .012, .8, graphite, 12), 0, .028, -.322); hinge.rotation.z = Math.PI / 2; g.add(hinge);
    const lid = new THREE.Group(); lid.position.set(0, .028, -.325); lid.rotation.x = -.26; g.add(lid);
    lid.add(at(rbox(.95, .62, .016, .03, alu, .004), 0, .31, -.008), at(new THREE.Mesh(new THREE.PlaneGeometry(.92, .59), bezel), 0, .31, .0005));
    s.mesh.position.set(0, .315, .002); lid.add(s.mesh); return { h: .48 };
  }, .84, .52, [0, .3, -.05, 1.1, .75, .8]);
  mkDevice('tablet', '平板', .6, -.15, (g, s) => {
    const p = new THREE.Group(); p.position.set(0, .015, .02); p.rotation.x = -.34; g.add(p);
    p.add(at(rbox(.8, .56, .02, .045, graphite, .005), 0, .28, -.01), at(new THREE.Mesh(new THREE.PlaneGeometry(.77, .53), bezel), 0, .28, .0006));
    s.mesh.position.set(0, .28, .0015); p.add(s.mesh);
    const back = at(rbox(.5, .4, .012, .02, std(0x46505e, { roughness: .7 })), 0, .2, -.17); back.rotation.x = .55; g.add(back);
    g.add(at(slab(.82, .06, .03, .015, std(0x46505e, { roughness: .7 })), 0, .015, .02)); return { h: .42 };
  }, .72, .48, [0, .27, -.05, .95, .65, .55]);
  mkDevice('phone', '手机', 1.25, 0, (g, s) => {
    g.add(at(slab(.26, .2, .03, .02, std(0x46505e, { roughness: .7 })), 0, .015, .02));
    const p = new THREE.Group(); p.position.set(0, .03, 0); p.rotation.x = -.3; g.add(p);
    p.add(at(rbox(.34, .68, .028, .06, bezel, .006), 0, .34, -.004), at(rbox(.12, .12, .01, .03, graphite, .003), -.08, .58, -.022));
    s.mesh.position.set(0, .34, .0112); p.add(s.mesh); return { h: .38 };
  }, .3, .62, [0, .36, 0, .45, .8, .4]);
  /* 音箱: rounded body, fabric grille, LED ring cap */
  {
    const g = new THREE.Group(); g.position.set(1.8, devY, -.32); desk.add(g);
    g.add(lathe([[0, 0], [.17, 0], [.19, .015], [.2, .05], [.2, .58], [.185, .62], [0, .62]], std(0xffffff, { map: TX.grille, roughness: .9 }), 40));
    g.add(at(cyl(.175, .175, .012, graphite, 40), 0, .624, 0));
    const ledRingM = std(0x222630, { emissive: 0xc08cff, emissiveIntensity: 0 }); const ledRing = at(new THREE.Mesh(new THREE.TorusGeometry(.12, .008, 8, 40), ledRingM), 0, .632, 0); ledRing.rotation.x = Math.PI / 2; g.add(ledRing);
    const wooferMat = new THREE.MeshBasicMaterial({ color: 0x15171c });
    const woofer = at(new THREE.Mesh(new THREE.CircleGeometry(.1, 32), wooferMat), 0, .3, .203); g.add(woofer);
    const wRing = at(new THREE.Mesh(new THREE.RingGeometry(.1, .125, 32), new THREE.MeshBasicMaterial({ color: 0x2b2e36, side: THREE.DoubleSide })), 0, .3, .204); g.add(wRing);
    const rings = []; for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.RingGeometry(.9, 1, 40), new THREE.MeshBasicMaterial({ color: 0xc08cff, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); r.position.set(0, .3, .23); g.add(r); rings.push(r); }
    const t = { key: 'speaker', name: '音箱', group: g, state: false, kick: 0, lv: 0, ph: 0,
      apply(on) { this.state = on; this.kick = reduced ? 0 : 1; },
      update(dt) { this.kick = Math.max(0, this.kick - dt * 2.4); this.lv = damp(this.lv, this.state ? 1 : 0, 8, dt); this.ph += dt;
        const beat = this.lv * (.5 + .5 * Math.sin(this.ph * 9)); woofer.scale.setScalar(1 + beat * .12); wooferMat.color.setRGB(.08 + .45 * this.lv * (.4 + beat * .6), .09 + .2 * this.lv, .11 + .75 * this.lv * (.4 + beat * .6)); ledRingM.emissiveIntensity = this.lv * 2.2;
        rings.forEach((r, i) => { const p = ((this.ph * .75 + i / 3) % 1); r.scale.setScalar(.05 + p * .4); r.material.opacity = this.lv * (1 - p) * .9; });
        g.scale.setScalar(1 + Math.sin(this.kick * Math.PI) * .06); },
      pos() { return new THREE.Vector3(0, .45, .1).applyMatrix4(g.matrixWorld); } };
    things.speaker = t; addProxy('speaker', g, 0, .32, 0, .5, .7, .5);
  }

  /* ---- movable props: 魔方 / 茶杯 / 相框 ---- */
  { // 3x3x3 Rubik's cube: 27 bevelled cubies + glossy stickers
    const g = new THREE.Group(); desk.add(g); const S = .076, GAP = .0035, P = S + GAP;
    const cubieGeo = rboxGeo(S, S, S, .012, .006), plastic = std(0x111216, { roughness: .4 });
    const stG = new THREE.ShapeGeometry(rrShape(S * .8, S * .8, .01), 4); const stM = {}; for (const k in STICK) stM[k] = new THREE.MeshPhysicalMaterial({ color: STICK[k], roughness: .22, clearcoat: .8, clearcoatRoughness: .15 });
    const base = new THREE.Group(); base.position.y = P * 1.5 - GAP / 2; g.add(base); const top = new THREE.Group(); top.position.y = P * 1.5 - GAP / 2; g.add(top);
    const FACES = [['R', 1, 0, 0], ['L', -1, 0, 0], ['U', 0, 1, 0], ['D', 0, -1, 0], ['F', 0, 0, 1], ['B', 0, 0, -1]];
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      const c = new THREE.Group(); c.position.set(x * P, y * P, z * P); (y === 1 ? top : base).add(c); c.add(new THREE.Mesh(cubieGeo, plastic));
      for (const [f, nx, ny, nz] of FACES) { if ((nx && nx !== x) || (ny && ny !== y) || (nz && nz !== z)) continue; const st = new THREE.Mesh(stG, stM[f]); st.position.set(nx, ny, nz).multiplyScalar(S / 2 + .0009); st.lookAt(st.position.clone().multiplyScalar(2)); c.add(st); } }
    props.cube = { group: g, layer: top }; addProxy('cube', g, 0, .12, 0, .3, .26, .3);
  }
  { // ceramic teacup on a coaster with steam
    const g = new THREE.Group(); desk.add(g);
    g.add(at(cyl(.115, .115, .012, std(0xffffff, { map: TX.cork, roughness: .95 }), 40), 0, .006, 0));
    const cer = new THREE.MeshPhysicalMaterial({ color: 0xf3efe8, roughness: .18, clearcoat: 1, clearcoatRoughness: .08 });
    const body = lathe([[0, .012], [.062, .012], [.07, .018], [.074, .05], [.083, .12], [.087, .148], [.085, .152], [.079, .148], [.073, .12], [.064, .05], [.058, .026], [0, .026]], cer, 48); g.add(body);
    const band = at(new THREE.Mesh(new THREE.CylinderGeometry(.0805, .0785, .012, 48, 1, true), std(0x2f6f9a, { roughness: .3 })), 0, .1, 0); band.scale.setScalar(1.012); g.add(band);
    const handle = at(new THREE.Mesh(new THREE.TorusGeometry(.036, .009, 12, 24, Math.PI), cer), .082, .085, 0); handle.rotation.z = -Math.PI / 2; g.add(handle);
    const tea = at(new THREE.Mesh(new THREE.CircleGeometry(.074, 40), new THREE.MeshPhysicalMaterial({ color: 0x8a4a12, roughness: .05, clearcoat: 1 })), 0, .128, 0); tea.rotation.x = -Math.PI / 2; g.add(tea);
    const steam = []; for (let i = 0; i < 3; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.steam, transparent: true, opacity: 0, depthWrite: false })); s.scale.set(.09, .2, 1); s.position.set((i - 1) * .025, .25, 0); g.add(s); steam.push(s); }
    props.cup = { group: g, steam }; addProxy('cup', g, 0, .09, 0, .26, .22, .26);
  }
  { // photo frame: mitered walnut frame, artwork, glass, kickstand
    const g = new THREE.Group(); desk.add(g); const tilt = new THREE.Group(); tilt.position.y = .0; tilt.rotation.x = -.2; g.add(tilt);
    const wm = std(0xffffff, { map: TX.walnutFrame, roughness: .45 });
    tilt.add(at(new THREE.Mesh(frameGeo(.32, .4, .23, .31, .03, .007), wm), 0, .2, 0));
    tilt.add(at(new THREE.Mesh(new THREE.PlaneGeometry(.23, .31), std(0xffffff, { map: TX.art, roughness: .8 })), 0, .2, -.004));
    const gl = at(new THREE.Mesh(new THREE.PlaneGeometry(.23, .31), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: .14, roughness: .03 })), 0, .2, .006); gl.userData.noCast = true; tilt.add(gl);
    tilt.add(at(new THREE.Mesh(new THREE.BoxGeometry(.3, .38, .006), std(0x3a2a1e)), 0, .2, -.012));
    const ks = at(new THREE.Mesh(new THREE.BoxGeometry(.05, .3, .008), std(0x3a2a1e)), 0, .14, -.08); ks.rotation.x = .48; g.add(ks);
    props.frame = { group: g, tilt }; addProxy('frame', g, 0, .2, -.02, .36, .44, .22);
  }

  /* ---- v3.1 自由布景道具：极简机械摆钟 / 小盆栽 / 玻璃棱镜 ---- */
  { // 极简机械摆钟: walnut plinth, brushed-metal frame, CanvasTexture face, brass rod + swinging bob
    const g = new THREE.Group(); desk.add(g);
    const wood = std(0xffffff, { map: TX.walnut, roughness: .45 }), brushed = std(0xd2d5da, { map: TX.brushed, metalness: .9, roughness: .3 }), brassC = std(0xd4ad62, { metalness: 1, roughness: .22 }), ink = std(0x1b1d22, { roughness: .4 });
    g.add(at(slab(.27, .15, .03, .02, wood, .006), 0, .015, 0));
    for (const s of [-1, 1]) g.add(at(cyl(.012, .012, .012, brassC, 12), s * .1, .006, .05), at(cyl(.012, .012, .012, brassC, 12), s * .1, .006, -.05));
    g.add(at(new THREE.Mesh(frameGeo(.22, .44, .17, .39, .06, .006), brushed), 0, .25, 0));
    g.add(at(new THREE.Mesh(new THREE.BoxGeometry(.17, .39, .01), wood), 0, .25, -.022));
    g.add(at(new THREE.Mesh(new THREE.BoxGeometry(.24, .012, .07), brushed), 0, .476, 0));
    const face = at(new THREE.Mesh(new THREE.CircleGeometry(.07, 48), std(0xffffff, { map: TX.clockFace, roughness: .5 })), 0, .37, -.012); g.add(face);
    const bez = at(new THREE.Mesh(new THREE.TorusGeometry(.071, .006, 10, 48), brassC), 0, .37, -.011); g.add(bez);
    const hourHand = at(new THREE.Group(), 0, .37, -.008), minHand = at(new THREE.Group(), 0, .37, -.006); g.add(hourHand, minHand);
    hourHand.add(at(new THREE.Mesh(new THREE.BoxGeometry(.008, .045, .003), ink), 0, .018, 0)); minHand.add(at(new THREE.Mesh(new THREE.BoxGeometry(.005, .062, .003), ink), 0, .026, 0));
    g.add(at(cyl(.006, .006, .01, brassC, 12), 0, .37, -.004)); g.children[g.children.length - 1].rotation.x = Math.PI / 2;
    const pend = at(new THREE.Group(), 0, .29, -.008); g.add(pend);
    const rod = at(cyl(.003, .003, .16, brassC, 8), 0, -.08, 0); const bob = at(cyl(.028, .028, .008, brushed, 32), 0, -.165, 0); bob.rotation.x = Math.PI / 2; const bobRim = at(new THREE.Mesh(new THREE.TorusGeometry(.028, .003, 8, 32), brassC), 0, -.165, 0);
    pend.add(rod, bob, bobRim, at(cyl(.007, .007, .012, brassC, 12), 0, 0, 0)); pend.traverse((o) => { if (o.isMesh) o.userData.noCast = true; });
    props.clock = { group: g, pend, hourHand, minHand }; addProxy('clock', g, 0, .25, 0, .3, .5, .2);
  }
  { // 小盆栽: lathe terracotta pot + glazed saucer, soil, curved tube stems, glossy layered leaves
    const g = new THREE.Group(); desk.add(g);
    const terra = std(0xc46a45, { roughness: .78 }), glaze = new THREE.MeshPhysicalMaterial({ color: 0xe9e2d6, roughness: .25, clearcoat: .7 });
    g.add(lathe([[0, 0], [.088, 0], [.095, .006], [.093, .017], [.07, .019], [0, .019]], glaze, 40));
    g.add(lathe([[0, .017], [.05, .017], [.056, .022], [.067, .1], [.074, .108], [.08, .114], [.079, .126], [.07, .125], [.066, .116], [0, .116]], terra, 40));
    g.add(at(cyl(.064, .064, .006, std(0x3b2a1e, { roughness: 1, bumpMap: TX.plasterBump, bumpScale: 2 }), 32), 0, .113, 0));
    const stemM = std(0x4f7d33, { roughness: .6 }); const lm1 = new THREE.MeshPhysicalMaterial({ color: 0x2f8f4e, roughness: .35, clearcoat: .8, clearcoatRoughness: .2, side: THREE.DoubleSide }), lm2 = new THREE.MeshPhysicalMaterial({ color: 0x4caa62, roughness: .35, clearcoat: .8, clearcoatRoughness: .2, side: THREE.DoubleSide });
    const ls = new THREE.Shape(); ls.moveTo(0, 0); ls.bezierCurveTo(.032, .02, .036, .062, 0, .105); ls.bezierCurveTo(-.036, .062, -.032, .02, 0, 0);
    const leafGeo = new THREE.ShapeGeometry(ls, 10); { const p = leafGeo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, -Math.pow(x / .036, 2) * .012 + y * y * .6); } leafGeo.computeVertexNormals(); }
    _seed = 41; const LAY = [[6, .2, .07, .32], [5, .27, .045, .8], [3, .32, .02, 1.2]];
    LAY.forEach(([n, h, rad, el], li) => { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + li * .7 + rnd() * .4, hh = h + rnd() * .04, dx = Math.sin(a) * rad, dz = Math.cos(a) * rad;
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, .113, 0), new THREE.Vector3(dx * .25, .113 + (hh - .113) * .45, dz * .25), new THREE.Vector3(dx * .75, hh - .02, dz * .75), new THREE.Vector3(dx, hh, dz)]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, .0032, 5), stemM));
      const lg = at(new THREE.Group(), dx, hh, dz); lg.rotation.y = a; const lf = new THREE.Mesh(leafGeo, (i + li) % 2 ? lm1 : lm2); lf.rotation.x = Math.PI / 2 - el; const sc = .85 + rnd() * .4 - li * .12; lf.scale.setScalar(sc); lg.add(lf); g.add(lg); } });
    props.plant = { group: g }; addProxy('plant', g, 0, .2, 0, .26, .42, .26);
  }
  { // 玻璃棱镜: triangular physical glass with iridescence, spectral sheet inside, rainbow fan on the desk, stand pad
    const g = new THREE.Group(); desk.add(g);
    g.add(at(cyl(.075, .08, .014, std(0x2a2e36, { metalness: .6, roughness: .3 }), 40), 0, .007, 0), at(cyl(.068, .068, .003, std(0x3c4350, { roughness: 1 }), 40), 0, .0155, 0));
    const glassM = new THREE.MeshPhysicalMaterial({ color: 0xeaf7ff, metalness: 0, roughness: .03, transparent: true, opacity: .34, clearcoat: 1, clearcoatRoughness: .02, ior: 1.52, iridescence: 1, iridescenceIOR: 1.35, iridescenceThicknessRange: [200, 700], side: THREE.DoubleSide, depthWrite: false });
    const pr = at(new THREE.Mesh(new THREE.CylinderGeometry(.068, .068, .2, 3, 1), glassM), 0, .118, 0); pr.rotation.y = .4; pr.userData.noCast = true; pr.renderOrder = 2; g.add(pr);
    pr.add(new THREE.LineSegments(new THREE.EdgesGeometry(pr.geometry), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .75 })));
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(.08, .18), new THREE.MeshBasicMaterial({ map: TX.rainbow, transparent: true, opacity: .45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); sheet.rotation.y = .5; sheet.renderOrder = 3; pr.add(sheet);
    const fan = at(new THREE.Mesh(new THREE.PlaneGeometry(.38, .16), new THREE.MeshBasicMaterial({ map: TX.fan, transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false })), .2, .004, .03); fan.rotation.x = -Math.PI / 2; fan.rotation.z = -.25; g.add(fan);
    PBR_ONLY.push(sheet, fan); props.prism = { group: g, sheet, fan }; addProxy('prism', g, 0, .12, 0, .2, .26, .2);
  }
  for (const k in PROPS) { props[k].group.position.set(PROPS[k].home[0], devY, PROPS[k].home[1]); if (PROPS[k].extra) { props[k].group.visible = false; props[k].group.scale.setScalar(.001); } }

  // shadows + material registry
  const meshes = [];
  root.traverse((o) => { if (!o.isMesh || o.userData.proxy) return; if (o.material.isMeshBasicMaterial) return;
    o.castShadow = !o.userData.noCast; o.receiveShadow = true; o.userData.pbr = o.material; meshes.push(o); });
  floor.castShadow = false;

  const world = { scene, root, desk, things, props, proxies, screens, hemi, sun, wallMat, floorMat, skirtMat, meshes,
    theme() { const P = PALETTE[night ? 'night' : 'day']; hemi.color.setHex(P.hemi[0]); hemi.groundColor.setHex(P.hemi[1]); hemi.intensity = P.hemi[2]; sun.color.setHex(P.sun[0]); sun.intensity = P.sun[1];
      wallMat.color.setHex(isMirror ? (night ? 0x9fb0bc : 0xe2f0f2) : P.wall); floorMat.color.setHex(isMirror ? (night ? 0xa3aab4 : 0xeef6f6) : P.floor); scene.background = new THREE.Color(isMirror ? (night ? 0x0b1424 : 0xd5e6ea) : P.bg); },
    update(dt) { for (const k in things) things[k].update(dt); } };
  world.theme(); return world;
}

const real = buildWorld(false);
const mirror = buildWorld(true);
const mirrorNames = Object.keys(mirror.things);
real.proxies.forEach((p) => { p.visible = false; }); // pick proxies only matter inside the mirror

/* ---------- mirror assemblies (落地大镜 / 桌面梳妆镜 / 双面折角镜), glass shows a render target ---------- */
const rt = new THREE.WebGLRenderTarget(800, 500, { samples: 4 });
const mcam = new THREE.PerspectiveCamera(55, 1.6, .3, 60);
const glassMat = new THREE.MeshBasicMaterial({ map: rt.texture });
const rimMats = [];
const walnutM = std(0xffffff, { map: TX.walnutFrame, roughness: .42 }), brassM = std(0xd2a85c, { metalness: 1, roughness: .25 }), whiteM = std(0xf1f1ef, { roughness: .3, metalness: .1 }), chromeM = std(0xdfe3e8, { metalness: 1, roughness: .15 });
function rimFor(mesh) { const m = new THREE.LineBasicMaterial({ color: 0x7fe8ff, transparent: true, opacity: .55 }); rimMats.push(m); const l = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), m); l.position.z = .004; mesh.add(l); }
function glassPlane(u0, u1) { const geo = new THREE.PlaneGeometry(1, 1); if (u0 !== 0 || u1 !== 1) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, u0 + uv.getX(i) * (u1 - u0)); } const m = new THREE.Mesh(geo, glassMat); rimFor(m); return m; }
const MIRRORS = {};
{ // 落地大镜
  const A = new THREE.Group(); A.position.set(-3.15, 0, -2.6); A.rotation.y = .45; real.root.add(A);
  const panel = new THREE.Group(); panel.rotation.x = -.05; A.add(panel); const W = 1.5, H = 2.9, CY = 1.9;
  const glass = at(glassPlane(0, 1), 0, CY, .0); glass.scale.set(W, H, 1); panel.add(glass);
  panel.add(at(new THREE.Mesh(frameGeo(W + .2, H + .2, W, H, .09, .015), walnutM), 0, CY, -.01), at(new THREE.Mesh(frameGeo(W + .03, H + .03, W, H, .03, .004), brassM), 0, CY, .03));
  panel.add(at(new THREE.Mesh(new THREE.BoxGeometry(W + .1, H + .1, .02), std(0x2a2420)), 0, CY, -.05));
  for (const s of [-1, 1]) { A.add(at(rbox(.12, .06, .5, .02, walnutM), s * .62, .03, .0)); }
  const legP = new THREE.Group(); legP.position.set(0, 3.0, -.07); legP.rotation.x = .34; A.add(legP);
  legP.add(at(rbox(.07, 3.2, .05, .015, walnutM), 0, -1.6, 0)); const hg = at(cyl(.025, .025, .12, brassM, 16), 0, 0, 0); hg.rotation.z = Math.PI / 2; legP.add(hg);
  MIRRORS.floor = { name: '落地大镜', group: A, surfaces: [{ mesh: glass, u0: 0, u1: 1 }], aspect: W / H, w: W, h: H, mview: { w: 4.6, tgt: [0, 2.2, -1.9] } };
}
{ // 桌面梳妆镜 (on the desk, oval, LED ring, adjustable pedestal)
  const A = new THREE.Group(); A.position.set(0, devY, DESK_Z - .5); real.root.add(A); const W = 1.5, H = 1.1, CY = 1.0;
  A.add(lathe([[0, 0], [.15, 0], [.16, .015], [.14, .035], [.05, .045], [0, .045]], chromeM, 40));
  A.add(at(cyl(.016, .016, .5, chromeM, 16), 0, .29, 0), at(cyl(.024, .024, .06, chromeM, 16), 0, .4, 0), at(cyl(.012, .012, .3, chromeM, 12), 0, .6, 0));
  const knob = at(cyl(.03, .03, .03, brassM, 20), 0, .4, .03); knob.rotation.x = Math.PI / 2; A.add(knob);
  const head = new THREE.Group(); head.position.set(0, CY, 0); head.rotation.x = -.07; A.add(head);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(.5, 64), glassMat); glass.scale.set(W, H, 1); rimFor(glass); head.add(glass);
  const fr = new THREE.Mesh(new THREE.TorusGeometry(.5, .028, 14, 96), whiteM); fr.scale.set(W * 1.02, H * 1.03, 1); head.add(fr);
  const ledM = std(0xffffff, { emissive: 0xfff1d6, emissiveIntensity: 1.4, roughness: .3 }); const led = new THREE.Mesh(new THREE.TorusGeometry(.5, .008, 8, 96), ledM); led.position.z = .022; led.scale.set(W * .985, H * .98, 1); head.add(led);
  head.add(at(new THREE.Mesh(new THREE.CircleGeometry(.5, 64), whiteM), 0, 0, -.03)); head.children[head.children.length - 1].scale.set(W * 1.02, H * 1.03, 1); head.children[head.children.length - 1].rotation.y = Math.PI;
  const yoke = at(new THREE.Mesh(new THREE.TorusGeometry(.13, .012, 8, 24, Math.PI), chromeM), 0, CY - H / 2 - .08, -.02); yoke.rotation.z = Math.PI; A.add(yoke);
  const ringLight = new THREE.PointLight(0xfff1d6, .6, 3, 2); ringLight.position.set(0, CY, .35); A.add(ringLight);
  MIRRORS.vanity = { name: '桌面梳妆镜', group: A, surfaces: [{ mesh: glass, u0: 0, u1: 1 }], aspect: W / H, w: W, h: H, led: ledM, mview: { w: 4.6, tgt: [0, 1.4, -1.9] } };
}
{ // 双面折角镜 (bi-fold, brass hinges, symmetric angled panels)
  const A = new THREE.Group(); A.position.set(0, 2.15, -3.32); real.root.add(A); const PW = 2.0, H = 1.9, TH = .3; const surfaces = [];
  for (const s of [-1, 1]) { const piv = new THREE.Group(); piv.rotation.y = -s * TH; A.add(piv);
    const glass = at(glassPlane(s < 0 ? 0 : .5, s < 0 ? .5 : 1), s * (PW / 2 + .03), 0, 0); glass.scale.set(PW, H, 1); piv.add(glass);
    piv.add(at(new THREE.Mesh(frameGeo(PW + .14, H + .14, PW, H, .07, .012), walnutM), s * (PW / 2 + .03), 0, -.01), at(new THREE.Mesh(new THREE.BoxGeometry(PW + .08, H + .08, .02), std(0x2a2420)), s * (PW / 2 + .03), 0, -.045));
    surfaces.push({ mesh: glass, u0: s < 0 ? 0 : .5, u1: s < 0 ? .5 : 1 }); }
  for (const y of [-.7, 0, .7]) { A.add(at(cyl(.028, .028, .22, brassM, 20), 0, y, .0)); A.add(at(new THREE.Mesh(new THREE.SphereGeometry(.03, 12, 8), brassM), 0, y + .12, 0)); }
  MIRRORS.bifold = { name: '双面折角镜', group: A, surfaces, aspect: (PW * 2) / H, w: PW * 2 + .2, h: H, mview: { w: 6.8, tgt: [0, 2.15, -2.2] } };
}
const assemblyMeshes = [];
for (const k in MIRRORS) { MIRRORS[k].group.traverse((o) => { if (o.isMesh && o.material !== glassMat && !o.material.isMeshBasicMaterial) { o.castShadow = true; o.receiveShadow = true; o.userData.pbr = o.material; assemblyMeshes.push(o); } }); MIRRORS[k].group.visible = false; }
let mtype = 'bifold', active = MIRRORS[mtype];
const mirrorLight = new THREE.PointLight(0x7fe8ff, .8, 6, 2); real.scene.add(mirrorLight);
function applyMirrorType(k) {
  active = MIRRORS[k]; mtype = k; for (const x in MIRRORS) MIRRORS[x].group.visible = x === k;
  const a = active.aspect, long = isTouch ? 720 : 900; rt.setSize(a >= 1 ? long : Math.round(long * a), a >= 1 ? Math.round(long / a) : long);
  mcam.aspect = a; const vw = active.mview.w, vh = vw / a; const d = (vh / 2) / Math.tan(THREE.MathUtils.degToRad(mcam.fov / 2));
  const t = new THREE.Vector3().fromArray(active.mview.tgt); mcam.position.set(t.x, t.y + .15, t.z + d); mcam.lookAt(t); mcam.updateProjectionMatrix(); mcam.updateMatrixWorld();
  real.root.updateMatrixWorld(true); const c = glassCenter(); mirrorLight.position.copy(c).add(glassNormal().multiplyScalar(.8)); shadowDirty = 4;
}
function glassCenter() { const s = active.surfaces; const v = new THREE.Vector3(); for (const x of s) v.add(x.mesh.getWorldPosition(new THREE.Vector3())); return v.divideScalar(s.length); }
function glassNormal() { const q = active.group.getWorldQuaternion(new THREE.Quaternion()); return new THREE.Vector3(0, 0, 1).applyQuaternion(q); }
// where a mirror-world point appears on the glass (real-room coordinates)
function glassPoint(p) {
  const n = p.clone().project(mcam); const u = clamp((n.x + 1) / 2, .02, .98), v = clamp((n.y + 1) / 2, .03, .97);
  const s = active.surfaces.find((x) => u >= x.u0 && u <= x.u1) || active.surfaces[0];
  return s.mesh.localToWorld(new THREE.Vector3((u - s.u0) / (s.u1 - s.u0) - .5, v - .5, .02));
}
function mirrorPointWorld(thing) { return glassPoint(thing.pos()); }
applyMirrorType(mtype);
real.root.updateMatrixWorld(true); mirror.root.updateMatrixWorld(true);

/* ---------- material modes: PBR / 白模 / 线框 ---------- */
const CLAY = new THREE.MeshStandardMaterial({ color: 0xe6e2dc, roughness: .88, metalness: 0 });
const WIRE = new THREE.MeshStandardMaterial({ color: 0x2a8fb0, emissive: 0x0b3946, roughness: .6, wireframe: true });
let matMode = 'pbr';
const allModelMeshes = () => real.meshes.concat(mirror.meshes, assemblyMeshes);
function applyMat(mode) { matMode = mode; const m = mode === 'clay' ? CLAY : mode === 'wire' ? WIRE : null; for (const o of allModelMeshes()) o.material = m || o.userData.pbr; for (const o of PBR_ONLY) o.visible = mode === 'pbr'; }

/* ---------- main camera & controls ---------- */
const camera = new THREE.PerspectiveCamera(45, 1, .1, 80);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = !reduced; controls.dampingFactor = .08; controls.enablePan = false;
controls.minPolarAngle = .5; controls.maxPolarAngle = 1.62; controls.minAzimuthAngle = -1.05; controls.maxAzimuthAngle = 1.05;
controls.rotateSpeed = .6; controls.zoomSpeed = .7;
const camL = new THREE.PerspectiveCamera(42, 1, .1, 60), camR = new THREE.PerspectiveCamera(42, 1, .1, 60);
let home = { pos: new THREE.Vector3(), tgt: new THREE.Vector3(0, 1.9, -2.2), fov: 45 };
function layout() {
  const w = innerWidth, h = innerHeight, a = w / h; renderer.setSize(w, h, false);
  camera.aspect = a;
  const portrait = a < .9;
  const need = portrait ? 8.2 : 10.4;
  camera.fov = portrait ? 58 : 45;
  const halfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  let d = need / (2 * halfV * Math.min(a, 1.9));
  d = clamp(d, 6, 16);
  home.tgt.set(0, portrait ? 0.9 : 1.55, -2.2);
  home.pos.set(0, portrait ? 2.9 : 3.0, -2.2 + d);
  controls.minDistance = 1.2; controls.maxDistance = Math.max(d * 1.12, 16);
  camera.updateProjectionMatrix();
}
layout(); addEventListener('resize', layout);
camera.position.set(-6.5, 6.2, home.pos.z + 5); controls.target.copy(home.tgt); controls.enabled = false;
let intro = { t: 0, dur: reduced ? .01 : 3.4, active: true, from: camera.position.clone() };
function endIntro() { intro.active = false; camera.position.copy(home.pos); controls.target.copy(home.tgt); controls.enabled = !split; controls.update(); }
let flyTo = null;
function fly(pos, tgt, dur = .9) { flyTo = { t: 0, dur: reduced ? .01 : dur, p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: tgt.clone() }; }
/* ---------- state, caption, pulses ---------- */
const recv = { phone: true, laptop: true, tablet: true };
const NAMES = { lamp: '台灯', curtain: '窗帘', ac: '空调', phone: '手机', laptop: '电脑', tablet: '平板', speaker: '音箱' };
const DEVS = ['phone', 'laptop', 'tablet'];
const ACT = { lamp: ['亮了', '灭了'], ac: ['开了（用风向光带表示）', '关了'], curtain: ['拉开了', '合上了'], speaker: ['响起来了（用光环表示）', '停了'], phone: ['屏幕亮了', '屏幕熄了'], laptop: ['屏幕亮了', '屏幕熄了'], tablet: ['屏幕亮了', '屏幕熄了'] };
const capEl = $('#caption'), stepEls = [...document.querySelectorAll('.steps i')];
function caption(html, step) { capEl.innerHTML = html; restart(capEl, 'flash'); stepEls.forEach((e, i) => e.classList.toggle('on', i < step)); }
const timers = []; const later = (ms, fn) => timers.push({ t: ms / 1000, fn });
const pulses = [];
const pulseSprites = []; for (let i = 0; i < 4 * 9; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x9ff3ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })); s.renderOrder = 10; s.visible = false; real.scene.add(s); pulseSprites.push(s); }
const rings = []; for (let i = 0; i < 28; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })); s.renderOrder = 12; s.visible = false; real.scene.add(s); rings.push({ s, t: 0, dur: 1, size: 1, delay: 0, on: false }); }
function spawnRing(pos, color, size, dur = .8, delay = 0) { const r = rings.find((x) => !x.on); if (!r) return; Object.assign(r, { t: 0, dur: reduced ? Math.min(dur, .55) : dur, size, delay: reduced ? 0 : delay, on: true }); r.s.position.copy(pos); r.s.material.color.setHex(color); r.s.material.opacity = 0; r.s.visible = true; r.s.scale.setScalar(.01); }
function updateRings(dt) { for (const r of rings) { if (!r.on) continue; if (r.delay > 0) { r.delay -= dt; continue; } r.t += dt / r.dur; const T = Math.min(r.t, 1); const k = reduced ? .75 : .15 + .85 * (1 - Math.pow(1 - T, 3)); r.s.scale.setScalar(r.size * k); r.s.material.opacity = reduced ? (1 - T * T) * .9 : (1 - T) * .95 * Math.min(1, T * 12 + .3); if (T >= 1) { r.on = false; r.s.visible = false; r.s.material.opacity = 0; } } }
const beams = []; for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: beamTex, color: 0x9ff3ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide })); m.renderOrder = 9; m.visible = false; m.frustumCulled = false; real.scene.add(m); beams.push({ m, used: false }); }
const _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3(), _bm = new THREE.Matrix4(), _bmid = new THREE.Vector3();
function placeBeam(mesh, a, b, w) { _bx.subVectors(b, a); const len = _bx.length(); if (len < .02) { mesh.visible = false; return; } _bx.divideScalar(len); _bmid.addVectors(a, b).multiplyScalar(.5); _bz.subVectors(camera.position, _bmid).normalize(); _by.crossVectors(_bz, _bx).normalize(); _bz.crossVectors(_bx, _by); _bm.makeBasis(_bx, _by, _bz); mesh.quaternion.setFromRotationMatrix(_bm); mesh.position.copy(_bmid); mesh.scale.set(len, w, 1); mesh.visible = true; }
function spawnPulse(from, to, color, dieAt, done) {
  const free = []; for (const s of pulseSprites) if (!s.userData.used) { free.push(s); if (free.length === 9) break; }
  if (free.length < 9) { done && done(); return; }
  free.forEach((s) => { s.userData.used = true; s.visible = true; s.material.color.setHex(color); });
  const mid = from.clone().add(to).multiplyScalar(.5).add(new THREE.Vector3(0, .5, 2.3));
  const bm = beams.find((b) => !b.used); if (bm) { bm.used = true; bm.m.material.color.setHex(color); bm.m.material.opacity = 0; stats.beams++; }
  pulses.push({ from, to, mid, sprites: free, beam: bm, t: 0, dur: (dieAt < 1 ? .55 : .95) * (reduced ? .6 : 1), dieAt, done });
}
function bez(a, m, b, t, out) { const u = 1 - t; return out.set(u * u * a.x + 2 * u * t * m.x + t * t * b.x, u * u * a.y + 2 * u * t * m.y + t * t * b.y, u * u * a.z + 2 * u * t * m.z + t * t * b.z); }
const _v = new THREE.Vector3();
function updatePulses(dt) {
  for (let i = pulses.length - 1; i >= 0; i--) {
    const p = pulses[i]; p.t += dt / p.dur; const T = Math.min(p.t, 1);
    p.sprites.forEach((s, k) => { const tt = clamp(T * p.dieAt - k * .035, 0, 1); bez(p.from, p.mid, p.to, ease(tt) * 1, _v); s.position.copy(_v);
      const sz = (k === 0 ? .55 : .42 * (1 - k / 11)); const fade = p.dieAt < 1 ? clamp(1 - (T - .55) / .45, 0, 1) : 1;
      s.scale.setScalar(sz * (isTouch ? 1.15 : 1)); s.material.opacity = (k === 0 ? 1 : .75 * (1 - k / 10)) * fade * (T < .05 ? T / .05 : 1) * (T > .96 && p.dieAt >= 1 ? 0 : 1); });
    if (p.beam) { const fade = p.dieAt < 1 ? clamp(1 - (T - .55) / .45, 0, 1) : (T > .85 ? clamp((1 - T) / .15, 0, 1) : 1); placeBeam(p.beam.m, p.from, p.sprites[0].position, .07); p.beam.m.material.opacity = .85 * fade * (T < .05 ? T / .05 : 1); }
    if (p.t >= 1) { p.sprites.forEach((s) => { s.visible = false; s.userData.used = false; s.material.opacity = 0; }); if (p.beam) { p.beam.used = false; p.beam.m.visible = false; } pulses.splice(i, 1); p.done && p.done(); }
  }
}
let busy = {};
const dimEl = $('#dim'), dimV = $('#dimv');
function syncDim() { const v = Math.round(mirror.things.lamp.level * 100); dimEl.value = v; dimV.textContent = v + '%'; }
/* ---- feedback state: per-device status, toast, rings ---- */
const SZ = { lamp: 1.5, curtain: 2.4, ac: 1.8, phone: .9, laptop: 1.3, tablet: 1.1, speaker: 1.1 };
const devSt = { phone: 'idle', laptop: 'idle', tablet: 'idle' };
const ST_TXT = { syncing: '同步中', done: '已同步', skip: '已跳过' };
const stats = { ringMirror: 0, ringReal: 0, beams: 0, drags: 0, twists: 0, snaps: 0, mirrorSwitches: 0, matSwitches: 0, splitFrames: 0, adds: 0, removes: 0, recEvents: 0, playLoops: 0, replayed: 0 };
const mflash = {};
function restart(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
function paintSt(k) { const p = document.querySelector('.pill[data-pill=' + k + ']'); const st = devSt[k]; p.dataset.st = (st === 'idle' && !recv[k]) ? 'off' : st; p.querySelector('b').textContent = st === 'idle' ? (recv[k] ? '待命' : '未勾选') : ST_TXT[st]; return p; }
function setSt(k, st) { devSt[k] = st; const p = paintSt(k); if (st !== 'idle') restart(p, 'flash'); if (st === 'syncing' || st === 'done') restart(document.querySelector('.chip[data-dev=' + k + ']'), 'pulse'); }
function refreshIdle() { for (const k of DEVS) if (devSt[k] === 'idle') paintSt(k); }
const toastEl = $('#toast'); let toastT = 0;
function toast(msg, ms = 3200) { toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), ms); }
const RCOL = { lamp: 0xffd27a, speaker: 0xd2a6ff };
function realRing(k) { const p = real.things[k].pos(); const c = RCOL[k] || 0x9ff3ff; spawnRing(p, c, SZ[k], .8); spawnRing(p, 0xffffff, SZ[k] * 1.7, .95, .14); stats.ringReal++; }
function trigger(key, uv, opts = {}) {
  if ((busy[key] && !opts.force) || !mirror.things[key]) return false; busy[key] = true; hintOn = false;
  const m = mirror.things[key], r = real.things[key]; const isDev = DEVS.includes(key);
  let level = null, next;
  if (key === 'lamp') { level = opts.level != null ? opts.level : (opts.to != null ? (opts.to ? 1 : 0) : (m.state ? 0 : 1)); next = level > 0; }
  else next = opts.to != null ? opts.to : !m.state;
  const nm = NAMES[key]; const act = (key === 'lamp' && level > 0 && level < 1) ? '亮度调到 ' + Math.round(level * 100) + '%' : ACT[key][next ? 0 : 1];
  const sel = Object.keys(recv).filter((k) => recv[k]);
  const selTxt = sel.length ? sel.map((k) => NAMES[k]).join('、') : '无';
  const receivesSelf = !isDev || recv[key];
  recPush({ type: 'trigger', key, uv: uv ? [uv.x, uv.y] : null, o: key === 'lamp' ? { level } : { to: next } });
  // immediate feedback: per-device status + mirror-side ripple/highlight
  for (const k of DEVS) setSt(k, recv[k] ? 'syncing' : 'skip');
  const from = mirrorPointWorld(m);
  const pt = opts.pt || from; const mz = Math.min(1.3, SZ[key] * .75);
  spawnRing(pt, 0xbff6ff, mz, .75); spawnRing(pt, 0xffffff, mz * 1.8, .9, .16); stats.ringMirror++; mflash[key] = 1;
  caption('① 镜子里的' + nm + '先' + (isDev ? '被点了一下，' : '') + act + '<small>现实里的' + nm + '还没动</small>', 1);
  m.apply(next, uv, level); if (key === 'lamp') syncDim();
  later(550, () => caption('② 光脉冲从镜面传出，飞向现实<small>' + (isDev ? (receivesSelf ? '同步到：' + selTxt : nm + '没有被选中，脉冲半路消散') : '同步目标：现实中的' + nm + '；设备屏幕：' + selTxt) + '</small>', 2));
  let pending = 0;
  const finish = () => { if (--pending === 0) {
    const verb = act.replace(/（.*?）/g, '');
    toast('镜中' + nm + (isDev && receivesSelf ? '' : '') + verb + (receivesSelf ? ' → 现实' + nm + '已同步（' + (sel.length ? selTxt : '没有选中设备') + '）' : ' → 现实' + nm + '未同步（未勾选）' + (sel.length ? '，已同步：' + selTxt : '')));
    later(900, () => { busy[key] = false; }); } };
  const fire = () => {
    if (receivesSelf) {
      pending++; spawnPulse(from, r.pos(), isDev ? 0x9ff3ff : (key === 'lamp' ? 0xffd27a : key === 'speaker' ? 0xd2a6ff : 0x9fe4ff), 1, () => {
        r.apply(next, uv, level); realRing(key); if (isDev) setSt(key, 'done');
        caption('③ 现实里的' + nm + (isDev ? '也被点了同一个位置，' : '') + act + '<small>' + (isDev ? '已同步到：' + selTxt : '设备屏幕同步到：' + selTxt) + ((!isDev && !sel.length) ? '（没有选中设备）' : '') + ' · 概念示意</small>', 3); finish(); });
    } else {
      pending++; spawnPulse(from, r.pos(), 0xff8d8d, .42, () => { caption('③ 没有送达：现实里的' + nm + '没有被选中，保持原样<small>镜子里和现实暂时不一致，这是演示用的</small>', 3); finish(); });
    }
    for (const k of sel) { if (k === key) continue; const dv = real.things[k]; pending++;
      spawnPulse(from, dv.pos(), 0x9ff3ff, 1, () => {
        if (isDev) dv.tap(uv); else { const L = dv.screen.T; if (key === 'lamp') L.lamp = level; if (key === 'curtain') L.curtain = next ? 1 : 0; if (key === 'speaker') L.speaker = next ? 1 : 0; if (key === 'ac') L.ac = next ? 1 : 0; dv.screen.ripple(.5, .5); dv.kick = reduced ? 0 : .8; }
        realRing(k); setSt(k, 'done'); finish(); }); }
    if (pending === 0) busy[key] = false;
  };
  later(620, fire);
  return true;
}


/* ---------- picking (works through the glass, and directly in split-screen) ---------- */
let split = false;
const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
function splitRects() { // CSS px rects {x,y,w,h} (y from top) for mirror (a) and real (b)
  const W = innerWidth, H = innerHeight;
  if (W / H >= .9) return { a: { x: 0, y: 0, w: Math.floor(W / 2), h: H }, b: { x: Math.floor(W / 2), y: 0, w: W - Math.floor(W / 2), h: H }, portrait: false };
  const pt = Math.max(220, document.querySelector('.panel').getBoundingClientRect().top); const mid = Math.round(pt / 2);
  return { a: { x: 0, y: 0, w: W, h: mid }, b: { x: 0, y: mid, w: W, h: pt - mid }, portrait: true };
}
function viewAt(cx, cy) {
  const r = canvas.getBoundingClientRect(); const x = cx - r.left, y = cy - r.top;
  if (!split) return { kind: 'main', cam: camera, ndc: new THREE.Vector2(x / r.width * 2 - 1, -(y / r.height) * 2 + 1) };
  const S = splitRects(); for (const [kind, R, cam] of [['L', S.a, camL], ['R', S.b, camR]]) if (x >= R.x && x < R.x + R.w && y >= R.y && y < R.y + R.h) return { kind, cam, ndc: new THREE.Vector2((x - R.x) / R.w * 2 - 1, -((y - R.y) / R.h) * 2 + 1) };
  return null;
}
function mirrorRayAt(cx, cy) { // returns raycaster set up inside the mirror world
  const v = viewAt(cx, cy); if (!v) return null;
  ray.setFromCamera(v.ndc, v.cam); if (v.kind === 'L') return { pt: null };
  const hit = ray.intersectObjects(active.surfaces.map((s) => s.mesh), false)[0]; if (!hit || !hit.uv) return null;
  ray.setFromCamera(new THREE.Vector2(hit.uv.x * 2 - 1, hit.uv.y * 2 - 1), mcam); return { pt: hit.point.clone() };
}
function pickMirror(clientX, clientY) {
  const r0 = mirrorRayAt(clientX, clientY); if (!r0) return null;
  const hits = ray.intersectObjects(mirror.proxies, false).filter((x) => { const s = PS[x.object.userData.key]; return !s || (s.on && !s.toggling); }); if (!hits.length) return null;
  let h = hits[0]; const seen = new Set();
  if (hits.some((x) => PROPS[x.object.userData.key]) && hits.some((x) => !PROPS[x.object.userData.key])) { let bd = Infinity; // proxies overlap: let the real geometry decide
    for (const x of hits) { const key = x.object.userData.key; if (seen.has(key)) continue; seen.add(key);
      const geo = []; x.object.parent.traverse((o) => { if (o.isMesh && !o.userData.proxy && !(o.parent && o.parent.userData.proxy)) geo.push(o); });
      const g = ray.intersectObjects(geo, false)[0]; if (g && g.distance < bd) { bd = g.distance; h = x; } } }
  const key = h.object.userData.key; let uv = new THREE.Vector2(.5, .5);
  if (mirror.things[key] && mirror.things[key].screen) { const sm = mirror.things[key].screen.mesh; const hs = ray.intersectObject(sm, false)[0]; if (hs && hs.uv) uv = hs.uv.clone(); else uv = new THREE.Vector2(.5 + (Math.random() - .5) * .3, .5 + (Math.random() - .5) * .3); }
  return { key, uv, pt: r0.pt || mirrorPointWorld(mirror.things[key] || { pos: () => mirror.props[key].group.getWorldPosition(new THREE.Vector3()) }) };
}

/* ---------- movable props: drag / rotate, dashed trajectory, spring snap ---------- */
const PS = {}; for (const k in PROPS) { const [x, z] = PROPS[k].home; PS[k] = { mx: x, mz: z, tx: x, tz: z, lx: x, lz: z, rx: x, rz: z, vx: 0, vz: 0, mAng: 0, tAng: 0, rAng: 0, vAng: 0, lift: 0, dragging: false, releasing: false, rel: null, overshoot: 0, moves: 0, twists: 0, trail: [], on: !PROPS[k].extra, ms: PROPS[k].extra ? 0 : 1, rs: PROPS[k].extra ? 0 : 1, mT: PROPS[k].extra ? 0 : 1, rT: PROPS[k].extra ? 0 : 1, toggling: false, toggleSeq: 0 }; }
const GRID = .15;
function freeCell(k, x, z, avoidCurrent, from) { // from=[x,z] drag start: skip the start cell and don't snap backwards once the drag is meaningful
  const r = PROPS[k].r; let best = null, bd = 1e9; const dvx = from ? x - from[0] : 0, dvz = from ? z - from[1] : 0; const far = from && Math.hypot(dvx, dvz) > .1;
  for (let i = -13; i <= 13; i++) for (let j = -3; j <= 3; j++) { const cx = i * GRID, cz = j * GRID;
    if (Math.abs(cx) > 2.0 || Math.abs(cz) > .47) continue;
    if (FOOT.some(([fx, fz, fw, fd]) => Math.abs(cx - fx) < fw + r && Math.abs(cz - fz) < fd + r)) continue;
    if (Object.keys(PS).some((o) => o !== k && PS[o].on !== false && Math.abs(cx - PS[o].tx) < r + PROPS[o].r && Math.abs(cz - PS[o].tz) < r + PROPS[o].r)) continue;
    if (avoidCurrent && Math.hypot(cx - PS[k].tx, cz - PS[k].tz) < .05) continue;
    if (far && Math.hypot(cx - from[0], cz - from[1]) < .05) continue;
    const d = Math.hypot(cx - x, cz - z) + (far && (cx - from[0]) * dvx + (cz - from[1]) * dvz < 0 ? .6 : 0); if (d < bd) { bd = d; best = [cx, cz]; } }
  return best || [PS[k].tx, PS[k].tz];
}
const propBusy = (k) => PS[k].dragging || PS[k].releasing || PS[k].toggling || !!demo && demo.k === k;
const anyPropBusy = () => Object.keys(PS).some(propBusy);
// dashed link (real room): glass point -> real prop; snap marker on the real desk
const LINK_N = 32;
const linkGeo = new THREE.BufferGeometry(); linkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LINK_N * 3), 3));
const linkMat = new THREE.LineDashedMaterial({ color: 0x7fe8ff, dashSize: .09, gapSize: .06, transparent: true, opacity: 0, depthTest: false });
const link = new THREE.Line(linkGeo, linkMat); link.renderOrder = 11; link.frustumCulled = false; link.visible = false; real.scene.add(link);
const trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(96 * 3), 3)); trailGeo.setDrawRange(0, 0);
const trailMat = new THREE.LineDashedMaterial({ color: 0xffb454, dashSize: .05, gapSize: .035, transparent: true, opacity: 0, depthTest: false });
const trail = new THREE.Line(trailGeo, trailMat); trail.renderOrder = 11; trail.frustumCulled = false; mirror.desk.add(trail);
const mkMarker = (color) => { const g = new THREE.Group(); const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(.15, .18, 48), mat); ring.rotation.x = -Math.PI / 2; g.add(ring);
  for (const r of [0, Math.PI / 2]) { const bar = new THREE.Mesh(new THREE.PlaneGeometry(.26, .012), mat); bar.rotation.set(-Math.PI / 2, 0, r); g.add(bar); }
  g.userData.mat = mat; g.renderOrder = 10; g.position.y = devY + .004; return g; };
const marker = mkMarker(0x7fe8ff); real.desk.add(marker); const mMarker = mkMarker(0xffb454); mirror.desk.add(mMarker);
let fx = { link: 0, linkKey: null }; let demo = null; let drag = null;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Vector3(), _q = new THREE.Vector3();
function propWorld(w, k) { return w.props[k].group.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, .12, 0)); }
function startMove(k, how) { const s = PS[k]; s.dragging = true; s.releasing = false; s.dragFrom = [s.tx, s.tz]; s.trail = [[s.mx, s.mz]]; fx.linkKey = k; fx.link = 1; s.moves++; stats.drags++; recPush({ type: 'start', k, x: s.mx, z: s.mz });
  for (const d of DEVS) setSt(d, recv[d] ? 'syncing' : 'skip');
  caption('① 镜子里的' + PROPS[k].name + '正在被' + how + '<small>虚线把镜中位置连到现实；圆环是现实桌面上将要吸附的格位</small>', 1); shadowDirty = 2; }
function moveTo(k, x, z) { const s = PS[k]; s.mx = clamp(x, -2.0, 2.0); s.mz = clamp(z, -.5, .5); const last = s.trail[s.trail.length - 1]; if (!last || Math.hypot(last[0] - s.mx, last[1] - s.mz) > .02) { s.trail.push([s.mx, s.mz]); if (s.trail.length > 96) s.trail.shift(); }
  const c = freeCell(k, s.mx, s.mz, false, s.dragFrom); s.px = c[0]; s.pz = c[1];
  if (REC.recording && !replaying && (REC.lastPos[k] == null || time - REC.lastPos[k] >= .045)) { REC.lastPos[k] = time; recPush({ type: 'pos', k, x: s.mx, z: s.mz }); } }
function release(k) { const s = PS[k]; recPush({ type: 'pos', k, x: s.mx, z: s.mz }); recPush({ type: 'release', k }); const c = freeCell(k, s.mx, s.mz, false, s.dragFrom); s.dragFrom = null; s.tx = c[0]; s.tz = c[1]; s.dragging = false; s.releasing = true; s.overshoot = 0; s.rel = { x: s.rx - s.tx, z: s.rz - s.tz, a: s.rAng - s.tAng };
  caption('② 松手：现实里的' + PROPS[k].name + '弹性吸附到最近的空格位<small>' + (reduced ? '已开启「减少动态效果」：直接平稳落位，不回弹' : '弹簧回弹后落稳') + ' · 概念示意</small>', 2); syncBeam(k); }
function twist(k, force) { const s = PS[k]; if (propBusy(k) && !force) return false; recPush({ type: 'twist', k }); s.twists++; stats.twists++; s.tAng += Math.PI / 2; s.releasing = true; s.overshoot = 0; s.rel = { x: 0, z: 0, a: s.rAng - s.tAng }; s.twistDelay = reduced ? .05 : .45; fx.linkKey = k; fx.link = 1; s.trail = [];
  for (const d of DEVS) setSt(d, recv[d] ? 'syncing' : 'skip'); caption('① 镜子里的魔方顶层转了 90°<small>现实里的魔方随后同步转动并弹性对齐</small>', 1); shadowDirty = 2; syncBeam(k); return true; }
function onSettled(k) { const s = PS[k]; const sel = DEVS.filter((d) => recv[d]); for (const d of DEVS) setSt(d, recv[d] ? 'done' : 'skip');
  for (const d of sel) { real.things[d].tap(new THREE.Vector2(.5, .5)); }
  const p = propWorld(real, k); spawnRing(p, 0x9ff3ff, .7, .8); stats.ringReal++; stats.snaps++;
  const col = Math.round(s.tx / GRID), row = Math.round(s.tz / GRID); const what = s.lastAction === 'twist' ? '顶层转动已同步' : '已弹性吸附到桌面格位（' + col + ', ' + row + '）';
  toast('镜中' + PROPS[k].name + ' → 现实' + PROPS[k].name + what + ' · 已同步：' + (sel.length ? sel.map((d) => NAMES[d]).join('、') : '无'));
  caption('③ 现实里的' + PROPS[k].name + what + '<small>设备同步：' + (sel.length ? sel.map((d) => NAMES[d]).join('、') : '没有选中设备') + ' · 概念示意</small>', 3); }
function runDemo(act) {
  const k = MOVE_ACT[act] || 'cube'; if (PROPS[k].extra && !(PS[k].on && PS[k].mT > 0)) { toast('先在「布景」里把' + PROPS[k].name + '摆上桌', 2000); return false; }
  if (propBusy(k)) { toast('上一次同步还没完成，稍等一下', 1800); return false; }
  if (intro.active) endIntro();
  if (act === 'rotateCube') { PS.cube.lastAction = 'twist'; return twist('cube'); }
  const s = PS[k]; const want = k === 'cube' ? (s.tx < 0 ? [-.15, .3] : [-1.65, .3]) : PROPS[k].extra ? [s.tx > .2 ? s.tx - 1.2 : s.tx + 1.2, s.tz >= .3 ? .15 : .45] : k === 'cup' ? (s.tx > -.3 ? [-1.2, .3] : [.15, .3]) : (s.tz < 0 ? [1.05, .3] : [1.35, -.45]);
  const to = freeCell(k, want[0], want[1], true); s.lastAction = 'move';
  demo = { k, t: 0, dur: reduced ? .6 : 1.5, from: [s.mx, s.mz], to }; startMove(k, '拖动'); return true;
}
function resetProps() { demo = null; drag = null; for (const k in PS) { const [x, z] = PROPS[k].home; Object.assign(PS[k], { mx: x, mz: z, tx: x, tz: z, rx: x, rz: z, vx: 0, vz: 0, mAng: 0, tAng: 0, rAng: 0, vAng: 0, lift: 0, dragging: false, releasing: false, trail: [], on: !PROPS[k].extra, mT: PROPS[k].extra ? 0 : 1, rT: PROPS[k].extra ? 0 : 1, toggling: false, toggleSeq: (PS[k].toggleSeq || 0) + 1 }); } stageUi(); fx.link = 0; shadowDirty = 3; }
const SPK = 110, SPC = 8.5;
function updateProps(dt) {
  if (demo) { demo.t += dt / demo.dur; const T = ease(clamp(demo.t)); const x = lerp(demo.from[0], demo.to[0], T), z = lerp(demo.from[1], demo.to[1], T) + Math.sin(T * Math.PI) * -.12; moveTo(demo.k, x, z); if (demo.t >= 1) { moveTo(demo.k, demo.to[0], demo.to[1]); const k = demo.k; demo = null; release(k); } }
  let moving = false;
  for (const k in PS) { const s = PS[k];
    if (!s.dragging) { s.mx = damp(s.mx, s.tx, 14, dt); s.mz = damp(s.mz, s.tz, 14, dt); }
    s.mAng = damp(s.mAng, s.tAng, reduced ? 20 : 9, dt);
    const gx = s.dragging ? s.mx : s.tx, gz = s.dragging ? s.mz : s.tz; let ga = s.tAng;
    if (s.twistDelay > 0) { s.twistDelay -= dt; ga = s.rAng; }
    s.lift = damp(s.lift, s.dragging ? .06 : 0, 10, dt);
    if (reduced) { s.rx = damp(s.rx, gx, 12, dt); s.rz = damp(s.rz, gz, 12, dt); s.rAng = damp(s.rAng, ga, 12, dt); s.vx = s.vz = s.vAng = 0; }
    else { const n = Math.max(4, Math.ceil(dt / .012)), h = dt / n; for (let i = 0; i < n; i++) { s.vx += (SPK * (gx - s.rx) - SPC * s.vx) * h; s.vz += (SPK * (gz - s.rz) - SPC * s.vz) * h; s.vAng += (SPK * (ga - s.rAng) - SPC * s.vAng) * h; s.rx += s.vx * h; s.rz += s.vz * h; s.rAng += s.vAng * h; } }
    if (s.releasing && s.rel) { const ox = s.rx - s.tx, oz = s.rz - s.tz, oa = s.rAng - s.tAng; const L = Math.hypot(s.rel.x, s.rel.z); if (L > 1e-4) { const d = (ox * s.rel.x + oz * s.rel.z) / L; if (d < 0) s.overshoot = Math.max(s.overshoot, -d); } if (Math.abs(s.rel.a) > 1e-4 && s.twistDelay <= 0) { const d = oa * Math.sign(s.rel.a); if (d < 0) s.overshoot = Math.max(s.overshoot, -d * .1); }
      if (Math.abs(ox) < .0015 && Math.abs(oz) < .0015 && Math.abs(oa) < .003 && Math.abs(s.vx) + Math.abs(s.vz) + Math.abs(s.vAng) < .03 && !(s.twistDelay > 0) && Math.abs(s.mx - s.tx) < .003) { s.rx = s.tx; s.rz = s.tz; s.rAng = s.tAng; s.vx = s.vz = s.vAng = 0; s.releasing = false; onSettled(k); } }
    if (s.dragging || s.releasing || Math.abs(s.lift) > .001) moving = true;
    const mp = mirror.props[k], rp = real.props[k];
    mp.group.position.set(s.mx, devY + s.lift, s.mz); rp.group.position.set(s.rx, devY + s.lift * .6, s.rz);
    if (PROPS[k].extra && animExtra(k, s, mp, rp, dt)) moving = true;
    if (mp.layer) { mp.layer.rotation.y = s.mAng; rp.layer.rotation.y = s.rAng; }
    for (const w of [mirror, real]) if (w.props[k].steam) w.props[k].steam.forEach((sp, i) => { const ph = reduced ? .35 + i * .2 : (time * .35 + i / 3) % 1; sp.position.y = .2 + ph * .22; sp.position.x = (i - 1) * .022 + (reduced ? 0 : Math.sin(time * 1.3 + i * 2) * .012); sp.material.opacity = (reduced ? .22 : Math.sin(ph * Math.PI) * .38) * (night ? .7 : 1); });
  }
  if (moving) shadowDirty = 2;
  // dashed link + trail + markers
  const k = fx.linkKey; const s = k ? PS[k] : null;
  if (s && (s.dragging || s.releasing)) fx.link = 1; else fx.link = Math.max(0, fx.link - dt / .7);
  if (k && fx.link > 0) {
    _a.copy(glassPoint(propWorld(mirror, k))); _b.copy(propWorld(real, k)); _m.addVectors(_a, _b).multiplyScalar(.5).add(new THREE.Vector3(0, .45, .5));
    const arr = linkGeo.attributes.position.array; for (let i = 0; i < LINK_N; i++) { bez(_a, _m, _b, i / (LINK_N - 1), _q); arr[i * 3] = _q.x; arr[i * 3 + 1] = _q.y; arr[i * 3 + 2] = _q.z; }
    linkGeo.attributes.position.needsUpdate = true; link.computeLineDistances(); link.visible = true; linkMat.opacity = .95 * fx.link; if (!reduced) linkMat.dashOffset -= dt * .35;
    const ta = trailGeo.attributes.position.array; const tr = s.trail; tr.forEach((p, i) => { ta[i * 3] = p[0]; ta[i * 3 + 1] = devY + .012; ta[i * 3 + 2] = p[1]; }); trailGeo.setDrawRange(0, tr.length); trailGeo.attributes.position.needsUpdate = true; trail.computeLineDistances(); trailMat.opacity = tr.length > 1 ? .95 * fx.link : 0;
    const mx = s.dragging ? (s.px != null ? s.px : s.tx) : s.tx, mz = s.dragging ? (s.pz != null ? s.pz : s.tz) : s.tz; marker.position.x = mx; marker.position.z = mz; mMarker.position.x = mx; mMarker.position.z = mz;
    const pul = reduced ? 1 : 1 + Math.sin(time * 6) * .06; marker.scale.setScalar(pul); marker.userData.mat.opacity = .9 * fx.link; mMarker.userData.mat.opacity = s.dragging ? .7 * fx.link : 0;
  } else { link.visible = false; linkMat.opacity = 0; trailMat.opacity = 0; marker.userData.mat.opacity = 0; mMarker.userData.mat.opacity = 0; }
}

let hoverKey = null, hintOn = false;
const tipEl = $('#tip');
function setHover(k, e) { hoverKey = k; canvas.style.cursor = k ? (PROPS[k] ? 'grab' : 'pointer') : (isDragging ? 'grabbing' : 'grab');
  if (k && e) { tipEl.textContent = PROPS[k] ? '按住拖动：' + PROPS[k].name : '点一下：' + NAMES[k]; const w = tipEl.offsetWidth || 90; tipEl.style.left = Math.min(e.clientX + 14, innerWidth - w - 8) + 'px'; tipEl.style.top = Math.max(8, e.clientY - 34) + 'px'; tipEl.classList.add('show'); } else tipEl.classList.remove('show'); }
let isDragging = false, down = null;
const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -devY), _hit = new THREE.Vector3();
function deskPointAt(cx, cy) { const r0 = mirrorRayAt(cx, cy); if (!r0) return null; if (!ray.ray.intersectPlane(_plane, _hit)) return null; return mirror.desk.worldToLocal(_hit.clone()); }
canvas.addEventListener('pointerdown', (e) => { // capture: runs before OrbitControls
  if (intro.active) endIntro();
  const p = pickMirror(e.clientX, e.clientY); if (!p || !PROPS[p.key] || propBusy(p.key)) return; if (REC.playing) { toast('回放中：先暂停回放，再在镜子里拖动', 1800); return; }
  e.stopImmediatePropagation(); tipEl.classList.remove('show'); controls.enabled = false;
  drag = { k: p.key, id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false }; try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
}, { capture: true });
canvas.addEventListener('pointermove', (e) => { if (!drag || e.pointerId !== drag.id) return; e.stopImmediatePropagation();
  if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 6) { drag.moved = true; PS[drag.k].lastAction = 'move'; startMove(drag.k, '拖动'); canvas.style.cursor = 'grabbing'; }
  if (drag.moved) { const lp = deskPointAt(e.clientX, e.clientY); if (lp) moveTo(drag.k, lp.x, lp.z); } }, { capture: true });
addEventListener('pointerup', (e) => { if (!drag || e.pointerId !== drag.id) return; e.stopImmediatePropagation(); const d = drag; drag = null; controls.enabled = !split; canvas.style.cursor = 'grab';
  if (d.moved) release(d.k); else if (d.k === 'cube') { PS.cube.lastAction = 'twist'; twist('cube'); } else toast('按住拖动镜中' + PROPS[d.k].name + '，松手后现实里的同一件道具会弹性吸附', 2600); }, { capture: true });
canvas.addEventListener('pointerdown', (e) => { tipEl.classList.remove('show'); down = { x: e.clientX, y: e.clientY, t: performance.now() }; isDragging = true; });
addEventListener('pointerup', (e) => { isDragging = false; if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dtm = performance.now() - down.t; down = null; if (e.target !== canvas) return;
  if (moved < 8) { const p = pickMirror(e.clientX, e.clientY); if (p && mirror.things[p.key]) trigger(p.key, p.uv, { pt: p.pt }); } });
canvas.addEventListener('pointermove', (e) => { if (isDragging || drag || e.pointerType === 'touch') return; const p = pickMirror(e.clientX, e.clientY); setHover(p ? p.key : null, e); });
canvas.addEventListener('pointerleave', () => setHover(null));
/* ---------- UI wiring ---------- */
function chipSync() { document.querySelectorAll('.chip[data-dev]').forEach((b) => b.setAttribute('aria-pressed', recv[b.dataset.dev])); refreshIdle(); }
document.querySelectorAll('.chip[data-dev]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.dev; recv[k] = !recv[k]; setSt(k, 'idle'); chipSync(); const sel = Object.keys(recv).filter((x) => recv[x]).map((x) => NAMES[x]); caption(`现在接收镜中操作的设备：${sel.length ? sel.join('、') : '无'}<small>没选中的设备，不会收到同步</small>`, 0); }));
chipSync();
document.querySelectorAll('.q[data-q]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.q; trigger(k, new THREE.Vector2(.3 + Math.random() * .4, .3 + Math.random() * .4)); }));
dimEl.addEventListener('input', () => { dimV.textContent = dimEl.value + '%'; });
dimEl.addEventListener('change', () => { if (!trigger('lamp', null, { level: +dimEl.value / 100 })) { syncDim(); caption('台灯上一次同步还没完成，稍等一下再调<small>概念示意</small>', 0); } });
const dn = $('#dn');
function setNight(n) { night = n; dn.checked = !n; document.body.classList.toggle('night', n); real.theme(); mirror.theme(); mirrorLight.intensity = n ? 1.4 : .8; renderer.toneMappingExposure = PALETTE[n ? 'night' : 'day'].exp; WIRE.color.setHex(n ? 0x66e0ff : 0x2a8fb0); WIRE.emissive.setHex(n ? 0x14526a : 0x0b3946); shadowDirty = 2; }
dn.addEventListener('change', () => { setNight(!dn.checked); toast(night ? '已切至夜间模式' : '已切至日间模式', 2200); });


/* camera presets: 全景 / 正对镜面 / 侧角俯瞰 / 双视角分屏 */
let view = 'home';
const splitEl = $('#split');
function frontPose() { const c = glassCenter(), n = glassNormal(); const a = innerWidth / innerHeight, portrait = a < .9; const tf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const w = active.w, h = active.h; let d = Math.max((portrait ? h * 1.9 : h * 1.15) / 2 / tf, w / 2 / (tf * a) * 1.15); d = Math.max(d, 1.8);
  const pos = c.clone().add(n.clone().multiplyScalar(d)); const tgt = c.clone(); if (portrait) { tgt.y -= tf * d * .42; pos.y -= tf * d * .2; } return { pos, tgt }; }
function setView(name) {
  if (intro.active) endIntro(); view = name; split = name === 'split';
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === name));
  splitEl.hidden = !split; controls.enabled = !split; shadowDirty = 2;
  if (split) { layoutSplit(); flyTo = null; return; }
  const portrait = innerWidth / innerHeight < .9;
  if (name === 'front') { const f = frontPose(); fly(f.pos, f.tgt); }
  else if (name === 'iso') { const t = new THREE.Vector3(0, portrait ? .3 : 1.0, -1.9); fly(t.clone().add(new THREE.Vector3().setFromSphericalCoords(portrait ? 15.5 : 11.5, .85, -.6)), t); }
  else fly(home.pos, home.tgt);
}
function layoutSplit() { const S = splitRects(); const divEl = splitEl.querySelector('.div'); const la = splitEl.querySelector('.sl.l'), lb = splitEl.querySelector('.sl.r');
  const brandB = document.querySelector('.brand').getBoundingClientRect().bottom;
  if (!S.portrait) { divEl.style.cssText = 'left:' + S.b.x + 'px;top:0;width:2px;height:100%'; const y = brandB + 10; la.style.cssText = 'left:14px;top:' + y + 'px'; lb.style.cssText = 'left:' + (S.b.x + 14) + 'px;top:' + y + 'px'; }
  else { divEl.style.cssText = 'left:0;top:' + S.b.y + 'px;width:100%;height:2px'; la.style.cssText = 'left:10px;top:' + (S.b.y - 34) + 'px'; lb.style.cssText = 'left:10px;top:' + (S.b.y + S.b.h - 34) + 'px'; }
  for (const [cam, R] of [[camL, S.a], [camR, S.b]]) { cam.aspect = R.w / R.h; const tf = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)); const d = Math.max(2.35 / (tf * cam.aspect), 1.25 / tf);
    cam.position.set(0, 1.15 + d * .38, DESK_Z + d * .92); cam.lookAt(0, .95, DESK_Z - .1); cam.updateProjectionMatrix(); } }
addEventListener('resize', () => { if (split) layoutSplit(); });
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { setView(b.dataset.view); const T = { home: '全景', front: '正对镜面', iso: '侧角俯瞰', split: '双视角分屏：左「镜内视角」，右「现实视角」' }; if (b.dataset.view !== 'home') toast('镜头：' + T[b.dataset.view], 2000); }));

/* 模型 tab: mirror type / material mode / prop actions */
let switchAnim = null;
function setMirrorType(k, quiet) { if (!MIRRORS[k] || (k === mtype && !quiet)) { if (!quiet) toast('当前已经是' + MIRRORS[k].name, 1600); return; }
  document.querySelectorAll('[data-mirror]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mirror === k));
  const old = MIRRORS[mtype]; applyMirrorType(k); stats.mirrorSwitches++;
  if (!reduced && old !== active) { old.group.visible = true; switchAnim = { t: 0, old: old.group, nu: active.group }; }
  if (view === 'front') setView('front');
  if (!quiet) { toast('镜面已切换：' + active.name + '（同步原点与对称映射已更新）', 2600); caption('现在用的是「' + active.name + '」<small>镜中操作从这面镜子的镜面发出，再同步到现实 · 概念示意</small>', 0); } }
function setMat(mode) { applyMat(mode); document.querySelectorAll('[data-mat]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mat === mode)); stats.matSwitches++; shadowDirty = 2;
  const N = { pbr: 'PBR 材质（程序化木纹、布料、金属与陶瓷）', clay: '白模（只看几何造型）', wire: '线框（查看网格结构）' }; toast('材质：' + N[mode], 2200); }
document.querySelectorAll('[data-mirror]').forEach((b) => b.addEventListener('click', () => setMirrorType(b.dataset.mirror)));
document.querySelectorAll('[data-mat]').forEach((b) => b.addEventListener('click', () => setMat(b.dataset.mat)));
document.querySelectorAll('[data-prop]').forEach((b) => b.addEventListener('click', () => runDemo(b.dataset.prop)));
/* reset */
function clearRun() { for (const r of rings) { r.on = false; r.s.visible = false; } for (const b of beams) { b.used = false; b.m.visible = false; } timers.length = 0; for (const p of pulses) p.sprites.forEach((s) => { s.visible = false; s.userData.used = false; s.material.opacity = 0; }); pulses.length = 0; busy = {}; }
function resetStates() {
  if (REC.recording) recStop(true); if (REC.playing || REC.paused) recStopPlay();
  clearRun();
  for (const w of [real, mirror]) for (const k in w.things) { const t = w.things[k]; t.state = false; if ('level' in t) t.level = 0; if (t.screen) { Object.keys(t.screen.T).forEach((x) => { t.screen.T[x] = 0; }); t.screen.ripples.length = 0; } }
  syncDim(); for (const k of DEVS) devSt[k] = 'idle'; refreshIdle(); resetProps();
}
$('#reset').addEventListener('click', () => { resetStates(); recv.phone = recv.laptop = recv.tablet = true; chipSync(); scn = null; scnSync(); setView('home'); caption('已重置。点镜子里的物体试试。', 0); });

/* tabs */
let tab = 'op';
function setTab(name) { tab = name; document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === name)); document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== name; }); }
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

/* scenarios (concept) */
const SCN = {
  home: { name: '智能家居镜控', recv: { phone: true, laptop: false, tablet: false }, night: true,
    steps: [['ac', { to: true }], ['lamp', { level: .7 }], ['curtain', { to: false }]], open: ['curtain'],
    intro: '智能家居镜控：在镜子里开空调、把台灯调到 70%、合上窗帘，现实同步执行，手机收到状态' },
  work: { name: '跨设备协同工作台', recv: { phone: true, laptop: true, tablet: true }, night: false,
    steps: [['laptop', { to: true }], ['tablet', { to: true }], ['phone', { to: true }]],
    intro: '跨设备协同工作台：镜子里点一下电脑、平板、手机，三台设备在同一位置同步响应' },
  remote: { name: '远程空间同步', recv: { phone: false, laptop: false, tablet: true }, night: true,
    steps: [['lamp', { level: 1 }], ['speaker', { to: true }], ['curtain', { to: true }]],
    intro: '远程空间同步：把镜子另一端当成远处的房间，那边开灯、放音乐、拉开窗帘，这边同步（连接方式待定）' },
};
let scn = null;
function scnSync() { document.querySelectorAll('[data-scn]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.scn === scn)); }
function runScenario(id) {
  const S = SCN[id]; if (!S) return; resetStates(); scn = id; scnSync();
  // the curtain starts open in the home scene so "close" is visible
  for (const k of (S.open || [])) for (const w of [real, mirror]) { w.things[k].state = true; }
  const flipped = night !== S.night; const modeTxt = S.night ? '夜间' : '日间';
  Object.assign(recv, S.recv); chipSync(); setNight(S.night); setView('home');
  caption(S.intro + '<small>' + (flipped ? '已自动切至' + modeTxt + '模式 · ' : '') + '概念示意（未上线收费，具体方案以确认稿为准）</small>', 0);
  if (flipped) toast('已切至' + modeTxt + '模式（场景自动切换）', 3000);
  S.steps.forEach(([k, o], i) => later(1600 + i * 2800, () => trigger(k, new THREE.Vector2(.5, .5), o)));
}
document.querySelectorAll('[data-scn]').forEach((b) => b.addEventListener('click', () => runScenario(b.dataset.scn)));

/* comparison */
const CMP = {
  mirror: { name: '纯粹镜像系统', where: '在「镜子」（现实空间的镜像）里操作', dir: '镜中 → 现实，并可同时同步到多台设备', change: '现实里物体和设备的状态（灯亮、窗帘开、设备响应）', eg: '在镜子里拉开窗帘，现实里的窗帘跟着拉开', note: '概念说明，具体产品范围待定' },
  cast: { name: '普通投屏', where: '在一块屏幕上操作', dir: '屏幕 → 屏幕（画面传过去）', change: '只改变看到的画面，现实里的物体不会动', eg: '把手机画面投到电视上看' },
  site: { name: '网站国内镜像', where: '不涉及用户操作，是服务器之间复制', dir: '服务器 → 服务器（复制网页或文件）', change: '访问速度和能不能打开，和现实物体无关', eg: '软件下载站的国内镜像源' },
};
let cmp = 'mirror';
const cmpCard = $('#cmpCard');
const cmpHtml = (c) => `<dt>在哪里操作</dt><dd>${c.where}</dd><dt>同步方向</dt><dd>${c.dir}</dd><dt>改变的是什么</dt><dd>${c.change}</dd><dt>例子</dt><dd>${c.eg}${c.note ? '（' + c.note + '）' : ''}</dd>`;
function setCmp(id) { cmp = id; document.querySelectorAll('[data-cmp]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.cmp === id)); cmpCard.innerHTML = cmpHtml(CMP[id]); document.querySelectorAll('#cmpCards .card').forEach((c) => c.classList.toggle('on', c.dataset.id === id)); }
$('#cmpCards').innerHTML = Object.entries(CMP).map(([id, c]) => `<article class="card" data-id="${id}"><h3>${c.name}</h3><dl>${cmpHtml(c)}</dl></article>`).join('');
document.querySelectorAll('[data-cmp]').forEach((b) => b.addEventListener('click', () => setCmp(b.dataset.cmp)));
setCmp('mirror');
$('#cmpDemo').addEventListener('click', () => {
  if (cmp === 'mirror') { trigger('lamp', null, { to: !mirror.things.lamp.state }); return; }
  if (cmp === 'cast') { // screen -> screen only: phone picture goes to laptop, the lamp stays as it is
    const ph = real.things.phone, lp = real.things.laptop; ph.tap(new THREE.Vector2(.5, .5));
    spawnPulse(ph.pos(), lp.pos(), 0xbfc7d6, 1, () => { lp.tap(new THREE.Vector2(.5, .5)); caption('普通投屏：画面从手机传到电脑屏幕<small>现实里的台灯、窗帘都没动，这是和纯粹镜像系统的区别</small>', 3); });
    caption('普通投屏：只把一块屏的画面传到另一块屏<small>不经过镜子，也不改变现实物体</small>', 1); return; }
  caption('网站国内镜像：发生在服务器之间，不在这个房间里<small>它解决的是网页能不能快速打开，和现实操作无关，所以场景里什么都不会动</small>', 0);
});
const sheet = $('#cmpSheet');
$('#cmpOpen').addEventListener('click', () => { sheet.hidden = false; $('#cmpClose').focus(); });
$('#cmpClose').addEventListener('click', () => { sheet.hidden = true; $('#cmpOpen').focus(); });
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.hidden = true; });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) sheet.hidden = true; });

/* guide */
document.querySelectorAll('[data-guide]').forEach((b) => b.addEventListener('click', () => {
  const g = b.dataset.guide;
  if (g === '1') { setView(view === 'front' ? 'iso' : 'front'); caption('视角已切换。也可以直接拖动画面旋转。<small>右上角「全景」回到默认视角，「双视角分屏」左右对照镜内与现实</small>', 0); }
  if (g === '2') { setView('home'); trigger('lamp', null, { to: !mirror.things.lamp.state }); }
  if (g === '3') { setTab('op'); caption('在下面「同步到」里点手机、电脑、平板，选中的设备才会收到同步。', 0); }
  if (g === '4') setTab('scene');
  if (g === '5') { setTab('model'); runDemo('dragCube'); }
  if (g === '6') { setTab('rec'); recDemo(); }
}));



/* ======================================================================
   v3.1 自由布景工坊 + 镜内动作录制与循环回放（纯概念演示，不连接硬件）
   ====================================================================== */
const EXTRA = Object.keys(PROPS).filter((k) => PROPS[k].extra);
function stageUi() { document.querySelectorAll('[data-stage]').forEach((b) => { const s = PS[b.dataset.stage]; b.setAttribute('aria-pressed', !!(s && s.on && s.mT > 0)); }); }
function selNames() { const sel = DEVS.filter((d) => recv[d]); return sel.length ? sel.map((d) => NAMES[d]).join('、') : '无'; }
function syncBeam(k) { const a = glassPoint(propWorld(mirror, k)); spawnRing(a, 0xffd9a0, .8, .7); stats.ringMirror++; mflash[k] = 1; const b = real.desk.localToWorld(new THREE.Vector3(PS[k].tx, devY + .12, PS[k].tz)); spawnPulse(a, b, 0xffb454, 1, null); }
function animExtra(k, s, mp, rp, dt) { let mv = false;
  for (const [g, key, tk] of [[mp, 'ms', 'mT'], [rp, 'rs', 'rT']]) { let v = s[key]; const T = s[tk]; if (Math.abs(v - T) > .002) { v = damp(v, T, reduced ? 22 : 9, dt); mv = true; } else v = T; s[key] = v;
    const pop = reduced ? v : v * (1 + Math.sin(v * Math.PI) * .12 * (T > .5 ? 1 : 0)); g.group.scale.setScalar(Math.max(.001, pop)); g.group.visible = v > .01; }
  if (k === 'clock') { const d = new Date(); const mins = d.getMinutes() + d.getSeconds() / 60; for (const w of [mp, rp]) { if (!w.group.visible) continue; w.pend.rotation.z = reduced ? 0 : Math.sin(time * Math.PI * 2 / 1.5) * .2; w.hourHand.rotation.z = -((d.getHours() % 12) + mins / 60) / 12 * Math.PI * 2; w.minHand.rotation.z = -mins / 60 * Math.PI * 2; } }
  if (k === 'prism') for (const w of [mp, rp]) { if (!w.group.visible) continue; w.sheet.material.opacity = (reduced ? .45 : .4 + Math.sin(time * 1.7) * .14) * (night ? 1.1 : .8); w.fan.material.opacity = (reduced ? .5 : .45 + Math.sin(time * 1.1 + 1) * .1) * (night ? 1 : .75); }
  return mv; }
function setExtra(k, on, opts = {}) {
  const s = PS[k]; if (!s || !PROPS[k].extra) return false; const nm = PROPS[k].name;
  if (!opts.force) {
    if (s.toggling || s.dragging || s.releasing || (demo && demo.k === k)) { if (!opts.quiet) toast('上一次同步还没完成，稍等一下', 1800); return false; }
    if (s.on === on) { if (!opts.quiet) toast(on ? nm + '已经在桌上了' : nm + '不在桌上', 1600); return false; }
  } else if (s.on === on && !s.toggling && s.mT === (on ? 1 : 0)) return false;
  if (intro.active) endIntro();
  if (demo && demo.k === k) demo = null; if (drag && drag.k === k) drag = null;
  recPush({ type: 'toggle', k, on });
  const seq = ++s.toggleSeq; s.toggling = true; s.dragging = false; s.releasing = false; s.rel = null;
  if (on) { s.on = true; const c = freeCell(k, PROPS[k].home[0], PROPS[k].home[1]); Object.assign(s, { mx: c[0], mz: c[1], tx: c[0], tz: c[1], rx: c[0], rz: c[1], vx: 0, vz: 0, mAng: 0, tAng: 0, rAng: 0, vAng: 0, lift: 0, trail: [] }); s.mT = 1; }
  else s.mT = 0;
  for (const d of DEVS) setSt(d, recv[d] ? 'syncing' : 'skip');
  mirror.props[k].group.position.set(s.mx, devY, s.mz); mirror.root.updateMatrixWorld(true);
  const from = glassPoint(propWorld(mirror, k)); spawnRing(from, 0xbff6ff, .9, .75); spawnRing(from, 0xffffff, 1.6, .9, .16); stats.ringMirror++; mflash[k] = 1; shadowDirty = 3; stageUi();
  caption('① 镜子里' + (on ? '新增了' : '移出了') + nm + '<small>现实桌面上的' + nm + (on ? '还没出现' : '还在') + '</small>', 1);
  later(reduced ? 200 : 420, () => { if (s.toggleSeq !== seq) return;
    caption('② 光脉冲从镜面传出，' + (on ? '把' + nm + '同步摆到现实桌面' : '通知现实桌面移出' + nm) + '<small>同步目标：现实书桌 · 设备：' + selNames() + '</small>', 2);
    const to = real.desk.localToWorld(new THREE.Vector3(s.tx, devY + .12, s.tz));
    spawnPulse(from, to, 0xffd27a, 1, () => { if (s.toggleSeq !== seq) return;
      s.rT = on ? 1 : 0; s.toggling = false; if (!on) s.on = false; if (on) stats.adds++; else stats.removes++;
      spawnRing(to, 0x9ff3ff, .8, .8); stats.ringReal++;
      const sel = DEVS.filter((d) => recv[d]); for (const d of DEVS) setSt(d, recv[d] ? 'done' : 'skip'); for (const d of sel) real.things[d].tap(new THREE.Vector2(.5, .5));
      toast('镜中' + (on ? '新增' : '移出') + nm + ' → 现实桌面同步' + (on ? '摆上' : '移出') + nm + ' · 已同步：' + selNames(), 2600);
      caption('③ 现实里的' + nm + (on ? '已经摆上书桌，可以在镜子里拖动它' : '已从书桌移出') + '<small>设备同步：' + selNames() + ' · 概念示意</small>', 3); stageUi(); shadowDirty = 3; }); });
  return true;
}
function stageFill(on) { const list = EXTRA.filter((k) => (PS[k].on && PS[k].mT > 0) !== on); if (!list.length) { toast(on ? '三件新道具都已经摆在桌上' : '桌上没有可移出的新道具', 1800); return false; }
  toast((on ? '一键摆满：' : '全部移出：') + list.map((k) => PROPS[k].name).join('、'), 1800); list.forEach((k, i) => later(i * (reduced ? 350 : 750), () => setExtra(k, on, { quiet: true }))); return true; }

/* ---- recorder ---- */
const REC = { recording: false, t0: 0, events: [], snap: null, dur: 0, playing: false, paused: false, playT: 0, idx: 0, speed: 1, loops: 0, wait: 0, lastPos: {}, drags: {}, uiT: -1, demo: false };
let replaying = false, simScale = 1;
const ACT_TYPES = ['start', 'glide', 'twist', 'trigger', 'toggle'];
const kf = () => REC.events.length;
const acts = () => REC.events.filter((e) => ACT_TYPES.includes(e.type)).length;
const spdTxt = () => REC.speed === 1 ? '1×' : '0.5× 慢动作';
function recPush(e) { if (!REC.recording || replaying) return; e.t = time - REC.t0; REC.events.push(e); stats.recEvents++; }
function snapState() { return { props: Object.fromEntries(Object.keys(PS).map((k) => { const s = PS[k]; return [k, { on: s.on && s.mT > 0, x: s.tx, z: s.tz, a: s.tAng }]; })),
  things: Object.fromEntries(Object.keys(mirror.things).map((k) => [k, { m: mirror.things[k].state, r: real.things[k].state, lm: mirror.things[k].level, lr: real.things[k].level }])) }; }
function restoreSnap(sn) { clearRun(); demo = null; drag = null;
  for (const k in sn.props) { const s = PS[k], p = sn.props[k]; Object.assign(s, { dragging: false, releasing: false, toggling: false, rel: null, twistDelay: 0, tx: p.x, tz: p.z, tAng: p.a, trail: [] }); s.toggleSeq++;
    if (PROPS[k].extra) { if (p.on && s.ms < .01) Object.assign(s, { mx: p.x, mz: p.z, rx: p.x, rz: p.z, mAng: p.a, rAng: p.a }); s.on = p.on; s.mT = s.rT = p.on ? 1 : 0; } }
  for (const k in sn.things) { const t = sn.things[k]; for (const [w, st, lv] of [[mirror, t.m, t.lm], [real, t.r, t.lr]]) { const th = w.things[k]; th.state = st; if ('level' in th) th.level = lv; if (th.screen) th.screen.T.awake = st ? 1 : 0; } }
  syncDim(); fx.link = 0; shadowDirty = 3; stageUi(); }
function recStart() { if (REC.playing || REC.paused) recStopPlay(); if (intro.active) endIntro();
  Object.assign(REC, { recording: true, events: [], snap: snapState(), t0: time, lastPos: {}, dur: 0, demo: false, playT: 0, loops: 0 });
  toast('开始录制：在镜子里拖动道具、转魔方或点物体', 2400); caption('● 正在录制镜内操作<small>拖动、旋转、点击都会按时间记成关键帧 · 再点「停止录制」结束</small>', 0); recUi(); }
function recStop(quiet) { if (!REC.recording) return false; REC.recording = false; const last = REC.events.length ? REC.events[REC.events.length - 1].t : 0;
  REC.dur = Math.min(Math.max(time - REC.t0, last + 1.6), last + 3.5);
  if (!REC.events.length) { REC.snap = null; REC.dur = 0; if (!quiet) toast('没有录到镜内动作，录制已取消', 2200); }
  else if (!quiet) toast('录制完成：' + kf() + ' 个关键帧 · ' + acts() + ' 个操作 · ' + REC.dur.toFixed(1) + ' 秒', 2600);
  recUi(); return true; }
function recPlay(quiet) { if (!REC.events.length) { toast('还没有录制内容：先点「录制」或「示范录制」', 2200); return false; }
  if (REC.recording) recStop(true);
  if (REC.paused) { REC.paused = false; REC.playing = true; simScale = REC.speed; if (!quiet) toast('继续回放 · ' + spdTxt(), 1800); recUi(); return true; }
  Object.assign(REC, { playing: true, paused: false, playT: 0, idx: 0, loops: 0, drags: {}, wait: 0 }); restoreSnap(REC.snap); simScale = REC.speed;
  if (!quiet) toast('开始循环回放 · ' + spdTxt(), 2000);
  caption('▶ 循环回放镜内录制<small>镜中动作按录制时间重放，现实与设备同步跟随 · ' + spdTxt() + ' · 概念示意</small>', 0); recUi(); return true; }
function recPause() { if (!REC.playing) return false; REC.playing = false; REC.paused = true; simScale = 1; toast('回放已暂停', 1600); recUi(); return true; }
function recStopPlay() { for (const k in REC.drags) if (PS[k].dragging) { replaying = true; try { release(k); } finally { replaying = false; } } REC.drags = {}; REC.playing = false; REC.paused = false; REC.wait = 0; simScale = 1; recUi(); }
function recSpeed(v) { REC.speed = v; if (REC.playing) simScale = v; toast(v === 1 ? '回放速度：1× 正常' : '回放速度：0.5× 慢动作', 1800); recUi(); }
function recClear() { recStopPlay(); Object.assign(REC, { recording: false, events: [], snap: null, dur: 0, playT: 0, loops: 0, demo: false }); toast('录制已清空', 1600); recUi(); }
function recDemo() { if (REC.recording) recStop(true); recStopPlay(); if (intro.active) endIntro();
  const sn = snapState(); const ev = []; let t = .3; const P = sn.props;
  ev.push({ t, type: 'trigger', key: 'lamp', uv: null, o: { level: sn.things.lamp.lm > 0 ? 0 : 1 } }); t += 1.1;
  for (const k of ['prism', 'clock']) if (!P[k].on) { ev.push({ t, type: 'toggle', k, on: true }); t += 1.4; }
  const gl = (k, to) => { ev.push({ t, type: 'glide', k, to, dur: 1.6 }); ev.push({ t: t + 1.6, type: 'release', k }); t += 2.6; };
  gl('prism', [P.prism.on && P.prism.x < .5 ? 1.65 : -.15, .45]);
  ev.push({ t, type: 'twist', k: 'cube' }); t += 1.6;
  gl('clock', [P.clock.on && P.clock.x > -.5 ? -1.2 : .3, .3]);
  ev.push({ t, type: 'trigger', key: 'curtain', uv: null, o: { to: !sn.things.curtain.m } }); t += .4;
  Object.assign(REC, { events: ev, snap: sn, dur: t + 2.2, demo: true }); recPlay(true);
  toast('示范录制已生成：' + kf() + ' 个关键帧 · ' + acts() + ' 个操作，开始 ' + spdTxt() + ' 循环回放', 2600); recUi(); return true; }
function recFire(e, i) {
  if (e.type === 'start' || e.type === 'glide') { const k = e.k, s = PS[k]; if (demo && demo.k === k) demo = null; if (PROPS[k].extra && !s.on) return;
    let samples;
    if (e.type === 'start') { samples = [[e.t, e.x, e.z]]; for (let j = i + 1; j < REC.events.length; j++) { const f = REC.events[j]; if (f.k !== k) continue; if (f.type === 'pos') samples.push([f.t, f.x, f.z]); if (f.type === 'release') break; } s.mx = e.x; s.mz = e.z; }
    else { samples = []; const x0 = s.mx, z0 = s.mz, N = 14; for (let j = 0; j <= N; j++) { const u = j / N, w = ease(u); samples.push([e.t + e.dur * u, lerp(x0, e.to[0], w), lerp(z0, e.to[1], w) - Math.sin(u * Math.PI) * .1]); } }
    s.releasing = false; s.lastAction = 'move'; REC.drags[k] = { s: samples, i: 0 }; startMove(k, '回放拖动'); stats.replayed++; return; }
  if (e.type === 'release') { const d = REC.drags[e.k]; if (d) { const L = d.s[d.s.length - 1]; moveTo(e.k, L[1], L[2]); delete REC.drags[e.k]; } if (PS[e.k].dragging) release(e.k); return; }
  if (e.type === 'twist') { PS[e.k].lastAction = 'twist'; twist(e.k, true); stats.replayed++; return; }
  if (e.type === 'trigger') { trigger(e.key, e.uv ? new THREE.Vector2(e.uv[0], e.uv[1]) : null, { ...e.o, force: true }); stats.replayed++; return; }
  if (e.type === 'toggle') { setExtra(e.k, e.on, { force: true, quiet: true }); stats.replayed++; }
}
function recUpdate(dt) {
  if (REC.recording) { if (time - REC.t0 > 45) recStop(); else recBadge(); return; }
  if (!REC.playing) return;
  if (REC.wait > 0) { REC.wait -= dt; if (REC.wait <= 0) { REC.loops++; stats.playLoops++; restoreSnap(REC.snap); REC.playT = 0; REC.idx = 0; REC.drags = {}; caption('↻ 回到录制起点，开始第 ' + (REC.loops + 1) + ' 遍循环回放<small>回放速度 ' + spdTxt() + ' · 概念示意</small>', 0); } recBadge(); return; }
  REC.playT += dt; replaying = true;
  try {
    const ev = REC.events; while (REC.idx < ev.length && ev[REC.idx].t <= REC.playT) { recFire(ev[REC.idx], REC.idx); REC.idx++; }
    for (const k in REC.drags) { const d = REC.drags[k], S = d.s; while (d.i < S.length - 1 && S[d.i + 1][0] <= REC.playT) d.i++; const a = S[d.i], b = S[Math.min(d.i + 1, S.length - 1)]; const u = b[0] > a[0] ? clamp((REC.playT - a[0]) / (b[0] - a[0])) : 1; if (PS[k].dragging) moveTo(k, lerp(a[1], b[1], u), lerp(a[2], b[2], u)); }
  } finally { replaying = false; }
  if (REC.idx >= REC.events.length && REC.playT >= REC.dur) REC.wait = reduced ? .5 : 1.0;
  recBadge();
}
const badgeEl = $('#recBadge'), badgeTxt = $('#recTxt'), badgeProg = $('#recBadge .prog b'), badgeBtn = $('#recQuick');
function recUi() {
  const rb = $('[data-rec=record]'), pb = $('[data-rec=play]');
  rb.setAttribute('aria-pressed', REC.recording); rb.textContent = REC.recording ? '■ 停止录制' : '● 录制';
  pb.setAttribute('aria-pressed', REC.playing); pb.textContent = REC.playing ? '‖ 暂停' : (REC.paused ? '▶ 继续回放' : '▶ 循环回放');
  document.querySelectorAll('[data-speed]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.speed === REC.speed));
  $('#recInfo').textContent = REC.recording ? '正在录制：在镜子里拖动道具、转魔方或点物体，都会记成关键帧。' : REC.events.length ? '已录 ' + kf() + ' 个关键帧 · ' + acts() + ' 个操作 · 时长 ' + REC.dur.toFixed(1) + ' 秒' + (REC.demo ? '（示范录制）' : '') + '。' : '还没有录制。点「录制」后在镜子里拖动、旋转或点物体；或点「示范录制」直接看回放。';
  recBadge(true); }
function recBadge(force) {
  if (!force && Math.abs(time - REC.uiT) < .15) return; REC.uiT = time;
  const st = REC.recording ? 'rec' : REC.playing ? 'play' : REC.paused ? 'pause' : ''; badgeEl.hidden = !st; if (!st) return; badgeEl.dataset.st = st;
  let txt, prog = 0;
  if (st === 'rec') txt = '录制中 ' + (time - REC.t0).toFixed(1) + 's · ' + kf() + ' 个关键帧 · ' + acts() + ' 个操作';
  else { prog = REC.wait > 0 ? 1 : clamp(REC.playT / Math.max(REC.dur, .01)); txt = (st === 'play' ? '回放中 · ' : '已暂停 · ') + spdTxt() + ' · ' + Math.min(REC.playT, REC.dur).toFixed(1) + '/' + REC.dur.toFixed(1) + 's · 第 ' + (REC.loops + 1) + ' 遍'; }
  badgeTxt.textContent = txt; badgeProg.style.width = (prog * 100).toFixed(1) + '%'; badgeBtn.textContent = st === 'rec' ? '■ 停止' : st === 'play' ? '‖ 暂停' : '▶ 继续'; }
badgeBtn.addEventListener('click', () => { if (REC.recording) recStop(); else if (REC.playing) recPause(); else if (REC.paused) recPlay(); });
document.querySelectorAll('[data-rec]').forEach((b) => b.addEventListener('click', () => { const a = b.dataset.rec; if (a === 'record') { if (REC.recording) recStop(); else recStart(); } if (a === 'play') { if (REC.playing) recPause(); else recPlay(); } if (a === 'clear') recClear(); if (a === 'demo') recDemo(); }));
document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => recSpeed(+b.dataset.speed)));
document.querySelectorAll('[data-stage]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.stage; setExtra(k, !(PS[k].on && PS[k].mT > 0)); }));
document.querySelectorAll('[data-stage-act]').forEach((b) => b.addEventListener('click', () => { const a = b.dataset.stageAct; if (a === 'fill') stageFill(true); else if (a === 'clear') stageFill(false); else runDemo(a); }));

/* ---------- loop ---------- */
const clock = new THREE.Clock(); let time = 0, frames = 0, fpsT = 0, fps = 0;
function renderAll() {
  const sd = shadowDirty > 0; const W = innerWidth, H = innerHeight;
  renderer.shadowMap.needsUpdate = sd; renderer.setRenderTarget(rt); renderer.render(mirror.scene, mcam); renderer.setRenderTarget(null);
  if (!split) { renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H); renderer.shadowMap.needsUpdate = sd; renderer.render(real.scene, camera); }
  else { const S = splitRects(); renderer.setScissorTest(true); renderer.setScissor(0, 0, W, H); renderer.setViewport(0, 0, W, H); renderer.setClearColor(real.scene.background, 1); renderer.clear();
    for (const [R, sc, cam] of [[S.a, mirror.scene, camL], [S.b, real.scene, camR]]) { const y = H - R.y - R.h; renderer.setScissor(R.x, y, R.w, R.h); renderer.setViewport(R.x, y, R.w, R.h); renderer.shadowMap.needsUpdate = sd; renderer.render(sc, cam); }
    renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H); stats.splitFrames++; }
  if (shadowDirty > 0) shadowDirty--;
}
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), .05 * (window.__timeScale || 1)) * simScale; time += dt; recUpdate(dt);
  for (let i = timers.length - 1; i >= 0; i--) { timers[i].t -= dt; if (timers[i].t <= 0) { const f = timers[i].fn; timers.splice(i, 1); f(); } }
  if (intro.active) { intro.t += dt; const k = ease(clamp(intro.t / intro.dur)); camera.position.lerpVectors(intro.from, home.pos, k); camera.lookAt(home.tgt); if (intro.t >= intro.dur) endIntro(); }
  else if (flyTo) { flyTo.t += dt; const k = ease(clamp(flyTo.t / flyTo.dur)); camera.position.lerpVectors(flyTo.p0, flyTo.p1, k); controls.target.lerpVectors(flyTo.t0, flyTo.t1, k); if (flyTo.t >= flyTo.dur) flyTo = null; controls.update(); }
  else if (!split) controls.update();
  if (split) layoutSplit();
  let hintKey = null; if (hintOn) hintKey = mirrorNames[Math.floor(time / 1.1) % mirrorNames.length];
  for (const p of mirror.proxies) { const k = p.userData.key; const target = Math.max(k === hoverKey ? .3 : (k === hintKey ? .16 + (reduced ? 0 : .1 * Math.sin(time * 6)) : 0), (mflash[k] || 0) * .45, drag && drag.k === k ? .2 : 0); p.material.opacity = damp(p.material.opacity, target, 14, dt); p.userData.edge.material.opacity = Math.min(1, p.material.opacity * 4); }
  mirror.update(dt); real.update(dt); updateProps(dt); updatePulses(dt); updateRings(dt); for (const k in mflash) mflash[k] = Math.max(0, mflash[k] - dt / .9);
  let fl = 0; for (const k in mflash) fl = Math.max(fl, mflash[k]); for (const m of rimMats) m.opacity = .45 + fl * .5 + (reduced ? 0 : Math.sin(time * 1.5) * .05);
  if (active.led) active.led.emissiveIntensity = night ? 2.2 : 1.4;
  if (switchAnim) { switchAnim.t += dt / .7; const t = switchAnim.t; switchAnim.old.scale.y = Math.max(.001, 1 - ease(clamp(t * 2))); switchAnim.nu.scale.y = t < .5 ? .001 : Math.max(.001, ease(clamp((t - .5) * 2))); shadowDirty = 2;
    if (t >= 1) { switchAnim.old.visible = switchAnim.old === active.group; switchAnim.old.scale.y = 1; switchAnim.nu.scale.y = 1; switchAnim = null; } }
  for (const w of [real, mirror]) for (const k in w.things) if (w.things[k].kick > 0) shadowDirty = Math.max(shadowDirty, 1);
  renderAll();
  frames++; fpsT += dt; if (fpsT >= 1) { fps = frames / fpsT; frames = 0; fpsT = 0; }
}
$('#loading').classList.add('hide'); setTimeout(() => { $('#loading').style.display = 'none'; }, 900);
setTimeout(() => { hintOn = true; }, reduced ? 200 : intro.dur * 1000 + 300);
recUi(); stageUi();
frame();

/* test hooks (read-only helpers, no network) */
const r3 = (v) => +v.toFixed(3);
window.__mirrorDemo = {
  ready: true,
  reduced: () => reduced, sync: () => ({ ...devSt }), stats: () => ({ ...stats }), hover: () => hoverKey,
  fps: () => fps, night: () => night,
  view: () => view, tab: () => tab, scenario: () => scn, cmp: () => cmp,
  recv: () => ({ ...recv }),
  busy: () => Object.values(busy).some(Boolean) || pulses.length > 0 || anyPropBusy(),
  mirrorType: () => mtype, material: () => matMode, split: () => split,
  meshCount: () => ({ real: real.meshes.length, mirror: mirror.meshes.length, assemblies: assemblyMeshes.length, wireNow: allModelMeshes().filter((o) => o.material === WIRE).length, clayNow: allModelMeshes().filter((o) => o.material === CLAY).length }),
  assembly: () => Object.fromEntries(Object.keys(MIRRORS).map((k) => [k, { visible: MIRRORS[k].group.visible, scaleY: r3(MIRRORS[k].group.scale.y) }])),
  props: () => Object.fromEntries(Object.keys(PS).map((k) => { const s = PS[k]; return [k, { mirror: { x: r3(s.mx), z: r3(s.mz), ang: r3(s.mAng) }, real: { x: r3(s.rx), z: r3(s.rz), ang: r3(s.rAng) }, target: { x: r3(s.tx), z: r3(s.tz), ang: r3(s.tAng) }, dragging: s.dragging, releasing: s.releasing, overshoot: +s.overshoot.toFixed(4), moves: s.moves, twists: s.twists }]; })),
  trajectory: () => ({ visible: link.visible && linkMat.opacity > .05, dashed: !!linkMat.isLineDashedMaterial, opacity: r3(linkMat.opacity), trailPoints: trailGeo.drawRange.count, marker: r3(marker.userData.mat.opacity) }),
  propScreenPos: (key) => { const p = glassPoint(propWorld(mirror, key).sub(new THREE.Vector3(0, .07, 0))).project(camera); const r = canvas.getBoundingClientRect(); return { x: (p.x + 1) / 2 * r.width + r.left, y: (1 - p.y) / 2 * r.height + r.top }; },
  deskScreenPos: (x, z) => { const w = mirror.desk.localToWorld(new THREE.Vector3(x, devY, z)); const p = glassPoint(w).project(camera); const r = canvas.getBoundingClientRect(); return { x: (p.x + 1) / 2 * r.width + r.left, y: (1 - p.y) / 2 * r.height + r.top }; },
  state: () => Object.fromEntries(Object.keys(real.things).map((k) => [k, { mirror: mirror.things[k].state, real: real.things[k].state, level: real.things[k].level, realVisual: k === 'lamp' ? +real.things[k].lv.toFixed(2) : k === 'curtain' ? +real.things[k].o.toFixed(2) : (k === 'speaker' || k === 'ac') ? +real.things[k].lv.toFixed(2) : +real.things[k].screen.L.awake.toFixed(2) }])),
  screens: () => Object.fromEntries(DEVS.map((k) => [k, { ...Object.fromEntries(Object.entries(real.things[k].screen.L).map(([a, b]) => [a, +b.toFixed(2)])) }])),
  mirrorScreenPos: (key) => { const p = mirrorPointWorld(mirror.things[key]).project(camera); const r = canvas.getBoundingClientRect(); return { x: (p.x + 1) / 2 * r.width + r.left, y: (1 - p.y) / 2 * r.height + r.top }; },
  // renders one frame and samples pixels in the same task, so the drawing buffer is still valid
  sample: () => { shadowDirty = 1; renderAll(); const gl = renderer.getContext(); const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight; const px = new Uint8Array(4); const seen = new Set(), sl = new Set(), sr = new Set(); const grid = []; let lum = 0, n = 0;
    for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) { gl.readPixels(Math.floor(W * i / 16), Math.floor(H * j / 16), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const key = (px[0] >> 4) + ',' + (px[1] >> 4) + ',' + (px[2] >> 4); seen.add(key); (i < 8 ? sl : i > 8 ? sr : seen).add(key); grid.push(px[0], px[1], px[2]); lum += px[0] + px[1] + px[2]; n++; }
    return { colors: seen.size, avg: lum / n / 3, w: W, h: H, left: sl.size, right: sr.size, grid }; },
  introActive: () => intro.active,
  skipIntro: () => endIntro(),
  setRecv: (k, v) => { recv[k] = v; chipSync(); },

  stage: () => Object.fromEntries(EXTRA.map((k) => { const s = PS[k], mg = mirror.props[k].group, rg = real.props[k].group; const cnt = (g) => { let n = 0; g.traverse((o) => { if (o.isMesh && !o.userData.proxy) n++; }); return n; }; const mw = mg.getWorldPosition(new THREE.Vector3()), rw = rg.getWorldPosition(new THREE.Vector3());
    return [k, { on: s.on, toggling: !!s.toggling, mirrorVisible: mg.visible, realVisible: rg.visible, mirrorScale: r3(s.ms), realScale: r3(s.rs), meshes: { mirror: cnt(mg), real: cnt(rg) }, mirror: { x: r3(mw.x), z: r3(mw.z) }, real: { x: r3(rw.x), z: r3(rw.z) }, extra: k === 'clock' ? { pend: r3(real.props.clock.pend.rotation.z), hand: r3(real.props.clock.minHand.rotation.z) } : k === 'prism' ? { sheet: real.props.prism.sheet.visible && mirror.props.prism.sheet.visible } : {} }]; })),
  propMat: (k) => { const res = {}; for (const [n, w] of [['mirror', mirror], ['real', real]]) { const c = { pbr: 0, clay: 0, wire: 0 }; w.props[k].group.traverse((o) => { if (!o.isMesh || o.userData.proxy || !o.userData.pbr) return; c[o.material === CLAY ? 'clay' : o.material === WIRE ? 'wire' : 'pbr']++; }); res[n] = c; } return res; },
  inMirror: (k) => { const p = propWorld(mirror, k).project(mcam); return Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z < 1; },
  splitVisible: (k) => { const ok = (p) => Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z < 1; return { mirror: ok(propWorld(mirror, k).project(camL)), real: ok(propWorld(real, k).project(camR)) }; },
  realPropScreenPos: (k) => { const p = propWorld(real, k).sub(new THREE.Vector3(0, .05, 0)).project(camera); const r = canvas.getBoundingClientRect(); return { x: (p.x + 1) / 2 * r.width + r.left, y: (1 - p.y) / 2 * r.height + r.top }; },
  sampleAt: (pts) => { shadowDirty = 1; renderAll(); const gl = renderer.getContext(); const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight; const r = canvas.getBoundingClientRect(); const sx = W / r.width, sy = H / r.height; const px = new Uint8Array(4); const out = [];
    for (const p of pts) for (const [dx, dy] of [[0, 0], [-5, 0], [5, 0], [0, -5], [0, 5], [-4, -4], [4, 4], [-4, 4], [4, -4]]) { const x = Math.round((p.x - r.left + dx) * sx), y = Math.round(H - (p.y - r.top + dy) * sy); gl.readPixels(clamp(x, 0, W - 1), clamp(y, 0, H - 1), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); out.push(px[0], px[1], px[2]); } return out; },
  recorder: () => ({ recording: REC.recording, playing: REC.playing, paused: REC.paused, speed: REC.speed, events: REC.events.length, keyframes: kf(), actions: acts(), types: [...new Set(REC.events.map((e) => e.type))], dur: r3(REC.dur), playT: r3(REC.playT), progress: r3(REC.dur ? clamp(REC.playT / REC.dur) : 0), loops: REC.loops, simScale, demo: REC.demo }),
};
