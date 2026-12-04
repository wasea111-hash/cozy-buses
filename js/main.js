import { Game } from './game.js';
import { SoundEngine } from './audio.js';
import { THEMES } from './world.js';

const $ = (id) => document.getElementById(id);
const KEY = 'cozy-buses-v1';
const PRICES = { slot: 60, heli: 45, shuffle: 30 };

const save = Object.assign(
  { level: 1, coins: 100, inv: { slot: 2, heli: 2, shuffle: 2 }, music: 0.5, sfx: 0.8, vib: true, name: '' },
  JSON.parse(localStorage.getItem(KEY) || '{}')
);
const persist = () => localStorage.setItem(KEY, JSON.stringify(save));

const sound = new SoundEngine();
sound.musicVol = save.music;
sound.sfxVol = save.sfx;
sound.vib = save.vib;

let toastT = 0;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 2200);
}

function banner(a, b) {
  const el = $('banner');
  el.querySelector('.b1').textContent = a;
  el.querySelector('.b2').textContent = b;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 1600);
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

// списать бустер (из запаса или за монеты)
function canPay(k) { return save.inv[k] > 0 || save.coins >= PRICES[k]; }
function pay(k) {
  if (save.inv[k] > 0) save.inv[k]--;
  else save.coins -= PRICES[k];
  persist();
  hud();
}

const PRAISE = ['Умница, {n}!', 'Браво, {n}!', 'Ты чудо, {n}!', 'Великолепно, {n}!', 'Так держать, {n}!', '{n}, ты лучшая!'];
const PRAISE_ANON = ['Все уехали!', 'Великолепно!', 'Браво!', 'Чудесно!', 'Так держать!'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function floatText(pos, text, cls) {
  const v = pos.clone().project(game.camera);
  const el = document.createElement('div');
  el.className = 'float ' + (cls || '');
  el.textContent = text;
  el.style.left = ((v.x + 1) / 2) * innerWidth + 'px';
  el.style.top = ((1 - v.y) / 2) * innerHeight + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1500);
}

const game = new Game($('game'), sound, {
  onHud: hud,
  toast,
  float: floatText,
  onCoins: (n) => {
    save.coins += n;
    persist();
    $('coins').textContent = save.coins;
    $('coinPill').classList.remove('bump');
    void $('coinPill').offsetWidth;
    $('coinPill').classList.add('bump');
  },
  onHeliMode: (on) => document.querySelector('[data-b=heli]').classList.toggle('active', on),
  onWin: () => {
    const reward = 10 + Math.min(40, save.level * 2);
    $('rewardNum').textContent = reward;
    $('winTitle').textContent = save.name ? pick(PRAISE).replace('{n}', save.name) : pick(PRAISE_ANON);
    $('winModal').classList.remove('hidden');
    $('winModal').dataset.reward = reward;
    const stars = $('winModal').querySelector('.stars');
    stars.innerHTML = '⭐⭐⭐'.match(/⭐/gu).map((s, i) => `<span style="animation-delay:${0.15 + i * 0.18}s">${s}</span>`).join('');
  },
  onLose: () => {
    $('loseSlotCost').textContent = save.inv.slot > 0 ? `осталось: ${save.inv.slot}` : `за 🪙${PRICES.slot}`;
    $('btnLoseSlot').classList.toggle('hidden', !game.canAddSlot() || !canPay('slot'));
    $('loseModal').classList.remove('hidden');
  },
});

function startLevel() {
  game.load(save.level);
  hud();
  const th = THEMES[game.themeKey];
  banner(`Уровень ${save.level}`, th.name);
  if (save.level === 1) setTimeout(() => toast('Нажми на автобус — он уедет, если путь свободен'), 900);
  if (save.level === 8) setTimeout(() => toast('Серые автобусы — сюрпризы: цвет откроется, когда путь освободится'), 900);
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
    setTimeout(() => {
      c.remove();
      sound.coin();
      $('coinPill').classList.remove('bump');
      void $('coinPill').offsetWidth;
      $('coinPill').classList.add('bump');
    }, 830 + i * 60);
  }
  setTimeout(done, 900 + count * 60);
}

// ---------- кнопки ----------
$('btnPlay').onclick = () => {
  sound.start();
  sound.click();
  $('start').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('boosters').classList.remove('hidden');
  startLevel();
};

$('btnNext').onclick = () => {
  sound.click();
  const reward = +$('winModal').dataset.reward;
  $('btnNext').disabled = true;
  flyCoins(reward, () => {
    save.coins += reward;
    save.level++;
    persist();
    $('winModal').classList.add('hidden');
    $('btnNext').disabled = false;
    startLevel();
  });
};

$('btnRetry').onclick = () => {
  sound.click();
  $('loseModal').classList.add('hidden');
  startLevel();
};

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
$('vib').onchange = (e) => { save.vib = e.target.checked; sound.vib = save.vib; persist(); };
$('btnClose').onclick = () => { sound.click(); $('settingsModal').classList.add('hidden'); };
$('btnRestart').onclick = () => {
  sound.click();
  $('settingsModal').classList.add('hidden');
  $('loseModal').classList.add('hidden');
  startLevel();
};

function greet() {
  $('hello').textContent = save.name ? `Привет, ${save.name}! 💛` : '';
}
greet();

window.__game = game;
// фон за стартовым экраном
game.load(save.level);
hud();
