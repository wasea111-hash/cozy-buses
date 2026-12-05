import { Game } from './game.js';
import { SoundEngine } from './audio.js';
import { THEMES } from './world.js';
import { SHAPE_NAMES } from './levelgen.js';
import { winNote, loseNote, winTitle, loseTitle } from './messages.js';

const $ = (id) => document.getElementById(id);
const KEY = 'cozy-buses-v1';
const PRICES = { slot: 60, heli: 45, shuffle: 30 };
const MAP_LEVELS = 100;

const save = Object.assign(
  { level: 1, maxLevel: 1, coins: 100, inv: { slot: 2, heli: 2, shuffle: 2 }, music: 0.5, sfx: 0.8, vib: true, name: '' },
  JSON.parse(localStorage.getItem(KEY) || '{}')
);
// имя по умолчанию — Булочка (один раз; потом можно поменять в настройках)
if (!save.nameSet) { if (!save.name) save.name = 'Булочка'; save.nameSet = true; }
save.maxLevel = Math.max(save.maxLevel || 1, save.level);
const persist = () => localStorage.setItem(KEY, JSON.stringify(save));
persist();

const sound = new SoundEngine();
sound.musicVol = save.music;
sound.sfxVol = save.sfx;
sound.vib = save.vib;

let toastT = 0;
function toast(msg, ms = 2400) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), ms);
}

function banner(a, b) {
  const el = $('banner');
  el.querySelector('.b1').textContent = a;
  el.querySelector('.b2').textContent = b;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 1800);
}

function hud() {
  $('levelNum').textContent = save.level;
  $('coins').textContent = save.coins;
  $('peopleLeft').textContent = game ? game.passengersLeft : 0;
  document.querySelectorAll('.booster').forEach((btn) => {
    const k = btn.dataset.b;
    const badge = btn.querySelector('.badge');
    if (save.inv[k] > 0) { badge.textContent = save.inv[k]; badge.classList.remove('price'); }
    else { badge.textContent = '🪙' + PRICES[k]; badge.classList.add('price'); }
    const off = k === 'slot' && game && !game.canAddSlot();
    btn.classList.toggle('disabled', off);
  });
}

let usedBoosters = 0, maxCombo = 0;
function canPay(k) { return save.inv[k] > 0 || save.coins >= PRICES[k]; }
function pay(k) {
  if (save.inv[k] > 0) save.inv[k]--;
  else save.coins -= PRICES[k];
  usedBoosters++;
  persist();
  hud();
}

function floatText(pos, text, cls) {
  const v = pos.clone().project(game.camera);
  const el = document.createElement('div');
  el.className = 'float ' + (cls || '');
  el.textContent = text;
  el.style.left = ((v.x + 1) / 2) * innerWidth + 'px';
  el.style.top = ((1 - v.y) / 2) * innerHeight + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1500);
  const m = text.match(/×(\d+)/);
  if (m) maxCombo = Math.max(maxCombo, +m[1]);
}

function bumpCoins() {
  $('coins').textContent = save.coins;
  $('coinPill').classList.remove('bump');
  void $('coinPill').offsetWidth;
  $('coinPill').classList.add('bump');
}

const game = new Game($('game'), sound, {
  onHud: hud,
  name: () => save.name,
  toast,
  float: floatText,
  onCoins: (n) => { save.coins += n; persist(); bumpCoins(); },
  onHeliMode: (on) => document.querySelector('[data-b=heli]').classList.toggle('active', on),
  onWin: () => {
    const fresh = save.level >= save.maxLevel;
    const reward = Math.round((10 + Math.min(40, save.level * 2)) * (fresh ? 1 : 0.5));
    $('rewardNum').textContent = reward;
    $('winTitle').textContent = winTitle();
    $('winNote').textContent = winNote(save.name, save.level, { clean: usedBoosters === 0, combo: maxCombo });
    const t = ticketNumber(save.level % 10 === 0 || Math.random() < 0.1);
    $('ticketNo').textContent = '№ ' + t.num;
    $('lucky').classList.toggle('hidden', !t.lucky);
    $('winModal').classList.remove('hidden');
    $('winModal').dataset.reward = reward;
    if (t.lucky) setTimeout(() => sound.coin(), 700);
    const stars = usedBoosters === 0 ? 3 : usedBoosters <= 2 ? 2 : 1;
    $('winModal').querySelector('.stars').innerHTML = [0, 1, 2]
      .map((i) => `<span class="${i < stars ? '' : 'dim'}" style="animation-delay:${0.15 + i * 0.18}s">⭐</span>`).join('');
    save.stars = save.stars || {};
    save.stars[save.level] = Math.max(save.stars[save.level] || 0, stars);
    persist();
  },
  onLose: () => {
    $('loseTitle').textContent = loseTitle();
    $('loseNote').textContent = loseNote(save.name);
    $('loseSlotCost').textContent = save.inv.slot > 0 ? `осталось: ${save.inv.slot}` : `за 🪙${PRICES.slot}`;
    $('btnLoseSlot').classList.toggle('hidden', !game.canAddSlot() || !canPay('slot'));
    $('loseModal').classList.remove('hidden');
  },
});

