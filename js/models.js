import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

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

export const MYSTERY = 0xaab2bd;

// ---------- автобус ----------
// Локально: длина вдоль Z, перед смотрит в -Z.
export function makeBus(len, colorHex, seats) {
  const root = new THREE.Group();
  const inner = new THREE.Group();
  root.add(inner);
  const L = len * 0.9;
  const c = new THREE.Color(colorHex);
  const bodyMat = new THREE.MeshStandardMaterial({ color: c.clone(), roughness: 0.38 });
  const skirtMat = new THREE.MeshStandardMaterial({ color: c.clone().multiplyScalar(0.7), roughness: 0.6 });
  const roofMat = new THREE.MeshStandardMaterial({ color: c.clone().lerp(new THREE.Color(0xffffff), 0.3), roughness: 0.5 });
  const glass = mat(0x2a3652, { roughness: 0.15, metalness: 0.2 });

  add(inner, rbox(0.8, 0.46, L, 0.15), bodyMat, 0, 0.44, 0);
  add(inner, rbox(0.83, 0.14, L - 0.04, 0.06), skirtMat, 0, 0.24, 0);
  // окна по бокам и лобовое
  add(inner, box(0.815, 0.16, L - 0.55), glass, 0, 0.5, 0.06);
  add(inner, box(0.66, 0.2, 0.04), glass, 0, 0.5, -L / 2 - 0.005);
  add(inner, box(0.6, 0.14, 0.04), glass, 0, 0.52, L / 2 + 0.005);
  // крыша
  add(inner, rbox(0.7, 0.07, L - 0.22, 0.03), roofMat, 0, 0.69, 0);
  // фары и стопы
  const head = mat(0xfff3c4, { emissive: 0xffe08a, emissiveIntensity: 0.7 });
  const tail = mat(0xff4a4a, { emissive: 0xff2020, emissiveIntensity: 0.4 });
  for (const sx of [-0.26, 0.26]) {
    add(inner, box(0.14, 0.07, 0.03), head, sx, 0.3, -L / 2 - 0.012);
    add(inner, box(0.1, 0.06, 0.03), tail, sx, 0.3, L / 2 + 0.012);
  }
  // колёса
  const wheelG = geo('wheel', () => {
    const g = new THREE.CylinderGeometry(0.16, 0.16, 0.12, 18);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const hubG = geo('hub', () => {
    const g = new THREE.CylinderGeometry(0.07, 0.07, 0.13, 12);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const wheels = [];
  for (const sx of [-0.39, 0.39]) {
    for (const sz of [-(L / 2 - 0.33), L / 2 - 0.33]) {
      wheels.push(add(inner, wheelG, mat(0x2b2b33), sx, 0.16, sz));
      add(inner, hubG, mat(0xd8dde6), sx * 1.02, 0.16, sz);
    }
  }
  // стрелка направления на крыше
  const arrowG = geo('arrow', () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.17); s.lineTo(-0.15, -0.04); s.lineTo(-0.05, -0.04); s.lineTo(-0.05, -0.13);
    s.lineTo(0.05, -0.13); s.lineTo(0.05, -0.04); s.lineTo(0.15, -0.04); s.closePath();
    const g = new THREE.ShapeGeometry(s);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const arrow = new THREE.Mesh(arrowG, mat(0xffffff, { roughness: 0.4 }));
  arrow.position.set(0, 0.73, -L / 2 + 0.3);
  inner.add(arrow);

  // места на крыше
  const rows = seats / 2;
  const zStart = -L / 2 + 0.58, zEnd = L / 2 - 0.22;
  const step = (zEnd - zStart) / rows;
  const dotG = geo('dot', () => new THREE.CylinderGeometry(0.085, 0.085, 0.025, 16));
  const headG = geo('seathead', () => new THREE.SphereGeometry(0.085, 14, 10));
  const dots = [], heads = [];
  for (let i = 0; i < rows; i++) {
    for (const sx of [-0.155, 0.155]) {
      const z = zStart + step * (i + 0.5);
      dots.push(add(inner, dotG, mat(0xf6f2ea), sx, 0.735, z));
      const h = add(inner, headG, mat(0xffffff), sx, 0.8, z);
      h.visible = false;
      heads.push(h);
    }
  }

  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { root, inner, bodyMat, skirtMat, roofMat, dots, heads, wheels, L, mats: [bodyMat, skirtMat, roofMat] };
}

export function setBusColor(vis, hex) {
  const c = new THREE.Color(hex);
  vis.bodyMat.color.copy(c);
  vis.skirtMat.color.copy(c.clone().multiplyScalar(0.7));
  vis.roofMat.color.copy(c.clone().lerp(new THREE.Color(0xffffff), 0.3));
}

// ---------- знак вопроса над автобусом-сюрпризом ----------
let qTex = null;
export function makeQMark() {
  if (!qTex) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath(); g.arc(64, 64, 54, 0, Math.PI * 2); g.fill();
    g.lineWidth = 8; g.strokeStyle = '#8a93a3'; g.stroke();
    g.fillStyle = '#5b6474';
    g.font = 'bold 84px Nunito, Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('?', 64, 70);
    qTex = new THREE.CanvasTexture(cv);
    qTex.colorSpace = THREE.SRGBColorSpace;
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: qTex, depthTest: false }));
  s.scale.set(0.55, 0.55, 0.55);
  s.position.y = 1.15;
  s.renderOrder = 5;
  return s;
}

// ---------- пассажир ----------
const SKIN = [0xffdbb5, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffe4d0];
const HAIR = [0x3b2a20, 0x5a3825, 0x1d1d1f, 0xd9a441, 0xa0522d, 0x8f8f8f, 0xe07a5f];

export function makePerson(colorHex) {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const bodyG = geo('pbody', () => new THREE.CapsuleGeometry(0.105, 0.13, 4, 12));
  const headG = geo('phead', () => new THREE.SphereGeometry(0.1, 16, 12));
  const hairG = geo('phair', () => new THREE.SphereGeometry(0.105, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.55));
  const eyeG = geo('peye', () => new THREE.SphereGeometry(0.016, 6, 6));
  add(body, bodyG, mat(colorHex, { roughness: 0.5 }), 0, 0.2, 0);
  const skin = SKIN[Math.floor(Math.random() * SKIN.length)];
  add(body, headG, mat(skin), 0, 0.45, 0);
  const hair = add(body, hairG, mat(HAIR[Math.floor(Math.random() * HAIR.length)]), 0, 0.465, -0.01);
  hair.rotation.x = -0.25;
  for (const sx of [-0.036, 0.036]) {
    const e = new THREE.Mesh(eyeG, mat(0x222222));
    e.position.set(sx, 0.46, 0.092);
    body.add(e);
  }
  g.userData.body = body;
  return g;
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
    const p = this._add(m, 0.9, (p, dt, k) => {
      const s = (0.08 + k * 0.22) * scale;
      p.mesh.scale.setScalar(s);
      p.mesh.position.y += dt * 0.5;
      p.mesh.material.opacity = 0.6 * (1 - k);
    });
    m.scale.setScalar(0.08 * scale);
    return p;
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
      const k = Math.min(1, p.t / p.life);
      p.upd(p, dt, k);
      if (k >= 1) {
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
