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
let refillTimer;

function makeSoldier(color) {
  return { color, x:0, y:0, tx:0, ty:0, born:elapsed };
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
  for (let i = 0; i < SLOT_N; i++) if (slots[i] === null) return i;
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
  const fromX = cellCX(col), fromY = cellCY(row);
  slots[si] = 'reserved';
  flyers.push({ color: s.color, sx: fromX, sy: fromY, slot: si, t: 0, dur: PACING.flyerDur });
  sDeploy(s.color);   // v2.3 — ήχος ανά χρώμα
}
function landFlyer(f) {
  slots[f.slot] = {
    color: f.color, ammo: META.ammo + perkAmmo(), maxAmmo: META.ammo + perkAmmo(),   // GDD v2.3 — perk ammo
    x: slotX(f.slot), y: SLOT_Y,
    fireCd: PACING.initialFireCd, leaving: 0
  };
  checkMerge();
}

// ---------- 3-match merge ----------
function checkMerge() {
  const counts = { red: 0, blue: 0, yellow: 0 };
  for (let i = 0; i < SLOT_N; i++) {
    if (slots[i] && slots[i] !== 'reserved') counts[slots[i].color]++;
  }
  for (const key of COLOR_KEYS) {
    if (counts[key] >= PACING.mergeCount) {
      const troops = [];
      for (let i = 0; i < SLOT_N; i++) {
        if (slots[i] && slots[i] !== 'reserved' && slots[i].color === key) {
          troops.push({ x: slots[i].x, y: slots[i].y, color: key });
          slots[i] = null;
        }
      }
      merging = { color: key, troops, t: 0, mx: W / 2, my: SLOT_Y - 78 };
      sMerge();
      return;
    }
  }
}

// ---------- Slot soldier combat ----------
function soldierFire(s, dt) {
  s.fireCd -= dt;
  if (s.fireCd > 0) return;
  // nearest enemy of same color = closest to the wall (max y)
  let best = null;
  for (const e of enemies) {
    if (e.color === s.color && (!best || e.y > best.y)) best = e;
  }
  if (!best) { s.fireCd = PACING.fireWait; return; }
  s.fireCd = PACING.fireCooldown * perkCdMult();   // GDD v2.3 — perk rapid
  s.ammo--;
  projectiles.push({ x: s.x, y: s.y - 18, target: best, color: s.color, speed: PACING.projectileSpeed * perkProjMult(), kind: s.kind || 'normal' });   // GDD v2.3 — perk haste + soldier kind
  sShoot(s.color);   // v2.3 — ήχος ανά χρώμα
  if (s.ammo <= 0) s.leaving = PACING.leavingTime;
}
