import * as THREE from 'three';
import { mulberry32 } from './levelgen.js';
import { geo, mat, makeKiosk, makeFountain, updateFountain } from './models.js';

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

function T2(w, g) { w.temp.push(g); return g; }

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
    this.cz = cz;
    this.themeKey = themeKey;
    this.houseSpots = [];
    this.swayers = [];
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
    // стоянка любой формы: бордюр + плитки только там, где есть парковка
    const lotM = mat(themeKey === 'evening' ? 0xb9bccb : 0xdfe2e8, { roughness: 0.85 });
    const curbM = mat(0xf3efe6);
    const cells = [];
    lay.mask.forEach((row, r) => row.forEach((m, c) => m && cells.push([c, r])));
    const curbG = geo('curbtile', () => slab(1.12, 1.12, 0.18, 0.05));
    const tileG = geo('lottile', () => slab(0.94, 0.94, 0.12, 0.065));
    const curbI = new THREE.InstancedMesh(curbG, curbM, cells.length);
    const tileI = new THREE.InstancedMesh(tileG, lotM, cells.length);
    const o2 = new THREE.Object3D();
    cells.forEach(([c, r], i) => {
      o2.position.set(c - C / 2 + 0.5, 0, r + 0.5);
      o2.updateMatrix();
      curbI.setMatrixAt(i, o2.matrix);
      tileI.setMatrixAt(i, o2.matrix);
    });
    curbI.receiveShadow = tileI.receiveShadow = true;
    this.group.add(curbI, tileI);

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
    this.benchPos = { x: -swW / 2 + 0.6, z: lay.zMin + 0.35 };
    this._bench(this.benchPos.x, this.benchPos.z);
    this._shelter(lay, swW);
    if (lay.loop) this._loopTrack(lay.loop, themeKey, T, rnd);
    this._decor(lay, T);
    // зебры по бокам остановки
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        this._m(geo('zebra', () => new THREE.BoxGeometry(0.14, 0.012, 1.05)), mat(0xf7f3e6), sx * (swW / 2 + 0.7) + (i - 2) * 0.28, 0.022, lay.zTop, false);
      }
    }
    // живая изгородь вдоль кольцевой дороги
    for (const x of [lay.xL - 1.3, lay.xR + 1.3]) {
      for (let z = 1.2; z < R - 0.8; z += 1.6) {
        const h = this._m(geo('hedge', () => new THREE.BoxGeometry(0.42, 0.42, 1.2)), mat(0x4f9e4f, { roughness: 0.9 }), x, 0.21, z);
        h.scale.y = 0.9 + rnd() * 0.2;
      }
    }

    // деревья, кусты, цветы
    const isFree = (x, z, pad) =>
      !(x > -swW / 2 - pad && x < swW / 2 + pad && z > lay.zMin - 2.3 - pad && z < lay.zRear + pad) &&
      !(x > lay.xL - 1 - pad && x < lay.xR + 1 + pad && z > lay.zTop - 1 - pad && z < lay.zBot + 1 + pad) &&
      !(z > lay.zTop - 0.9 - pad && z < lay.zTop + 0.9 + pad);
    // домики подальше от поля
    let houses = 0;
    for (let t = 0; t < 400 && houses < 9; t++) {
      const x = (rnd() - 0.5) * 34;
      const z = cz + (rnd() - 0.5) * 38;
      if (!isFree(x, z, 2.2) || Math.abs(x) < 6.5) continue;
      if (this.houseSpots.some(([hx, hz]) => Math.hypot(hx - x, hz - z) < 3.2)) continue;
      this.houseSpots.push([x, z]);
      this._house(x, z, rnd, th, themeKey);
      houses++;
    }
    let placed = 0;
    for (let t = 0; t < 900 && placed < 70; t++) {
      const x = (rnd() - 0.5) * 30;
      const z = cz + (rnd() - 0.5) * 34;
      if (!isFree(x, z, 0.4)) continue;
      if (this.houseSpots.some(([hx, hz]) => Math.hypot(hx - x, hz - z) < 1.8)) continue;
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

    // светлячки вечером
    this.fireflies = [];
    if (themeKey === 'evening' || themeKey === 'sunset') {
      const n = themeKey === 'evening' ? 36 : 12;
      for (let i = 0; i < n; i++) {
        const m = new THREE.Mesh(geo('fly', () => new THREE.SphereGeometry(0.045, 6, 6)), new THREE.MeshBasicMaterial({ color: 0xeaff8a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        this.temp.push(m.material);
        let x, z;
        do { x = (rnd() - 0.5) * 26; z = cz + (rnd() - 0.5) * 30; } while (!isFree(x, z, 0.2));
        m.userData = { x, z, y: 0.4 + rnd() * 1.2, ph: rnd() * 10 };
        this.group.add(m);
        this.fireflies.push(m);
      }
    }
    // птички
    this.birds = [];
    this.birdTimer = 3;
    this.birdsOn = themeKey !== 'evening';
  }

  _spawnFlock() {
    const n = 3 + Math.floor(Math.random() * 3);
    const dir = Math.random() < 0.5 ? 1 : -1;
    const z0 = this.cz + (Math.random() - 0.5) * 14;
    const wingG = geo('wing', () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.06, 0, 0, 0.08, 0.28, 0, 0], 3));
      g.computeVertexNormals();
      return g;
    });
    const m = mat(0x4a4458, { side: THREE.DoubleSide, roughness: 0.9 });
    for (let i = 0; i < n; i++) {
      const b = new THREE.Group();
      const l = new THREE.Mesh(wingG, m), r = new THREE.Mesh(wingG, m);
      r.scale.x = -1;
      b.add(l, r);
      b.add(new THREE.Mesh(geo('birdbody', () => new THREE.SphereGeometry(0.05, 6, 5)), m));
      b.position.set(-dir * (16 + i * 0.7), 4.5 + Math.random() * 1.5, z0 + (i % 2 ? 0.6 : -0.6) * Math.ceil(i / 2));
      b.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2;
      b.userData = { l, r, dir, ph: Math.random() * 6, speed: 2.4 + Math.random() * 0.4 };
      this.group.add(b);
      this.birds.push(b);
    }
  }

  // площадь за остановкой: цветочный ларёк и фонтанчик (модели одни на всю игру)
  _decor(lay, T) {
    const z = lay.zMin - 1.2;
    const pave = mat(0xefe2cc, { roughness: 0.9 });
    const plaza = this._m(T(new THREE.CylinderGeometry(1.05, 1.05, 0.06, 40)), pave, 2.45, 0.03, z, false);
    plaza.receiveShadow = true;
    this._m(geo('kioskpad', () => new THREE.BoxGeometry(1.9, 0.06, 1.3)), pave, -2.4, 0.03, z + 0.05, false);
    this.kiosk = this.kiosk || makeKiosk();
    this.kiosk.position.set(-2.4, 0.06, z);
    this.kiosk.rotation.y = 0.12;
    this.fountain = this.fountain || makeFountain();
    this.fountain.position.set(2.45, 0.06, z);
    this.group.add(this.kiosk, this.fountain);
  }

  // кольцевая дорожка для пассажиров: плитка, стрелочки и клумба в середине
  _loopTrack({ a, r, zb, zt }, themeKey, T, rnd) {
    const zc = (zb + zt) / 2;
    const stadium = (p, rad) => {
      p.moveTo(-a, -rad);
      p.lineTo(a, -rad);
      p.absarc(a, 0, rad, -Math.PI / 2, Math.PI / 2, false);
      p.lineTo(-a, rad);
      p.absarc(-a, 0, rad, Math.PI / 2, Math.PI * 1.5, false);
      return p;
    };
    const band = (rOut, rIn, h) => {
      const s = stadium(new THREE.Shape(), rOut);
      if (rIn) s.holes.push(stadium(new THREE.Path(), rIn));
      const g = T(new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 18 }));
      g.rotateX(-Math.PI / 2);
      return g;
    };
    const eve = themeKey === 'evening';
    // бортик и сама дорожка
    this._m(band(r + 0.3, r - 0.3, 0.03), mat(eve ? 0xc9b8e0 : 0xe9d6f5, { roughness: 0.8 }), 0, 0.1, zc, false);
    this._m(band(r + 0.24, r - 0.24, 0.035), mat(eve ? 0xe8b9a6 : 0xffd9c2, { roughness: 0.85 }), 0, 0.1, zc, false);
    // зелёная серединка с цветочками
    this._m(band(r - 0.3, 0, 0.09), mat(0x6fbf5e, { roughness: 0.95 }), 0, 0.1, zc, false);
    const fl = [0xff8fb8, 0xffd34d, 0xffffff, 0xb59cff, 0xff9f6b];
    const flG = geo('loopflower', () => new THREE.SphereGeometry(0.06, 8, 6));
    for (let x = -a + 0.2; x <= a - 0.1; x += 0.42) {
      const f = this._m(flG, mat(fl[Math.floor(rnd() * fl.length)]), x + (rnd() - 0.5) * 0.12, 0.22, zc + (rnd() - 0.5) * 0.25, false);
      f.scale.setScalar(0.8 + rnd() * 0.5);
    }
    // стрелочки по направлению движения (по часовой)
    const P = 4 * a + 2 * Math.PI * r;
    const pt = (s) => {
      s = ((s % P) + P) % P;
      if (s < 2 * a) return [-a + s, zb];
      s -= 2 * a;
      if (s < Math.PI * r) { const t = s / r; return [a + r * Math.sin(t), zb - r + r * Math.cos(t)]; }
      s -= Math.PI * r;
      if (s < 2 * a) return [a - s, zt];
      s -= 2 * a;
      const t = s / r;
      return [-a - r * Math.sin(t), zt + r - r * Math.cos(t)];
    };
    const chevG = geo('chev', () => {
      const sh = new THREE.Shape();
      sh.moveTo(0, 0.09); sh.lineTo(0.08, -0.04); sh.lineTo(0.03, -0.04); sh.lineTo(0, 0.02); sh.lineTo(-0.03, -0.04); sh.lineTo(-0.08, -0.04); sh.closePath();
      const g = new THREE.ShapeGeometry(sh);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const n = Math.floor(P / 0.9);
    const chev = new THREE.InstancedMesh(chevG, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }), n);
    this.temp.push(chev.material);
    const o = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5) * (P / n);
      const [x, z] = pt(s), [x2, z2] = pt(s + 0.05);
      o.position.set(x, 0.14, z);
      o.rotation.set(0, Math.atan2(-(x2 - x), -(z2 - z)), 0);
      o.updateMatrix();
      chev.setMatrixAt(i, o.matrix);
    }
    this.group.add(chev);
  }

  _shelter(lay, swW) {
    const z = lay.zMin + 0.05;
    const post = mat(0x8a93a3, { metalness: 0.4, roughness: 0.4 });
    for (const sx of [-3.5, 3.5]) this._m(geo('spost', () => new THREE.CylinderGeometry(0.04, 0.04, 1.25, 8)), post, sx, 0.72, z);
    const roof = this._m(geo('sroof', () => new THREE.BoxGeometry(7.3, 0.06, 0.6)), mat(0x7fc3e8, { transparent: true, opacity: 0.75, roughness: 0.2 }), 0, 1.36, z + 0.1);
    roof.castShadow = true;
    this._m(geo('sroofedge', () => new THREE.BoxGeometry(7.4, 0.1, 0.06)), mat(0x3f86ff), 0, 1.36, z + 0.4);
    const back = this._m(geo('sback', () => new THREE.BoxGeometry(7, 0.75, 0.03)), mat(0xbfe4ff, { transparent: true, opacity: 0.35, roughness: 0.1 }), 0, 0.78, z - 0.15, false);
    back.receiveShadow = false;
  }

  _house(x, z, rnd, th, themeKey) {
    const walls = [0xfff1e0, 0xffe0e6, 0xe4f2ff, 0xfff6c8, 0xe6ffe8, 0xf0e6ff];
    const roofs = [0xe8695a, 0x6c8cd5, 0x8d6e63, 0xf2a65a, 0x5bb08a];
    const w = 1.5 + rnd() * 0.6, d = 1.3 + rnd() * 0.4, h = 0.9 + rnd() * 0.4;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = Math.round(rnd() * 3) * (Math.PI / 2) + (rnd() - 0.5) * 0.3;
    this.group.add(g);
    const put = (geom, m, px, py, pz, shadow = true) => {
      const mesh = new THREE.Mesh(geom, m);
      mesh.position.set(px, py, pz);
      mesh.castShadow = shadow; mesh.receiveShadow = true;
      g.add(mesh);
      return mesh;
    };
    put(T2(this, new THREE.BoxGeometry(w, h, d)), mat(walls[Math.floor(rnd() * walls.length)], { roughness: 0.8 }), 0, h / 2, 0);
    // двускатная крыша: треугольник, вытянутый вдоль дома
    const tri = new THREE.Shape();
    tri.moveTo(-d / 2 - 0.14, 0); tri.lineTo(d / 2 + 0.14, 0); tri.lineTo(0, 0.42 + d * 0.22); tri.closePath();
    const roofG = T2(this, new THREE.ExtrudeGeometry(tri, { depth: w + 0.2, bevelEnabled: false }));
    roofG.translate(0, 0, -(w + 0.2) / 2);
    roofG.rotateY(Math.PI / 2);
    put(roofG, mat(roofs[Math.floor(rnd() * roofs.length)], { roughness: 0.7, flatShading: true }), 0, h, 0);
    put(geo('chim', () => new THREE.BoxGeometry(0.18, 0.4, 0.18)), mat(0xb0645a), w * 0.25, h + 0.3, -d * 0.2);
    const lit = themeKey === 'evening' || themeKey === 'sunset';
    const win = lit ? mat(0xffe6a0, { emissive: 0xffc35a, emissiveIntensity: themeKey === 'evening' ? 1.4 : 0.5 }) : mat(0x9fd3f5, { roughness: 0.2, metalness: 0.2 });
    for (const sx of [-w * 0.28, w * 0.28]) {
      put(geo('hwin', () => new THREE.BoxGeometry(0.3, 0.28, 0.03)), win, sx, h * 0.58, d / 2 + 0.01, false);
      put(geo('hwinf', () => new THREE.BoxGeometry(0.36, 0.05, 0.05)), mat(0xffffff), sx, h * 0.58 - 0.16, d / 2 + 0.02, false);
    }
    put(geo('hdoor', () => new THREE.BoxGeometry(0.28, 0.48, 0.03)), mat(0x9b6a45), 0, 0.24, d / 2 + 0.01, false);
    put(geo('hstep', () => new THREE.BoxGeometry(0.5, 0.06, 0.2)), mat(0xd8d2c6), 0, 0.03, d / 2 + 0.1, false);
  }

  _tree(x, z, rnd, themeKey) {
    const start = this.group.children.length;
    this._treeParts(x, z, rnd, themeKey);
    // собираем дерево в группу, чтобы оно качалось на ветру
    const tg = new THREE.Group();
    tg.position.set(x, 0, z);
    const parts = this.group.children.slice(start);
    for (const p of parts) { this.group.remove(p); p.position.x -= x; p.position.z -= z; tg.add(p); }
    tg.userData.ph = rnd() * 6;
    this.group.add(tg);
    this.swayers.push(tg);
  }

  _treeParts(x, z, rnd, themeKey) {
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
    if (this.fountain) {
      const f = this.fountain.userData;
      f.splash = Math.max(0, f.splash - dt * 1.2);
      updateFountain(this.fountain, t);
    }
    if (this.kiosk) this.kiosk.userData.awning.rotation.z = Math.sin(t * 1.3) * 0.012;
    for (const tg of this.swayers || []) {
      tg.rotation.z = Math.sin(t * 1.1 + tg.userData.ph) * 0.035;
      tg.rotation.x = Math.sin(t * 0.8 + tg.userData.ph * 1.7) * 0.025;
    }
    for (const m of this.fireflies || []) {
      const u = m.userData;
      m.position.set(u.x + Math.sin(t * 0.4 + u.ph) * 0.6, u.y + Math.sin(t * 0.9 + u.ph * 2) * 0.25, u.z + Math.cos(t * 0.35 + u.ph) * 0.6);
      m.material.opacity = 0.35 + 0.65 * Math.max(0, Math.sin(t * 1.6 + u.ph));
    }
    if (this.birdsOn) {
      this.birdTimer -= dt;
      if (this.birdTimer <= 0) { this.birdTimer = 14 + Math.random() * 16; this._spawnFlock(); }
    }
    for (let i = (this.birds || []).length - 1; i >= 0; i--) {
      const b = this.birds[i], u = b.userData;
      b.position.x += u.dir * u.speed * dt;
      b.position.y += Math.sin(t * 1.5 + u.ph) * dt * 0.2;
      const f = Math.sin(t * 11 + u.ph) * 0.7;
      u.l.rotation.z = f; u.r.rotation.z = -f;
      if (Math.abs(b.position.x) > 20) { this.group.remove(b); this.birds.splice(i, 1); }
    }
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
