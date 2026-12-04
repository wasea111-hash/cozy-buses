import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const G = {};
export const geo = (k, f) => G[k] || (G[k] = f());
const M = {};
export const mat = (hex, opts = {}) => {
  const k = hex + JSON.stringify(opts);
  return M[k] || (M[k] = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.55, ...opts }));
};

const rbox = (w, h, d, r) => geo(`rb${w},${h},${d},${r}`, () => new RoundedBoxGeometry(w, h, d, 3, r));
const box = (w, h, d) => geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));

function add(parent, g, m, x, y, z) {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

// Сборщик: много мелких деталей одного материала склеиваются в одну сетку —
// красиво и не тормозит на телефоне.
class Merger {
  constructor() { this.parts = new Map(); this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); }
  put(g, material, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const gg = g.index ? g.toNonIndexed() : g.clone();
    this.q.setFromEuler(this.e.set(rx, ry, rz));
    this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(sx, sy, sz));
    gg.applyMatrix4(this.m);
    for (const k of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(k)) gg.deleteAttribute(k);
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push(gg);
  }
  build(parent, geos) {
    for (const [material, list] of this.parts) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      geos.push(merged);
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }
}

export const MYSTERY = 0xaab2bd;

// ---------- автобус ----------
// Локально: длина вдоль Z, перед смотрит в -Z.
export function makeBus(len, colorHex, seats) {
  const root = new THREE.Group();
  const inner = new THREE.Group();
  root.add(inner);
  const L = len * 0.9;
  const c = new THREE.Color(colorHex);
  const bodyMat = new THREE.MeshStandardMaterial({ color: c.clone(), roughness: 0.35 });
  const skirtMat = new THREE.MeshStandardMaterial({ color: c.clone().multiplyScalar(0.7), roughness: 0.6 });
  const roofMat = new THREE.MeshStandardMaterial({ color: c.clone().lerp(new THREE.Color(0xffffff), 0.3), roughness: 0.5 });
  const glass = mat(0x2a3652, { roughness: 0.12, metalness: 0.25 });
  const white = mat(0xfbf8f1, { roughness: 0.45 });
  const dark = mat(0x3a3d48, { roughness: 0.7 });
  const chrome = mat(0xd8dde6, { roughness: 0.25, metalness: 0.6 });
  const head = mat(0xfff3c4, { emissive: 0xffe08a, emissiveIntensity: 0.8 });
  const tail = mat(0xff4a4a, { emissive: 0xff2020, emissiveIntensity: 0.5 });
  const sign = mat(0xffd36b, { emissive: 0xffa800, emissiveIntensity: 0.6 });

  const mg = new Merger();
  // кузов, юбка, белая полоса
  mg.put(rbox(0.8, 0.46, L, 0.15), bodyMat, 0, 0.44, 0);
  mg.put(rbox(0.83, 0.14, L - 0.04, 0.06), skirtMat, 0, 0.24, 0);
  mg.put(box(0.824, 0.04, L - 0.34), white, 0, 0.345, 0);
  // окна + стойки между ними
  mg.put(box(0.815, 0.16, L - 0.55), glass, 0, 0.51, 0.06);
  const n = Math.max(2, Math.round((L - 0.55) / 0.42));
  const w0 = -L / 2 + 0.275 + 0.06, w1 = L / 2 - 0.275 + 0.06;
  for (let i = 1; i < n; i++) mg.put(box(0.82, 0.17, 0.045), bodyMat, 0, 0.51, w0 + ((w1 - w0) * i) / n);
  // лобовое, заднее, табло маршрута
  mg.put(box(0.66, 0.2, 0.04), glass, 0, 0.5, -L / 2 - 0.005);
  mg.put(box(0.6, 0.13, 0.04), glass, 0, 0.52, L / 2 + 0.005);
  mg.put(box(0.46, 0.065, 0.03), sign, 0, 0.64, -L / 2 - 0.012);
  // дверь справа спереди
  mg.put(box(0.012, 0.32, 0.34), dark, 0.413, 0.42, -L / 2 + 0.5);
  mg.put(box(0.016, 0.28, 0.14), glass, 0.414, 0.44, -L / 2 + 0.42);
  mg.put(box(0.016, 0.28, 0.14), glass, 0.414, 0.44, -L / 2 + 0.58);
  // крыша
  mg.put(rbox(0.7, 0.07, L - 0.22, 0.03), roofMat, 0, 0.69, 0);
  // бамперы
  mg.put(rbox(0.84, 0.08, 0.09, 0.03), dark, 0, 0.17, -L / 2 + 0.02);
  mg.put(rbox(0.84, 0.08, 0.09, 0.03), dark, 0, 0.17, L / 2 - 0.02);
  // зеркала
  for (const sx of [-1, 1]) {
    mg.put(box(0.1, 0.025, 0.025), dark, sx * 0.45, 0.6, -L / 2 + 0.1);
    mg.put(box(0.035, 0.11, 0.06), dark, sx * 0.5, 0.55, -L / 2 + 0.1);
  }
  // фары и стопы
  for (const sx of [-0.26, 0.26]) {
    mg.put(box(0.14, 0.07, 0.03), head, sx, 0.3, -L / 2 - 0.012);
    mg.put(box(0.1, 0.06, 0.03), tail, sx, 0.3, L / 2 + 0.012);
  }
  // стрелка направления
  const arrowG = geo('arrow', () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.17); s.lineTo(-0.15, -0.04); s.lineTo(-0.05, -0.04); s.lineTo(-0.05, -0.13);
    s.lineTo(0.05, -0.13); s.lineTo(0.05, -0.04); s.lineTo(0.15, -0.04); s.closePath();
    const g = new THREE.ShapeGeometry(s);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  mg.put(arrowG, white, 0, 0.73, -L / 2 + 0.3);

  // места на крыше
  const rows = seats / 2;
  const zStart = -L / 2 + 0.58, zEnd = L / 2 - 0.22;
  const step = (zEnd - zStart) / rows;
  const dotG = geo('dot', () => new THREE.CylinderGeometry(0.085, 0.085, 0.025, 16));
  const heads = [];
  for (let i = 0; i < rows; i++) {
    for (const sx of [-0.155, 0.155]) {
      const z = zStart + step * (i + 0.5);
      mg.put(dotG, white, sx, 0.735, z);
      heads.push(new THREE.Vector3(sx, 0.8, z));
    }
  }
  // колёса
  const wheelG = geo('wheel', () => { const g = new THREE.CylinderGeometry(0.16, 0.16, 0.12, 16); g.rotateZ(Math.PI / 2); return g; });
  const hubG = geo('hub', () => { const g = new THREE.CylinderGeometry(0.075, 0.075, 0.13, 6); g.rotateZ(Math.PI / 2); return g; });
  const tire = mat(0x2b2b33, { roughness: 0.9 });
  for (const sx of [-0.39, 0.39]) {
    for (const sz of [-(L / 2 - 0.33), L / 2 - 0.33]) {
      mg.put(wheelG, tire, sx, 0.16, sz);
      mg.put(hubG, chrome, sx * 1.02, 0.16, sz);
    }
  }
  const geos = [];
  mg.build(inner, geos);
  const wheels = [];

  return { root, inner, bodyMat, skirtMat, roofMat, heads, wheels, L, geos, mats: [bodyMat, skirtMat, roofMat] };
}

