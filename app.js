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

/* ---------- world (built twice: the real room and the mirror copy) ---------- */
let night = false;
const PALETTE = {
  day: { bg: 0xdfe8ee, wall: 0xf0e2d0, floor: 0xb98a5e, hemi: [0xffffff, 0x9a8a78, 1.05], sun: [0xfff2dd, 1.0], sky: 0x9fd4f0, lamp: .55 },
  night: { bg: 0x070b16, wall: 0xcdbfae, floor: 0x9a7650, hemi: [0x5b6fa8, 0x241d2c, .55], sun: [0x6f86c8, .35], sky: 0x0a1230, lamp: 1.9 },
};

function buildWorld(isMirror) {
  const scene = new THREE.Scene();
  const root = new THREE.Group(); scene.add(root);
  if (isMirror) root.scale.x = -1;
  const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1); sun.position.set(-3, 6, 6); scene.add(sun);
  const wallMat = lam(0xf0e2d0), floorMat = lam(0xb98a5e);
  const wallTint = isMirror ? 0xd8f0f2 : null;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 9), floorMat); floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 1); root.add(floor);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(12, 9), wallMat); back.position.set(0, 4.5, -3.5); root.add(back);
  const left = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), wallMat); left.rotation.y = Math.PI / 2; left.position.set(-6, 4.5, 1); root.add(left);
  const right = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), wallMat); right.rotation.y = -Math.PI / 2; right.position.set(6, 4.5, 1); root.add(right);
  const skirtMat = lam(0xffffff); root.add(box(12, .14, .05, skirtMat, 0, .07, -3.47));
  const rug = new THREE.Mesh(new THREE.CircleGeometry(2.1, 40), lam(isMirror ? 0x4a8d93 : 0x3f7f86)); rug.rotation.x = -Math.PI / 2; rug.position.set(0, .01, -.2); rug.scale.y = .62; root.add(rug);
  const rug2 = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.62, 40), lam(0xf2d9a0)); rug2.rotation.x = -Math.PI / 2; rug2.position.set(0, .012, -.2); rug2.scale.y = .62; root.add(rug2);
  // desk
  const woodD = lam(0x7a5434), woodL = lam(0xa9784a);
  const desk = new THREE.Group(); desk.position.set(0, 0, -2.85); root.add(desk);
  desk.add(box(3.4, .07, 1.0, woodL, 0, .8, 0));
  for (const [x, z] of [[-1.6, -.42], [1.6, -.42], [-1.6, .42], [1.6, .42]]) desk.add(box(.07, .8, .07, woodD, x, .4, z));
  desk.add(box(3.3, .06, .9, woodD, 0, .45, 0).translateY(-.0));
  // plant
  const plant = new THREE.Group(); plant.position.set(isMirror ? 3.9 : 5.0, 0, -2.6); root.add(plant);
  plant.add(box(.4, .4, .4, lam(0xc9704f), 0, .2, 0));
  for (let i = 0; i < 7; i++) { const l = new THREE.Mesh(new THREE.ConeGeometry(.12, .7, 6), lam(i % 2 ? 0x3f9a58 : 0x2f7d47)); const a = i / 7 * Math.PI * 2; l.position.set(Math.cos(a) * .12, .7, Math.sin(a) * .12); l.rotation.set(Math.sin(a) * .5, 0, -Math.cos(a) * .5); plant.add(l); }
  // sofa
  const sofa = new THREE.Group(); sofa.position.set(-4.3, 0, -1.2); sofa.rotation.y = Math.PI / 2 - .25; root.add(sofa);
  const sm = lam(0x6d7ea8); sofa.add(box(2.2, .42, .9, sm, 0, .3, 0), box(2.2, .6, .22, sm, 0, .75, -.35), box(.22, .55, .9, sm, -1.1, .5, 0), box(.22, .55, .9, sm, 1.1, .5, 0));
  // blob shadows
  const blob = (x, z, s) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.set(x, .02, z); root.add(m); };
  blob(0, -2.85, 4.2); blob(3.9, -2.9, 1.2); blob(-4.2, -1.4, 3);

  const things = {}; const proxies = []; const screens = [];
  const addProxy = (key, g, cx, cy, cz, sx, sy, sz) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), new THREE.MeshBasicMaterial({ color: 0x7fe8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.set(cx, cy, cz); m.userData.key = key; g.add(m); proxies.push(m);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0xbff6ff, transparent: true, opacity: 0 })); m.add(e); m.userData.edge = e; return m;
  };

  /* lamp */
  {
    const g = new THREE.Group(); g.position.set(isMirror ? -2.35 : -3.0, 0, -2.75); root.add(g);
    g.add(box(.5, .05, .5, lam(0x2d2f36), 0, .025, 0)); const pole = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 1.5, 8), lam(0x2d2f36)); pole.position.y = .8; g.add(pole);
    const shadeMat = lam(0xf6e7c6, { side: THREE.DoubleSide, emissive: 0xffb84d, emissiveIntensity: 0 });
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(.24, .38, .46, 20, 1, true), shadeMat); shade.position.y = 1.75; g.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(.09, 12, 8), new THREE.MeshBasicMaterial({ color: 0x555555 })); bulb.position.y = 1.7; g.add(bulb);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffc468, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); glow.position.y = 1.7; glow.scale.set(2.6, 2.6, 1); g.add(glow);
    const pl = new THREE.PointLight(0xffb866, 0, 9, 1.6); pl.position.set(0, 1.7, .35); g.add(pl);
    const t = { key: 'lamp', name: '台灯', group: g, state: false, level: 0, lv: 0, kick: 0,
      apply(on, uv, level) { this.level = level != null ? level : (on ? 1 : 0); this.state = this.level > 0; this.kick = reduced ? 0 : 1; },
      update(dt) { this.lv = damp(this.lv, this.level, 9, dt); this.kick = Math.max(0, this.kick - dt * 2.2);
        shadeMat.emissiveIntensity = this.lv * 1.1; bulb.material.color.setRGB(lerp(.33, 1, this.lv), lerp(.33, .85, this.lv), lerp(.33, .5, this.lv));
        glow.material.opacity = this.lv * (night ? .8 : .35); pl.intensity = this.lv * PALETTE[night ? 'night' : 'day'].lamp * (isMirror ? .6 : 1);
        g.scale.setScalar(1 + Math.sin(this.kick * Math.PI) * .07); },
      pos() { return new THREE.Vector3(0, 1.7, 0).applyMatrix4(g.matrixWorld); } };
    things.lamp = t; addProxy('lamp', g, 0, 1.0, 0, 1.0, 2.1, .9);
  }
  /* window + curtain */
  {
    const g = new THREE.Group(); g.position.set(isMirror ? 2.35 : 3.75, 2.5, -3.46); root.add(g);
    const skyMat = new THREE.MeshBasicMaterial({ color: 0x9fd4f0 }); g.add(new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.9), skyMat));
    const sc = document.createElement('canvas'); sc.width = 64; sc.height = 112; const sx = sc.getContext('2d'); let sd = 7; for (let i = 0; i < 26; i++) { sd = (sd * 9301 + 49297) % 233280; const a = sd / 233280; sd = (sd * 9301 + 49297) % 233280; const b = sd / 233280; sx.fillStyle = `rgba(255,255,255,${.4 + .5 * a})`; sx.fillRect(a * 64, b * 112, 1.5, 1.5); }
    const stars = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.9), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, opacity: 0 })); stars.position.z = .002; g.add(stars);
    const fm = lam(0xffffff); g.add(box(1.3, .1, .09, fm, 0, .98, .02), box(1.3, .1, .09, fm, 0, -.98, .03), box(.1, 2.06, .09, fm, -.6, 0, .02), box(.1, 2.06, .09, fm, .6, 0, .02), box(.05, 1.9, .05, fm, 0, 0, .03), box(1.1, .05, .05, fm, 0, 0, .03));
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 1.9, 8), lam(0x3a3a40)); rod.rotation.z = Math.PI / 2; rod.position.set(0, 1.17, .22); g.add(rod);
    const cmat = lam(0xd98c6f, { side: THREE.DoubleSide });
    const mk = (s) => { const geo = new THREE.PlaneGeometry(1, 2.2, 14, 1); const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) + .5) * Math.PI * 7) * .045); geo.computeVertexNormals(); const m = new THREE.Mesh(geo, cmat); m.position.set(0, -.0, .24); m.userData.s = s; g.add(m); return m; };
    const pa = mk(-1), pb = mk(1);
    const t = { key: 'curtain', name: '窗帘', group: g, state: false, o: 0, kick: 0,
      apply(open) { this.state = open; this.kick = reduced ? 0 : 1; },
      update(dt) { this.o = damp(this.o, this.state ? 1 : 0, 4.5, dt); this.kick = Math.max(0, this.kick - dt * 2);
        const w = .62 * (1 - .68 * this.o); for (const m of [pa, pb]) { m.scale.x = w; m.position.x = m.userData.s * (.62 - w / 2); }
        const N = night; skyMat.color.setHex(PALETTE[N ? 'night' : 'day'].sky); stars.material.opacity = N ? 1 : 0; },
      pos() { return new THREE.Vector3(0, 0, .3).applyMatrix4(g.matrixWorld); } };
    t.pa = pa; t.pb = pb; t.apply(false); t.o = 0;
    things.curtain = t; addProxy('curtain', g, 0, .05, .25, 1.45, 2.35, .3);
  }
  /* air conditioner on the back wall */
  {
    const g = new THREE.Group(); g.position.set(isMirror ? -2.3 : -4.0, isMirror ? 3.15 : 3.45, -3.32); root.add(g);
    g.add(box(1.25, .34, .26, lam(0xf4f6f8), 0, 0, 0)); g.add(box(1.18, .035, .02, lam(0xc9cfd5), 0, -.12, .135));
    const ledM = new THREE.MeshBasicMaterial({ color: 0x333344 }); const led = new THREE.Mesh(new THREE.CircleGeometry(.03, 12), ledM); led.position.set(.48, .06, .132); g.add(led);
    const flows = []; for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(1.0, .07), new THREE.MeshBasicMaterial({ color: 0x8fdcff, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); f.rotation.x = -.9; g.add(f); flows.push(f); }
    const t = { key: 'ac', name: '空调', group: g, state: false, lv: 0, ph: 0, kick: 0,
      apply(on) { this.state = on; this.kick = reduced ? 0 : 1; },
      update(dt) { this.lv = damp(this.lv, this.state ? 1 : 0, 6, dt); this.ph += dt; this.kick = Math.max(0, this.kick - dt * 2.4);
        ledM.color.setRGB(.2 + .2 * this.lv, .2 + .7 * this.lv, .27 + .73 * this.lv);
        flows.forEach((f, i) => { const p = (this.ph * .6 + i / 4) % 1; f.position.set(0, -.22 - p * .85, .2 + p * .5); f.scale.x = 1 + p * .5; f.material.opacity = this.lv * (1 - p) * .6; });
        g.scale.setScalar(1 + Math.sin(this.kick * Math.PI) * .05); },
      pos() { return new THREE.Vector3(0, 0, .2).applyMatrix4(g.matrixWorld); } };
    things.ac = t; addProxy('ac', g, 0, -.2, .15, 1.45, .8, .5);
  }
  /* devices on the desk */
  const dark = lam(0x20242c), mid = lam(0x3a3f4a);
  const devY = .835;
  const mkDevice = (key, name, x, z, build, sw, sh, proxy) => {
    const g = new THREE.Group(); g.position.set(x, devY, z); desk.add(g);
    const scr = new Screen(sw, sh); screens.push(scr); const part = build(g, scr);
    const t = { key, name, group: g, screen: scr, state: false, kick: 0,
      apply(on, uv) { this.state = on; scr.T.awake = on ? 1 : 0; if (on) scr.ripple(uv ? uv.x : .5, uv ? uv.y : .5); else scr.ripples.length = 0; this.kick = reduced ? 0 : 1; },
      tap(uv) { scr.ripple(uv ? uv.x : .5, uv ? uv.y : .5); this.kick = reduced ? 0 : Math.max(this.kick, .7); },
      update(dt) { this.kick = Math.max(0, this.kick - dt * 2.6); g.position.y = devY + Math.sin(this.kick * Math.PI) * .035; scr.update(dt); },
      pos() { return new THREE.Vector3(0, part.h, 0).applyMatrix4(g.matrixWorld); } };
    things[key] = t; addProxy(key, g, proxy[0], proxy[1], proxy[2], proxy[3], proxy[4], proxy[5]); return t;
  };
  mkDevice('laptop', '电脑', -1.1, .05, (g, s) => {
    g.add(box(1.0, .035, .7, mid, 0, .018, 0)); const lid = new THREE.Group(); lid.position.set(0, .035, -.33); lid.rotation.x = -.3; g.add(lid);
    lid.add(box(1.0, .66, .03, dark, 0, .33, 0)); s.mesh.position.set(0, .33, .02); lid.add(s.mesh); return { h: .5 };
  }, .9, .56, [0, .42, 0, 1.2, .95, .9]);
  mkDevice('tablet', '平板', -.05, .12, (g, s) => {
    const p = new THREE.Group(); p.position.set(0, 0, -.1); p.rotation.x = -.32; g.add(p);
    p.add(box(.84, .6, .035, dark, 0, .3, 0)); s.mesh.position.set(0, .3, .02); p.add(s.mesh); g.add(box(.5, .03, .22, mid, 0, .015, -.08)); return { h: .45 };
  }, .76, .52, [0, .33, 0, 1.0, .75, .6]);
  mkDevice('phone', '手机', .8, .2, (g, s) => {
    const p = new THREE.Group(); p.rotation.x = -.3; g.add(p);
    p.add(box(.4, .78, .04, dark, 0, .39, 0)); s.mesh.position.set(0, .39, .022); p.add(s.mesh); return { h: .4 };
  }, .35, .7, [0, .4, 0, .65, .95, .5]);
  /* speaker */
  {
    const g = new THREE.Group(); g.position.set(1.4, devY, .05); desk.add(g);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(.24, .26, .72, 20), lam(0x383c46)); body.position.y = .36; g.add(body);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(.245, .245, .03, 20), lam(0x1f2229)); cap.position.y = .735; g.add(cap);
    const wooferMat = new THREE.MeshBasicMaterial({ color: 0x15171c });
    const woofer = new THREE.Mesh(new THREE.CircleGeometry(.14, 24), wooferMat); woofer.position.set(0, .34, .25); g.add(woofer);
    const wRing = new THREE.Mesh(new THREE.RingGeometry(.14, .17, 24), new THREE.MeshBasicMaterial({ color: 0x2b2e36, side: THREE.DoubleSide })); wRing.position.set(0, .34, .252); g.add(wRing);
    const rings = []; for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.RingGeometry(.9, 1, 40), new THREE.MeshBasicMaterial({ color: 0xc08cff, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); r.position.set(0, .34, .28); g.add(r); rings.push(r); }
    const t = { key: 'speaker', name: '音箱', group: g, state: false, kick: 0, lv: 0, ph: 0,
      apply(on) { this.state = on; this.kick = reduced ? 0 : 1; },
      update(dt) { this.kick = Math.max(0, this.kick - dt * 2.4); this.lv = damp(this.lv, this.state ? 1 : 0, 8, dt); this.ph += dt;
        const beat = this.lv * (.5 + .5 * Math.sin(this.ph * 9)); woofer.scale.setScalar(1 + beat * .12); wooferMat.color.setRGB(.08 + .45 * this.lv * (.4 + beat * .6), .09 + .2 * this.lv, .11 + .75 * this.lv * (.4 + beat * .6));
        rings.forEach((r, i) => { const p = ((this.ph * .75 + i / 3) % 1); r.scale.setScalar(.06 + p * .5); r.material.opacity = this.lv * (1 - p) * .9; });
        g.scale.setScalar(1 + Math.sin(this.kick * Math.PI) * .06); },
      pos() { return new THREE.Vector3(0, .5, .1).applyMatrix4(g.matrixWorld); } };
    things.speaker = t; addProxy('speaker', g, 0, .38, 0, .75, .95, .75);
  }

  const world = { scene, root, things, proxies, screens, hemi, sun, wallMat, floorMat, skirtMat,
    theme() { const P = PALETTE[night ? 'night' : 'day']; hemi.color.setHex(P.hemi[0]); hemi.groundColor.setHex(P.hemi[1]); hemi.intensity = P.hemi[2]; sun.color.setHex(P.sun[0]); sun.intensity = P.sun[1];
      wallMat.color.setHex(isMirror ? (night ? 0xbcc9d0 : 0xe4eeee) : P.wall); floorMat.color.setHex(P.floor); scene.background = new THREE.Color(isMirror ? (night ? 0x0b1424 : 0xd5e6ea) : P.bg); },
    update(dt) { for (const k in things) things[k].update(dt); } };
  world.theme(); return world;
}

