import * as THREE from 'three';
import { generateLevel, exitPath, DIRS } from './levelgen.js';
import { makeBus, makePerson, makeQMark, makeHintArrow, Particles, setBusColor, disposeBus, makePlanter, makeCat, mat, MYSTERY } from './models.js';
import { World, THEMES, THEME_ORDER } from './world.js';

const SLOTS = 7;
const SP = 1.12;
const PER_ROW = 13;
const VISIBLE = 39;
const YAW = { up: 0, down: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 };

const EASE = {
  lin: (k) => k,
  out: (k) => 1 - Math.pow(1 - k, 3),
  in: (k) => k * k,
  inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2),
  back: (k) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); },
};

function angleTo(a, b, maxStep) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  if (Math.abs(d) <= maxStep) return b;
  return a + Math.sign(d) * maxStep;
}

export class Game {
  constructor(canvas, sound, cb) {
    this.canvas = canvas;
    this.sound = sound;
    this.cb = cb;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
    this.ray = new THREE.Raycaster();
    this.tweens = [];
    this.timers = [];
    this.particles = new Particles(this.scene);
    this.world = new World(this.scene, r);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.inputEnabled = false;
    this.time = 0;

    canvas.addEventListener('pointerdown', (e) => this.onPointer(e));
    window.addEventListener('resize', () => this.fitCamera());

    let last = performance.now();
    const loop = () => {
      requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.update(dt);
      r.render(this.scene, this.camera);
    };
    loop();
  }

  // ---------- утилиты ----------
  tween(dur, fn, ease = 'out', done) {
    const t = { t: 0, dur, fn, ease: EASE[ease] || EASE.out, done };
    this.tweens.push(t);
    fn(0);
    return t;
  }
  after(sec, fn) { this.timers.push({ t: sec, fn }); }

  cell(c, r) { return { x: c - this.lay.C / 2 + 0.5, z: r + 0.5 }; }

  // ---------- загрузка уровня ----------
  load(level) {
    this.level = level;
    const lv = (this.lv = generateLevel(level));
    const { C, R, maxLen } = lv;

    for (const b of this.buses || []) disposeBus(b.vis);
    this.root.clear();
    this.tweens = [];
    this.timers = [];
    this.particles.clear();

    const zRear = -1.45;
    const zFront = zRear - maxLen * 0.9 - 0.15;
    const lay = (this.lay = {
      C, R, maxLen, slots: SLOTS,
      xL: -C / 2 - 0.7, xR: C / 2 + 0.7, zTop: -0.7, zBot: R + 0.7,
      zRear, zFront,
      slotX: (i) => (i - (SLOTS - 1) / 2) * SP,
      slotSpan: SLOTS * SP,
      locked: [0, SLOTS - 1],
      zMin: zFront - 0.75 - 2 * 0.55 - 0.55,
      zMax: R + 1.4,
    });
    this.themeKey = THEME_ORDER[(level - 1) % THEME_ORDER.length];
    this.world.build(lay, this.themeKey, level);
    this.sound.setAmbience(THEMES[this.themeKey].amb);

    // автобусы
    this.grid = Array.from({ length: R }, () => Array(C).fill(-1));
    this.buses = lv.buses.map((src) => {
      const b = {
        id: src.id, len: src.len, dir: src.dir, hc: src.hc, hr: src.hr, cells: src.cells,
        seats: src.seats, color: src.color, mystery: !!src.mystery, revealed: !src.mystery,
        state: 'lot', filled: 0, reserved: 0, slot: -1, mover: null, yawT: null,
      };
      b.vis = makeBus(b.len, b.mystery ? MYSTERY : b.color, b.seats);
      b.vis.root.traverse((o) => (o.userData.busId = b.id));
      let sx = 0, sz = 0;
      for (const [c, r] of b.cells) {
        this.grid[r][c] = b.id;
        const p = this.cell(c, r);
        sx += p.x; sz += p.z;
      }
      b.pos = { x: sx / b.len, z: sz / b.len };
      b.yaw = YAW[b.dir];
      b.vis.root.position.set(b.pos.x, 0, b.pos.z);
      b.vis.root.rotation.y = b.yaw;
      if (b.mystery) {
        b.qmark = makeQMark();
        b.vis.inner.add(b.qmark);
      }
      this.root.add(b.vis.root);
      return b;
    });

    // клумбы
    for (const [c, r] of lv.obstacles || []) {
      this.grid[r][c] = -2;
      const p = this.cell(c, r);
      const pl = makePlanter(c * 7 + r);
      pl.position.set(p.x, 0.06, p.z);
      pl.rotation.y = (c + r) * 0.7;
      this.root.add(pl);
    }

    // котик на скамейке
    this.cat = makeCat();
    this.cat.position.set(this.world.benchPos.x, 0.33, this.world.benchPos.z);
    this.cat.rotation.y = 0.3;
    this.cat.scale.setScalar(1.7);
    this.root.add(this.cat);
    this.catPet = 0;
    this.catNext = 6 + Math.random() * 8;

    this.slots = Array(SLOTS).fill(null);
    this.open = this.slots.map((_, i) => !lay.locked.includes(i));

    // пассажиры
    this.queue = lv.queue.map((color) => ({ color, mesh: null, phase: Math.random() * 6, vip: Math.random() < 0.035 }));
    this.combo = 0;
    this.lastFull = -10;
    this.walkers = [];
    this.queue.forEach((p, i) => {
      if (i < VISIBLE) {
        this._spawnPerson(p, this.queuePos(i));
        p.mesh.scale.setScalar(1);
      }
    });

    this.over = false;
    this.won = false;
    this.loseT = 0;
    this.heli = null;
    this.boardTimer = 0.6;
    this.moves = 0;

    this.afterLotChange(true);
    this.hint = null;
    if (level <= 2) this._showHint();
    this.fitCamera();
    this.cb.onHud?.();
  }

