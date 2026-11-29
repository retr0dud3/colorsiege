'use strict';
/* ============================================================
   ColorSiege v2.2 — leaderboard.js
   Global leaderboard μέσω Firebase Realtime Database (προαιρετικό).
   Αν λείπει το FIREBASE_CONFIG ή το firebase SDK, πέφτει σε local cache.
   ============================================================ */

let LB = { entries: [], rank: 0, loadedAt: 0, enabled: false, db: null, error: null, filter: 'all' };   // GDD v2.3 — filter: all|daily|week
let lbSubmitted = false;   // ένα submit ανά run

function lbInit() {
  LB.enabled = LEADERBOARD.enabled && typeof firebase !== 'undefined';
  if (!LB.enabled) {
    LB.entries = (SAVE && SAVE.lbCache) || [];
    if (LEADERBOARD.enabled && typeof firebase === 'undefined') LB.error = 'firebase SDK blocked/offline';
    return;
  }
  try {
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    LB.db = firebase.database().ref(LEADERBOARD.node);
  } catch (e) { LB.enabled = false; LB.error = String((e && e.message) || e); }
}
function lbScore(stage, secs) { return stage * LEADERBOARD.scoreBase + Math.min(secs, 99999); }

// submit τρεχούς run (on game over)
function lbSubmit(stage, secs) {
  if (!LB.enabled || lbSubmitted || !LB.db) return;
  lbSubmitted = true;
  const entry = {
    name: String(SAVE.name || 'PLAYER').slice(0, 12),
    stage, secs,
    score: lbScore(stage, secs),
    ts: Date.now(),
    mode: (typeof challengeMode !== 'undefined' && challengeMode) ? 'daily' : 'run',
    seed: (typeof challengeMode !== 'undefined' && challengeMode) ? dateSeed() : 0   // GDD v2.3 — seed για replay/anti-cheat
  };
  try { LB.db.push(entry); } catch (e) {}
  // prune: κράτα μόνο τις top maxStored
  try {
    LB.db.orderByChild('score').limitToLast(LEADERBOARD.maxStored + 1).once('value', snap => {
      const keys = [];
      snap.forEach(c => { keys.push(c.key); return false; });   // ascending by score
      const drop = keys.slice(0, Math.max(0, keys.length - LEADERBOARD.maxStored));
      drop.forEach(k => { try { LB.db.child(k).remove(); } catch (e) {} });
    });
  } catch (e) {}
  lbRefresh();
}

// GDD v2.3 — φιλτράρισμα leaderboard: all | daily | week (client-side πάνω στα fetched entries)
function lbFiltered() {
  if (LB.filter === 'daily') return LB.entries.filter(e => e.mode === 'daily');
  if (LB.filter === 'week') { const ws = weekStartMs(); return LB.entries.filter(e => (e.ts || 0) >= ws); }
  return LB.entries;
}

// φόρτωση top-N + προσωπικού rank
function lbRefresh(cb) {
  if (!LB.enabled || !LB.db) {
    LB.entries = (SAVE && SAVE.lbCache) || [];
    if (cb) cb();
    return;
  }
  try {
    LB.db.orderByChild('score').limitToLast(LEADERBOARD.topN).once('value', snap => {
      const arr = [];
      snap.forEach(c => { arr.push(c.val()); return false; });
      arr.reverse();   // best first
      LB.entries = arr;
      LB.loadedAt = Date.now();
      try { SAVE.lbCache = arr; persistSave(); } catch (e) {}
      if (SAVE.lbBest && SAVE.lbBest.score) {
        LB.db.orderByChild('score').startAt(SAVE.lbBest.score + 1).once('value', s2 => {
          LB.rank = (s2.numChildren ? s2.numChildren() : 0) + 1;
          if (cb) cb();
        });
      } else { LB.rank = 0; if (cb) cb(); }
    });
  } catch (e) { if (cb) cb(); }
}