const real = buildWorld(false);
const mirror = buildWorld(true);
const mirrorNames = Object.keys(mirror.things);
real.proxies.forEach((p) => { p.visible = false; }); // pick proxies only matter inside the mirror

/* ---------- mirror (render target shown on the wall) ---------- */
const MW = 4.4, MH = 2.75, MY = 2.75, MZ = -3.455;
const RT_W = isTouch ? 640 : 800, RT_H = Math.round(RT_W * MH / MW);
const rt = new THREE.WebGLRenderTarget(RT_W, RT_H, { samples: 4 });
const mcam = new THREE.PerspectiveCamera(2 * Math.atan(1.8 / 10) * 180 / Math.PI, MW / MH, .5, 40);
mcam.position.set(0, 1.8, 7.5); mcam.lookAt(0, 1.8, -2.5); mcam.updateMatrixWorld();
const mirrorMat = new THREE.MeshBasicMaterial({ map: rt.texture });
const mirrorMesh = new THREE.Mesh(new THREE.PlaneGeometry(MW, MH), mirrorMat); mirrorMesh.position.set(0, MY, MZ); real.root.add(mirrorMesh);
const halo = new THREE.Mesh(new THREE.PlaneGeometry(MW * 1.6, MH * 1.9), new THREE.MeshBasicMaterial({ map: radialTex([[0, 'rgba(120,230,255,.9)'], [.5, 'rgba(120,230,255,.25)'], [1, 'rgba(120,230,255,0)']]), transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false }));
halo.position.set(0, MY, MZ - .01); real.root.add(halo);
const frameMat = new THREE.MeshBasicMaterial({ color: 0x5fd0ea });
const ft = .13; const fr = new THREE.Group(); fr.position.set(0, MY, MZ + .02); real.root.add(fr);
fr.add(box(MW + ft * 2, ft, .12, frameMat, 0, MH / 2 + ft / 2, 0), box(MW + ft * 2, ft, .12, frameMat, 0, -MH / 2 - ft / 2, 0), box(ft, MH, .12, frameMat, -MW / 2 - ft / 2, 0, 0), box(ft, MH, .12, frameMat, MW / 2 + ft / 2, 0, 0));
const sheenCv = document.createElement('canvas'); sheenCv.width = 256; sheenCv.height = 8; { const x = sheenCv.getContext('2d'); const g = x.createLinearGradient(0, 0, 256, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(.5, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 8); }
const sheenTex = new THREE.CanvasTexture(sheenCv); sheenTex.wrapS = THREE.RepeatWrapping; sheenTex.repeat.set(.6, 1);
const sheen = new THREE.Mesh(new THREE.PlaneGeometry(MW, MH), new THREE.MeshBasicMaterial({ map: sheenTex, transparent: true, opacity: .12, blending: THREE.AdditiveBlending, depthWrite: false })); sheen.position.set(0, MY, MZ + .004); real.root.add(sheen);
const mirrorLight = new THREE.PointLight(0x7fe8ff, 1.2, 9, 1.5); mirrorLight.position.set(0, MY, -2.4); real.scene.add(mirrorLight);
real.root.updateMatrixWorld(true); mirror.root.updateMatrixWorld(true);

/* ---------- main camera & controls ---------- */
const camera = new THREE.PerspectiveCamera(45, 1, .1, 60);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = !reduced; controls.dampingFactor = .08; controls.enablePan = false;
controls.minPolarAngle = 1.05; controls.maxPolarAngle = 1.62; controls.minAzimuthAngle = -.75; controls.maxAzimuthAngle = .75;
controls.rotateSpeed = .6; controls.zoomSpeed = .7;
let home = { pos: new THREE.Vector3(), tgt: new THREE.Vector3(0, 1.9, -2.2), fov: 45 };
function layout() {
  const w = innerWidth, h = innerHeight, a = w / h; renderer.setSize(w, h, false);
  camera.aspect = a;
  const portrait = a < .9;
  // fit ~7.6 world units across, keep scene above the bottom panel on phones
  const need = portrait ? 7.4 : 10.4;
  camera.fov = portrait ? 58 : 45;
  const halfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  let d = need / (2 * halfV * Math.min(a, 1.9));
  d = clamp(d, 6, 16);
  home.tgt.set(0, portrait ? 0.9 : 1.55, -2.2);
  home.pos.set(0, portrait ? 2.9 : 3.0, -2.2 + d);
  controls.minDistance = Math.min(d * .55, 4.5); controls.maxDistance = d * 1.12;
  camera.updateProjectionMatrix();
}
layout(); addEventListener('resize', layout);
camera.position.set(-6.5, 6.2, home.pos.z + 5); controls.target.copy(home.tgt); controls.enabled = false;
let intro = { t: 0, dur: reduced ? .01 : 3.4, active: true, from: camera.position.clone() };
function endIntro() { intro.active = false; camera.position.copy(home.pos); controls.target.copy(home.tgt); controls.enabled = true; controls.update(); }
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
function mirrorPointWorld(thing) { // where the mirror-world object appears on the mirror plane (in real-room coordinates)
  const wp = thing.pos().project(mcam); return new THREE.Vector3(wp.x * MW / 2, MY + wp.y * MH / 2, MZ + .1);
}
let busy = {};
const dimEl = $('#dim'), dimV = $('#dimv');
function syncDim() { const v = Math.round(mirror.things.lamp.level * 100); dimEl.value = v; dimV.textContent = v + '%'; }
/* ---- feedback state: per-device status, toast, rings ---- */
const SZ = { lamp: 1.5, curtain: 2.4, ac: 1.8, phone: .9, laptop: 1.3, tablet: 1.1, speaker: 1.1 };
const devSt = { phone: 'idle', laptop: 'idle', tablet: 'idle' };
const ST_TXT = { syncing: '同步中', done: '已同步', skip: '已跳过' };
const stats = { ringMirror: 0, ringReal: 0, beams: 0 };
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
  if (busy[key] || !mirror.things[key]) return false; busy[key] = true; hintOn = false;
  const m = mirror.things[key], r = real.things[key]; const isDev = DEVS.includes(key);
  let level = null, next;
  if (key === 'lamp') { level = opts.level != null ? opts.level : (opts.to != null ? (opts.to ? 1 : 0) : (m.state ? 0 : 1)); next = level > 0; }
  else next = opts.to != null ? opts.to : !m.state;
  const nm = NAMES[key]; const act = (key === 'lamp' && level > 0 && level < 1) ? '亮度调到 ' + Math.round(level * 100) + '%' : ACT[key][next ? 0 : 1];
  const sel = Object.keys(recv).filter((k) => recv[k]);
  const selTxt = sel.length ? sel.map((k) => NAMES[k]).join('、') : '无';
  const receivesSelf = !isDev || recv[key];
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

/* ---------- picking ---------- */
const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
function pickMirror(clientX, clientY) {
  const r = canvas.getBoundingClientRect(); ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera); const hit = ray.intersectObject(mirrorMesh, false)[0]; if (!hit || !hit.uv) return null;
  const n = new THREE.Vector2(hit.uv.x * 2 - 1, hit.uv.y * 2 - 1); ray.setFromCamera(n, mcam);
  const h = ray.intersectObjects(mirror.proxies, false)[0]; if (!h) return null;
  const key = h.object.userData.key; let uv = new THREE.Vector2(.5, .5);
  if (mirror.things[key].screen) { // map hit to the device screen's own uv for the "same tap" ripple
    const sm = mirror.things[key].screen.mesh; const hs = ray.intersectObject(sm, false)[0]; if (hs && hs.uv) uv = hs.uv.clone(); else uv = new THREE.Vector2(.5 + (Math.random() - .5) * .3, .5 + (Math.random() - .5) * .3);
  }
  return { key, uv, pt: hit.point.clone() };
}
let hoverKey = null, hintOn = false;
const tipEl = $('#tip');
function setHover(k, e) { hoverKey = k; canvas.style.cursor = k ? 'pointer' : (isDragging ? 'grabbing' : 'grab');
  if (k && e) { tipEl.textContent = '点一下：' + NAMES[k]; const w = tipEl.offsetWidth || 90; tipEl.style.left = Math.min(e.clientX + 14, innerWidth - w - 8) + 'px'; tipEl.style.top = Math.max(8, e.clientY - 34) + 'px'; tipEl.classList.add('show'); } else tipEl.classList.remove('show'); }