  begin() {
    this.inputEnabled = true;
    this.sound.levelStart();
  }

  queuePos(i) {
    const row = Math.floor(i / PER_ROW), k = i % PER_ROW;
    const half = ((PER_ROW - 1) * 0.5) / 2;
    const z = this.lay.zFront - 0.75 - row * 0.55;
    const x = row % 2 === 0 ? -half + k * 0.5 : half - k * 0.5;
    return { x, z };
  }

  _spawnPerson(p, pos) {
    p.mesh = makePerson(p.color, p.vip);
    p.mesh.position.set(pos.x, 0.1, pos.z);
    p.mesh.scale.setScalar(0.001);
    this.root.add(p.mesh);
    this.tween(0.35, (k) => p.mesh && p.mesh.scale.setScalar(Math.max(0.001, k)), 'back');
  }

  _ensureQueueMeshes() {
    this.queue.forEach((p, i) => {
      if (i < VISIBLE && !p.mesh) this._spawnPerson(p, this.queuePos(Math.min(i + 1, VISIBLE)));
      else if (i >= VISIBLE && p.mesh) { this.root.remove(p.mesh); p.mesh = null; }
    });
  }

  // ---------- камера ----------
  fitCamera() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    if (!this.lay) return;
    const L = this.lay;
    const topPx = 74, botPx = 112;
    const ymax = 1 - (2 * topPx) / h, ymin = -1 + (2 * botPx) / h;
    const xm = Math.max(L.C / 2 + 1.2, L.slotSpan / 2 + 0.6);
    const pts = [];
    for (const x of [-xm, xm]) for (const z of [L.zMin, L.zMax]) for (const y of [0, 0.9]) pts.push(new THREE.Vector3(x, y, z));
    const el = (58 * Math.PI) / 180;
    const dir = new THREE.Vector3(0, Math.sin(el), Math.cos(el));
    const target = new THREE.Vector3(0, 0, (L.zMin + L.zMax) / 2);
    const measure = (d) => {
      this.camera.position.copy(target).addScaledVector(dir, d);
      this.camera.lookAt(target);
      this.camera.updateMatrixWorld();
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const p of pts) {
        const v = p.clone().project(this.camera);
        x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x);
        y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
      }
      return { x0, x1, y0, y1 };
    };
    let lo = 4, hi = 150;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      const m = measure(mid);
      if (m.x1 - m.x0 <= 1.92 && m.y1 - m.y0 <= ymax - ymin) hi = mid; else lo = mid;
    }
    const m = measure(hi);
    const cy = (m.y0 + m.y1) / 2, cy0 = (ymax + ymin) / 2;
    const cx = (m.x0 + m.x1) / 2;
    const offY = ((cy0 - cy) * h) / 2;
    const offX = (-cx * w) / 2;
    this.camera.setViewOffset(w, h, -offX, offY, w, h);
    this.camera.updateProjectionMatrix();
  }

  // ---------- ввод ----------
  onPointer(e) {
    if (!this.inputEnabled || this.over || this.won) return;
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    if (this.cat && this.ray.intersectObject(this.cat, true).length) return this.petCat();
    const roots = this.buses.filter((b) => b.state === 'lot').map((b) => b.vis.root);
    const hits = this.ray.intersectObjects(roots, true);
    let bus = null;
    if (hits.length) bus = this.buses[hits[0].object.userData.busId];
    if (!bus) {
      const pt = new THREE.Vector3();
      if (this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.45), pt)) {
        const c = Math.floor(pt.x + this.lay.C / 2), r = Math.floor(pt.z);
        if (c >= 0 && c < this.lay.C && r >= 0 && r < this.lay.R && this.grid[r][c] >= 0) bus = this.buses[this.grid[r][c]];
      }
    }
    if (bus && bus.state === 'lot') return this.tapBus(bus);
    // тап по человечку в очереди — он подпрыгивает и машет
    const people = this.queue.filter((p) => p.mesh).map((p) => p.mesh);
    const ph = this.ray.intersectObjects(people, true);
    if (ph.length) {
      let o = ph[0].object;
      while (o.parent && !people.includes(o)) o = o.parent;
      const p = this.queue.find((q) => q.mesh === o);
      if (p) this._wave(p);
    }
  }

  _blockInfo(b) {
    const path = exitPath(b.hc, b.hr, b.dir, this.lay.C, this.lay.R);
    for (let i = 0; i < path.length; i++) {
      const [c, r] = path[i];
      const id = this.grid[r][c];
      if (id === -2) return { free: i, hit: -1 };
      if (id >= 0 && id !== b.id) return { free: i, hit: id };
    }
    return null;
  }

  _freeSlot(x) {
    let best = -1, bd = 1e9;
    for (let i = 0; i < SLOTS; i++) {
      if (!this.open[i] || this.slots[i] !== null) continue;
      const d = Math.abs(this.lay.slotX(i) - x);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  _vibe(ms) { this.sound.vibrate(ms); }

  tapBus(b) {
    if (this.heli) return this.flyBus(b);
    const block = this._blockInfo(b);
    if (block) return this.bump(b, block);
    const slot = this._freeSlot(b.pos.x);
    if (slot < 0) {
      this.sound.noSpace();
      this._vibe([20, 40, 20]);
      this.cb.toast?.('Все места у остановки заняты');
      this._wiggle(b);
      return;
    }
    this._clearHint();
    this.moves++;
    this.slots[slot] = b.id;
    b.slot = slot;
    this._leaveLot(b);
    b.state = 'moving';
    this.sound.tap();
    this._vibe(12);
    this._squash(b, 0.82, 1.12);

    const L = this.lay;
    const [dx, dz] = DIRS[b.dir];
    const sx = L.slotX(slot);
    const pts = [{ x: b.pos.x, z: b.pos.z }];
    let side;
    if (dz < 0) { pts.push({ x: b.pos.x, z: L.zTop }); side = 'top'; }
    else if (dz > 0) { pts.push({ x: b.pos.x, z: L.zBot }); side = 'bottom'; }
    else if (dx < 0) { pts.push({ x: L.xL, z: b.pos.z }); side = 'left'; }
    else { pts.push({ x: L.xR, z: b.pos.z }); side = 'right'; }
    if (side === 'bottom') {
      const cx = b.pos.x < 0 ? L.xL : L.xR;
      pts.push({ x: cx, z: L.zBot }, { x: cx, z: L.zTop });
    } else if (side === 'left') pts.push({ x: L.xL, z: L.zTop });
    else if (side === 'right') pts.push({ x: L.xR, z: L.zTop });
    pts.push({ x: sx, z: L.zTop });
    pts.push({ x: sx, z: this._slotZ(b) });
    this._startPath(b, pts, { max: 11, onDone: () => this._park(b) });
    this.afterLotChange();
  }

  _slotZ(b) { return this.lay.zFront + b.vis.L / 2; }

  _leaveLot(b) {
    for (const [c, r] of b.cells) this.grid[r][c] = -1;
  }

  bump(b, { free, hit }) {
    b.state = 'bump';
    const [dx, dz] = DIRS[b.dir];
    const dist = free + 0.16;
    const sx = b.pos.x, sz = b.pos.z;
    const t1 = 0.07 + 0.045 * free;
    this.tween(t1, (k) => b.vis.root.position.set(sx + dx * dist * k, 0, sz + dz * dist * k), 'in', () => {
      this.sound.bump();
      this._vibe(25);
      this._squash(b, 1.08, 0.9);
      const hb = this.buses[hit];
      if (hb && hb.state === 'lot') {
        const hx = hb.pos.x, hz = hb.pos.z;
        this.tween(0.45, (k) => {
          const o = Math.sin(k * Math.PI * 4) * (1 - k) * 0.09;
          hb.vis.root.position.set(hx + dx * o, 0, hz + dz * o);
        }, 'lin');
      }
      this.particles.sparkle(sx + dx * (dist + b.vis.L / 2), 0.4, sz + dz * (dist + b.vis.L / 2), 0xffffff, 4, 0.5);
      this.tween(0.3, (k) => b.vis.root.position.set(sx + dx * dist * (1 - k), 0, sz + dz * dist * (1 - k)), 'out', () => {
        if (b.state === 'bump') b.state = 'lot';
      });
    });
  }

  _wiggle(b) {
    const y0 = b.yaw;
    this.tween(0.4, (k) => (b.vis.root.rotation.y = y0 + Math.sin(k * Math.PI * 5) * (1 - k) * 0.12), 'lin', () => (b.vis.root.rotation.y = y0));
  }

  _squash(b, sy, sxz) {
    const inner = b.vis.inner;
    this.tween(0.35, (k) => {
      const w = Math.sin(k * Math.PI) * (1 - k * 0.4);
      inner.scale.set(1 + (sxz - 1) * w, 1 + (sy - 1) * w, 1 + (sxz - 1) * w);
    }, 'lin', () => inner.scale.set(1, 1, 1));
  }

  _startPath(b, pts, opts) {
    b.mover = { pts, seg: 0, speed: 0, max: opts.max || 10, acc: opts.acc || 22, dec: opts.dec || 16, onDone: opts.onDone, puffT: 0 };
  }

  _updateMover(b, dt) {
    const m = b.mover;
    let rem = 0;
    let px = b.pos.x, pz = b.pos.z;
    for (let j = m.seg + 1; j < m.pts.length; j++) {
      rem += Math.hypot(m.pts[j].x - px, m.pts[j].z - pz);
      px = m.pts[j].x; pz = m.pts[j].z;
    }
    m.speed = Math.min(m.max, m.speed + m.acc * dt, Math.sqrt(2 * m.dec * rem) + 0.5);
    let step = m.speed * dt;
    while (step > 0 && m.seg < m.pts.length - 1) {
      const tgt = m.pts[m.seg + 1];
      const dx = tgt.x - b.pos.x, dz = tgt.z - b.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-4) {
        let hx = dx / d, hz = dz / d;
        if (tgt.rev) { hx = -hx; hz = -hz; }
        b.yawT = Math.atan2(-hx, -hz);
      }
      if (step >= d) { b.pos.x = tgt.x; b.pos.z = tgt.z; step -= d; m.seg++; }
      else { b.pos.x += (dx / d) * step; b.pos.z += (dz / d) * step; step = 0; }
    }
    b.vis.root.position.x = b.pos.x;
    b.vis.root.position.z = b.pos.z;
    // колёса крутятся
    for (const w of b.vis.wheels) w.rotation.x -= m.speed * dt * 6;
    // облачка из выхлопной трубы
    m.puffT -= dt;
    if (m.puffT <= 0 && m.speed > 2) {
      m.puffT = 0.09;
      const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw);
      this.particles.puff(b.pos.x - fx * (b.vis.L / 2 + 0.1), 0.22, b.pos.z - fz * (b.vis.L / 2 + 0.1), 0.9);
    }
    if (m.seg >= m.pts.length - 1) {
      b.mover = null;
      m.onDone?.();
    }
  }

  _park(b) {
    b.state = 'parked';
    b.yawT = 0;
    this.sound.brake();
    this._squash(b, 0.9, 1.06);
    this.particles.puff(b.pos.x - 0.3, 0.2, b.pos.z + b.vis.L / 2, 1.3);
    this.particles.puff(b.pos.x + 0.3, 0.2, b.pos.z + b.vis.L / 2, 1.3);
  }

  flyBus(b) {
    const slot = this._freeSlot(b.pos.x);
    if (slot < 0) {
      this.sound.noSpace();
      this.cb.toast?.('Сначала нужно свободное место');
      return;
    }
    const onUsed = this.heli;
    this.heli = null;
    this.cb.onHeliMode?.(false);
    onUsed?.();
    this._clearHint();
    this.moves++;
    this.slots[slot] = b.id;
    b.slot = slot;
    this._leaveLot(b);
    b.state = 'moving';
    if (b.mystery && !b.revealed) this._reveal(b);
    this.sound.fly();
    this._vibe(20);
    const x0 = b.pos.x, z0 = b.pos.z, y0 = b.yaw;
    const x1 = this.lay.slotX(slot), z1 = this._slotZ(b);
    let yawEnd = 0;
    while (yawEnd - y0 > Math.PI) yawEnd -= Math.PI * 2;
    while (yawEnd - y0 < -Math.PI) yawEnd += Math.PI * 2;
    let st = 0;
    this.tween(1.3, (k) => {
      b.pos.x = x0 + (x1 - x0) * k;
      b.pos.z = z0 + (z1 - z0) * k;
      b.yaw = y0 + (yawEnd - y0) * k;
      b.vis.root.position.set(b.pos.x, Math.sin(k * Math.PI) * 2.6, b.pos.z);
      b.vis.root.rotation.y = b.yaw;
      b.vis.inner.rotation.z = Math.sin(k * Math.PI * 2) * 0.12;
      st += 1;
      if (st % 3 === 0 && k < 0.95) this.particles.sparkle(b.pos.x, b.vis.root.position.y + 0.3, b.pos.z, 0xfff3a0, 1, 0.4);
    }, 'inOut', () => {
      b.vis.root.position.y = 0;
      b.vis.inner.rotation.z = 0;
      b.yaw = 0;
      this._park(b);
    });
    this.afterLotChange();
  }

  // ---------- автобусы-сюрпризы ----------
  afterLotChange(initial = false) {
    for (const b of this.buses) {
      if (b.state !== 'lot' || !b.mystery || b.revealed) continue;
      if (!this._blockInfo(b)) {
        if (initial) {
          b.revealed = true;
          setBusColor(b.vis, b.color);
          b.vis.inner.remove(b.qmark);
        } else this._reveal(b);
      }
    }
  }

  _reveal(b) {
    b.revealed = true;
    const from = new THREE.Color(MYSTERY), to = new THREE.Color(b.color);
    const q = b.qmark;
    this.sound.reveal();
    this.tween(0.5, (k) => {
      setBusColor(b.vis, from.clone().lerp(to, k).getHex());
      if (q) { q.scale.setScalar(0.55 * (1 - k) + 0.001); q.position.y = 1.15 + k * 0.5; }
    }, 'out', () => q && b.vis.inner.remove(q));
    this._squash(b, 1.15, 0.92);
    this.particles.sparkle(b.pos.x, 0.9, b.pos.z, b.color, 10, 0.8);
  }

  // ---------- посадка ----------
  _updateBoarding(dt) {
    this.boardTimer -= dt;
    if (this.boardTimer > 0 || !this.queue.length) return;
    const head = this.queue[0];
    let best = null;
    for (const b of this.buses) {
      if (b.state !== 'parked' || b.color !== head.color || b.reserved >= b.seats) continue;
      if (!best || b.reserved > best.reserved) best = b;
    }
    if (!best) return;
    best.reserved++;
    this.queue.shift();
    head.bus = best;
    this.walkers.push(head);
    if (!head.mesh) this._spawnPerson(head, this.queuePos(0));
    this._ensureQueueMeshes();
    this.boardTimer = 0.11;
    this.cb.onHud?.();
  }

  _updatePeople(dt) {
    const move = (p, tx, tz, speed) => {
      const m = p.mesh;
      const dx = tx - m.position.x, dz = tz - m.position.z;
      const d = Math.hypot(dx, dz);
      const body = m.userData.body;
      if (d > 0.005) {
        const s = Math.min(d, speed * dt);
        m.position.x += (dx / d) * s;
        m.position.z += (dz / d) * s;
        p.phase += dt * 16;
        body.position.y = Math.abs(Math.sin(p.phase)) * 0.07;
        m.rotation.y = angleTo(m.rotation.y, Math.atan2(dx, dz), dt * 12);
        body.rotation.z = Math.sin(p.phase) * 0.08;
        const sw = Math.sin(p.phase * 0.5) * 0.7;
        m.userData.arms[0].rotation.x = sw;
        m.userData.arms[1].rotation.x = -sw;
        m.userData.legs[0].position.z = sw * 0.05;
        m.userData.legs[1].position.z = -sw * 0.05;
      } else {
        for (const a of m.userData.arms) a.rotation.x *= 0.85;
        body.position.y *= 0.8;
        body.rotation.z *= 0.8;
        m.rotation.y = angleTo(m.rotation.y, 0, dt * 6);
        p.phase += dt * 2.5;
        body.scale.y = 1 + Math.sin(p.phase) * 0.025;
      }
      return d;
    };
    for (let i = 0; i < this.queue.length && i < VISIBLE; i++) {
      const p = this.queue[i];
      if (!p.mesh) continue;
      const q = this.queuePos(i);
      move(p, q.x, q.z, 4.6);
    }
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const p = this.walkers[i];
      const b = p.bus;
      const tx = this.lay.slotX(b.slot), tz = this.lay.zFront - 0.12;
      const d = move(p, tx, tz, 6.5);
      if (d < 0.05) {
        this.walkers.splice(i, 1);
        this._board(p, b);
      }
    }
  }

  _board(p, b) {
    // прыжок внутрь
    const m = p.mesh;
    const x0 = m.position.x, z0 = m.position.z;
    this.tween(0.2, (k) => {
      m.position.set(x0, 0.1 + Math.sin(k * Math.PI) * 0.35, z0 + k * 0.35);
      m.scale.setScalar(1 - k * 0.8);
    }, 'lin', () => this.root.remove(m));
    p.mesh = null;

    const i = b.filled++;
    const h = b.vis.heads[i];
    if (h) {
      h.material = mat(p.color);
      h.visible = true;
      this.tween(0.35, (k) => h.scale.setScalar(Math.max(0.001, k)), 'back');
    }
    this.sound.board();
    this._vibe(6);
    if (p.vip) {
      this.sound.vip();
      this.cb.onCoins?.(3);
      this.cb.float?.(new THREE.Vector3(this.lay.slotX(b.slot), 1.2, this.lay.zFront), '+3 🪙', 'gold');
      this.particles.sparkle(this.lay.slotX(b.slot), 0.9, this.lay.zFront, 0xffd34d, 10, 0.9);
    }
    this._squash(b, 0.95, 1.03);
    this.particles.sparkle(this.lay.slotX(b.slot), 0.6, this.lay.zFront, p.color, 3, 0.5);
    if (b.filled >= b.seats) {
      b.state = 'full';
      this.sound.full();
      // комбо: автобусы заполняются один за другим
      this.combo = this.time - this.lastFull < 3.2 ? this.combo + 1 : 1;
      this.lastFull = this.time;
      if (this.combo >= 2) {
        const words = ['', '', 'Комбо!', 'Супер!', 'Чудесно!', 'Волшебно!', 'Невероятно!'];
        const w = words[Math.min(this.combo, words.length - 1)];
        this.cb.float?.(new THREE.Vector3(b.pos.x, 1.4, b.pos.z), `${w} ×${this.combo}`, 'combo');
        this.cb.onCoins?.(this.combo - 1);
        this.after(0.15, () => this.sound.combo(this.combo));
      }
      this._vibe([15, 30, 15]);
      this.particles.sparkle(b.pos.x, 1.0, b.pos.z, 0xffe680, 12, 1);
      this.after(0.55, () => this._depart(b));
    }
  }

  _depart(b) {
    b.state = 'leaving';
    this.slots[b.slot] = null;
    this.sound.depart();
    const L = this.lay;
    const x = L.slotX(b.slot);
    // задним ходом на дорогу, потом вперёд — за экран
    this._startPath(b, [{ x, z: b.pos.z }, { x, z: L.zTop, rev: true }], {
      max: 4, acc: 10, dec: 14,
      onDone: () => this._startPath(b, [{ x, z: L.zTop }, { x: 26, z: L.zTop }], {
        max: 10, acc: 9, dec: 1000,
        onDone: () => {
          b.state = 'gone';
          this.root.remove(b.vis.root);
        },
      }),
    });
    this.cb.onHud?.();
  }

  // ---------- бустеры ----------
  canAddSlot() { return this.open.some((o) => !o); }
  addSlot() {
    const idx = !this.open[SLOTS - 1] ? SLOTS - 1 : !this.open[0] ? 0 : -1;
    if (idx < 0) return false;
    this.open[idx] = true;
    this.world.removeLock(idx, (d, fn, e, done) => this.tween(d, fn, 'out', done));
    this.sound.unlock();
    this.particles.sparkle(this.lay.slotX(idx), 0.8, this.lay.zFront + 1, 0xffd34d, 14, 1);
    this.over = false;
    this.loseT = 0;
    return true;
  }

  armHeli(onUsed) {
    if (!this.buses.some((b) => b.state === 'lot')) { this.cb.toast?.('На стоянке нет автобусов'); return false; }
    if (this._freeSlot(0) < 0) { this.cb.toast?.('Сначала нужно свободное место'); return false; }
    this.heli = onUsed;
    this.cb.onHeliMode?.(true);
    this.cb.toast?.('Выбери любой автобус — вертолёт его перенесёт');
    return true;
  }
  cancelHeli() { this.heli = null; this.cb.onHeliMode?.(false); }

  smartQueue() {
    const avail = new Map();
    for (const b of this.buses) if (b.state === 'parked') avail.set(b.color, (avail.get(b.color) || 0) + b.seats - b.reserved);
    const front = [], back = [];
    for (const p of this.queue) {
      const a = avail.get(p.color) || 0;
      if (a > 0) { front.push(p); avail.set(p.color, a - 1); } else back.push(p);
    }
    const changed = front.some((p, i) => this.queue[i] !== p);
    if (!front.length || !changed) { this.cb.toast?.('Очередь и так в порядке'); return false; }
    this.queue = front.concat(back);
    this._ensureQueueMeshes();
    for (const p of this.queue) if (p.mesh) {
      const body = p.mesh.userData.body;
      this.tween(0.4, (k) => (body.position.y = Math.sin(k * Math.PI) * 0.3), 'lin');
    }
    this.sound.shuffle();
    this.over = false;
    this.loseT = 0;
    return true;
  }

  // ---------- котик и человечки ----------
  petCat() {
    const { body, head } = this.cat.userData;
    this.catPet = 2.2;
    this.sound.purr();
    if (Math.random() < 0.5) this.after(0.2, () => this.sound.meow());
    this._vibe(15);
    const p = this.cat.position;
    this.particles.hearts(p.x + 0.1, p.y + 0.5, p.z, 4);
    this.tween(0.5, (k) => {
      const w = Math.sin(k * Math.PI);
      body.scale.set(1 + w * 0.12, 1 - w * 0.1, 1 + w * 0.12);
      head.rotation.z = w * 0.35;
    }, 'lin', () => { body.scale.set(1, 1, 1); });
    if (!this.petCount) this.petCount = 0;
    if (++this.petCount === 5) this.cb.toast?.('Котик тебя обожает 💕');
  }

  _wave(p) {
    if (p.waving) return;
    p.waving = true;
    this.sound.peep();
    const m = p.mesh, arm = m.userData.arms[1];
    this.tween(0.6, (k) => {
      if (!p.mesh) return;
      m.userData.body.position.y = Math.sin(Math.min(1, k * 2) * Math.PI) * 0.22;
      arm.rotation.z = -Math.sin(k * Math.PI) * 2.6;
      arm.rotation.x = Math.sin(k * Math.PI * 6) * 0.3 * Math.sin(k * Math.PI);
    }, 'lin', () => { p.waving = false; arm.rotation.z = 0.12; });
  }

  _updateCat(dt) {
    if (!this.cat) return;
    const { body, head, tail } = this.cat.userData;
    const t = this.time;
    tail.rotation.y = Math.sin(t * (this.catPet > 0 ? 6 : 1.6)) * 0.5;
    if (this.catPet <= 0) body.scale.y = 1 + Math.sin(t * 2.2) * 0.02;
    this.catPet -= dt;
    // иногда котик сам поворачивает голову к автобусам
    this.catNext -= dt;
    if (this.catNext <= 0) {
      this.catNext = 5 + Math.random() * 9;
      const to = (Math.random() - 0.5) * 1.2;
      const from = head.rotation.y;
      this.tween(0.6, (k) => (head.rotation.y = from + (to - from) * k), 'inOut');
    }
  }

  // ---------- подсказка ----------
  _showHint() {
    const b = this.buses.find((x) => x.state === 'lot' && !this._blockInfo(x));
    if (!b) return;
    this.hint = { mesh: makeHintArrow(), bus: b };
    this.root.add(this.hint.mesh);
  }
  _clearHint() {
    if (!this.hint) return;
    this.root.remove(this.hint.mesh);
    this.hint = null;
  }

  // ---------- конец уровня ----------
  _checkEnd(dt) {
    if (this.won || this.over) return;
    if (!this.queue.length && !this.walkers.length && this.buses.every((b) => b.state === 'leaving' || b.state === 'gone' || b.state === 'full')) {
      this.won = true;
      this.after(0.9, () => {
        this.sound.win();
        this._vibe([30, 50, 30, 50, 60]);
        this.particles.confetti(0, (this.lay.zMin + this.lay.zMax) / 2, 160);
        this.cb.onWin?.();
      });
      return;
    }
    if (!this.queue.length) return;
    const head = this.queue[0];
    const busy = this.walkers.length || this.buses.some((b) => b.state === 'moving' || b.state === 'bump' || b.state === 'full');
    const freeSlot = this.slots.some((s, i) => this.open[i] && s === null);
    const canBoard = this.buses.some((b) => b.state === 'parked' && b.color === head.color && b.reserved < b.seats);
    if (!busy && !freeSlot && !canBoard) {
      this.loseT += dt;
      if (this.loseT > 0.9) {
        this.over = true;
        this.cancelHeli();
        this.sound.lose();
        this._vibe(60);
        this.cb.onLose?.();
      }
    } else this.loseT = 0;
  }

  // ---------- главный цикл ----------
  update(dt) {
    this.time += dt;
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const t = this.tweens[i];
      t.t += dt;
      const k = Math.min(1, t.t / t.dur);
      t.fn(t.ease(k));
      if (k >= 1) { this.tweens.splice(i, 1); t.done?.(); }
    }
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.t -= dt;
      if (t.t <= 0) { this.timers.splice(i, 1); t.fn(); }
    }
    if (this.buses) {
      for (const b of this.buses) {
        if (b.mover) this._updateMover(b, dt);
        if (b.yawT !== null && b.state !== 'lot' && b.state !== 'bump') {
          b.yaw = angleTo(b.yaw, b.yawT, dt * 8);
          b.vis.root.rotation.y = b.yaw;
        }
        // автобусы в режиме вертолёта подпрыгивают — «выбери меня»
        if (this.heli && b.state === 'lot') b.vis.inner.position.y = Math.abs(Math.sin(this.time * 6 + b.id)) * 0.08;
        else if (b.state === 'lot') b.vis.inner.position.y = 0;
      }
      this._updateBoarding(dt);
      this._updatePeople(dt);
      this._updateCat(dt);
      this._checkEnd(dt);
      if (this.hint) {
        const b = this.hint.bus;
        if (b.state !== 'lot') this._clearHint();
        else this.hint.mesh.position.set(b.pos.x, 1.5 + Math.abs(Math.sin(this.time * 4)) * 0.3, b.pos.z);
      }
    }
    this.particles.update(dt);
    this.world.update(dt, this.time);
  }

  get passengersLeft() { return this.queue ? this.queue.length + this.walkers.length : 0; }
}