export function setBusColor(vis, hex) {
  const c = new THREE.Color(hex);
  vis.bodyMat.color.copy(c);
  vis.skirtMat.color.copy(c.clone().multiplyScalar(0.7));
  vis.roofMat.color.copy(c.clone().lerp(new THREE.Color(0xffffff), 0.3));
}

export function disposeBus(vis) {
  vis.mats.forEach((m) => m.dispose());
  vis.geos.forEach((g) => g.dispose());
}

// ---------- значки-спрайты ----------
const texCache = {};
function canvasTex(key, draw) {
  if (texCache[key]) return texCache[key];
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  draw(cv.getContext('2d'));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return (texCache[key] = t);
}

export function makeQMark() {
  const tex = canvasTex('q', (g) => {
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath(); g.arc(64, 64, 54, 0, Math.PI * 2); g.fill();
    g.lineWidth = 8; g.strokeStyle = '#8a93a3'; g.stroke();
    g.fillStyle = '#5b6474';
    g.font = 'bold 84px Nunito, Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('?', 64, 70);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  s.scale.set(0.55, 0.55, 0.55);
  s.position.y = 1.15;
  s.renderOrder = 5;
  return s;
}

const heartTex = () => canvasTex('heart', (g) => {
  g.fillStyle = '#ff6fa0';
  g.beginPath();
  g.moveTo(64, 112);
  g.bezierCurveTo(10, 72, 8, 28, 40, 22);
  g.bezierCurveTo(54, 20, 62, 30, 64, 40);
  g.bezierCurveTo(66, 30, 74, 20, 88, 22);
  g.bezierCurveTo(120, 28, 118, 72, 64, 112);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.6)';
  g.beginPath(); g.ellipse(42, 42, 10, 6, -0.6, 0, Math.PI * 2); g.fill();
});

// ---------- пассажир ----------
const SKIN = [0xffdbb5, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffe4d0];
const HAIR = [0x3b2a20, 0x5a3825, 0x1d1d1f, 0xd9a441, 0xa0522d, 0x8f8f8f, 0xe07a5f];

export const HIDDEN_SHIRT = 0xb9bfca;
export function makePerson(colorHex, vip = false, hidden = false) {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const bodyG = geo('pbody', () => new THREE.CapsuleGeometry(0.105, 0.13, 4, 12));
  const headG = geo('phead', () => new THREE.SphereGeometry(0.1, 16, 12));
  const hairG = geo('phair', () => new THREE.SphereGeometry(0.105, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.55));
  const eyeG = geo('peye', () => new THREE.SphereGeometry(0.016, 6, 6));
  const armG = geo('parm', () => { const a = new THREE.CapsuleGeometry(0.032, 0.1, 3, 6); a.translate(0, -0.07, 0); return a; });
  const legG = geo('pleg', () => new THREE.CapsuleGeometry(0.035, 0.05, 3, 6));
  const shirt = mat(hidden ? HIDDEN_SHIRT : colorHex, { roughness: 0.5 });
  const shirts = [];
  shirts.push(add(body, bodyG, shirt, 0, 0.22, 0));
  const skin = mat(SKIN[Math.floor(Math.random() * SKIN.length)]);
  add(body, headG, skin, 0, 0.47, 0);
  const hairStyle = Math.random();
  const hairM = mat(HAIR[Math.floor(Math.random() * HAIR.length)]);
  const hair = add(body, hairG, hairM, 0, 0.485, -0.01);
  hair.rotation.x = -0.25;
  if (hairStyle < 0.3) add(body, geo('bun', () => new THREE.SphereGeometry(0.045, 8, 6)), hairM, 0, 0.58, -0.05);
  for (const sx of [-0.036, 0.036]) {
    const e = new THREE.Mesh(eyeG, mat(0x222222));
    e.position.set(sx, 0.48, 0.092);
    body.add(e);
  }
  // щёчки
  if (Math.random() < 0.6) for (const sx of [-0.06, 0.06]) {
    const ch = new THREE.Mesh(eyeG, mat(0xff9a9a));
    ch.position.set(sx, 0.455, 0.083);
    ch.scale.setScalar(1.2);
    body.add(ch);
  }
  // ручки и ножки
  const arms = [];
  for (const sx of [-0.125, 0.125]) {
    const a = new THREE.Group();
    a.position.set(sx, 0.3, 0);
    a.rotation.z = sx > 0 ? 0.12 : -0.12;
    shirts.push(add(a, armG, shirt, 0, 0, 0));
    body.add(a);
    arms.push(a);
  }
  const legs = [];
  for (const sx of [-0.05, 0.05]) legs.push(add(body, legG, mat(0x4a4f63), sx, 0.06, 0));
  // VIP — золотая корона
  if (vip) {
    const gold = mat(0xffcc33, { metalness: 0.6, roughness: 0.3, emissive: 0x7a5200, emissiveIntensity: 0.3 });
    add(body, geo('vipcrown', () => new THREE.CylinderGeometry(0.075, 0.085, 0.06, 10, 1, true)), gold, 0, 0.6, 0);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      add(body, geo('vipcrowntip', () => new THREE.ConeGeometry(0.022, 0.05, 6)), gold, Math.cos(a) * 0.075, 0.65, Math.sin(a) * 0.075);
    }
  }
  // шапочка-капюшон у незнакомца
  let hood = null;
  if (hidden) {
    hood = add(body, geo('hood', () => new THREE.SphereGeometry(0.118, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.6)), mat(0x9aa1ae), 0, 0.48, -0.015);
    hood.rotation.x = -0.35;
  }
  g.userData.body = body;
  g.userData.shirts = shirts;
  g.userData.hood = hood;
  g.userData.arms = arms;
  g.userData.legs = legs;
  return g;
}

