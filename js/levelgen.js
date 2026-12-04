// Генератор уровней. Каждый уровень гарантированно проходим:
// 1) автобусы ставятся так, что стоянку всегда можно расчистить;
// 2) очередь пассажиров строится по одному верному порядку выезда
//    и проверяется симуляцией.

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

export function levelParams(L) {
  return {
    C: L <= 1 ? 5 : L <= 3 ? 6 : L <= 8 ? 7 : 8,
    R: L <= 1 ? 5 : L <= 3 ? 7 : L <= 8 ? 8 : L <= 16 ? 9 : 10,
    nColors: L <= 1 ? 2 : L <= 3 ? 3 : L <= 6 ? 4 : L <= 10 ? 5 : L <= 16 ? 6 : L <= 24 ? 7 : 8,
    window: L <= 2 ? 2 : L <= 6 ? 3 : 4,
    simSlots: L <= 3 ? 4 : 5,
    fill: Math.min(0.9, 0.58 + L * 0.025),
    lenW: L <= 2 ? [0.6, 0.4, 0, 0] : L <= 6 ? [0.4, 0.4, 0.2, 0] : [0.3, 0.35, 0.25, 0.1],
    mystery: L >= 7 ? Math.min(0.35, 0.15 + (L - 7) * 0.01) : 0,
    obstacles: L < 5 ? 0 : Math.min(6, 1 + Math.floor((L - 5) / 4)),
    minBuses: L <= 1 ? 4 : L <= 3 ? 7 : 10,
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

function tryGen(p, rnd, palette) {
  const { C, R } = p;
  const grid = Array.from({ length: R }, () => Array(C).fill(-1));
  const buses = [];
  // клумбы-препятствия: стоят намертво, объезжать их нельзя
  const obstacles = [];
  for (let t = 0; t < 200 && obstacles.length < (p.obstacles || 0); t++) {
    const c = Math.floor(rnd() * C), r = Math.floor(rnd() * R);
    if (grid[r][c] !== -1) continue;
    grid[r][c] = -2;
    obstacles.push([c, r]);
  }
  let filled = obstacles.length;
  const target = Math.floor(C * R * p.fill);
  for (let t = 0; t < C * R * 40 && filled < target; t++) {
    const len = pickLen(p, rnd);
    const dir = DIR_KEYS[Math.floor(rnd() * 4)];
    const hc = Math.floor(rnd() * C), hr = Math.floor(rnd() * R);
    const cells = busCells(hc, hr, dir, len);
    if (!cells.every(([c, r]) => c >= 0 && c < C && r >= 0 && r < R && grid[r][c] === -1)) continue;
    // путь к краю должен быть свободен от уже стоящих — тогда стоянку всегда можно расчистить
    if (!exitPath(hc, hr, dir, C, R).every(([c, r]) => grid[r][c] === -1)) continue;
    const id = buses.length;
    cells.forEach(([c, r]) => (grid[r][c] = id));
    filled += len;
    buses.push({ id, len, dir, hc, hr, seats: SEATS[len], cells });
  }
  if (buses.length < Math.max(p.nColors, p.minBuses)) return null;

  // цвета: каждый цвет хотя бы раз
  const cols = buses.map((_, i) => i % p.nColors);
  shuffle(cols, rnd);
  buses.forEach((b, i) => (b.color = palette[cols[i]]));

  // случайный допустимый порядок выезда
  const remaining = new Set(buses.map((b) => b.id));
  const occ = (c, r) => grid[r][c] >= 0 && remaining.has(grid[r][c]);
  const order = [];
  while (remaining.size) {
    const free = [...remaining].filter((id) => {
      const b = buses[id];
      return exitPath(b.hc, b.hr, b.dir, C, R).every(([c, r]) => !occ(c, r));
    });
    const id = free[Math.floor(rnd() * free.length)];
    remaining.delete(id);
    order.push(buses[id]);
  }

  // очередь пассажиров: цвета перемешаны внутри «окна» из нескольких автобусов
  const queue = [];
  const active = [];
  let ni = 0;
  while (active.length < p.window && ni < order.length) active.push({ b: order[ni++], left: order[ni - 1].seats });
  while (active.length) {
    // чуть чаще берём «старший» автобус окна, чтобы он заполнялся первым
    const weights = active.map((a, i) => a.left * (i === 0 ? 1.6 : 1));
    let x = rnd() * weights.reduce((s, w) => s + w, 0);
    let i = 0;
    while (x > weights[i]) { x -= weights[i]; i++; }
    const a = active[i];
    queue.push(a.b.color);
    a.left--;
    if (a.left === 0) {
      active.splice(i, 1);
      if (ni < order.length) active.push({ b: order[ni++], left: order[ni - 1].seats });
    }
  }
  if (!simulate(order, queue, p.simSlots)) return null;

  // автобусы-сюрпризы (цвет скрыт, пока автобус заперт)
  if (p.mystery > 0) for (const b of buses) b.mystery = rnd() < p.mystery;

  return {
    C, R, buses, queue, obstacles,
    maxLen: Math.max(...buses.map((b) => b.len)),
    palette,
  };
}

export function generateLevel(L) {
  const base = levelParams(L);
  const prnd = mulberry32(L * 31337 + 5);
  const palette = shuffle(COLORS.slice(), prnd).slice(0, base.nColors);
  for (let attempt = 0; attempt < 300; attempt++) {
    const p = attempt < 150 ? base : { ...base, window: Math.max(2, base.window - 1), fill: base.fill * 0.9 };
    const res = tryGen(p, mulberry32(L * 1000003 + attempt * 7919 + 17), palette);
    if (res) return res;
  }
  // запасной вариант — простой уровень
  return tryGen({ ...levelParams(1), C: 5, R: 6, nColors: 2, minBuses: 4 }, mulberry32(L), palette);
}