let isDragging = false, down = null;
canvas.addEventListener('pointerdown', (e) => { tipEl.classList.remove('show'); if (intro.active) { endIntro(); } down = { x: e.clientX, y: e.clientY, t: performance.now() }; isDragging = true; });
addEventListener('pointerup', (e) => { isDragging = false; if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dtm = performance.now() - down.t; const d0 = down; down = null; if (e.target !== canvas) return;
  if (moved < 8 && dtm < 600) { const p = pickMirror(e.clientX, e.clientY); if (p) trigger(p.key, p.uv, { pt: p.pt }); } });
canvas.addEventListener('pointermove', (e) => { if (isDragging || e.pointerType === 'touch') return; const p = pickMirror(e.clientX, e.clientY); setHover(p ? p.key : null, e); });
canvas.addEventListener('pointerleave', () => setHover(null));

/* ---------- UI wiring ---------- */
function chipSync() { document.querySelectorAll('.chip').forEach((b) => b.setAttribute('aria-pressed', recv[b.dataset.dev])); refreshIdle(); }
document.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.dev; recv[k] = !recv[k]; setSt(k, 'idle'); chipSync(); const sel = Object.keys(recv).filter((x) => recv[x]).map((x) => NAMES[x]); caption(`现在接收镜中操作的设备：${sel.length ? sel.join('、') : '无'}<small>没选中的设备，不会收到同步</small>`, 0); }));
chipSync();
document.querySelectorAll('.q[data-q]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.q; trigger(k, new THREE.Vector2(.3 + Math.random() * .4, .3 + Math.random() * .4)); }));
dimEl.addEventListener('input', () => { dimV.textContent = dimEl.value + '%'; });
dimEl.addEventListener('change', () => { if (!trigger('lamp', null, { level: +dimEl.value / 100 })) { syncDim(); caption('台灯上一次同步还没完成，稍等一下再调<small>概念示意</small>', 0); } });
const dn = $('#dn');
function setNight(n) { night = n; dn.checked = !n; document.body.classList.toggle('night', n); real.theme(); mirror.theme(); halo.material.opacity = n ? .75 : .5; frameMat.color.setHex(n ? 0x7fe3ff : 0x5fd0ea); mirrorLight.intensity = n ? 1.6 : 1.2; }
dn.addEventListener('change', () => { setNight(!dn.checked); toast(night ? '已切至夜间模式' : '已切至日间模式', 2200); });

/* camera presets */
let view = 'home';
function setView(name) {
  if (intro.active) endIntro(); view = name;
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === name));
  if (name === 'mirror') { const a = innerWidth / innerHeight; fly(new THREE.Vector3(0, a < .9 ? 2.2 : 2.6, MZ + (a < .9 ? 10.2 : 5.2)), new THREE.Vector3(0, a < .9 ? 1.6 : 2.3, -3)); }
  else if (name === 'real') { const off = home.pos.clone().sub(home.tgt).multiplyScalar(.85).applyAxisAngle(new THREE.Vector3(0, 1, 0), .62); const t = new THREE.Vector3(.4, innerWidth / innerHeight < .9 ? .9 : 1.3, -2.6); fly(t.clone().add(off), t); }
  else fly(home.pos, home.tgt);
}
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

