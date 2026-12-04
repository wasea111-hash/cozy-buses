// Генератор уровней. Каждый уровень гарантированно проходим:
// 1) автобусы ставятся так, что стоянку всегда можно расчистить;
// 2) очередь пассажиров строится по одному верному порядку выезда
//    и проверяется симуляцией;
// 3) лёд и замки расставляются так, что этот порядок остаётся рабочим.

export const COLORS = [
  0xff5d5d, // красный
  0x4d8dff, // синий
  0xffc928, // жёлтый
  0x45c46a, // зелёный
  0xa86bff, // фиолетовый
  0xff9636, // оранжевый
  0xff7ac6, // розовый
  0x2ec5c9, // бирюзовый
];

export const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const DIR_KEYS = ['up', 'down', 'left', 'right'];
export const SEATS = { 2: 4, 3: 6, 4: 8, 5: 10 };
export const KEY_COLORS = [0xffc93c, 0xff8ad8, 0x6fd3ff];

// клетки-значения в сетке
export const FREE = -1, ROCK = -2, OFF = -3;

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rnd) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function busCells(hc, hr, dir, len) {
  const [dx, dy] = DIRS[dir];
  const out = [];
  for (let i = 0; i < len; i++) out.push([hc - dx * i, hr - dy * i]);
  return out;
}

export function exitPath(hc, hr, dir, C, R) {
  const [dx, dy] = DIRS[dir];
  const out = [];
  let c = hc + dx, r = hr + dy;
  while (c >= 0 && c < C && r >= 0 && r < R) { out.push([c, r]); c += dx; r += dy; }
  return out;
}

// ---------- формы стоянок ----------
export const SHAPE_NAMES = {
  rect: 'Стоянка', L: 'Уголок', plus: 'Крестик', diamond: 'Ромбик', ring: 'Колечко',
  T: 'Буква Т', U: 'Подкова', hourglass: 'Песочные часы', band: 'Диагональ', heart: 'Сердечко', steps: 'Лесенка',
};
const SHAPE_CYCLE = ['rect', 'L', 'plus', 'diamond', 'ring', 'T', 'U', 'hourglass', 'band', 'steps'];

export function shapeFor(L) {
  if (L <= 2) return 'rect';
  if (L % 10 === 0) return 'heart';
  return SHAPE_CYCLE[(L * 3) % SHAPE_CYCLE.length];
}

function inShape(shape, u, v) {
  const du = Math.abs(u - 0.5), dv = Math.abs(v - 0.5);
  switch (shape) {
    case 'L': return !(u > 0.56 && v < 0.42);
    case 'plus': return du < 0.27 || dv < 0.22;
    case 'diamond': return du + dv < 0.66;
    case 'ring': return !(du < 0.19 && dv < 0.17);
    case 'T': return v < 0.36 || du < 0.25;
    case 'U': return !(du < 0.2 && v < 0.6);
    case 'hourglass': return du < 0.17 + dv * 0.75;
    case 'band': return Math.abs(u - v) < 0.5;
    case 'steps': return u + v > 0.45 - 0.02 && u - v < 0.62 && v - u < 0.85;
    case 'heart': {
      const x = (u - 0.5) * 2.45, y = 1.22 - v * 2.3;
      const a = x * x + y * y - 1;
      return a * a * a - x * x * y * y * y < 0;
    }
    default: return true;
  }
}

export function makeMask(shape, C, R) {
  const m = [];
  for (let r = 0; r < R; r++) {
    m.push([]);
    for (let c = 0; c < C; c++) m[r].push(inShape(shape, (c + 0.5) / C, (r + 0.5) / R));
  }
  return m;
}

