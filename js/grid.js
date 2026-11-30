'use strict';
/* ============================================================
   ColorSiege v1 — grid.js
   5x5 color-unblock grid, column refill, 5 wall slots,
   soldier firing and the 3-match merge (super bomb trigger)
   ============================================================ */

let grid;           // grid[col][row] = soldier | null
let cellShake;      // [col][row] timer for locked-tap shake
let slots;          // per slot: null | 'reserved' | soldier
let flyers;         // soldiers flying from grid to wall slots
let merging;        // {color, troops:[{x,y,color}], t}
let mergeQueue = []; // ουρά από merges που περιμένουν να τελειώσει το τρέχον animation (αλλιώς χάνονται)
let refillTimer;

function pickKind() {   // GDD v2.3 — είδος soldier με πιθανότητα ανά stage
  let total = 0;
  for (const k in SOLDIERS.kinds) if (stage >= SOLDIERS.kinds[k].minStage) total += SOLDIERS.kinds[k].w;
  if (total <= 0) return 'normal';
  let r = RNG() * total;
  for (const k in SOLDIERS.kinds) {
    if (stage < SOLDIERS.kinds[k].minStage) continue;
    r -= SOLDIERS.kinds[k].w;
    if (r <= 0) return k;
  }
  return 'normal';
}
function makeSoldier(color) {
  const kind = pickKind();
  return { color, kind, lock: kind === 'frozen' ? SOLDIERS.frozenLock : 0, x:0, y:0, tx:0, ty:0, born:elapsed };
}

// ---------- Grid helpers ----------
function topFree(col) {
  for (let r = 0; r < GRID.rows; r++) if (grid[col][r]) return r;
  return -1;
}
function isFree(col, row) { return topFree(col) === row; }
function compactColumn(col) {
  const stack = [];
  for (let r = 0; r < GRID.rows; r++) if (grid[col][r]) stack.push(grid[col][r]);
  for (let r = 0; r < GRID.rows; r++) {
    grid[col][r] = stack[r] || null;
    if (grid[col][r]) { grid[col][r].tx = cellCX(col); grid[col][r].ty = cellCY(r); }
  }
}
function refillColumn(col, n) {
  compactColumn(col);
  // fill from the bottom with rising soldiers — n per call (sparse refill = decisions)
  let added = 0;
  for (let r = GRID.rows - 1; r >= 0 && added < n; r--) {
    if (!grid[col][r]) {
      const s = makeSoldier(randColor());
      s.x = cellCX(col);
      s.y = GRID.y0 + GRID.h + GRID.cell;   // start below the grid
      s.tx = cellCX(col); s.ty = cellCY(r);
      grid[col][r] = s;
      added++;
    }
  }
}
function refillTick(dt) {
  refillTimer -= dt;
  if (refillTimer <= 0) {
    refillTimer = META.refillEvery;
    let anyFree = false;
    for (let c = 0; c < GRID.cols; c++) {
      if (topFree(c) >= 0) anyFree = true;
      refillColumn(c, 1);
    }
    if (!anyFree) {   // safety: το grid δεν μένει ποτέ εντελώς άδειο (no soft-lock)
      for (let c = 0; c < GRID.cols; c++) refillColumn(c, GRID.rows);
    }
  }
}