/* reset */
function clearRun() { for (const r of rings) { r.on = false; r.s.visible = false; } for (const b of beams) { b.used = false; b.m.visible = false; } timers.length = 0; for (const p of pulses) p.sprites.forEach((s) => { s.visible = false; s.userData.used = false; s.material.opacity = 0; }); pulses.length = 0; busy = {}; }
function resetStates() {
  clearRun();
  for (const w of [real, mirror]) for (const k in w.things) { const t = w.things[k]; t.state = false; if ('level' in t) t.level = 0; if (t.screen) { Object.keys(t.screen.T).forEach((x) => { t.screen.T[x] = 0; }); t.screen.ripples.length = 0; } }
  syncDim(); for (const k of DEVS) devSt[k] = 'idle'; refreshIdle();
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
  if (g === '1') { setView(view === 'mirror' ? 'real' : 'mirror'); caption('视角已切换。也可以直接拖动画面旋转。<small>右上角「全景」回到默认视角</small>', 0); }
  if (g === '2') { setView('home'); trigger('lamp', null, { to: !mirror.things.lamp.state }); }
  if (g === '3') { setTab('op'); caption('在下面「同步到」里点手机、电脑、平板，选中的设备才会收到同步。', 0); }
  if (g === '4') setTab('scene');
}));