// ---------- параметры уровня ----------
export function levelParams(L) {
  const shape = shapeFor(L);
  const big = shape === 'heart' || shape === 'diamond' || shape === 'plus' || shape === 'hourglass';
  let C, R;
  if (L <= 1) { C = 5; R = 5; }
  else if (L <= 2) { C = 6; R = 7; }
  else if (L <= 6) { C = 8; R = 10; }
  else if (L <= 14) { C = 9; R = 11; }
  else if (L <= 30) { C = 9; R = 12; }
  else { C = 10; R = 13; }
  if (big && L > 2) { C = Math.min(10, C + 1); R += 1; }
  return {
    L, C, R, shape,
    nColors: L <= 1 ? 2 : L <= 2 ? 3 : L <= 4 ? 4 : L <= 8 ? 5 : L <= 15 ? 6 : L <= 30 ? 7 : 8,
    window: L <= 2 ? 2 : L <= 9 ? 3 : 4,
    simSlots: L <= 2 ? 4 : 5,
    fill: L <= 1 ? 0.55 : L <= 2 ? 0.72 : Math.min(0.92, 0.8 + L * 0.003),
    lenW: L <= 2 ? [0.6, 0.4, 0, 0] : L <= 6 ? [0.5, 0.35, 0.15, 0] : [0.45, 0.32, 0.16, 0.07],
    mystery: L >= 7 ? Math.min(0.25, 0.1 + (L - 7) * 0.006) : 0,
    obstacles: L < 4 ? 0 : Math.min(6, 1 + Math.floor((L - 4) / 8)),
    ice: L < 5 ? 0 : Math.min(5, 1 + Math.floor((L - 5) / 7)),
    locks: L < 11 ? 0 : Math.min(3, 1 + Math.floor((L - 11) / 12)),
    hiddenQueue: L >= 16,
  };
}

function pickLen(p, rnd) {
  const x = rnd();
  if (x < p.lenW[0]) return 2;
  if (x < p.lenW[0] + p.lenW[1]) return 3;
  if (x < p.lenW[0] + p.lenW[1] + p.lenW[2]) return 4;
  return 5;
}

// Симуляция «послушного» игрока: выпускает автобусы строго по порядку order.
function simulate(order, queue, slots) {
  const station = [];
  let next = 0, q = 0;
  while (q < queue.length) {
    const c = queue[q];
    let best = null;
    for (const b of station) if (b.color === c && b.filled < b.seats && (!best || b.filled > best.filled)) best = b;
    if (best) {
      best.filled++;
      if (best.filled === best.seats) station.splice(station.indexOf(best), 1);
      q++;
      continue;
    }
    if (next < order.length && station.length < slots) {
      const b = order[next++];
      station.push({ color: b.color, seats: b.seats, filled: 0 });
      continue;
    }
    return false;
  }
  return true;
}

const isFree = (v) => v === FREE || v === OFF;

