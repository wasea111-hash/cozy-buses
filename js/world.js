import * as THREE from 'three';
import { mulberry32 } from './levelgen.js';
import { geo, mat } from './models.js';

export const THEME_ORDER = ['morning', 'day', 'sunset', 'evening'];
export const THEMES = {
  morning: {
    name: 'Утро', sky: ['#cfe8ff', '#fff0dc'], grass: 0x96d46e, sunColor: 0xfff0d8, sun: 2.5,
    sunPos: [-7, 14, 7], hemiSky: 0xe3f2ff, hemiGround: 0x88b86a, hemi: 1.15, lamps: 0, amb: 'birds', exposure: 1.05,
  },
  day: {
    name: 'День', sky: ['#8fd0ff', '#dff3ff'], grass: 0x86cc5e, sunColor: 0xffffff, sun: 2.8,
    sunPos: [6, 16, 8], hemiSky: 0xdff0ff, hemiGround: 0x7fae60, hemi: 1.1, lamps: 0, amb: 'birds', exposure: 1.05,
  },
  sunset: {
    name: 'Закат', sky: ['#ffab8e', '#ffe0b0'], grass: 0xa8cf68, sunColor: 0xffd0a6, sun: 2.6,
    sunPos: [11, 10, 5], hemiSky: 0xffe2cc, hemiGround: 0xa08ea8, hemi: 1.2, lamps: 0.5, amb: 'birds', exposure: 1.1,
  },
  evening: {
    name: 'Вечер', sky: ['#2b3466', '#6a6aa8'], grass: 0x5a8a5a, sunColor: 0xb8c4ff, sun: 1.3,
    sunPos: [-6, 14, 6], hemiSky: 0x8a96d0, hemiGround: 0x3a4068, hemi: 1.0, lamps: 1, amb: 'crickets', exposure: 1.15,
  },
};