// ---------- клумба-препятствие ----------
export function makePlanter(seed) {
  const g = new THREE.Group();
  const pot = mat(0xd9825b, { roughness: 0.8 });
  add(g, geo('pot', () => new RoundedBoxGeometry(0.82, 0.3, 0.82, 2, 0.08)), pot, 0, 0.15, 0);
  add(g, geo('soil', () => new THREE.BoxGeometry(0.7, 0.04, 0.7)), mat(0x6b4a33), 0, 0.3, 0);
  const leaf = mat([0x4fae55, 0x67c25a, 0x3f9a58][seed % 3], { roughness: 0.8, flatShading: true });
  const b = add(g, geo('pbush', () => new THREE.IcosahedronGeometry(0.28, 1)), leaf, 0, 0.48, 0);
  b.scale.set(1, 0.85, 1);
  const cols = [0xff7aa8, 0xffe066, 0xffffff, 0xb48cff];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + seed;
    add(g, geo('pflower', () => new THREE.SphereGeometry(0.06, 8, 6)), mat(cols[(i + seed) % cols.length]), Math.cos(a) * 0.24, 0.58 + (i % 2) * 0.06, Math.sin(a) * 0.24);
  }
  return g;
}

// ---------- котик на скамейке ----------
export function makeCat() {
  const g = new THREE.Group();
  const fur = mat(0xf0a35e, { roughness: 0.8 });
  const light = mat(0xfff1df, { roughness: 0.8 });
  const body = new THREE.Group();
  g.add(body);
  const torso = add(body, geo('cattorso', () => new THREE.SphereGeometry(0.16, 16, 12)), fur, 0, 0.14, 0);
  torso.scale.set(1.25, 0.95, 1);
  add(body, geo('catbelly', () => new THREE.SphereGeometry(0.1, 12, 10)), light, 0.02, 0.12, 0.08);
  const head = new THREE.Group();
  head.position.set(0.12, 0.3, 0.04);
  body.add(head);
  add(head, geo('cathead', () => new THREE.SphereGeometry(0.115, 16, 12)), fur, 0, 0, 0);
  add(head, geo('catmuzzle', () => new THREE.SphereGeometry(0.05, 10, 8)), light, 0, -0.03, 0.09);
  for (const sx of [-0.06, 0.06]) {
    const ear = add(head, geo('catear', () => new THREE.ConeGeometry(0.04, 0.08, 4)), fur, sx, 0.1, 0);
    ear.rotation.z = -sx * 3;
    const eye = add(head, geo('cateye', () => new THREE.SphereGeometry(0.018, 8, 6)), mat(0x2a2a2a), sx * 0.75, 0.015, 0.1);
    eye.scale.y = 1.3;
  }
  add(head, geo('catnose', () => new THREE.SphereGeometry(0.014, 6, 6)), mat(0xff8aa0), 0, -0.01, 0.135);
  const tail = new THREE.Group();
  tail.position.set(-0.17, 0.1, 0);
  body.add(tail);
  const t = add(tail, geo('cattail', () => new THREE.TorusGeometry(0.1, 0.028, 6, 14, Math.PI * 1.1)), fur, 0, 0.08, 0);
  t.rotation.z = Math.PI * 0.4;
  g.userData = { body, head, tail };
  return g;
}