// ---------- Deploy / slots ----------
function freeSlotIndex() {
  for (let i = 0; i < slots.length; i++) if (slots[i] === null) return i;
  return -1;
}
function deploy(col, row) {
  const s = grid[col][row];
  if (!s) return;
  const si = freeSlotIndex();
  if (si < 0) { cellShake[col][row] = 0.35; sError(); return; }
  grid[col][row] = null;
  compactColumn(col);
  refillColumn(col, 1); // only ONE new soldier rises per deploy — grid gets scarce
  // GDD v2.3 — κάθε deploy ξεκλειδώνει τα Frozen κατά 1
  for (let c = 0; c < GRID.cols; c++) for (let r = 0; r < GRID.rows; r++) {
    const g = grid[c][r];
    if (g && g.kind === 'frozen' && g.lock > 0) g.lock--;
  }
  tutStep = 1;   // GDD v2.3 — tutorial βήμα 2
  const fromX = cellCX(col), fromY = cellCY(row);
  slots[si] = 'reserved';
  flyers.push({ color: s.color, kind: s.kind, sx: fromX, sy: fromY, slot: si, t: 0, dur: PACING.flyerDur });
  sDeploy(s.color);   // v2.3 — ήχος ανά χρώμα
}
function landFlyer(f) {
  slots[f.slot] = {
    color: f.color, kind: f.kind || 'normal', lock: 0,   // GDD v2.3 — soldier kind στο slot
    ammo: META.ammo + perkAmmo(), maxAmmo: META.ammo + perkAmmo(),   // GDD v2.3 — perk ammo
    x: slotX(f.slot), y: SLOT_Y,
    fireCd: PACING.initialFireCd, leaving: 0
  };
  checkMerge();
}

// ---------- 3-match merge (GDD v2.3 — Rainbow = joker, μετράει για κάθε χρώμα) ----------
function checkMerge() {
  const counts = { red: 0, blue: 0, yellow: 0 };
  let rainbows = 0;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s || s === 'reserved') continue;
    if (s.kind === 'rainbow') rainbows++;
    else counts[s.color]++;
  }
  for (const key of COLOR_KEYS) {
    if (counts[key] + rainbows >= PACING.mergeCount) {
      const troops = [];
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        if (!s || s === 'reserved') continue;
        if (s.color === key || s.kind === 'rainbow') {
          troops.push({ x: s.x, y: s.y, color: key, kind: s.kind });
          slots[i] = null;
        }
      }
      const m = { color: key, troops, t: 0, mx: W / 2, my: SLOT_Y - 78 };
      if (merging) mergeQueue.push(m);   // 2ο combo πριν τελειώσει το 1ο animation → μπαίνει στην ουρά, δεν χάνεται
      else merging = m;
      tutStep = 2;   // GDD v2.3 — tutorial βήμα 3
      sMerge();
      return;
    }
  }
}

// ---------- Slot soldier combat ----------
function soldierFire(s, dt) {
  s.fireCd -= dt;
  if (s.fireCd > 0) return;
  // στόχος: ίδιου χρώματος & πιο κοντά στο wall (max y). Rainbow: οποιοσδήποτε. Shielded: μόνο αν η ασπίδα ταιριάζει.
  // Boss: στόχος ΜΟΝΟ όταν το shield της τρέχουσας φάσης ταιριάζει (αλλιώς οι στρατιώτες «παγώνουν» αν υπάρχει μόνο boss του χρώματός τους)
  let best = null, bossMatch = null;
  for (const e of enemies) {
    if (e.hp <= 0) continue;   // μην στοχεύουμε πτώματα (π.χ. αμέσως μετά από ulti/super bomb)
    let match;
    if (e.type === 'boss') match = s.kind === 'rainbow' ? true : e.shieldColor === s.color;
    else match = s.kind === 'rainbow' ? true
      : (e.color === s.color && (e.type !== 'shielded' || e.shieldColor === s.color));
    if (!match) continue;
    if (e.type === 'boss') { if (!bossMatch) bossMatch = e; }   // προτεραιότητα στο boss όταν η ασπίδα ταιριάζει (αλλιώς τα minions τον «πνίγουν»)
    else if (!best || e.y > best.y) best = e;
  }
  best = bossMatch || best;
  if (!best) { s.fireCd = PACING.fireWait; return; }
  s.fireCd = PACING.fireCooldown * perkCdMult() * (s.kind === 'sniper' ? SOLDIERS.kinds.sniper.cdMul : 1);   // GDD v2.3 — sniper μισός ρυθμός
  s.ammo--;
  projectiles.push({ x: s.x, y: s.y - 18, target: best, color: s.color, speed: PACING.projectileSpeed * perkProjMult(), kind: s.kind || 'normal' });   // GDD v2.3 — perk haste + soldier kind
  sShoot(s.color);   // v2.3 — ήχος ανά χρώμα
  if (s.ammo <= 0) s.leaving = PACING.leavingTime;
}
