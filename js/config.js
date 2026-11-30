'use strict';
/* ============================================================
   ColorSiege v2.0 — config.js
   Canvas, 9:16 layout constants, palette, pacing, stages,
   enemy types, ulti, retro stage themes
   ============================================================ */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// Logical resolution: 9:16 portrait
const W = 540, H = 960;

// ---------- Layout ----------
const TOP_H   = Math.round(H * 0.55);          // 528 — battlefield zone
const WALL_H  = 36;
const WALL_Y  = TOP_H - WALL_H;                // top edge of the wall
const SLOT_N  = 5;
const SLOT_Y  = WALL_Y - 30;                   // soldiers stand here
function slotX(i) { const n = (typeof slots !== 'undefined' && slots && slots.length) ? slots.length : SLOT_N; return W / 2 + (i - (n - 1) / 2) * (W / n); }   // GDD v2.3 — dynamic slots (perk)

const GRID = { cols:5, rows:4, cell:80 };
GRID.w = GRID.cols * GRID.cell;                // 400
GRID.h = GRID.rows * GRID.cell;                // 320
GRID.x0 = (W - GRID.w) / 2;                    // 70
GRID.y0 = TOP_H + (H - TOP_H - GRID.h) / 2;     // 584 — gap 532..584 κρατιέται για ulti bar
const cellCX = c => GRID.x0 + c * GRID.cell + GRID.cell / 2;
const cellCY = r => GRID.y0 + r * GRID.cell + GRID.cell / 2;

