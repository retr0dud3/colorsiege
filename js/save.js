'use strict';
/* ============================================================
   ColorSiege v2.0 — save.js
   Persistence (localStorage), coins, meta upgrades,
   stats & achievements, cosmetics, daily-challenge board
   ============================================================ */

let SAVE = null;
let META = { wallHPMax: 100, ammo: 6, ultiMult: 1, refillEvery: 4, repair: 0, coinMult: 1, ultiDmg: 2 };
let runCoins = 0;

function loadSave() {
  try { SAVE = JSON.parse(localStorage.getItem('colorsiege_save')) || null; } catch (e) { SAVE = null; }
  if (!SAVE || typeof SAVE !== 'object') SAVE = {};
  if (typeof SAVE.coins !== 'number') SAVE.coins = 0;
  if (typeof SAVE.best !== 'number') SAVE.best = 0;
  if (typeof SAVE.seenIntro !== 'boolean') SAVE.seenIntro = false;
  // v2.2 — callsign + leaderboard cache/best
  if (typeof SAVE.name !== 'string' || !SAVE.name) SAVE.name = 'PLAYER-' + Math.random().toString(16).slice(2, 6).toUpperCase();
  if (!Array.isArray(SAVE.lbCache)) SAVE.lbCache = [];
  if (!SAVE.lbBest) SAVE.lbBest = null;
  // GDD v2.3 — settings (accessibility/analytics opt-out), streak, analytics buffer
  if (!SAVE.settings) SAVE.settings = { shapes: true, reduceFX: false, analytics: true };
  if (typeof SAVE.tutorialDone !== 'boolean') SAVE.tutorialDone = false;
  if (!SAVE.streak) SAVE.streak = { last: null, count: 0 };
  if (!Array.isArray(SAVE.analytics)) SAVE.analytics = [];
  if (!SAVE.upgrades) SAVE.upgrades = {};
  if (!SAVE.stats) SAVE.stats = { kills: 0, bosses: 0, ultis: 0 };
  if (!SAVE.ach) SAVE.ach = {};
  if (!SAVE.owned) SAVE.owned = ['cyan'];
  if (!SAVE.cosmetic) SAVE.cosmetic = 'cyan';
  if (!SAVE.dailyBoard) SAVE.dailyBoard = [];
}
function persistSave() {
  try { localStorage.setItem('colorsiege_save', JSON.stringify(SAVE)); } catch (e) {}
}
// effective run stats from upgrade levels
function applyMeta() {
  const u = SAVE.upgrades;
  META.wallHPMax = PACING.wallHP + 20 * (u.wall || 0);
  META.ammo = PACING.ammo + (u.ammo || 0);
  META.ultiMult = 1 + 0.15 * (u.ulti || 0);
  META.refillEvery = Math.max(1.5, PACING.refillEvery - 0.5 * (u.refill || 0));
  // v2.1 — new meta upgrades
  META.repair = 10 * (u.repair || 0);                    // +10 HP heal per stage clear / lvl
  META.coinMult = 1 + 0.25 * (u.salvage || 0);           // +25% coins / lvl
  META.ultiDmg = ULTI.damage + (u.shock || 0);           // +1 ulti damage / lvl
}
function addCoins(n) { runCoins += Math.round(n * META.coinMult * (typeof modCoinMult !== 'undefined' ? modCoinMult : 1)); }
function bankRun() {
  SAVE.coins += runCoins;
  SAVE.best = Math.max(SAVE.best, stage || 1);
  checkAch();
  persistSave();
  const banked = runCoins; runCoins = 0;
  return banked;
}
function upgradeCost(u) {
  const lvl = SAVE.upgrades[u.id] || 0;
  return Math.round(u.baseCost * Math.pow(u.costMult, lvl));
}
function buyUpgrade(id) {
  const u = UPGRADES.find(x => x.id === id);
  if (!u) return false;
  const lvl = SAVE.upgrades[id] || 0;
  if (lvl >= u.max) return false;
  const cost = upgradeCost(u);
  if (SAVE.coins < cost) return false;
  SAVE.coins -= cost;
  SAVE.upgrades[id] = lvl + 1;
  applyMeta();
  persistSave();
  return true;
}

// ---------- stats & achievements ----------
function statKills(n) { SAVE.stats.kills += n; checkAch(); }
function statBoss() { SAVE.stats.bosses++; checkAch(); persistSave(); }
function statUlti() { SAVE.stats.ultis++; checkAch(); }
function checkAch() {
  for (const a of ACHIEVEMENTS) {
    if (!SAVE.ach[a.id]) {
      const v = a.stat === 'coins' ? SAVE.coins : (a.stat === 'best' ? SAVE.best : (SAVE.stats[a.stat] || 0));
      if (v >= a.n) { SAVE.ach[a.id] = true; SAVE.coins += 25; }
    }
  }
  persistSave();
}

// ---------- cosmetics ----------
function cosmeticColor() {
  const c = COSMETICS.find(x => x.id === SAVE.cosmetic);
  return c ? c.color : '#00d2ff';
}
function buyCosmetic(id) {
  const c = COSMETICS.find(x => x.id === id);
  if (!c) return false;
  if (SAVE.owned.includes(id)) { SAVE.cosmetic = id; persistSave(); return true; }
  if (SAVE.coins < c.cost) return false;
  SAVE.coins -= c.cost;
  SAVE.owned.push(id);
  SAVE.cosmetic = id;
  persistSave();
  return true;
}

// ---------- analytics events (GDD v2.3 — τοπικό ring buffer, opt-out από settings) ----------
function track(ev, data) {
  if (!SAVE.settings || SAVE.settings.analytics === false) return;
  SAVE.analytics.push(Object.assign({ ev, t: Date.now() }, data || {}));
  if (SAVE.analytics.length > 200) SAVE.analytics.shift();
}

// ---------- daily challenge leaderboard (local, top 10) ----------
function weekNum(d) { d = d || new Date(); const onejan = new Date(d.getFullYear(), 0, 1); return Math.ceil((((d - onejan) / 86400000) + onejan.getDay() + 1) / 7); }
function weekStartMs() { const d = new Date(); const dow = (d.getDay() + 6) % 7; const mon = new Date(d); mon.setDate(d.getDate() - dow); mon.setHours(0, 0, 0, 0); return mon.getTime(); }   // GDD v2.3 — αρχή εβδομάδας (Δευτέρα)
function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function dailySubmit() {
  if (typeof challengeMode === 'undefined' || !challengeMode) return;   // game.js flag
  // GDD v2.3 — daily streak
  const k = todayKey();
  const y = new Date(Date.now() - 86400000);
  const yk = y.getFullYear() + '-' + String(y.getMonth() + 1).padStart(2, '0') + '-' + String(y.getDate()).padStart(2, '0');
  if (SAVE.streak.last === yk) { SAVE.streak.count++; SAVE.streak.last = k; }
  else if (SAVE.streak.last !== k) { SAVE.streak = { last: k, count: 1 }; }
  SAVE.dailyBoard.push({ key: todayKey(), stage, secs: Math.floor(timeAlive), coins: lastBanked });
  SAVE.dailyBoard.sort((a, b) => b.stage - a.stage || b.secs - a.secs || b.coins - a.coins);
  SAVE.dailyBoard = SAVE.dailyBoard.slice(0, 10);
  persistSave();
}
function todayBoard() { const k = todayKey(); return SAVE.dailyBoard.filter(e => e.key === k); }