// ---------- лёд ----------
export function makeIce(L) {
  const g = new THREE.Group();
  const iceM = new THREE.MeshStandardMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.55, roughness: 0.08, metalness: 0.1, emissive: 0x3a7a9a, emissiveIntensity: 0.25 });
  const block = new THREE.Mesh(new RoundedBoxGeometry(0.98, 0.9, L + 0.16, 2, 0.1), iceM);
  block.position.y = 0.45;
  g.add(block);
  const shardM = mat(0xe8f8ff, { roughness: 0.1, transparent: true, opacity: 0.85 });
  for (let i = 0; i < 5; i++) {
    const s = new THREE.Mesh(geo('shard', () => new THREE.OctahedronGeometry(0.12, 0)), shardM);
    s.position.set((Math.random() - 0.5) * 0.6, 0.92, (Math.random() - 0.5) * (L - 0.3));
    s.scale.set(1, 1.6, 1);
    s.rotation.set(Math.random(), Math.random(), Math.random());
    g.add(s);
  }
  const counter = makeCounter();
  counter.sprite.position.y = 1.35;
  g.add(counter.sprite);
  g.userData = { mats: [iceM], geos: [block.geometry], counter };
  return g;
}

// табличка «сколько человечков на дорожке»: 7/15
export function makeLabel() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 112;
  const ctx = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.set(0.95, 0.42, 1);
  sprite.renderOrder = 6;
  const set = (text, warn) => {
    ctx.clearRect(0, 0, 256, 112);
    ctx.fillStyle = warn ? '#ffe3ea' : '#ffffff';
    ctx.strokeStyle = warn ? '#ff7a8a' : '#a99cf0';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.roundRect(8, 8, 240, 96, 48);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = warn ? '#d0405a' : '#5b4fb0';
    ctx.font = 'bold 60px Nunito, Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 62);
    tex.needsUpdate = true;
  };
  return { sprite, set };
}

