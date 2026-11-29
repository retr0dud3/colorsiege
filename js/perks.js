'use strict';
/* ============================================================
   ColorSiege — perks.js (GDD v2.3 βήμα 2+3)
   Run-scoped perks: μετά από κάθε stage, 3 επιλογές (seeded στο daily).
   Combo multiplier (βήμα 3): ×1 → ×1.5 → ×2 → ×2.5 → ×3, μηδενίζεται
   σε wall hit ή μετά από comboWindow αδράνεια. Ισχύει σε coins/score.
   ============================================================ */

// balancing numbers (config.js → PERK_FX)
let runPerks = {};          // id -> count (μόνο για το τρέχον run)
let perkChoices = null;     // 3 επιλογές στο phase 'perks'

function perkCount(id) { return runPerks[id] || 0; }
function perkDmg()      { return 1 + PERK_FX.dmgStep * perkCount('dmg'); }        // πολλαπλασιαστής ζημιάς
function perkCdMult()   { return Math.pow(1 - PERK_FX.cdStep, perkCount('rapid')); }
function perkAmmo()     { return PERK_FX.ammo * perkCount('ammo'); }
function perkCoinMult() { return 1 + PERK_FX.coinStep * perkCount('rich'); }
function perkProjMult() { return Math.pow(1 + PERK_FX.projStep, perkCount('haste')); }
function perkWallRed()  { return PERK_FX.wallRed * perkCount('guard'); }
function perkVamp()     { return perkCount('vamp'); }                            // HP ανά kill
function perkSurgeEvery(){ return perkCount('surge') ? PERK_FX.surgeEvery : PACING.surgeEvery; }
function perkComboWin() { return PACING.comboWindow + PERK_FX.comboWin * perkCount('focus'); }
function perkUltiMult() { return 1 + PERK_FX.ultiStep * perkCount('ulti'); }

// GDD βήμα 3 — combo multiplier ×1, ×1.5, ×2, ×3 (max), ανά 5 combo
function comboMult() {
  const lv = Math.min(PERK_FX.comboMax, Math.floor((typeof combo !== 'undefined' ? combo : 0) / PACING.streakStep));
  return [1, 1.5, 2, 3][lv] || 1;
}

// 3 distinct perks (seeded RNG → ίδια επιλογή στο daily για όλους)
function rollPerks() {
  const pool = PERKS.filter(p => perkCount(p.id) < p.max);
  const copy = pool.slice();
  const picks = [];
  while (picks.length < 3 && copy.length) {
    const i = (RNG() * copy.length) | 0;
    picks.push(copy.splice(i, 1)[0]);
  }
  return picks;
}
function applyPerk(p) {
  runPerks[p.id] = perkCount(p.id) + 1;
  if (p.id === 'heal') wallHP = Math.min(META.wallHPMax, wallHP + PERK_FX.heal);
  if (p.id === 'slot' && slots.length < PERK_FX.slotMax) slots.push(null);
  track('perk_chosen', { id: p.id, stage });   // save.js — analytics
}