function tryGen(p, rnd, palette) {
  const { C, R } = p;
  const mask = makeMask(p.shape, C, R);
  const grid = mask.map((row) => row.map((m) => (m ? FREE : OFF)));
  let cells = 0;
  for (const row of mask) for (const m of row) if (m) cells++;

  // клумбы-препятствия
  const obstacles = [];
  for (let t = 0; t < 300 && obstacles.length < p.obstacles; t++) {
    const c = Math.floor(rnd() * C), r = Math.floor(rnd() * R);
    if (grid[r][c] !== FREE) continue;
    grid[r][c] = ROCK;
    obstacles.push([c, r]);
  }

  const buses = [];
  let filled = obstacles.length;
  const target = Math.floor(cells * p.fill);
  for (let t = 0; t < C * R * 50 && filled < target; t++) {
    const len = pickLen(p, rnd);
    const dir = DIR_KEYS[Math.floor(rnd() * 4)];
    const hc = Math.floor(rnd() * C), hr = Math.floor(rnd() * R);
    const bc = busCells(hc, hr, dir, len);
    if (!bc.every(([c, r]) => c >= 0 && c < C && r >= 0 && r < R && grid[r][c] === FREE)) continue;
    // путь к краю должен быть свободен от уже стоящих — тогда стоянку всегда можно расчистить
    if (!exitPath(hc, hr, dir, C, R).every(([c, r]) => isFree(grid[r][c]))) continue;
    const id = buses.length;
    bc.forEach(([c, r]) => (grid[r][c] = id));
    filled += len;
    buses.push({ id, len, dir, hc, hr, seats: SEATS[len], cells: bc });
  }
  const minBuses = p.L <= 1 ? 4 : p.L <= 2 ? 8 : Math.max(p.nColors + 2, Math.floor(cells * 0.17));
  if (buses.length < minBuses) return null;

  const cols = buses.map((_, i) => i % p.nColors);
  shuffle(cols, rnd);
  buses.forEach((b, i) => (b.color = palette[cols[i]]));

  // случайный допустимый порядок выезда
  const remaining = new Set(buses.map((b) => b.id));
  const occ = (c, r) => grid[r][c] >= 0 && remaining.has(grid[r][c]);
  const blockedByRock = (c, r) => grid[r][c] === ROCK;
  const order = [];
  while (remaining.size) {
    const free = [...remaining].filter((id) => {
      const b = buses[id];
      return exitPath(b.hc, b.hr, b.dir, C, R).every(([c, r]) => !occ(c, r) && !blockedByRock(c, r));
    });
    if (!free.length) return null;
    const id = free[Math.floor(rnd() * free.length)];
    remaining.delete(id);
    order.push(buses[id]);
  }

  // очередь пассажиров
  const queue = [];
  const active = [];
  let ni = 0;
  while (active.length < p.window && ni < order.length) { active.push({ b: order[ni], left: order[ni].seats }); ni++; }
  while (active.length) {
    const weights = active.map((a, i) => a.left * (i === 0 ? 1.6 : 1));
    let x = rnd() * weights.reduce((s, w) => s + w, 0);
    let i = 0;
    while (x > weights[i]) { x -= weights[i]; i++; }
    const a = active[i];
    queue.push(a.b.color);
    a.left--;
    if (a.left === 0) {
      active.splice(i, 1);
      if (ni < order.length) { active.push({ b: order[ni], left: order[ni].seats }); ni++; }
    }
  }
  if (!simulate(order, queue, p.simSlots)) return null;

  // особые автобусы. Индекс в order = сколько автобусов уедет раньше него.
  const pos = new Map(order.map((b, i) => [b.id, i]));
  const special = new Set();
  // лёд: тает, когда со стоянки уедут N автобусов (N ≤ позиции в порядке)
  const iceCand = shuffle(order.slice(3), rnd);
  for (const b of iceCand.slice(0, p.ice)) {
    const i = pos.get(b.id);
    b.ice = Math.max(2, Math.min(i, 2 + Math.floor(rnd() * 5)));
    special.add(b.id);
  }
  // замки: ключ лежит на автобусе, который уезжает раньше
  let keyN = 0;
  const lockCand = shuffle(order.slice(4).filter((b) => !special.has(b.id)), rnd);
  for (const b of lockCand) {
    if (keyN >= p.locks) break;
    const i = pos.get(b.id);
    const keyOpts = order.slice(0, i).filter((k) => !special.has(k.id));
    if (!keyOpts.length) continue;
    const k = keyOpts[Math.floor(rnd() * keyOpts.length)];
    b.lock = keyN; k.key = keyN;
    special.add(b.id); special.add(k.id);
    keyN++;
  }
  if (p.mystery > 0) for (const b of buses) if (!special.has(b.id)) b.mystery = rnd() < p.mystery;

  return {
    C, R, buses, queue, obstacles, mask, shape: p.shape, order: order.map((b) => b.id),
    maxLen: Math.max(...buses.map((b) => b.len)),
    palette, hiddenQueue: p.hiddenQueue,
  };
}

export function generateLevel(L) {
  const base = levelParams(L);
  const prnd = mulberry32(L * 31337 + 5);
  const palette = shuffle(COLORS.slice(), prnd).slice(0, base.nColors);
  for (let attempt = 0; attempt < 400; attempt++) {
    const p = attempt < 200 ? base : { ...base, window: Math.max(2, base.window - 1), fill: base.fill * 0.92 };
    const res = tryGen(p, mulberry32(L * 1000003 + attempt * 7919 + 17), palette);
    if (res) return res;
  }
  return tryGen({ ...levelParams(1), L: 1, C: 6, R: 7, nColors: base.nColors, shape: 'rect' }, mulberry32(L), palette);
}