// ---------- Colors ----------
const PALETTE = {
  red:    '#ff3b5c',
  blue:   '#00d2ff',
  yellow: '#ffd000'
};
const COLOR_KEYS = ['red', 'blue', 'yellow'];
// RNG is swappable so the daily challenge can be seeded (same spawns for everyone)
let RNG = Math.random;
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function seedRNG(s) { RNG = mulberry32(s); }
function dateSeed() { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
const randColor = () => COLOR_KEYS[(RNG() * 3) | 0];
const rand = (a, b) => a + RNG() * (b - a);

// ---------- Pacing / difficulty parameters ----------
const PACING = {
  spawnTimerStart: 2.2,          // first enemy delay (gentle warm-up)
  refillEvery: 4,                // periodic grid refill (s)
  alarmEvery: 0.7,               // low-HP alarm period (s)
  // spawn interval ramp
  intervalBase: 1.55, intervalDecay: 0.012, intervalMin: 0.65, intervalJitter: [0.75, 1.25],
  intervalStageStep: 0.08,       // slightly faster per stage
  // enemy speed ramp
  speedBase: 18, speedRamp: 0.45, speedCap: 68, speedJitter: 6, speedVar: [0.9, 1.1],
  speedStageStep: 3,             // slightly faster per stage
  // same-color group chance (gentle for the first seconds, then ramp)
  groupEarlyUntil: 20, groupEarlyBase: 0.08, groupEarlyRamp: 0.008, groupEarlyCap: 0.35,
  groupLateBase: 0.25, groupLateRamp: 0.006, groupLateCap: 0.75,
  groupSizeMin: 3, groupSizeVar: 3, groupSpread: 70,
  groupBaseMin: 60, groupBaseMax: W - 60, groupXMin: 26, groupXMax: W - 26,
  groupDelay: [0.12, 0.3],
  // enemy spawn
  enemySpawnY: -24,
  // wall
  wallHP: 100, wallDamage: 10, alarmHP: 30,
  // slot soldiers / combat
  ammo: 6, initialFireCd: 0.25, fireCooldown: 0.50, fireWait: 0.12, leavingTime: 0.28,
  flyerDur: 0.26, projectileSpeed: 880, hitDist: 16,
  // 3-match merge / super bomb
  mergeCount: 3, mergeAnim: 0.38, mergeBoom: 0.42,
  // juice
  shakeDecay: 5.5, flashDecay: 1.6,
  // rhythm / pressure
  surgeEvery: 20,        // SURGE event кáθε 20s στο fight phase
  surgeDur: 5,           // πόσο κρατάει το surge (ταχύτερα spawns)
  comboWindow: 1.5,      // s για να κρατηθεί το combo
  // v2.1 — elites & kill-streak
  eliteMinStage: 2, eliteChance: 0.07, streakStep: 5,
  // v2.6 — variety από την 1η πίστα
  stage1SprinterChance: 0.08,          // περιστασιακοί sprinters ήδη στο stage 1
  surgeFirstMin: 6, surgeFirstMax: 14  // το πρώτο SURGE έρχεται σε τυχαίο χρόνο
};

// difficulty ramps with `elapsed` and `stage` (declared in game.js, read at runtime)
// Το boss παίρνει κλιμακούμενη ζημιά όσο ανεβαίνει το stage — αλλιώς από ~stage 20+ το fight κολλάει (π.χ. stage 33: 263 HP vs flat damage)
function bossDmgMult() { return 1 + Math.max(0, (stage || 1) - 1) * 0.15; }

function difficulty() {
  const st = stage || 1;
  return {
    interval: Math.max(PACING.intervalMin, PACING.intervalBase - elapsed * PACING.intervalDecay - (st - 1) * PACING.intervalStageStep),
    speed: Math.min(PACING.speedCap, PACING.speedBase + elapsed * PACING.speedRamp + (st - 1) * PACING.speedStageStep + rand(-PACING.speedJitter, PACING.speedJitter)),
    // gentler groups during the first seconds (warm-up)
    groupChance: elapsed < PACING.groupEarlyUntil
      ? Math.min(PACING.groupEarlyCap, PACING.groupEarlyBase + elapsed * PACING.groupEarlyRamp)
      : Math.min(PACING.groupLateCap, PACING.groupLateBase + elapsed * PACING.groupLateRamp)
  };
}

// ---------- Stages / boss ----------
const STAGES = {
  duration: 28,          // seconds of regular combat per stage
  healOnClear: 25,       // wall HP repaired on stage clear
  warningTime: 2.2,      // WARNING phase before boss (no pause)
  bossBaseHP: 18,
  bossHPPerStage: 6,
  bossShieldEvery: 6,    // shield changes color every 6 damage taken
  bossMinionEvery: 5,    // boss spawns small enemies
  bossMinions: 1,
  themeBlendTime: 2.5    // smooth background transition (s)
};

// ---------- Enemy types ----------
const TYPES = {
  normal:   { hp: 2, speed: 1,    r: 17 },               // circle
  sprinter: { hp: 1, speed: 1.45, r: 14 },               // triangle, fast
  tank:     { hp: 5, speed: 0.55, r: 22 },               // hexagon, slow
  shifter:  { hp: 3, speed: 1,    r: 17, colorEvery: 2.5 }, // circle + ring, changes color (stage 2+)
  splitter: { hp: 2, speed: 1.1,  r: 16, splits: 2 },       // splits into minis on death (stage 3+)
  bomber:   { hp: 2, speed: 0.9,  r: 16, wallDamage: 20 },  // explodes on the wall (stage 3+)
  mini:     { hp: 1, speed: 1.4,  r: 10 },                   // splitter's children
  shielded: { hp: 3, speed: 1,    r: 17, shieldEvery: 3 },   // GDD v2.3 — ασπίδα αλλάζει χρώμα κάθε 3s (stage 3+)
  thief:    { hp: 2, speed: 1.15, r: 15, wallLock: 5 },       // GDD v2.3 — στο wall κλειδώνει slot για 5s (stage 7+)
  boss:     { hp: 0, speed: 0,    r: 46 }                // big hexagon + colored shield
};

// ---------- Ειδικοί soldiers (GDD v2.3 βήμα 4) ----------
const SOLDIERS = {
  frozenLock: 2,   // deploys που χρειάζεται για ξεκλείδωμα
  kinds: {
    sniper:  { minStage: 2, w: 0.10, dmgMul: 2,   cdMul: 2   },  // διπλή ζημιά, μισός ρυθμός
    splash:  { minStage: 2, w: 0.07, dmgMul: 0.7, area: 70  },   // splash σε γειτονικούς ίδιου χρώματος
    rainbow: { minStage: 3, w: 0.05, dmgMul: 0.6 },             // χτυπά ΟΛΑ τα χρώματα, joker στο merge
    frozen:  { minStage: 4, w: 0.06 }                           // κλειδωμένο, ξεκλειδώνει μετά από N deploys
  }
};

// ---------- Stage modifiers (v2.1 — ένα τυχαίο ανά stage, από stage 2+) ----------
const MODIFIERS = [
  { id: 'rush',     tint: '#ff3b5c', speedMul: 1.25 },   // εχθροί +25% ταχύτητα
  { id: 'swarm',    tint: '#ff9a3c', intervalMul: 0.7, mild: true }, // spawns -30%
  { id: 'armored',  tint: '#9fb4d8', hpBonus: 1 },       // εχθροί +1 HP
  { id: 'golden',   tint: '#ffd000', coinMul: 2, mild: true },       // διπλά coins
  { id: 'blackout', tint: '#7a6cff', dim: 0.38, mild: true }         // σκοτεινό πεδίο μάχης
];

// ---------- Elite enemies (v2.1 — σπάνιοι, με aura, από stage 2+) ----------
const ELITES = {
  healer: { color: '#3dff8f', aura: 110, healEvery: 2, heal: 1 },  // γιατρεύει γύρω του
  haste:  { color: '#00e5ff', aura: 130, speedMul: 1.4 },           // επιταχύνει γύρω του
  enrage: { color: '#ff8a00', aura: 0 }                             // στο θάνατό του: όλοι rage +30%
};

// ---------- Ulti (shockwave) ----------
const ULTI = {
  max: 100,
  perKill: 4,
  perSuper: 25,
  cooldown: 12,          // s mellan uses — no spam
  damage: 3,           // η shockwave σκοτώνει κανονικούς/sprinters/shifters/shielded (ULTI.damage 2→3 για να "νιώθει" το clear — tanks μένουν)
  push: 130,             // px pushed up
  speed: 900,            // wavefront speed px/s
  bar: { x: 70, y: 540, w: 400, h: 22 }   // στον ελεύθερο χώρο μεταξύ wall και grid
};

// ---------- Retro stage themes (vector-neon, no pixelation) ----------
// colors are [r,g,b]; `deco` picks the animated battlefield decoration
const THEMES = [
  { deco: 'sun',     // Synthwave Sunset
    top: [26, 11, 46], mid: [45, 20, 66], bot: [64, 16, 60], deep: [20, 6, 30], line: [255, 122, 80] },
  { deco: 'grid',    // Cyber Grid
    top: [4, 20, 38],  mid: [6, 30, 52],  bot: [8, 38, 60],  deep: [3, 10, 22], line: [0, 210, 255] },
  { deco: 'reactor', // Crimson Reactor
    top: [40, 6, 14],  mid: [60, 8, 20],  bot: [80, 10, 26], deep: [24, 4, 10], line: [255, 80, 100] },
  { deco: 'stars',   // Toxic Wasteland
    top: [6, 20, 16],  mid: [10, 32, 26], bot: [14, 42, 34], deep: [4, 12, 10], line: [80, 255, 170] },
  { deco: 'stars',   // Violet Nebula
    top: [24, 8, 40],  mid: [36, 12, 60], bot: [50, 16, 76], deep: [14, 4, 26], line: [255, 110, 220] },
  { deco: 'grid',    // Arctic Grid
    top: [6, 18, 34],  mid: [8, 28, 50],  bot: [10, 36, 62], deep: [3, 10, 22], line: [150, 240, 255] }
];

// ---------- Meta upgrades (BASE screen, bought with coins) ----------
const UPGRADES = [
  { id: 'wall',    name: 'WALL PLATING', max: 5, baseCost: 50,  costMult: 1.8, icon: 'wall'   }, // +20 max HP / lvl
  { id: 'ammo',    name: 'EXT MAG',      max: 5, baseCost: 60,  costMult: 1.8, icon: 'mag'    }, // +1 ammo / lvl
  { id: 'ulti',    name: 'ULTI CORE',    max: 5, baseCost: 70,  costMult: 1.8, icon: 'core'   }, // +15% ulti charge / lvl
  { id: 'refill',  name: 'RAPID REFILL', max: 4, baseCost: 40,  costMult: 1.8, icon: 'refill' }, // -0.5s refill / lvl
  { id: 'repair',  name: 'REPAIR KIT',   max: 3, baseCost: 80,  costMult: 1.9, icon: 'cross'  }, // +10 HP heal ανά stage clear / lvl
  { id: 'salvage', name: 'SALVAGE',      max: 3, baseCost: 90,  costMult: 1.9, icon: 'coin'   }, // +25% coins / lvl
  { id: 'shock',   name: 'SHOCK CORE',   max: 2, baseCost: 120, costMult: 2.0, icon: 'wave'   }  // +1 ulti damage / lvl
];

// ---------- Cosmetics (trail/accent color, one-time purchases) ----------
const COSMETICS = [
  { id: 'cyan',    name: 'CYAN',    cost: 0,   color: '#00d2ff' },
  { id: 'magenta', name: 'MAGENTA', cost: 120, color: '#ff3bd4' },
  { id: 'lime',    name: 'LIME',    cost: 150, color: '#3dff8f' },
  { id: 'gold',    name: 'GOLD',    cost: 250, color: '#ffd000' }
];

// ---------- Global leaderboard (Firebase Realtime Database, optional) ----------
// Βάλε εδώ το config του Firebase project σου:
// console.firebase.google.com → project → Project settings → Your apps → Web app → SDK setup and configuration
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyA8bzihS8lLrt-yB8kilb9Ibdm71yrVCIg",
  authDomain: "retrodude-games.firebaseapp.com",
  databaseURL: "https://retrodude-games-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "retrodude-games",
  appId: "1:362610082498:web:ed1254ad7df4e9aa06715b"
};
const LEADERBOARD = {
  node: 'games/colorsiege/scores',
  topN: 20,            // πόσες θέσεις φορτώνουμε
  maxStored: 100,      // prune πέρα από τις 100 καλύτερες
  // score = stage * scoreBase + secs → ενιαίο sortable κλειδί (RTDB single-key orderBy)
  scoreBase: 100000,
  enabled: FIREBASE_CONFIG.apiKey !== 'PASTE_API_KEY'
};