export function makeCounter() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.setScalar(0.55);
  sprite.renderOrder = 6;
  const set = (n) => {
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = '#e9f8ff';
    ctx.beginPath(); ctx.arc(64, 64, 52, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 8; ctx.strokeStyle = '#5bb8e6'; ctx.stroke();
    ctx.fillStyle = '#2f7fb0';
    ctx.font = 'bold 70px Nunito, Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(n), 64, 70);
    tex.needsUpdate = true;
  };
  return { sprite, set };
}

// ---------- замок с цепями ----------
export function makeChains(L, keyColor) {
  const g = new THREE.Group();
  const chainM = mat(0x6b7280, { metalness: 0.7, roughness: 0.35 });
  const linkG = geo('link', () => new THREE.TorusGeometry(0.055, 0.018, 6, 10));
  for (const side of [-1, 1]) {
    const n = Math.round(Math.hypot(0.9, L * 0.8) / 0.09);
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1);
      const l = new THREE.Mesh(linkG, chainM);
      l.position.set(-0.45 * side + 0.9 * side * k, 0.76, -L * 0.4 + L * 0.8 * k);
      l.rotation.set(Math.PI / 2, 0, Math.atan2(0.9 * side, L * 0.8) + (i % 2) * Math.PI / 2);
      g.add(l);
    }
  }
  const lock = new THREE.Group();
  const body = new THREE.Mesh(geo('plbody', () => new RoundedBoxGeometry(0.34, 0.28, 0.14, 2, 0.04)), mat(keyColor, { metalness: 0.5, roughness: 0.3 }));
  lock.add(body);
  const shackle = new THREE.Mesh(geo('plshackle', () => new THREE.TorusGeometry(0.1, 0.03, 8, 16, Math.PI)), mat(0xc9ced8, { metalness: 0.7, roughness: 0.3 }));
  shackle.position.y = 0.13;
  lock.add(shackle);
  const hole = new THREE.Mesh(geo('plhole', () => new THREE.CircleGeometry(0.035, 10)), mat(0x3a3020));
  hole.position.set(0, -0.02, 0.071);
  lock.add(hole);
  lock.position.set(0, 1.05, 0);
  lock.traverse((o) => (o.castShadow = true));
  g.add(lock);
  g.userData = { lock, shackle };
  return g;
}