/* ---------- loop ---------- */
const clock = new THREE.Clock(); let time = 0, frames = 0, fpsT = 0, fps = 0;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), .05 * (window.__timeScale || 1)); time += dt;
  for (let i = timers.length - 1; i >= 0; i--) { timers[i].t -= dt; if (timers[i].t <= 0) { const f = timers[i].fn; timers.splice(i, 1); f(); } }
  if (intro.active) { intro.t += dt; const k = ease(clamp(intro.t / intro.dur)); camera.position.lerpVectors(intro.from, home.pos, k); camera.lookAt(home.tgt); if (intro.t >= intro.dur) endIntro(); }
  else if (flyTo) { flyTo.t += dt; const k = ease(clamp(flyTo.t / flyTo.dur)); camera.position.lerpVectors(flyTo.p0, flyTo.p1, k); controls.target.lerpVectors(flyTo.t0, flyTo.t1, k); if (flyTo.t >= flyTo.dur) flyTo = null; controls.update(); }
  else controls.update();
  // hover + hint highlight on mirror-world proxies
  let hintKey = null; if (hintOn) hintKey = mirrorNames[Math.floor(time / 1.1) % mirrorNames.length];
  for (const p of mirror.proxies) { const k = p.userData.key; const target = Math.max(k === hoverKey ? .3 : (k === hintKey ? .16 + (reduced ? 0 : .1 * Math.sin(time * 6)) : 0), (mflash[k] || 0) * .45); p.material.opacity = damp(p.material.opacity, target, 14, dt); p.userData.edge.material.opacity = Math.min(1, p.material.opacity * 4); }
  mirror.update(dt); real.update(dt); updatePulses(dt); updateRings(dt); for (const k in mflash) mflash[k] = Math.max(0, mflash[k] - dt / .9);
  if (!reduced) sheenTex.offset.x = (time * .05) % 1; halo.material.opacity = (night ? .75 : .5) + (reduced ? 0 : Math.sin(time * 1.5) * .05);
  renderer.setRenderTarget(rt); renderer.render(mirror.scene, mcam); renderer.setRenderTarget(null);
  renderer.render(real.scene, camera);
  frames++; fpsT += dt; if (fpsT >= 1) { fps = frames / fpsT; frames = 0; fpsT = 0; }
}
$('#loading').classList.add('hide'); setTimeout(() => { $('#loading').style.display = 'none'; }, 900);
setTimeout(() => { hintOn = true; }, reduced ? 200 : intro.dur * 1000 + 300);
frame();