// номер билета; «счастливый», если сумма первых трёх цифр равна сумме последних трёх
function ticketNumber(forceLucky) {
  const d = Array.from({ length: 3 }, () => Math.floor(Math.random() * 10));
  let tail;
  if (forceLucky) {
    tail = d.slice();
    for (let i = 2; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [tail[i], tail[j]] = [tail[j], tail[i]]; }
  } else tail = Array.from({ length: 3 }, () => Math.floor(Math.random() * 10));
  const sum = (a) => a[0] + a[1] + a[2];
  return { num: d.join('') + tail.join(''), lucky: sum(d) === sum(tail) };
}

const INTROS = {
  4: '🌸 Клумбы не сдвинуть — автобусы в них упираются',
  5: '🧊 Замёрзший автобус оттает, когда уедут другие. Цифра — сколько ещё',
  7: '❔ Серые автобусы — сюрпризы: цвет откроется, когда путь свободен',
  11: '🔒 Автобус на замке! Ключ лежит на другом автобусе — выпусти его',
  16: '☂️ Пассажиры в капюшонах — незнакомцы: цвет видно, только когда подойдут',
};

function startLevel() {
  usedBoosters = 0; maxCombo = 0;
  game.load(save.level);
  hud();
  const th = THEMES[game.themeKey];
  const shape = SHAPE_NAMES[game.lv.shape] || '';
  banner(`Уровень ${save.level}`, `${shape} · ${th.name}`);
  if (save.level === 1) {
    setTimeout(() => toast('Нажми на автобус — он уедет, если путь свободен', 3500), 1200);
    setTimeout(() => toast('🚶 Человечки ходят по кругу и садятся, когда проходят мимо своего автобуса', 5000), 5200);
    save.loopTip = true; persist();
  } else if (!save.loopTip) {
    setTimeout(() => toast('🚶 Новое: человечки ходят по кругу и садятся, когда проходят мимо своего автобуса', 5500), 1400);
    save.loopTip = true; persist();
  } else if (INTROS[save.level]) setTimeout(() => toast(INTROS[save.level], 4500), 1400);
  game.begin();
}

function flyCoins(n, done) {
  const from = $('rewardNum').getBoundingClientRect();
  const to = $('coinPill').getBoundingClientRect();
  const count = Math.min(10, n);
  for (let i = 0; i < count; i++) {
    const c = document.createElement('div');
    c.className = 'flycoin';
    c.textContent = '🪙';
    c.style.left = from.left + (Math.random() - 0.5) * 60 + 'px';
    c.style.top = from.top + (Math.random() - 0.5) * 30 + 'px';
    document.body.appendChild(c);
    setTimeout(() => {
      c.style.left = to.left + 14 + 'px';
      c.style.top = to.top + 4 + 'px';
      c.style.opacity = '0.6';
    }, 30 + i * 60);
    setTimeout(() => { c.remove(); sound.coin(); bumpCoins(); }, 830 + i * 60);
  }
  setTimeout(done, 900 + count * 60);
}

function enterGame() {
  sound.start();
  $('start').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('boosters').classList.remove('hidden');
}

// ---------- кнопки ----------
$('btnPlay').onclick = () => { sound.start(); sound.click(); sound.vibrate(15); enterGame(); startLevel(); };

$('btnNext').onclick = () => {
  sound.click();
  const reward = +$('winModal').dataset.reward;
  $('btnNext').disabled = true;
  flyCoins(reward, () => {
    save.coins += reward;
    save.level++;
    save.maxLevel = Math.max(save.maxLevel, save.level);
    persist();
    $('winModal').classList.add('hidden');
    $('btnNext').disabled = false;
    startLevel();
  });
};