const keyTexCache = {};
export function makeKeySprite(color) {
  const hex = '#' + color.toString(16).padStart(6, '0');
  if (!keyTexCache[hex]) {
    keyTexCache[hex] = canvasTex('key' + hex, (g) => {
      g.fillStyle = 'rgba(255,255,255,0.92)';
      g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill();
      g.strokeStyle = hex; g.lineWidth = 7; g.stroke();
      g.fillStyle = hex; g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 3;
      g.beginPath(); g.arc(40, 64, 18, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.95)';
      g.beginPath(); g.arc(40, 64, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = hex;
      g.fillRect(54, 58, 50, 12); g.strokeRect(54, 58, 50, 12);
      g.fillRect(86, 70, 9, 14); g.fillRect(98, 70, 7, 10);
    });
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: keyTexCache[hex], depthTest: false }));
  s.scale.setScalar(0.6);
  s.renderOrder = 6;
  return s;
}

export function makeSeatHead(colorHex) {
  return new THREE.Mesh(geo('seathead', () => new THREE.SphereGeometry(0.085, 12, 8)), mat(colorHex));
}

// ---------- указатель-подсказка ----------
export function makeHintArrow() {
  const g = new THREE.Group();
  const cone = new THREE.Mesh(
    geo('hintcone', () => new THREE.ConeGeometry(0.2, 0.42, 20)),
    mat(0xffb347, { emissive: 0xff8a00, emissiveIntensity: 0.45 })
  );
  cone.rotation.x = Math.PI;
  g.add(cone);
  return g;
}