/* test hooks (read-only helpers, no network) */
window.__mirrorDemo = {
  ready: true,
  reduced: () => reduced, sync: () => ({ ...devSt }), stats: () => ({ ...stats }), hover: () => hoverKey,
  fps: () => fps,
  night: () => night,
  view: () => view, tab: () => tab, scenario: () => scn, cmp: () => cmp,
  recv: () => ({ ...recv }),
  busy: () => Object.values(busy).some(Boolean) || pulses.length > 0,
  state: () => Object.fromEntries(Object.keys(real.things).map((k) => [k, { mirror: mirror.things[k].state, real: real.things[k].state, level: real.things[k].level, realVisual: k === 'lamp' ? +real.things[k].lv.toFixed(2) : k === 'curtain' ? +real.things[k].o.toFixed(2) : (k === 'speaker' || k === 'ac') ? +real.things[k].lv.toFixed(2) : +real.things[k].screen.L.awake.toFixed(2) }])),
  screens: () => Object.fromEntries(DEVS.map((k) => [k, { ...Object.fromEntries(Object.entries(real.things[k].screen.L).map(([a, b]) => [a, +b.toFixed(2)])) }])),
  mirrorScreenPos: (key) => { const t = mirror.things[key]; const wp = t.pos().project(mcam); const mp = new THREE.Vector3(wp.x * MW / 2, MY + wp.y * MH / 2, MZ).applyMatrix4(real.root.matrixWorld).project(camera); const r = canvas.getBoundingClientRect(); return { x: (mp.x + 1) / 2 * r.width + r.left, y: (1 - mp.y) / 2 * r.height + r.top }; },
  // renders one frame and samples pixels in the same task, so the drawing buffer is still valid
  sample: () => { renderer.setRenderTarget(rt); renderer.render(mirror.scene, mcam); renderer.setRenderTarget(null); renderer.render(real.scene, camera); const gl = renderer.getContext(); const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight; const px = new Uint8Array(4); const seen = new Set(); let lum = 0, n = 0; for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) { gl.readPixels(Math.floor(W * i / 12), Math.floor(H * j / 12), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); seen.add((px[0] >> 4) + ',' + (px[1] >> 4) + ',' + (px[2] >> 4)); lum += px[0] + px[1] + px[2]; n++; } return { colors: seen.size, avg: lum / n / 3, w: W, h: H }; },
  introActive: () => intro.active,
  skipIntro: () => endIntro(),
  setRecv: (k, v) => { recv[k] = v; chipSync(); },
};