function rrectShape(w, d, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r); s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d); s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
function slab(w, d, r, h) {
  const g = new THREE.ExtrudeGeometry(rrectShape(w, d, r), { depth: h, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(-Math.PI / 2);
  return g;
}

export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x88aa66, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -16; sc.right = 16; sc.top = 16; sc.bottom = -16; sc.near = 1; sc.far = 60;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 4;
    scene.add(this.hemi, this.sun, this.sun.target);
    this.clouds = [];
    this.lockMeshes = {};
    this.temp = [];
  }

  _m(g, m, x, y, z, shadow = true) {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  clear() {
    for (const g of this.temp) g.dispose();
    this.temp = [];
    this.group.clear();
    this.clouds = [];
    this.lockMeshes = {};
  }

  build(lay, themeKey, seed) {
    this.clear();
    const th = (this.theme = THEMES[themeKey]);
    const rnd = mulberry32(seed * 977 + 3);
    const { C, R } = lay;

    // свет
    this.hemi.color.set(th.hemiSky);
    this.hemi.groundColor.set(th.hemiGround);
    this.hemi.intensity = th.hemi;
    this.sun.color.set(th.sunColor);
    this.sun.intensity = th.sun;
    const cz = (lay.zMin + lay.zMax) / 2;
    this.sun.target.position.set(0, 0, cz);
    this.sun.position.set(th.sunPos[0], th.sunPos[1], cz + th.sunPos[2]);
    this.renderer.toneMappingExposure = th.exposure;
    document.body.style.background = `linear-gradient(180deg, ${th.sky[0]} 0%, ${th.sky[1]} 100%)`;

    const T = (g) => (this.temp.push(g), g);

    // земля
    const ground = this._m(T(new THREE.PlaneGeometry(140, 140)), mat(th.grass, { roughness: 0.95 }), 0, 0, cz, false);
    ground.rotation.x = -Math.PI / 2;

    const roadC = themeKey === 'evening' ? 0x5a6070 : 0x707784;
    const roadM = mat(roadC, { roughness: 0.9 });
    // кольцевая дорога вокруг стоянки
    this._m(T(slab(C + 2.8, R + 2.8, 0.9, 0.02)), roadM, 0, 0, R / 2, false);
    // верхняя дорога (уходит за экран)
    this._m(T(new THREE.BoxGeometry(90, 0.02, 1.4)), roadM, 0, 0.01, lay.zTop, false);
    // бордюр и площадка стоянки
    this._m(T(slab(C + 0.24, R + 0.24, 0.28, 0.05)), mat(0xf3efe6), 0, 0, R / 2, false);
    const lotM = mat(themeKey === 'evening' ? 0xb9bccb : 0xdfe2e8, { roughness: 0.85 });
    this._m(T(slab(C, R, 0.2, 0.06)), lotM, 0, 0, R / 2, false);
    // линии разметки клеток
    const lineM = mat(themeKey === 'evening' ? 0xa6aabb : 0xc9cdd6);
    for (let c = 1; c < C; c++) this._m(geo(`vl${R}`, () => new THREE.BoxGeometry(0.035, 0.005, R - 0.2)), lineM, c - C / 2, 0.062, R / 2, false);
    for (let r = 1; r < R; r++) this._m(geo(`hl${C}`, () => new THREE.BoxGeometry(C - 0.2, 0.005, 0.035)), lineM, 0, 0.062, r, false);

    // пунктир на дорогах
    const dashes = [];
    for (let x = -30; x <= 30; x += 0.9) if (Math.abs(x) > lay.xR + 0.3 || true) dashes.push([x, lay.zTop, 0]);
    for (let z = 0.4; z < R; z += 0.9) { dashes.push([lay.xL, z, 1]); dashes.push([lay.xR, z, 1]); }
    for (let x = -C / 2 + 0.4; x < C / 2; x += 0.9) dashes.push([x, lay.zBot, 0]);
    const dashG = geo('dash', () => new THREE.BoxGeometry(0.42, 0.01, 0.06));
    const dashMesh = new THREE.InstancedMesh(dashG, mat(0xf5f0dc), dashes.length);
    const o = new THREE.Object3D();
    dashes.forEach(([x, z, rot], i) => {
      o.position.set(x, 0.026, z);
      o.rotation.set(0, rot ? Math.PI / 2 : 0, 0);
      o.updateMatrix();
      dashMesh.setMatrixAt(i, o.matrix);
    });
    dashMesh.receiveShadow = true;
    this.group.add(dashMesh);

    // тротуар и остановка
    const swW = lay.slotSpan + 1.4;
    const swTop = lay.zMin + 0.1, swBot = lay.zRear;
    this._m(T(slab(swW, swBot - swTop, 0.35, 0.1)), mat(0xefe2cc, { roughness: 0.9 }), 0, 0, (swTop + swBot) / 2, false);
    // парковочные места
    const bayD = lay.maxLen * 0.9 + 0.3;
    const bayG = T(slab(0.98, bayD, 0.12, 0.012));
    const bayM = mat(themeKey === 'evening' ? 0x6c7282 : 0x8b919d, { roughness: 0.9 });
    const stopG = geo('stopline', () => new THREE.BoxGeometry(0.86, 0.012, 0.07));
    for (let i = 0; i < lay.slots; i++) {
      const x = lay.slotX(i);
      this._m(bayG, bayM, x, 0.1, lay.zFront - 0.12 + bayD / 2, false);
      this._m(stopG, mat(0xffd34d), x, 0.115, lay.zFront - 0.1, false);
    }
    // замочки на закрытых местах
    for (const i of lay.locked) this.lockMeshes[i] = this._lock(lay.slotX(i), lay.zFront + bayD / 2 - 0.15);

    // знак остановки и скамейка
    const signX = swW / 2 - 0.35, signZ = lay.zMin + 0.5;
    this._m(geo('pole', () => new THREE.CylinderGeometry(0.04, 0.04, 1.5, 10)), mat(0x9aa2b0), signX, 0.85, signZ);
    const signDisk = this._m(geo('sign', () => new THREE.CylinderGeometry(0.26, 0.26, 0.05, 28)), mat(0x3f86ff), signX, 1.6, signZ);
    signDisk.rotation.x = Math.PI / 2;
    const busIcon = this._m(geo('signbus', () => new THREE.BoxGeometry(0.26, 0.15, 0.03)), mat(0xffffff), signX, 1.6, signZ + 0.035);
    busIcon.castShadow = false;
    this._bench(-swW / 2 + 0.6, lay.zMin + 0.35);

    // деревья, кусты, цветы
    const isFree = (x, z, pad) =>
      !(x > -swW / 2 - pad && x < swW / 2 + pad && z > lay.zMin - pad && z < lay.zRear + pad) &&
      !(x > lay.xL - 1 - pad && x < lay.xR + 1 + pad && z > lay.zTop - 1 - pad && z < lay.zBot + 1 + pad) &&
      !(z > lay.zTop - 0.9 - pad && z < lay.zTop + 0.9 + pad);
    let placed = 0;
    for (let t = 0; t < 900 && placed < 70; t++) {
      const x = (rnd() - 0.5) * 30;
      const z = cz + (rnd() - 0.5) * 34;
      if (!isFree(x, z, 0.4)) continue;
      const k = rnd();
      if (k < 0.45) this._tree(x, z, rnd, themeKey);
      else if (k < 0.7) this._bush(x, z, rnd, th);
      else this._flowers(x, z, rnd);
      placed++;
    }

    // фонари
    this.lampLights = [];
    const lampPos = [[lay.xL - 0.95, -0.2], [lay.xR + 0.95, -0.2], [lay.xL - 0.95, R + 0.6], [lay.xR + 0.95, R + 0.6]];
    for (const [x, z] of lampPos) this._lamp(x, z, th.lamps);

    // облака
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Group();
      const cm = mat(0xffffff, { roughness: 1, transparent: true, opacity: themeKey === 'evening' ? 0.35 : 0.92 });
      const n = 3 + Math.floor(rnd() * 3);
      for (let j = 0; j < n; j++) {
        const s = new THREE.Mesh(geo('cloud', () => new THREE.SphereGeometry(1, 14, 10)), cm);
        s.scale.setScalar(0.6 + rnd() * 0.6);
        s.position.set(j * 0.9 - n * 0.45, rnd() * 0.3, rnd() * 0.5);
        c.add(s);
      }
      // облака плавают по краям, не закрывая поле
      const side = i % 2 === 0 ? -1 : 1;
      c.userData.baseX = side * (10.5 + rnd() * 6);
      c.userData.phase = rnd() * 6;
      c.position.set(c.userData.baseX, 2.2 + rnd() * 1.5, cz - 9 + rnd() * 20);
      c.scale.setScalar(0.7 + rnd() * 0.4);
      c.userData.speed = 0.25 + rnd() * 0.35;
      this.group.add(c);
      this.clouds.push(c);
    }
  }

  _tree(x, z, rnd, themeKey) {
    const s = 0.8 + rnd() * 0.6;
    const greens = themeKey === 'sunset' ? [0x7aa84a, 0xb4b84a, 0x5f9a48] : [0x4fae55, 0x67c25a, 0x3f9a58, 0x7cc95a];
    const leaf = mat(greens[Math.floor(rnd() * greens.length)], { roughness: 0.8, flatShading: true });
    const trunk = this._m(geo('trunk', () => new THREE.CylinderGeometry(0.08, 0.11, 0.6, 7)), mat(0x8a5a3b), x, 0.3 * s, z);
    trunk.scale.setScalar(s);
    if (rnd() < 0.5) {
      const a = this._m(geo('crown', () => new THREE.IcosahedronGeometry(0.5, 0)), leaf, x, 0.85 * s, z);
      a.scale.setScalar(s);
      const b = this._m(geo('crown', () => new THREE.IcosahedronGeometry(0.5, 0)), leaf, x + 0.15 * s, 1.2 * s, z - 0.05);
      b.scale.setScalar(s * 0.7);
    } else {
      for (let i = 0; i < 3; i++) {
        const c = this._m(geo('cone', () => new THREE.ConeGeometry(0.5, 0.7, 8)), leaf, x, (0.7 + i * 0.32) * s, z);
        c.scale.setScalar(s * (1 - i * 0.22));
      }
    }
  }

  _bush(x, z, rnd, th) {
    const m = mat(0x5cb85a, { roughness: 0.85, flatShading: true });
    for (let i = 0; i < 3; i++) {
      const b = this._m(geo('bush', () => new THREE.IcosahedronGeometry(0.28, 1)), m, x + (rnd() - 0.5) * 0.4, 0.18, z + (rnd() - 0.5) * 0.3);
      b.scale.setScalar(0.7 + rnd() * 0.5);
    }
  }

  _flowers(x, z, rnd) {
    const cols = [0xff7aa8, 0xffe066, 0xffffff, 0xb48cff, 0xff8a5c];
    const col = cols[Math.floor(rnd() * cols.length)];
    for (let i = 0; i < 5; i++) {
      const fx = x + (rnd() - 0.5) * 0.6, fz = z + (rnd() - 0.5) * 0.6;
      this._m(geo('stem', () => new THREE.CylinderGeometry(0.012, 0.012, 0.16, 4)), mat(0x3f8f3f), fx, 0.08, fz, false);
      this._m(geo('petal', () => new THREE.SphereGeometry(0.05, 8, 6)), mat(col), fx, 0.17, fz, false);
    }
  }

  _bench(x, z) {
    const wood = mat(0xc98a52);
    this._m(geo('benchseat', () => new THREE.BoxGeometry(0.8, 0.05, 0.25)), wood, x, 0.3, z);
    this._m(geo('benchback', () => new THREE.BoxGeometry(0.8, 0.2, 0.04)), wood, x, 0.45, z - 0.12);
    for (const sx of [-0.33, 0.33]) this._m(geo('benchleg', () => new THREE.BoxGeometry(0.05, 0.3, 0.22)), mat(0x666b75), x + sx, 0.15, z);
  }

  _lamp(x, z, on) {
    this._m(geo('lamppole', () => new THREE.CylinderGeometry(0.045, 0.06, 1.9, 8)), mat(0x5d6573), x, 0.95, z);
    const bulbM = new THREE.MeshStandardMaterial({ color: 0xfff1c9, emissive: 0xffd27a, emissiveIntensity: on ? 2.2 * on : 0.05 });
    this.temp.push(bulbM);
    const b = this._m(geo('bulb', () => new THREE.SphereGeometry(0.15, 14, 10)), bulbM, x, 1.95, z, false);
    if (on) {
      const pl = new THREE.PointLight(0xffc46b, 5 * on, 6, 1.6);
      pl.position.set(x, 1.8, z);
      this.group.add(pl);
      // мягкое световое пятно
      const glow = new THREE.Mesh(
        geo('glow', () => new THREE.CircleGeometry(1.4, 28)),
        new THREE.MeshBasicMaterial({ color: 0xffd48a, transparent: true, opacity: 0.18 * on, depthWrite: false })
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(x, 0.03, z);
      this.group.add(glow);
    }
    return b;
  }

  _lock(x, z) {
    const g = new THREE.Group();
    const cover = new THREE.Mesh(geo('lockcover', () => slab(0.9, 1.0, 0.12, 0.01)), new THREE.MeshBasicMaterial({ color: 0x3b4252, transparent: true, opacity: 0.35, depthWrite: false }));
    cover.position.set(0, 0.115, 0);
    cover.scale.z = 1;
    g.add(cover);
    const lock = new THREE.Group();
    const bodyM = mat(0xffc93c, { metalness: 0.4, roughness: 0.35 });
    const body = new THREE.Mesh(geo('lockbody', () => new THREE.BoxGeometry(0.36, 0.3, 0.14)), bodyM);
    body.castShadow = true;
    lock.add(body);
    const shackle = new THREE.Mesh(geo('lockshackle', () => new THREE.TorusGeometry(0.11, 0.035, 8, 20, Math.PI)), mat(0xc0c7d2, { metalness: 0.6, roughness: 0.3 }));
    shackle.position.y = 0.15;
    shackle.castShadow = true;
    lock.add(shackle);
    const hole = new THREE.Mesh(geo('lockhole', () => new THREE.CircleGeometry(0.04, 12)), mat(0x5a4a20));
    hole.position.set(0, -0.02, 0.071);
    lock.add(hole);
    lock.position.y = 0.55;
    g.add(lock);
    g.userData.lock = lock;
    g.position.set(x, 0, z);
    this.group.add(g);
    return g;
  }

  removeLock(i, tween) {
    const g = this.lockMeshes[i];
    if (!g) return;
    delete this.lockMeshes[i];
    const lock = g.userData.lock;
    tween(0.7, (k) => {
      lock.position.y = 0.55 + k * 1.6;
      lock.rotation.y = k * Math.PI * 3;
      lock.scale.setScalar(1 - k * 0.9);
      g.children[0].material.opacity = 0.35 * (1 - k);
    }, null, () => this.group.remove(g));
  }

  update(dt, t) {
    for (const c of this.clouds) {
      c.position.x = c.userData.baseX + Math.sin(t * 0.08 * c.userData.speed * 4 + c.userData.phase) * 1.5;
      c.position.y += Math.sin(t * 0.5 + c.userData.phase) * dt * 0.05;
    }
    for (const k in this.lockMeshes) {
      const l = this.lockMeshes[k].userData.lock;
      l.position.y = 0.55 + Math.sin(t * 2 + +k) * 0.05;
      l.rotation.y = Math.sin(t * 1.2 + +k) * 0.35;
    }
  }
}