// ---------- частицы ----------
export class Particles {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.sphere = new THREE.SphereGeometry(1, 10, 8);
    this.oct = new THREE.OctahedronGeometry(1, 0);
    this.plane = new THREE.PlaneGeometry(1, 0.6);
  }
  _add(mesh, life, upd) {
    this.scene.add(mesh);
    this.list.push({ mesh, life, t: 0, upd, v: new THREE.Vector3(), spin: new THREE.Vector3() });
    return this.list[this.list.length - 1];
  }
  puff(x, y, z, scale = 1) {
    const m = new THREE.Mesh(this.sphere, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }));
    m.position.set(x, y, z);
    m.scale.setScalar(0.08 * scale);
    return this._add(m, 0.9, (p, dt, k) => {
      p.mesh.scale.setScalar((0.08 + k * 0.22) * scale);
      p.mesh.position.y += dt * 0.5;
      p.mesh.material.opacity = 0.6 * (1 - k);
    });
  }
  sparkle(x, y, z, color, n = 6, power = 1) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.oct, new THREE.MeshBasicMaterial({ color, transparent: true }));
      m.position.set(x, y, z);
      m.scale.setScalar(0.05 + Math.random() * 0.04);
      const p = this._add(m, 0.6 + Math.random() * 0.3, (p, dt, k) => {
        p.v.y -= 6 * dt;
        p.mesh.position.addScaledVector(p.v, dt);
        p.mesh.rotation.x += dt * 8; p.mesh.rotation.y += dt * 6;
        p.mesh.material.opacity = 1 - k * k;
      });
      const a = Math.random() * Math.PI * 2;
      const sp = (1 + Math.random() * 1.5) * power;
      p.v.set(Math.cos(a) * sp, 2 + Math.random() * 2 * power, Math.sin(a) * sp);
    }
  }
  shards(x, y, z, n = 16) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.oct, new THREE.MeshStandardMaterial({ color: 0xd8f4ff, transparent: true, roughness: 0.1, emissive: 0x6ab8e0, emissiveIntensity: 0.3 }));
      m.position.set(x + (Math.random() - 0.5) * 0.6, y, z + (Math.random() - 0.5) * 1.2);
      m.scale.set(0.06, 0.1, 0.06).multiplyScalar(0.8 + Math.random());
      const p = this._add(m, 0.8 + Math.random() * 0.4, (p, dt, k) => {
        p.v.y -= 9 * dt;
        p.mesh.position.addScaledVector(p.v, dt);
        if (p.mesh.position.y < 0.05) { p.mesh.position.y = 0.05; p.v.multiplyScalar(0.5); p.v.y = Math.abs(p.v.y) * 0.4; }
        p.mesh.rotation.x += dt * 9; p.mesh.rotation.z += dt * 7;
        p.mesh.material.opacity = 1 - k * k;
      });
      const a = Math.random() * Math.PI * 2, sp = 1.2 + Math.random() * 2;
      p.v.set(Math.cos(a) * sp, 2.5 + Math.random() * 2.5, Math.sin(a) * sp);
    }
  }
  hearts(x, y, z, n = 4) {
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: heartTex(), transparent: true, depthWrite: false }));
      s.position.set(x + (Math.random() - 0.5) * 0.3, y, z + (Math.random() - 0.5) * 0.2);
      const p = this._add(s, 1.3 + Math.random() * 0.4, (p, dt, k) => {
        p.mesh.position.y += dt * 0.9;
        p.mesh.position.x += Math.sin(p.t * 5 + p.spin.x) * dt * 0.3;
        const sc = 0.22 * Math.min(1, k * 5);
        p.mesh.scale.set(sc, sc, sc);
        p.mesh.material.opacity = k > 0.6 ? (1 - k) / 0.4 : 1;
      });
      p.spin.x = Math.random() * 6;
      p.t = -i * 0.15;
      s.scale.setScalar(0.001);
    }
  }
  confetti(cx, cz, n = 140) {
    const cols = [0xff5d5d, 0x4d8dff, 0xffc928, 0x45c46a, 0xa86bff, 0xff9636, 0xff7ac6, 0x2ec5c9];
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.plane, new THREE.MeshBasicMaterial({ color: cols[i % cols.length], side: THREE.DoubleSide, transparent: true }));
      m.scale.setScalar(0.12 + Math.random() * 0.08);
      m.position.set(cx + (Math.random() - 0.5) * 10, 5 + Math.random() * 5, cz + (Math.random() - 0.5) * 12);
      const p = this._add(m, 3 + Math.random() * 1.5, (p, dt, k) => {
        p.mesh.position.addScaledVector(p.v, dt);
        p.mesh.position.x += Math.sin(p.t * 3 + p.spin.z) * dt * 0.6;
        p.mesh.rotation.x += p.spin.x * dt;
        p.mesh.rotation.y += p.spin.y * dt;
        p.mesh.material.opacity = k > 0.75 ? (1 - k) * 4 : 1;
      });
      p.v.set(0, -(1.6 + Math.random() * 1.4), 0);
      p.spin.set(Math.random() * 10, Math.random() * 10, Math.random() * 6);
    }
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.t += dt;
      const k = Math.max(0, Math.min(1, p.t / p.life));
      p.upd(p, dt, k);
      if (p.t >= p.life) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.list.splice(i, 1);
      }
    }
  }
  clear() {
    for (const p of this.list) { this.scene.remove(p.mesh); p.mesh.material.dispose(); }
    this.list = [];
  }
}