$('btnRetry').onclick = () => { sound.click(); $('loseModal').classList.add('hidden'); startLevel(); };

$('btnLoseSlot').onclick = () => {
  if (!canPay('slot') || !game.canAddSlot()) return;
  pay('slot');
  game.addSlot();
  $('loseModal').classList.add('hidden');
  hud();
};

document.querySelectorAll('.booster').forEach((btn) => {
  btn.onclick = () => {
    if (game.over || game.won) return;
    const k = btn.dataset.b;
    sound.click();
    if (k === 'heli' && game.heli) { game.cancelHeli(); toast('Вертолёт отменён'); return; }
    if (!canPay(k)) { toast(`Нужно ${PRICES[k]} 🪙 — проходи уровни, чтобы заработать`); return; }
    if (k === 'slot') {
      if (!game.canAddSlot()) { toast('Все места уже открыты'); return; }
      pay(k);
      game.addSlot();
    } else if (k === 'heli') {
      game.armHeli(() => pay('heli'));
    } else if (k === 'shuffle') {
      if (game.smartQueue()) { pay(k); toast('Подходящие пассажиры прошли вперёд'); }
    }
    hud();
  };
});

// ---------- карта уровней ----------
function openMap() {
  sound.click();
  const grid = $('mapGrid');
  const total = Math.max(MAP_LEVELS, save.maxLevel);
  const stars = save.stars || {};
  let html = '';
  for (let i = 1; i <= total; i++) {
    const done = i < save.maxLevel, cur = i === save.maxLevel, locked = i > save.maxLevel;
    const heart = i % 10 === 0;
    const st = stars[i] ? '⭐'.repeat(stars[i]) : '';
    html += `<button class="lvl ${done ? 'done' : ''} ${cur ? 'cur' : ''} ${locked ? 'locked' : ''} ${heart ? 'heart' : ''}" data-l="${i}" ${locked ? 'disabled' : ''}>
      <span class="n">${locked ? '🔒' : heart ? '❤️' : i}</span>${heart && !locked ? `<span class="hn">${i}</span>` : ''}<span class="st">${st}</span></button>`;
  }
  grid.innerHTML = html;
  $('mapProgress').textContent = `Пройдено: ${Math.min(save.maxLevel - 1, total)} из ${MAP_LEVELS}`;
  $('mapModal').classList.remove('hidden');
  setTimeout(() => grid.querySelector('.cur')?.scrollIntoView({ block: 'center' }), 50);
}
$('mapGrid').onclick = (e) => {
  const b = e.target.closest('.lvl');
  if (!b || b.disabled) return;
  save.level = +b.dataset.l;
  persist();
  $('mapModal').classList.add('hidden');
  $('winModal').classList.add('hidden');
  $('loseModal').classList.add('hidden');
  if (!$('start').classList.contains('hidden')) enterGame();
  sound.click();
  startLevel();
};
$('levelPill').onclick = openMap;
$('btnMap').onclick = () => { sound.start(); openMap(); };
$('btnMapClose').onclick = () => { sound.click(); $('mapModal').classList.add('hidden'); };

// ---------- настройки ----------
$('btnSettings').onclick = () => {
  sound.click();
  $('volMusic').value = save.music;
  $('volSfx').value = save.sfx;
  $('vib').checked = save.vib;
  $('playerName').value = save.name;
  $('settingsModal').classList.remove('hidden');
};
$('volMusic').oninput = (e) => { save.music = +e.target.value; sound.setMusicVol(save.music); persist(); };
$('volSfx').oninput = (e) => { save.sfx = +e.target.value; sound.setSfxVol(save.sfx); persist(); };
$('volSfx').onchange = () => sound.board();
$('playerName').oninput = (e) => { save.name = e.target.value.trim().slice(0, 16); persist(); greet(); };
$('vib').onchange = (e) => { save.vib = e.target.checked; sound.vib = save.vib; persist(); if (save.vib) sound.vibrate(30); };
$('btnClose').onclick = () => { sound.click(); $('settingsModal').classList.add('hidden'); };
$('btnRestart').onclick = () => {
  sound.click();
  $('settingsModal').classList.add('hidden');
  $('loseModal').classList.add('hidden');
  startLevel();
};

function greet() {
  $('hello').textContent = save.name ? `Привет, ${save.name}! 💛` : '';
  $('startRoute').textContent = save.level;
}
greet();

window.__game = game;
// фон за стартовым экраном
game.load(save.level);
hud();
