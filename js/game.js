import * as THREE from 'three';
import { generateLevel, exitPath, DIRS, KEY_COLORS } from './levelgen.js';
import { makeBus, makePerson, makeQMark, makeHintArrow, Particles, setBusColor, disposeBus, makePlanter, makeCat, mat, MYSTERY, makeIce, makeChains, makeKeySprite, makeSeatHead, makeLabel } from './models.js';
import { World, THEMES, THEME_ORDER } from './world.js';

const SLOTS = 7;
const SP = 1.12;
const PER_ROW = 14;
const VISIBLE = 28;
// кольцевая дорожка: человечки идут по кругу и садятся, проходя мимо своего автобуса
const LOOP_A = 3.6;      // половина длины прямых участков
const LOOP_R = 0.55;     // радиус закруглений
const LOOP_SPEED = 2.1;
const loopCap = (L) => (L <= 3 ? 22 : L <= 12 ? 18 : L <= 35 ? 16 : L <= 70 ? 14 : 13);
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

    // Тап считаем по отпусканию пальца: в Safari на iPhone только pointerup/touchend
    // даёт «жест пользователя», без которого не срабатывает тактильный отклик.
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
    canvas.addEventListener('pointerup', (e) => {
      if (!down || down.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved < 14) this.onPointer(e);
    });
    canvas.addEventListener('pointercancel', () => (down = null));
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

    for (const b of this.buses || []) {
      disposeBus(b.vis);
      if (b.iceVis) { b.iceVis.userData.mats.forEach((m) => m.dispose()); b.iceVis.userData.geos.forEach((g) => g.dispose()); }
    }
    this.root.clear();
    this.tweens = [];
    this.timers = [];
    this.particles.clear();

    const zRear = -1.45;
    const zFront = zRear - maxLen * 0.9 - 0.15;
    const zb = zFront - 0.5;
    const loopLay = { a: LOOP_A, r: LOOP_R, zb, zt: zb - 2 * LOOP_R };
    const lay = (this.lay = {
      loop: loopLay,
      C, R, maxLen, slots: SLOTS,
      xL: -C / 2 - 0.7, xR: C / 2 + 0.7, zTop: -0.7, zBot: R + 0.7,
      zRear, zFront,
      slotX: (i) => (i - (SLOTS - 1) / 2) * SP,
      slotSpan: SLOTS * SP,
      locked: [0, SLOTS - 1],
      zMin: loopLay.zt - 1.55,
      zMax: R + 1.4,
      mask: lv.mask,
    });
    this.themeKey = THEME_ORDER[(level - 1) % THEME_ORDER.length];
    this.world.build(lay, this.themeKey, level);
    this.sound.setAmbience(THEMES[this.themeKey].amb);

    // автобусы
    this.grid = lv.mask.map((row) => row.map((m) => (m ? -1 : -3)));
    this.buses = lv.buses.map((src) => {
      const b = {
        id: src.id, len: src.len, dir: src.dir, hc: src.hc, hr: src.hr, cells: src.cells,
        seats: src.seats, color: src.color, mystery: !!src.mystery, revealed: !src.mystery,
        state: 'lot', filled: 0, reserved: 0, slot: -1, mover: null, yawT: null,
        ice: src.ice || 0, lock: src.lock, key: src.key, unlocked: false,
      };
      b.vis = makeBus(b.len, b.mystery ? MYSTERY : b.color, b.seats);
      if (b.ice) {
        b.iceVis = makeIce(b.vis.L);
        b.iceVis.userData.counter.set(b.ice);
        b.vis.inner.add(b.iceVis);
      }
      if (b.lock !== undefined) {
        b.chains = makeChains(b.vis.L, KEY_COLORS[b.lock]);
        b.vis.inner.add(b.chains);
      }
      if (b.key !== undefined) {
        b.keySprite = makeKeySprite(KEY_COLORS[b.key]);
        b.keySprite.position.y = 1.2;
        b.vis.inner.add(b.keySprite);
      }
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

    // автобусы мягко падают на стоянку
    const cxm = 0, czm = R / 2;
    this.buses.forEach((b) => {
      const d = Math.hypot(b.pos.x - cxm, b.pos.z - czm);
      b.state = 'intro';
      b.vis.root.position.y = 7;
      this.after(0.05 + d * 0.06 + Math.random() * 0.08, () => {
        this.tween(0.42, (k) => (b.vis.root.position.y = 7 * (1 - k)), 'in', () => {
          b.vis.root.position.y = 0;
          if (b.state === 'intro') b.state = 'lot';
          this._squash(b, 0.8, 1.12);
          this.particles.puff(b.pos.x, 0.15, b.pos.z, 1.2);
          if (b.id % 3 === 0) this.sound.land();
        });
      });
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
    this.queue = lv.queue.map((color) => ({ color, mesh: null, phase: Math.random() * 6, vip: Math.random() < 0.035, hidden: !!lv.hiddenQueue, hop: 0 }));
    this.idleT = 0;
    this.combo = 0;
    this.lastFull = -10;
    this.walkers = [];
    // кольцевая дорожка
    const P = 4 * LOOP_A + 2 * Math.PI * LOOP_R;
    const n = Math.floor(P / 0.5);
    this.loop = { P, n, sp: P / n, offset: 0, spots: Array(n).fill(null), cap: loopCap(level), count: 0, fullWarned: false };
    this.loopLabel = makeLabel();
    const ep = this._loopPt(this._entryS());
    this.loopLabel.sprite.position.set(LOOP_A + LOOP_R + 0.25, 0.8, ep.z - 0.05);
    this.root.add(this.loopLabel.sprite);
    this._labelText = '';
    this._updateLabel();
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

  // очередь ждёт над дорожкой змейкой; голова — у входа (справа сверху)
  queuePos(i) {
    const row = Math.floor(i / PER_ROW), k = i % PER_ROW;
    const x0 = LOOP_A - 0.4;
    const z = this.lay.loop.zt - 0.55 - row * 0.5;
    const x = row % 2 === 0 ? x0 - k * 0.5 : x0 - (PER_ROW - 1) * 0.5 + k * 0.5;
    return { x, z };
  }

  // точка на дорожке по длине пути s (по часовой: низ слева направо, правый полукруг, верх справа налево, левый)
  _loopPt(s) {
    const { a, r, zb, zt } = this.lay.loop;
    const P = this.loop.P;
    s = ((s % P) + P) % P;
    if (s < 2 * a) return { x: -a + s, z: zb };
    s -= 2 * a;
    const arc = Math.PI * r;
    if (s < arc) { const t = s / r; return { x: a + r * Math.sin(t), z: zb - r + r * Math.cos(t) }; }
    s -= arc;
    if (s < 2 * a) return { x: a - s, z: zt };
    s -= 2 * a;
    const t = s / r;
    return { x: -a - r * Math.sin(t), z: zt + r - r * Math.cos(t) };
  }
  _entryS() { return 2 * LOOP_A + Math.PI * LOOP_R + 0.4; }
  _doorS(i) { return this.lay.slotX(i) + LOOP_A; }
  _spotS(k) { return this.loop.offset + k * this.loop.sp; }
  get loopPeople() { return this.loop ? this.loop.spots.filter(Boolean) : []; }

  _updateLabel() {
    const L = this.loop;
    const t = `${L.count}/${L.cap}`;
    if (t === this._labelText) return;
    this._labelText = t;
    this.loopLabel.set(t, L.count >= L.cap);
  }

  _spawnPerson(p, pos) {
    p.mesh = makePerson(p.color, p.vip, p.hidden);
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
    // ларёк и фонтанчик за остановкой тоже должны попадать в кадр
    for (const x of [-3.3, 3.3]) pts.push(new THREE.Vector3(x, 1.7, L.zMin - 1.2), new THREE.Vector3(x, 0, L.zMin - 2.2));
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
    if (this.world.fountain && this.ray.intersectObject(this.world.fountain, true).length) return this.tapFountain();
    if (this.world.kiosk && this.ray.intersectObject(this.world.kiosk, true).length) return this.tapKiosk();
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
    const all = this.queue.concat(this.loopPeople).filter((p) => p.mesh);
    const people = all.map((p) => p.mesh);
    const ph = this.ray.intersectObjects(people, true);
    if (ph.length) {
      let o = ph[0].object;
      while (o.parent && !people.includes(o)) o = o.parent;
      const p = all.find((q) => q.mesh === o);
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
    this.idleT = 0;
    if (this.heli) return this.flyBus(b);
    if (b.ice > 0) return this._iceBump(b);
    if (b.lock !== undefined && !b.unlocked) return this._lockBump(b);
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
    this._onLotExit(b);
  }

  // ---------- лёд и замки ----------
  _onLotExit(b) {
    let ticked = false;
    for (const o of this.buses) {
      if (o === b || o.ice <= 0 || !['lot', 'bump', 'intro'].includes(o.state)) continue;
      o.ice--;
      const ctr = o.iceVis.userData.counter;
      ctr.set(o.ice);
      this.tween(0.35, (k) => ctr.sprite.scale.setScalar(0.55 * (1 + Math.sin(k * Math.PI) * 0.45)), 'lin');
      if (o.ice === 0) this.after(0.25, () => this._thaw(o));
      else ticked = true;
    }
    if (ticked) this.sound.iceTick();
    if (b.key !== undefined && b.keySprite) this._sendKey(b);
  }

  _thaw(o) {
    o.ice = 0;
    const iv = o.iceVis;
    if (!iv) return;
    o.iceVis = null;
    this.sound.iceCrack();
    this._vibe(30);
    this.particles.shards(o.pos.x, 0.6, o.pos.z, 18);
    this.tween(0.4, (k) => { iv.scale.setScalar(1 + k * 0.25); iv.children[0].material.opacity = 0.55 * (1 - k); }, 'out', () => {
      o.vis.inner.remove(iv);
      iv.userData.mats.forEach((m) => m.dispose());
      iv.userData.geos.forEach((g) => g.dispose());
    });
    this._squash(o, 1.15, 0.92);
  }

  _sendKey(b) {
    const sp = b.keySprite;
    b.keySprite = null;
    const target = this.buses.find((o) => o.lock === b.key && !o.unlocked);
    const wp = new THREE.Vector3();
    sp.getWorldPosition(wp);
    b.vis.inner.remove(sp);
    sp.position.copy(wp);
    this.root.add(sp);
    if (!target) { this.root.remove(sp); return; }
    const to = new THREE.Vector3(target.pos.x, 1.4, target.pos.z);
    this.sound.keyFly();
    this.tween(0.9, (k) => {
      sp.position.lerpVectors(wp, to, k);
      sp.position.y += Math.sin(k * Math.PI) * 2.2;
      sp.material.rotation = k * Math.PI * 4;
      if (Math.random() < 0.4) this.particles.sparkle(sp.position.x, sp.position.y, sp.position.z, KEY_COLORS[b.key], 1, 0.3);
    }, 'inOut', () => {
      this.root.remove(sp);
      this._unlock(target);
    });
  }

  _unlock(t) {
    if (t.unlocked) return;
    t.unlocked = true;
    const ch = t.chains;
    if (!ch) return;
    t.chains = null;
    this.sound.unlock();
    this._vibe(30);
    const { lock, shackle } = ch.userData;
    this.particles.sparkle(t.pos.x, 1.1, t.pos.z, KEY_COLORS[t.lock], 14, 1);
    this.tween(0.25, (k) => (shackle.position.y = 0.13 + k * 0.12), 'out', () => {
      this.tween(0.55, (k) => {
        lock.position.y = 1.17 + k * 1.2;
        lock.rotation.z = k * 2;
        lock.scale.setScalar(1 - k * 0.95);
        for (const c of ch.children) if (c !== lock) c.scale.setScalar(1 - k);
      }, 'in', () => t.vis.inner.remove(ch));
    });
    this._squash(t, 1.12, 0.94);
  }

  _iceBump(b) {
    this.sound.iceClink();
    this._vibe(25);
    this._wiggle(b);
    const n = b.ice;
    const w = n % 10 === 1 && n % 100 !== 11 ? 'автобус' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'автобуса' : 'автобусов';
    this.cb.toast?.(`🧊 Растает, когда со стоянки уедут ещё ${n} ${w}`);
  }

  _lockBump(b) {
    this.sound.lockClank();
    this._vibe(25);
    this._wiggle(b);
    this.cb.toast?.('🔒 Нужен ключ — он лежит на другом автобусе');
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
    // покачивание на рессорах и наклон при разгоне
    const acc = (m.speed - (m.prev || 0)) / Math.max(dt, 0.001);
    m.prev = m.speed;
    b.vis.inner.position.y = Math.abs(Math.sin(this.time * 17 + b.id)) * 0.03;
    b.vis.inner.rotation.x = THREE.MathUtils.lerp(b.vis.inner.rotation.x, THREE.MathUtils.clamp(acc * 0.004, -0.08, 0.08), 0.2);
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
    b.vis.inner.position.y = 0;
    b.vis.inner.rotation.x = 0;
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
    if (b.ice > 0) this._thaw(b);
    if (b.lock !== undefined && !b.unlocked) this._unlock(b);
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
      if ((b.state !== 'lot' && b.state !== 'intro') || !b.mystery || b.revealed) continue;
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
  _updateLoop(dt) {
    const L = this.loop;
    this.boardTimer -= dt;
    const prev = L.offset;
    L.offset += LOOP_SPEED * dt;
    const P = L.P;
    const crossed = (u0, u1, c) => Math.floor((u1 - c) / P) !== Math.floor((u0 - c) / P);
    const eS = this._entryS();
    for (let k = 0; k < L.n; k++) {
      const u0 = prev + k * L.sp, u1 = L.offset + k * L.sp;
      const p = L.spots[k];
      if (p) {
        // проходя мимо двери своего автобуса — запрыгивает
        if (p.joining) continue;
        for (let i = 0; i < SLOTS; i++) {
          const id = this.slots[i];
          if (id === null) continue;
          const b = this.buses[id];
          if (b.state !== 'parked' || b.color !== p.color || b.reserved >= b.seats) continue;
          if (!crossed(u0, u1, this._doorS(i))) continue;
          b.reserved++;
          L.spots[k] = null;
          L.count--;
          p.bus = b;
          this.walkers.push(p);
          this._updateLabel();
          this.cb.onHud?.();
          break;
        }
      } else if (this.queue.length && L.count < L.cap && this.boardTimer <= 0 && crossed(u0, u1, eS)) {
        // голова очереди встаёт на свободное место дорожки
        const h = this.queue.shift();
        if (!h.mesh) this._spawnPerson(h, this.queuePos(0));
        h.joining = true;
        if (h.hidden) this._unmask(h);
        L.spots[k] = h;
        L.count++;
        this.boardTimer = 0.12;
        this._ensureQueueMeshes();
        this._updateLabel();
        const free = this.slots.filter((s, i) => this.open[i] && s === null).length;
        const canBoard = this.loopPeople.some((q) => this.buses.some((b) => b.state === 'parked' && b.color === q.color && b.reserved < b.seats));
        if (L.count >= L.cap && this.queue.length && !L.fullWarned && free <= 1 && !canBoard) {
          L.fullWarned = true;
          this.cb.toast?.('Дорожка заполнена — выпусти автобус нужного цвета');
        }
      }
    }
    if (L.count < L.cap - 2) L.fullWarned = false;
  }

  _updatePeople(dt) {
    const move = (p, tx, tz, speed) => {
      const m = p.mesh;
      const dx = tx - m.position.x, dz = tz - m.position.z;
      const d = Math.hypot(dx, dz);
      const body = m.userData.body;
      const hopY = p.hop > 0 ? Math.sin((1 - p.hop) * Math.PI) * 0.26 : 0;
      if (p.hop > 0) p.hop = Math.max(0, p.hop - dt / 0.42);
      if (d > 0.005) {
        const s = Math.min(d, speed * dt);
        m.position.x += (dx / d) * s;
        m.position.z += (dz / d) * s;
        p.phase += dt * 16;
        body.position.y = Math.abs(Math.sin(p.phase)) * 0.07 + hopY;
        m.rotation.y = angleTo(m.rotation.y, Math.atan2(dx, dz), dt * 12);
        body.rotation.z = Math.sin(p.phase) * 0.08;
        const sw = Math.sin(p.phase * 0.5) * 0.7;
        m.userData.arms[0].rotation.x = sw;
        m.userData.arms[1].rotation.x = -sw;
        m.userData.legs[0].position.z = sw * 0.05;
        m.userData.legs[1].position.z = -sw * 0.05;
      } else {
        for (const a of m.userData.arms) a.rotation.x *= 0.85;
        body.position.y = hopY > 0 ? hopY : body.position.y * 0.8;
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
      if (p.hidden && i < 3) this._unmask(p);
    }
    const L = this.loop;
    for (let k = 0; k < L.n; k++) {
      const p = L.spots[k];
      if (!p || !p.mesh) continue;
      const q = this._loopPt(this._spotS(k));
      const d = move(p, q.x, q.z, p.joining ? 5.5 : 4.2);
      if (p.joining && d < 0.12) p.joining = false;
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
    const hp = b.vis.heads[i];
    if (hp) {
      const h = makeSeatHead(p.color);
      h.position.copy(hp);
      h.scale.setScalar(0.001);
      b.vis.inner.add(h);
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
      // очередь радуется
      this.loopPeople.concat(this.queue.slice(0, 8)).forEach((q, i) => this.after(i * 0.03, () => (q.hop = 1)));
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
    for (const p of this.loopPeople) if (avail.get(p.color) > 0) avail.set(p.color, avail.get(p.color) - 1);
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

  _unmask(p) {
    p.hidden = false;
    const m = p.mesh;
    if (!m) return;
    const sm = mat(p.color, { roughness: 0.5 });
    m.userData.shirts.forEach((x) => (x.material = sm));
    if (m.userData.hood) m.userData.body.remove(m.userData.hood);
    p.hop = 1;
    this.particles.sparkle(m.position.x, 0.6, m.position.z, p.color, 5, 0.5);
  }

  // если долго ничего не происходит — подходящий автобус сам подпрыгивает
  _idleHint(dt) {
    const busy = this.walkers.length || this.buses.some((b) => b.state === 'moving' || b.state === 'intro');
    if (busy || this.over || this.won || !this.inputEnabled) { this.idleT = 0; return; }
    this.idleT += dt;
    if (this.idleT < 9) return;
    this.idleT = 4.5;
    const head = this.loopPeople.find((p) => !this.buses.some((b) => b.state === 'parked' && b.color === p.color)) || this.queue[0];
    const ok = this.buses.filter((b) => b.state === 'lot' && !b.ice && (b.lock === undefined || b.unlocked) && !this._blockInfo(b));
    const b = ok.find((x) => head && x.revealed && x.color === head.color) || ok[0];
    if (!b) return;
    this.tween(0.5, (k) => (b.vis.inner.position.y = Math.sin(k * Math.PI * 2) * 0.12 * (1 - k * 0.5) + Math.abs(Math.sin(k * Math.PI * 2)) * 0.1), 'lin', () => (b.vis.inner.position.y = 0));
  }

  celebrate() {
    // котик радуется вместе со всеми
    const p = this.cat.position;
    this.particles.hearts(p.x + 0.1, p.y + 0.6, p.z, 6);
    this.sound.meow();
    const c = this.cat;
    this.tween(0.6, (k) => (c.position.y = 0.33 + Math.sin(k * Math.PI) * 0.6), 'lin');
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

  tapFountain() {
    const f = this.world.fountain;
    f.userData.splash = 1;
    this.sound.splash();
    this._vibe(12);
    const p = f.position;
    this.particles.sparkle(p.x, 1.0, p.z, 0xbfeaff, 14, 1.1);
    if (Math.random() < 0.35) this.particles.hearts(p.x, 1.2, p.z, 3);
    if (!this.wished) { this.wished = true; this.cb.toast?.('💫 Загадай желание — фонтанчик всё слышит'); }
  }

  tapKiosk() {
    const k = this.world.kiosk;
    this.sound.chime();
    this._vibe(10);
    const p = k.position;
    const cols = [0xff6f91, 0xffd34d, 0xb59cff, 0xffffff];
    for (const c of cols) this.particles.sparkle(p.x, 1.1, p.z + 0.4, c, 4, 1);
    this.particles.hearts(p.x, 1.3, p.z + 0.4, 2);
    const name = this.cb.name?.() || '';
    const lines = [`Букет для ${name || 'тебя'} 💐`, 'Самые красивые цветы — тебе 🌷', 'Тюльпанчики и ромашки, выбирай 🌼', 'Это от того, кто тебя любит 💕'];
    this.cb.toast?.(lines[(this.kioskN = ((this.kioskN || 0) + 1)) % lines.length]);
    const a = k.userData.awning;
    this.tween(0.5, (q) => (a.position.y = 1.42 + Math.sin(q * Math.PI) * 0.06), 'lin');
  }

  _wave(p) {
    if (p.waving) return;
    p.waving = true;
    this.sound.peep();
    const m = p.mesh, arm = m.userData.arms[1];
    p.hop = 1;
    this.tween(0.6, (k) => {
      if (!p.mesh) return;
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
    // котик моргает
    this.blinkT = (this.blinkT ?? 2) - dt;
    if (this.blinkT <= 0) this.blinkT = 2.5 + Math.random() * 4;
    this.cat.userData.eyes.scale.y = this.blinkT < 0.12 || this.catPet > 0 ? 0.15 : 1;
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
    const b = this.buses.find((x) => (x.state === 'lot' || x.state === 'intro') && !x.ice && x.lock === undefined && !this._blockInfo(x));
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
    if (!this.queue.length && !this.loop.count && !this.walkers.length && this.buses.every((b) => b.state === 'leaving' || b.state === 'gone' || b.state === 'full')) {
      this.won = true;
      this.after(0.9, () => {
        this.sound.win();
        this._vibe([30, 50, 30, 50, 60]);
        this.particles.confetti(0, (this.lay.zMin + this.lay.zMax) / 2, 160);
        this.celebrate();
        this.cb.onWin?.();
      });
      return;
    }
    if (!this.queue.length && !this.loop.count) return;
    const busy = this.walkers.length || this.buses.some((b) => b.state === 'moving' || b.state === 'bump' || b.state === 'full' || b.state === 'intro');
    const freeSlot = this.slots.some((s, i) => this.open[i] && s === null);
    const canBoard = this.loopPeople.some((p) => this.buses.some((b) => b.state === 'parked' && b.color === p.color && b.reserved < b.seats));
    const canEnter = this.queue.length && this.loop.count < this.loop.cap;
    if (!busy && !freeSlot && !canBoard && !canEnter) {
      this.loseT += dt;
      if (this.loseT > 1.2) {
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
      this._updateLoop(dt);
      this._updatePeople(dt);
      this._updateCat(dt);
      this._idleHint(dt);
      this._checkEnd(dt);
      if (this.hint) {
        const b = this.hint.bus;
        if (b.state !== 'lot' && b.state !== 'intro') this._clearHint();
        else this.hint.mesh.position.set(b.pos.x, 1.5 + Math.abs(Math.sin(this.time * 4)) * 0.3, b.pos.z);
      }
    }
    this.particles.update(dt);
    this.world.update(dt, this.time);
  }

  get passengersLeft() { return this.queue ? this.queue.length + this.loop.count + this.walkers.length : 0; }
}