// ---------- Game feel (GDD v2.3 βήμα 1) ----------
const FEEL = {
  slowmoDur: 0.3,          // slow-mo διάρκεια σε Super Bomb / boss death (s, πραγματικός χρόνος)
  slowmoScale: 0.25,       // κλίμακα χρόνου κατά το slow-mo
  hitStop: 0.05,           // hit-stop 50ms σε δυνατά χτυπήματα
  // νότα ανά χρώμα (A minor): red=A3, blue=C4, yellow=E4
  colorNotes: { red: 220.00, blue: 261.63, yellow: 329.63 },
  // combo melody: ημιτόνια πάνω από τη νότα του χρώματος (ανιούσα κλίμακα)
  comboScale: [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24]
};

// ---------- Perks (GDD v2.3 βήμα 2) — balancing numbers ----------
const PERK_FX = {
  dmgStep: 0.25,     // +25% damage ανά level 'dmg'
  cdStep: 0.20,      // -20% fire cooldown ανά 'rapid'
  ammo: 2,           // +2 ammo ανά 'ammo'
  coinStep: 0.50,    // +50% coins ανά 'rich'
  projStep: 0.40,    // +40% projectile speed ανά 'haste'
  wallRed: 3,        // -3 wall damage ανά 'guard' (min 1)
  heal: 30,          // άμεσο heal
  surgeEvery: 12,    // SURGE every 12s με 'surge'
  comboWin: 0.5,     // +0.5s combo window ανά 'focus'
  ultiStep: 0.30,    // +30% ulti charge ανά 'ulti'
  slotMax: 7,        // μέγιστο slots με perk
  // βήμα 3 — combo multiplier
  comboStep: 0.5, comboMax: 3   // ×1, ×1.5, ×2, ×2.5, ×3 (max)
};
// Ορισμοί perks (εικονίδια + περιγραφή για το interstitial — επιτρέπεται εκτός run gameplay)
const PERKS = [
  { id: 'dmg',   icon: 'bolt',  max: 3, desc: '+25% DAMAGE' },
  { id: 'ulti',  icon: 'core',  max: 3, desc: 'ULTI +30% CHARGE' },
  { id: 'slot',  icon: 'plus',  max: 2, desc: '+1 WALL SLOT' },
  { id: 'heal',  icon: 'cross', max: 3, desc: '+30 HP NOW' },
  { id: 'rapid', icon: 'rush',  max: 3, desc: 'FIRE -20% COOLDOWN' },
  { id: 'ammo',  icon: 'mag',   max: 3, desc: '+2 AMMO' },
  { id: 'rich',  icon: 'coin',  max: 3, desc: '+50% COINS' },
  { id: 'haste', icon: 'wave',  max: 2, desc: 'SHOTS +40% SPEED' },
  { id: 'guard', icon: 'wall',  max: 3, desc: '-3 WALL DAMAGE' },
  { id: 'vamp',  icon: 'heart', max: 2, desc: 'KILLS HEAL +1 HP' },
  { id: 'surge', icon: 'storm', max: 2, desc: 'SURGE EVERY 12s' },
  { id: 'focus', icon: 'eye',   max: 2, desc: 'COMBO +0.5s WINDOW' }
];

// ---------- Ads flag (GDD v2.3 βήμα 10 — προαιρετικό, default OFF) ----------
const ADS_ENABLED = false;

// ---------- Achievements (auto-unlock, +25 coins each) ----------
const ACHIEVEMENTS = [
  { id: 'k1',   name: 'FIRST BLOOD',   stat: 'kills',  n: 1   },
  { id: 'k50',  name: 'SLAYER',        stat: 'kills',  n: 50  },
  { id: 'k300', name: 'ANNIHILATOR',   stat: 'kills',  n: 300 },
  { id: 'b1',   name: 'BOSS HUNTER',   stat: 'bosses', n: 1   },
  { id: 's3',   name: 'STAGE 3',       stat: 'best',   n: 3   },
  { id: 'u1',   name: 'SHOCK TROOPER', stat: 'ultis',  n: 1   },
  { id: 'c500', name: 'RICH',          stat: 'coins',  n: 500 }
];
