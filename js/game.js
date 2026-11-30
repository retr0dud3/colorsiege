'use strict';
/* ============================================================
   ColorSiege v2.0 — game.js
   Game state, stages, main loop, input, ulti shockwave,
   camera shake/flash, retro theme backgrounds, scene rendering,
   resize, game over
   ============================================================ */

let state;          // 'base' | 'play' | 'over'
let paused = false; // v2.9 — pause overlay (user-initiated, σαν το game over)
let elapsed, wallHP, shakeMag, flashA, flashColor;
let reviveUsed = false;   // GDD v2.3 βήμα 10 — rewarded revive, 1 φορά ανά run (dormant όσο ADS_ENABLED=false)
let alarmTimer;
let timeAlive;
let lastBanked = 0;
let challengeMode = false;   // daily challenge run (seeded RNG)
let banner = null;           // stage-clear banner {t, text}
let ultiCd = 0;              // ulti cooldown after firing
let combo = 0, comboT = 0;    // kill combo chain
let surge = 0, surgeT = 0;    // SURGE rhythm event
// v2.1 — stage modifiers / streak FX
let stageMod = null, modCoinMult = 1, streakFlash = 0;
let weekMod = null;   // GDD v2.3 βήμα 6 — weekly modifier (seeded με τον αριθμό εβδομάδας)
// ενεργό modifier με id (week + stage): weekMod κερδίζει
let lbShareMsg = 0;   // GDD v2.3 — "copied!" toast στο share
function modOf(id) {
  if (weekMod && weekMod.id === id) return weekMod;
  if (stageMod && stageMod.id === id) return stageMod;
  return null;
}
// GDD v2.3 βήμα 1 — game feel: slow-mo & hit-stop
let slowmoT = 0, hitStopT = 0;
let tutStep = 0;   // GDD v2.3 βήμα 8 — tutorial χωρίς κείμενο (0: tap cell, 1: slots, 2: merge/ulti)

// v2.0: stages / boss / ulti / themes
let stage, phase;             // phase: 'fight' | 'warning' | 'boss'
let stageTimer, warning, warnSiren;
let ultiCharge, shockwave;
let themeIdx, themeFrom, themeBlend;
let baseTab = 'shop';         // v2.2 BASE tabs: 'shop' | 'rank'
let lbTimer = 0;              // auto-refresh leaderboard στο BASE

function reset() {
  stopMusic();
  state = 'play';
  elapsed = 0; timeAlive = 0;
  wallHP = META.wallHPMax;
  shakeMag = 0; flashA = 0; flashColor = '#ffffff';
  enemies = []; projectiles = []; particles = []; flyers = []; pendingSpawns = []; floaters = [];
  slots = new Array(SLOT_N).fill(null);
  grid = []; cellShake = [];
  for (let c = 0; c < GRID.cols; c++) {
    grid.push([]); cellShake.push([]);
    for (let r = 0; r < GRID.rows; r++) {
      grid[c].push(makeSoldier(randColor()));
      cellShake[c].push(0);
    }
  }
  spawnTimer = PACING.spawnTimerStart; refillTimer = META.refillEvery; alarmTimer = 0;
  merging = null; mergeQueue = [];
  // v2.0
  stage = 1; phase = 'fight'; stageTimer = 0; warning = 0; warnSiren = 0;
  ultiCharge = 0; ultiCd = 0; shockwave = null; boss = null;
  combo = 0; comboT = 0; surge = 0;
  surgeT = rand(PACING.surgeFirstMin, PACING.surgeFirstMax);   // v2.6 — το πρώτο SURGE σε τυχαίο χρόνο
  stageMod = pickMod(stage); streakFlash = 0;   // v2.6 — mild modifier ήδη από stage 1
  weekMod = MODIFIERS[weekNum() % MODIFIERS.length];   // GDD v2.3 — εβδομαδιαίο modifier (ίδιο για όλους τη βδομάδα)
  { const g = modOf('golden'); modCoinMult = g ? g.coinMul : 1; }
  runPerks = {}; perkChoices = null;                    // GDD v2.3 — perks (run-scoped)
  lbSubmitted = false;                                  // v2.2 — ένα leaderboard submit ανά run
  reviveUsed = false;                                   // GDD v2.3 βήμα 10 — rewarded revive 1×/run
  paused = false;                                       // v2.9
  slowmoT = 0; hitStopT = 0; tutStep = 0;              // v2.3 feel + tutorial
  themeIdx = (RNG() * THEMES.length) | 0; themeFrom = themeIdx; themeBlend = 1;   // v2.6 — τυχαίο theme κάθε run (seeded στο daily)
  setSong(themeIdx);
  startMusic();
}

// GDD v2.3 βήμα 10 — rewarded-ad revive: +50 HP στο τείχος, καθάρισμα οθόνης, 1 φορά ανά run
function doRevive() {
  reviveUsed = true;
  wallHP = Math.min(META.wallHPMax, Math.max(wallHP, 50));
  enemies = []; projectiles = []; shockwave = null;
  if (boss) { boss.hp = Math.max(1, boss.hp); }   // το boss μένει, απλώς καθαρίζει το πεδίο
  state = 'play';
  try { track('revive', { stage }); } catch (e) {}
}

// ---------- Stage flow ----------
// v2.1/v2.6 — τυχαίο modifier ανά stage. Stage 1: μόνο mild (golden/swarm/blackout), seeded στο daily
function pickMod(st) {
  const pool = st <= 1 ? MODIFIERS.filter(m => m.mild) : MODIFIERS;
  if (!pool.length) return null;
  return pool[(RNG() * pool.length) | 0];
}
function startWarning() {
  phase = 'warning';
  warning = STAGES.warningTime;
  warnSiren = 0;
  sWarning();
}
function stageClear() {
  themeFrom = themeIdx;
  stage++;
  themeIdx = (stage - 1) % THEMES.length;
  themeBlend = 0;
  setSong(themeIdx);                       // new music loop for the new stage
  stageMod = pickMod(stage);                                               // v2.1 modifier
  { const g = modOf('golden'); modCoinMult = g ? g.coinMul : 1; }          // GDD v2.3 — weekMod μπορεί να είναι golden
  wallHP = Math.min(META.wallHPMax, wallHP + STAGES.healOnClear + META.repair);   // +25 HP repair (+repair kit)
  addCoins(25 * stage);   // boss bounty
  banner = { t: 0, text: 'STAGE ' + stage };
  track('stage_start', { stage });                 // GDD v2.3 — analytics
  if (!SAVE.tutorialDone) { SAVE.tutorialDone = true; persistSave(); }   // GDD v2.3 — tutorial done στο stage 2
  phase = 'perks'; perkChoices = rollPerks();      // GDD v2.3 βήμα 2 — επιλογή perk ανάμεσα στα stages
  stageTimer = 0;
  flashA = 0.4; flashColor = '#3dff8f';
  shakeMag = Math.min(26, shakeMag + 10);
}

// ---------- Ulti ----------
function addUlti(n) { ultiCharge = Math.min(ULTI.max, ultiCharge + n * META.ultiMult * perkUltiMult()); }   // GDD v2.3 — perk ulti
function canUlti() { return ultiCharge >= ULTI.max && ultiCd <= 0; }
function fireUlti() {
  ultiCharge = 0;
  ultiCd = ULTI.cooldown;
  shockwave = { y: WALL_Y, hit: new Set() };
  shakeMag = Math.min(26, shakeMag + 16);
  flashA = 0.3; flashColor = '#ffd000';
  ring(W / 2, WALL_Y, '#ffd000');
  sUlti();
  haptic([40, 50, 80]);
  statUlti();
}

// ---------- Input ----------
function toGame(e) {
  const rect = canvas.getBoundingClientRect();
  const cx = (e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0].clientX));
  const cy = (e.clientY !== undefined ? e.clientY : (e.touches && e.touches[0].clientY));
  return { x: (cx - rect.left) / rect.width * W, y: (cy - rect.top) / rect.height * H };
}
function handleTap(p) {
  audio();
  if (state === 'base') { handleBaseTap(p); return; }
  if (state === 'over') {
    if (inRect(p, BASE_UI.overBase)) { state = 'base'; return; }
    if (inRect(p, BASE_UI.shareBtn)) { shareResult(); return; }
    // GDD v2.3 βήμα 10 — rewarded revive (dormant: μόνο σε native build με ADS_ENABLED)
    if (!reviveUsed && typeof Ads !== 'undefined' && Ads.available && inRect(p, BASE_UI.reviveBtn)) {
      Ads.revive(ok => { if (ok) doRevive(); });
      return;
    }
    reset(); return;
  }
  if (Math.hypot(p.x - MUTE.x, p.y - MUTE.y) < 24) { setMuted(!muted); return; }
  // v2.9 — pause / exit
  if (state === 'play') {
    if (paused) {
      if (inRect(p, BASE_UI.pexitBtn)) { quitToBase(); return; }
      paused = false; startMusic(); haptic(20);   // οπουδήποτε αλλιώς = resume
      return;
    }
    // GDD v2.3 — perk choice interstitial (μετά από κάθε stage)
    if (phase === 'perks' && perkChoices) {
      for (let i = 0; i < perkChoices.length; i++) {
        if (inRect(p, PERK_UI.cards[i])) {
          applyPerk(perkChoices[i]);
          haptic(40);
          perkChoices = null;
          phase = 'fight'; stageTimer = 0;
          flashA = 0.3; flashColor = '#ffd000';
          return;
        }
      }
      return;   // στο perks phase μόνο τα cards πατιούνται
    }
    if (inCircle(p, BASE_UI.pauseBtn)) { paused = true; stopMusic(); haptic(30); sTap(); return; }
    if (inCircle(p, BASE_UI.exitBtn)) { quitToBase(); return; }
  }
  // ulti bar (above the grid, attached under the wall)
  const ub = ULTI.bar;
  if (p.x >= ub.x - 10 && p.x <= ub.x + ub.w + 26 && p.y >= ub.y - 8 && p.y < GRID.y0) {
    if (canUlti()) fireUlti();
    else sError();
    return;
  }
  if (p.y >= GRID.y0 && p.y <= GRID.y0 + GRID.h && p.x >= GRID.x0 && p.x <= GRID.x0 + GRID.w) {
    const c = Math.floor((p.x - GRID.x0) / GRID.cell);
    const r = Math.floor((p.y - GRID.y0) / GRID.cell);
    if (c < 0 || c >= GRID.cols || r < 0 || r >= GRID.rows) return;
    if (!grid[c][r]) return;
    // GDD v2.3 — Frozen με lock>0 δεν πατιέται
    if (grid[c][r].kind === 'frozen' && grid[c][r].lock > 0) { cellShake[c][r] = 0.35; sError(); return; }
    if (isFree(c, r)) { sTap(grid[c][r].color); deploy(c, r); }
    else { cellShake[c][r] = 0.35; sError(); }
  }
}
canvas.addEventListener('pointerdown', e => { e.preventDefault(); handleTap(toGame(e)); }, { passive: false });
canvas.addEventListener('touchstart', e => { e.preventDefault(); }, { passive: false });
// Space = ulti (desktop), same as tapping the full ulti bar
window.addEventListener('keydown', e => {
  if (e.code !== 'Space') return;
  e.preventDefault();
  audio();
  if (state === 'over') { reset(); return; }
  if (canUlti()) fireUlti();
});

// ---------- Update ----------
function slowmo() { if (SAVE && SAVE.settings && SAVE.settings.reduceFX) return; slowmoT = FEEL.slowmoDur; }     // GDD v2.3 — slow-mo (off με reduceFX)
function hitstop() { if (SAVE && SAVE.settings && SAVE.settings.reduceFX) return; hitStopT = FEEL.hitStop; }     // GDD v2.3 — hit-stop (off με reduceFX)
function update(dt) {
  elapsed += dt;   // advances in menus too (for UI pulses)
  if (state !== 'play') {
    if (lbShareMsg > 0) lbShareMsg -= dt;   // GDD v2.3 — share toast decay
    // v2.4 — auto-refresh του leaderboard όσο είμαστε στο BASE
    if (state === 'base') {
      lbTimer -= dt;
      if (lbTimer <= 0) { lbTimer = 10; if (LB.enabled) lbRefresh(); }
    }
    return;
  }
  // v2.3 — hit-stop: πάγωμα του κόσμου για λίγα ms (το elapsed συνεχίζει → τα UI pulses ζουν)
  if (hitStopT > 0) { hitStopT -= dt; return; }
  // v2.3 — slow-mo: ο κόσμος τρέχει στο FEEL.slowmoScale όσο κρατάει
  if (slowmoT > 0) { slowmoT -= dt; dt *= FEEL.slowmoScale; }
  timeAlive += dt;

  // stage-clear banner timer
  if (banner) { banner.t += dt; if (banner.t > 1.6) banner = null; }
  if (ultiCd > 0) ultiCd -= dt;
  if (surge > 0) surge -= dt;
  // combo decay
  if (comboT > 0) { comboT -= dt; if (comboT <= 0) combo = 0; }

  // stage flow (no pauses — the game keeps running during WARNING)
  if (phase === 'fight') {
    stageTimer += dt;
    if (stageTimer >= STAGES.duration) startWarning();
    // SURGE rhythm event (GDD v2.3 — perk 'surge' το κάνει συχνότερο)
    surgeT += dt;
    if (surgeT >= perkSurgeEvery() && surge <= 0) {
      surgeT = 0; surge = PACING.surgeDur;
      banner = { t: 0, text: 'SURGE' };
      surgeBurst();
      sMerge();
    }
  } else if (phase === 'warning') {
    warning -= dt;
    warnSiren -= dt;
    if (warnSiren <= 0) { warnSiren = 0.4; sAlarm(); }
    if (warning <= 0) { spawnBoss(); phase = 'boss'; }
  }

  spawnTick(dt);   // regular spawns pause internally during boss phase; minions still spawn
  refillTick(dt);
  enemyTick(dt);
  projectileTick(dt);

  // ulti shockwave — wavefront travels up, pushes + damages enemies
  if (shockwave) {
    shockwave.y -= ULTI.speed * dt;
    let bossHit = false;
    for (const e of enemies) {
      if (!shockwave.hit.has(e) && e.y >= shockwave.y - 24) {
        shockwave.hit.add(e);
        if (e.type !== 'boss') e.y -= ULTI.push;
        e.hp -= META.ultiDmg * (e.type === 'boss' ? bossDmgMult() : 1);   // v2.1 SHOCK CORE + κλιμάκωση στο boss ανά stage
        burst(e.x, e.y, '#ffffff', 6, 200);
        burst(e.x, e.y, PALETTE[e.color] || '#ffffff', 6, 200);
        if (e.type === 'boss') bossHit = true;
      }
    }
    if (bossHit && boss && boss.hp > 0) bossPhaseCheck(boss);   // η ulti μπορεί να ρίξει φάση — ας ενημερωθεί το shield
    if (shockwave.y < -80) shockwave = null;
  }

  // slot soldiers
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s || s === 'reserved') continue;
    if (s.lock > 0) { s.lock -= dt; continue; }   // GDD v2.3 — thief lock: δεν πυροβολεί
    if (s.leaving > 0) {
      s.leaving -= dt;
      if (s.leaving <= 0) { slots[i] = null; continue; }
    } else {
      soldierFire(s, dt);
    }
  }

  // flyers (compute position here so we can draw a cosmetic trail)
  for (let i = flyers.length - 1; i >= 0; i--) {
    const f = flyers[i];
    f.t += dt / f.dur;
    const k = Math.min(1, f.t);
    const ease = k * k * (3 - 2 * k);
    f.cx = f.sx + (slotX(f.slot) - f.sx) * ease;
    f.cy = f.sy + (SLOT_Y - f.sy) * ease - Math.sin(k * Math.PI) * 60;
    f.trail = f.trail || [];
    f.trail.push({ x: f.cx, y: f.cy });
    if (f.trail.length > 8) f.trail.shift();
    if (f.t >= 1) { flyers.splice(i, 1); landFlyer(f); }
  }

  // merging / super bomb
  if (merging) {
    if (!merging.init) {
      merging.init = true;
      for (const tr of merging.troops) { tr.sx = tr.x; tr.sy = tr.y; }
    }
    merging.t += dt;
    const k = Math.min(1, merging.t / PACING.mergeAnim);
    const ease = 1 - Math.pow(1 - k, 3);
    for (const tr of merging.troops) {
      tr.x = tr.sx + (merging.mx - tr.sx) * ease;
      tr.y = tr.sy + (merging.my - tr.sy) * ease;
    }
    if (merging.t >= PACING.mergeBoom) {
      superBombBoom(merging);
      merging = null;
      if (mergeQueue.length) { merging = mergeQueue.shift(); sMerge(); }   // παίξε αμέσως το επόμενο combo από την ουρά
    }
  }

  // grid soldier easing toward targets
  for (let c = 0; c < GRID.cols; c++) {
    for (let r = 0; r < GRID.rows; r++) {
      const s = grid[c][r];
      if (!s) continue;
      const k = Math.min(1, dt * 14);
      s.x += (s.tx - s.x) * k;
      s.y += (s.ty - s.y) * k;
      if (cellShake[c][r] > 0) cellShake[c][r] -= dt;
    }
  }

  particlesTick(dt);
  floatersTick(dt);   // v2.1 — floating combat text

  // theme transition blend
  if (themeBlend < 1) themeBlend = Math.min(1, themeBlend + dt / STAGES.themeBlendTime);

  // juice decay
  shakeMag *= Math.exp(-PACING.shakeDecay * dt);
  if (shakeMag < 0.05) shakeMag = 0;
  flashA = Math.max(0, flashA - dt * PACING.flashDecay);
  if (SAVE && SAVE.settings && SAVE.settings.reduceFX) { shakeMag = 0; flashA = 0; }   // GDD v2.3 — CALM mode
  if (streakFlash > 0) streakFlash -= dt;   // v2.1 kill-streak flash

  // low HP alarm
  if (wallHP > 0 && wallHP < PACING.alarmHP) {
    alarmTimer -= dt;
    if (alarmTimer <= 0) { alarmTimer = PACING.alarmEvery; sAlarm(); }
  }
}

function gameOver() {
  track('stage_fail', { stage });   // GDD v2.3 — analytics
  state = 'over';
  stopMusic();
  sOver();
  haptic([100, 60, 100]);
  lastBanked = bankRun();   // save.js — bank run coins + best stage
  dailySubmit();            // save.js — daily challenge leaderboard entry
  track('run_end', { stage, secs: Math.floor(timeAlive), coins: lastBanked, perks: Object.keys(runPerks).length });   // GDD v2.3 — analytics
  try { persistSave(); } catch (e) {}
  // v2.2 — global leaderboard: best run + submit + refresh
  const secs = Math.floor(timeAlive);
  if (!SAVE.lbBest || stage > SAVE.lbBest.stage || (stage === SAVE.lbBest.stage && secs > SAVE.lbBest.secs)) {
    SAVE.lbBest = { stage, secs, score: lbScore(stage, secs) };
    persistSave();
  }
  // συγχρονισμός ονόματος από το input (αν το πληκτρολόγησε ο χρήστης και δεν πρόλαβε το input event)
  try {
    const el = document.getElementById('callsign');
    if (el && el.value) {
      const v = el.value.toUpperCase().replace(/[^A-Z0-9\-]/g, '').slice(0, 12);
      if (v) { SAVE.name = v; persistSave(); }
    }
  } catch (e) {}
  lbSubmit(stage, secs);
  lbRefresh();
  shakeMag = 26;
  flashA = 0.7; flashColor = '#ff3b5c';
  burst(W / 2, WALL_Y - 40, '#ff3b5c', 40, 420);
  burst(W / 2, WALL_Y - 40, '#ffffff', 24, 380);
}

// ---------- Scene drawing ----------
function hpColor() {
  if (wallHP > 50) return '#3dff8f';
  if (wallHP > 30) return '#ffd000';
  return '#ff3b5c';
}
function mixc(a, b, k) {
  return [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * k));
}
function rgbc(c, mul) {
  const m = mul || 1;
  return `rgb(${Math.min(255, Math.round(c[0] * m))},${Math.min(255, Math.round(c[1] * m))},${Math.min(255, Math.round(c[2] * m))})`;
}
// Stage theme palette, smoothly blended during transitions + subtle breathing
function bgColors(t) {
  const th = THEMES[themeIdx];
  const from = THEMES[themeFrom] || th;
  const k = themeBlend;
  const breathe = 1 + 0.05 * Math.sin(t * 0.9);
  const top = mixc(from.top, th.top, k), mid = mixc(from.mid, th.mid, k);
  const bot = mixc(from.bot, th.bot, k), deep = mixc(from.deep, th.deep, k);
  const line = mixc(from.line, th.line, k);
  return {
    top: rgbc(top, breathe + 0.05),
    mid: rgbc(mid, breathe),
    bot: rgbc(bot, breathe),
    deep: rgbc(deep, breathe),
    line: rgbc(line),
    glow: `rgba(${line[0]},${line[1]},${line[2]},0.12)`
  };
}
// Animated vector-neon decoration per stage theme (battlefield only)
function drawThemeDeco(bc, t) {
  const th = THEMES[themeIdx];
  ctx.save();
  ctx.strokeStyle = bc.line;
  if (th.deco === 'sun') {
    // synthwave sun with stripe gaps
    const sx = W / 2, sy = 120, r = 85;
    const g = ctx.createLinearGradient(0, sy - r, 0, sy + r);
    g.addColorStop(0, 'rgba(255,210,90,0.5)');
    g.addColorStop(1, 'rgba(255,59,141,0.5)');
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = bc.deep;
    for (let i = 0; i < 5; i++) {
      const yy = sy + 8 + i * 16 + ((t * 6) % 16);
      ctx.fillRect(sx - r, yy, r * 2, 4);
    }
    // drifting horizontal lines
    ctx.globalAlpha = 0.12; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const y = ((t * 30 + i * 90) % (WALL_Y + 40)) - 20;
      ctx.moveTo(0, y); ctx.lineTo(W, y);
    }
    ctx.stroke();
  } else if (th.deco === 'grid') {
    // perspective grid from a horizon
    const hy = 150;
    ctx.globalAlpha = 0.14; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = -6; i <= 6; i++) {
      ctx.moveTo(W / 2 + i * 18, hy);
      ctx.lineTo(W / 2 + i * 110, WALL_Y);
    }
    for (let i = 0; i < 8; i++) {
      const p = (t * 0.25 + i / 8) % 1;
      const y = hy + (WALL_Y - hy) * p * p;
      ctx.moveTo(0, y); ctx.lineTo(W, y);
    }
    ctx.stroke();
    ctx.globalAlpha = 0.4;
    ctx.beginPath(); ctx.moveTo(0, hy); ctx.lineTo(W, hy); ctx.stroke();
  } else if (th.deco === 'stars') {
    // twinkling stars
    ctx.fillStyle = bc.line;
    for (let i = 0; i < 40; i++) {
      const px = (i * 137.5) % W;
      const py = (i * 89.3) % (WALL_Y + 40);
      ctx.globalAlpha = 0.15 + 0.25 * (0.5 + 0.5 * Math.sin(t * 2 + i * 1.7));
      ctx.beginPath(); ctx.arc(px, py, 1.6, 0, Math.PI * 2); ctx.fill();
    }
  } else {
    // reactor: rotating arcs + hexagon
    const cx = W / 2, cy = 130;
    ctx.globalAlpha = 0.12; ctx.lineWidth = 2;
    for (let k = 1; k <= 4; k++) {
      ctx.beginPath(); ctx.arc(cx, cy, k * 38, t * 0.3 * k, t * 0.3 * k + Math.PI * 1.7); ctx.stroke();
    }
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(t * 0.4);
    ctx.globalAlpha = 0.2;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 3 * i;
      const x = Math.cos(a) * 70, y = Math.sin(a) * 70;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath(); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}
// ---------- BASE screen (meta / shop / settings) ----------
const BASE_UI = {
  start: { x: W / 2 - 110, y: 812, w: 220, h: 72 },
  daily: { x: 376, y: 98, w: 132, h: 44 },
  rank: { x: W / 2 - 65, y: 736, w: 130, h: 42 },   // v2.2 — toggle shop/leaderboard (κάτω, πάνω από το START)
  // v2.9 — in-play top bar + pause overlay
  pauseBtn: { x: W - 84, y: 30, r: 16 },
  exitBtn:  { x: W - 124, y: 30, r: 16 },
  resumeBtn: { x: W / 2 - 110, y: H / 2 + 20, w: 220, h: 64 },
  pexitBtn:  { x: W / 2 - 110, y: H / 2 + 100, w: 220, h: 56 },
  rows: UPGRADES.map((u, i) => ({ x: 36 + (i % 2) * 234, y: 214 + Math.floor(i / 2) * 72, w: 226, h: 64, id: u.id })),   // v2.1: 2-column grid (7 upgrades)
  cosSwatches: COSMETICS.map((c, i) => ({ x: 36 + i * 122, y: 612, w: 110, h: 60, id: c.id })),
  achY: 706,
  mute: { x: 60, y: 122, r: 20 },
  haptics: { x: 120, y: 122, r: 20 },
  // GDD v2.3 βήμα 8 — settings toggles: shapes / reduceFX / analytics (δεξιά από sound/haptic, μακριά από DAILY)
  setBtns: [
    { id: 'shapes',    x: 200, y: 122, r: 18 },
    { id: 'reduceFX',  x: 256, y: 122, r: 18 },
    { id: 'analytics', x: 312, y: 122, r: 18 }
  ],
  overBase: { x: W - 128, y: 36, w: 108, h: 46 },
  shareBtn: { x: W - 128, y: 96, w: 108, h: 46 },   // GDD v2.3 — share result στο game over
  reviveBtn: { x: W / 2 - 100, y: H - 84, w: 200, h: 46 }   // GDD v2.3 βήμα 10 — rewarded revive (μόνο αν Ads.available)
};
// GDD v2.3 — leaderboard filter tabs (μέσα στο rank panel, κάτω από τον τίτλο — μακριά από το callsign input)
const LB_TABS = [
  { id: 'all',   label: 'ALL',   x: 139, y: 316, w: 82, h: 30 },
  { id: 'daily', label: 'DAILY', x: 229, y: 316, w: 82, h: 30 },
  { id: 'week',  label: 'WEEK',  x: 319, y: 316, w: 82, h: 30 }
];
// GDD v2.3 — 3 perk cards στο interstitial
const PERK_UI = {
  cards: [0, 1, 2].map(i => ({ x: 40 + i * 160, y: H / 2 - 100, w: 140, h: 190 }))
};
function inRect(p, r) { return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; }
function inCircle(p, c) { return Math.hypot(p.x - c.x, p.y - c.y) <= c.r; }
// v2.9 — έξοδος από run zurück στο BASE (τα coins του run γίνονται bank, χωρίς game-over/leaderboard submit)
// GDD v2.3 βήμα 5 — share result (Wordle-style emoji grid, Web Share API + clipboard fallback)
function shareResult() {
  const em = { red: '🟥', blue: '🟦', yellow: '🟨' };
  const cols = COLOR_KEYS;
  let seedN = ((stage * 2654435761) + Math.floor(timeAlive) * 97 + (SAVE.streak ? SAVE.streak.count : 0) * 131) >>> 0;
  let gridStr = '';
  const rows = Math.min(Math.max(stage, 1), 8);
  for (let r = 0; r < rows; r++) {
    let row = '';
    for (let c = 0; c < 5; c++) { seedN = (seedN * 1103515245 + 12345) >>> 0; row += em[cols[seedN % 3]]; }
    gridStr += row + '\n';
  }
  const text = 'ColorSiege 🎮 Stage ' + stage + ' · ' + Math.floor(timeAlive) + 's · +' + lastBanked + ' coins\n' + gridStr + 'Play: ' + location.href;
  const done = () => { lbShareMsg = 2; };
  if (navigator.share) navigator.share({ title: 'ColorSiege', text }).then(done).catch(() => {});
  else if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(() => {});
  else done();
}

function quitToBase() {
  paused = false;
  try { bankRun(); } catch (e) {}
  stopMusic();
  state = 'base';
  baseTab = 'shop';
  lbRefresh();
}
function beginRun(challenge) {
  challengeMode = challenge;
  if (challenge) seedRNG(dateSeed()); else RNG = Math.random;
  reset();
}
function handleBaseTap(p) {
  if (inRect(p, BASE_UI.start)) { beginRun(false); return; }
  if (inRect(p, BASE_UI.daily)) { beginRun(true); return; }
  if (inRect(p, BASE_UI.rank)) {   // v2.2 — shop <-> leaderboard tab
    baseTab = baseTab === 'shop' ? 'rank' : 'shop';
    if (baseTab === 'rank') {
      lbRefresh();
      const el = document.getElementById('callsign');   // συγχρονισμός input με το αποθηκευμένο όνομα
      if (el && document.activeElement !== el) el.value = SAVE.name || '';
    }
    haptic(20);
    return;
  }
  if (baseTab === 'rank') {
    // GDD v2.3 — filter tabs ALL / DAILY / WEEK
    for (let i = 0; i < LB_TABS.length; i++) {
      if (inRect(p, LB_TABS[i])) { LB.filter = LB_TABS[i].id; lbRefresh(); return; }
    }
    // tap στην κεφαλίδα του rank panel → focus το callsign input (άνοιγμα πληκτρολογίου στο κινητό)
    if (p.y >= 268 && p.y <= 312 && p.x >= 36 && p.x <= 504) {
      const el = document.getElementById('callsign');
      if (el) { el.value = SAVE.name || el.value; try { el.focus(); } catch (e) {} }
      lbRefresh();
      return;
    }
    if (p.y >= 200 && p.y <= 780 && p.x >= 30 && p.x <= W - 30) { lbRefresh(); return; }
  }
  for (const row of BASE_UI.rows) {
    if (inRect(p, row)) { if (buyUpgrade(row.id)) haptic(30); else sError(); return; }
  }
  for (const sw of BASE_UI.cosSwatches) {
    if (inRect(p, sw)) { if (buyCosmetic(sw.id)) haptic(30); else sError(); return; }
  }
  if (inCircle(p, BASE_UI.mute)) { setMuted(!muted); return; }
  if (inCircle(p, BASE_UI.haptics)) { setHaptics(!hapticsOn); return; }
  // GDD v2.3 — settings toggles
  for (const b of BASE_UI.setBtns) {
    if (inCircle(p, b)) {
      SAVE.settings[b.id] = !SAVE.settings[b.id];
      persistSave();
      haptic(20);
      return;
    }
  }
}
function drawUpgradeIcon(kind, x, y, col) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.lineCap = 'round';
  if (kind === 'wall') {
    for (let i = 0; i < 3; i++) { rr(-14, 8 - i * 9, 28, 6, 2); ctx.fill(); }
  } else if (kind === 'mag') {
    for (let i = 0; i < 3; i++) { rr(-12 + i * 10, -10, 6, 20, 3); ctx.fill(); }
  } else if (kind === 'core') {
    ctx.beginPath();
    ctx.moveTo(-2, -12); ctx.lineTo(8, -1); ctx.lineTo(3, -1); ctx.lineTo(5, 12); ctx.lineTo(-7, 0); ctx.lineTo(-3, 0);
    ctx.closePath(); ctx.fill();
  } else if (kind === 'cross') {          // v2.1 REPAIR KIT
    rr(-3, -12, 6, 24, 3); ctx.fill();
    rr(-12, -3, 24, 6, 3); ctx.fill();
  } else if (kind === 'coin') {           // v2.1 SALVAGE
    ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(10,14,26,0.9)';
    ctx.font = 'bold 13px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('$', 0, 5);
  } else if (kind === 'wave') {           // v2.1 SHOCK CORE
    ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.arc(0, 0, i * 6, -2.2, -0.9); ctx.stroke(); }
  } else if (kind === 'bolt') {           // GDD v2.3 perk dmg
    ctx.beginPath();
    ctx.moveTo(-2, -13); ctx.lineTo(7, -1); ctx.lineTo(2, -1); ctx.lineTo(4, 13); ctx.lineTo(-6, 0); ctx.lineTo(-2, 0);
    ctx.closePath(); ctx.fill();
  } else if (kind === 'plus') {           // GDD v2.3 perk slot
    rr(-3, -12, 6, 24, 3); ctx.fill();
    rr(-12, -3, 24, 6, 3); ctx.fill();
  } else if (kind === 'heart') {          // GDD v2.3 perk vamp
    ctx.beginPath();
    ctx.moveTo(0, 11);
    ctx.bezierCurveTo(-13, 1, -11, -9, -5, -9);
    ctx.bezierCurveTo(-1, -9, 0, -5, 0, -3);
    ctx.bezierCurveTo(0, -5, 1, -9, 5, -9);
    ctx.bezierCurveTo(11, -9, 13, 1, 0, 11);
    ctx.closePath(); ctx.fill();
  } else if (kind === 'eye') {            // GDD v2.3 perk focus
    ctx.beginPath(); ctx.ellipse(0, 0, 12, 7, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'storm') {          // GDD v2.3 perk surge
    ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(-10 + i * 9, -6); ctx.lineTo(-6 + i * 9, 2); ctx.lineTo(-9 + i * 9, 2); ctx.lineTo(-4 + i * 9, 10);
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -12); ctx.lineTo(10, 0); ctx.lineTo(4, 0); ctx.lineTo(4, 12); ctx.lineTo(-4, 12); ctx.lineTo(-4, 0); ctx.lineTo(-10, 0);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
// v2.2 — leaderboard panel (BASE rank tab)
function drawRankPanel(bc) {
  const px = 36, py = 272, pw = 468, ph = 402;
  ctx.fillStyle = 'rgba(13,18,36,0.9)';
  rr(px, py, pw, ph, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(140,180,255,0.25)'; ctx.lineWidth = 2;
  rr(px, py, pw, ph, 12); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = bc.line; ctx.shadowColor = bc.line; ctx.shadowBlur = 12;
  ctx.font = 'bold 18px system-ui, sans-serif';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
  ctx.fillText(LB.enabled ? 'GLOBAL RANK' : 'LOCAL RANK', px + pw / 2, py + 30);
  ctx.shadowBlur = 0;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  // GDD v2.3 — filter tabs (μέσα στο panel — το callsign input είναι DOM πάνω από το panel, σταθερό y=232)
  for (const t of LB_TABS) {
    const on = LB.filter === t.id;
    rr(t.x, t.y, t.w, t.h, 8);
    ctx.fillStyle = on ? 'rgba(0,210,255,0.25)' : 'rgba(255,255,255,0.05)'; ctx.fill();
    ctx.strokeStyle = on ? '#00d2ff' : 'rgba(140,180,255,0.3)'; ctx.lineWidth = on ? 2 : 1.5; ctx.stroke();
    ctx.fillStyle = on ? '#00d2ff' : 'rgba(255,255,255,0.55)';
    ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(t.label, t.x + t.w / 2, t.y + 20);
  }
  const rows = lbFiltered().length ? lbFiltered().slice(0, 8)
    : (LB.filter === 'all' ? todayBoard().slice(0, 8).map(e => ({ name: 'YOU', stage: e.stage, secs: e.secs })) : []);
  if (!rows.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText(LB.enabled ? 'no scores yet — be the first!' : 'no runs yet — go play!', px + pw / 2, py + 120);
  }
  rows.forEach((e, i) => {
    const y = py + 92 + i * 36;
    const me = LB.enabled && SAVE.lbBest && e.stage === SAVE.lbBest.stage && e.secs === SAVE.lbBest.secs;
    ctx.textAlign = 'left';
    ctx.fillStyle = i === 0 ? '#ffd000' : 'rgba(255,255,255,0.6)';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText((i + 1) + '.', px + 16, y + 16);
    ctx.fillStyle = me ? '#3dff8f' : (i === 0 ? '#ffd000' : 'rgba(255,255,255,0.9)');
    ctx.fillText(String(e.name || 'PLAYER').slice(0, 12), px + 48, y + 16);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText('S' + e.stage + ' · ' + e.secs + 's', px + pw - 16, y + 16);
  });
  ctx.textAlign = 'center';
  if (LB.enabled && SAVE.lbBest && LB.rank > 0) {
    ctx.fillStyle = '#00d2ff'; ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText('YOU: #' + LB.rank + '  (S' + SAVE.lbBest.stage + ' · ' + SAVE.lbBest.secs + 's)', px + pw / 2, py + ph - 12);
  } else if (!LB.enabled) {
    ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.font = '600 11px system-ui, sans-serif';
    ctx.fillText(LB.error ? ('offline: ' + LB.error) : 'local board — no Firebase config', px + pw / 2, py + ph - 12);
  }
}
function drawBase() {
  const bc = bgColors(elapsed);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, bc.top); bg.addColorStop(0.55, bc.mid); bg.addColorStop(1, bc.deep);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  drawThemeDeco(bc, elapsed);
  ctx.strokeStyle = bc.line; ctx.globalAlpha = 0.05; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 54) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = 0; y <= H; y += 54) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke(); ctx.globalAlpha = 1;

  ctx.textAlign = 'center';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '6px';
  ctx.shadowColor = bc.line; ctx.shadowBlur = 20;
  ctx.fillStyle = bc.line;
  ctx.font = 'bold 42px system-ui, sans-serif';
  ctx.fillText('COLORSIEGE', W / 2, 72);
  ctx.shadowBlur = 0;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

  // coins + best — v2.9: τα coins πάνω δεξιά (πάνω από το DAILY, όχι πάνω του)
  ctx.beginPath(); ctx.arc(W - 146, 28, 10, 0, Math.PI * 2);
  ctx.fillStyle = '#ffd000'; ctx.fill();
  ctx.fillStyle = '#0a0e1a'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('$', W - 146, 32);
  ctx.textAlign = 'right'; ctx.fillStyle = '#ffd000'; ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText(String(SAVE.coins), W - 30, 34);
  ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('BEST STAGE ' + SAVE.best, W / 2, 186);

  // settings icons
  drawMuteAt(BASE_UI.mute);
  const hc = BASE_UI.haptics;
  ctx.save();
  ctx.beginPath(); ctx.arc(hc.x, hc.y, hc.r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10,16,32,0.65)'; ctx.fill();
  ctx.strokeStyle = hapticsOn ? '#3dff8f' : 'rgba(160,200,255,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.strokeStyle = hapticsOn ? '#3dff8f' : '#cfe6ff'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  for (let i = 1; i <= 3; i++) {
    ctx.globalAlpha = hapticsOn ? 1 : 0.5;
    ctx.beginPath(); ctx.arc(hc.x - 4, hc.y, i * 6, -0.9, 0.9); ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('SOUND', BASE_UI.mute.x, BASE_UI.mute.y + 38);
  ctx.fillText('HAPTIC', hc.x, hc.y + 38);
  // GDD v2.3 — settings icons (shapes / reduceFX / analytics)
  for (const b of BASE_UI.setBtns) {
    const on = SAVE.settings[b.id];
    ctx.save();
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10,16,32,0.65)'; ctx.fill();
    ctx.strokeStyle = on ? '#3dff8f' : 'rgba(160,200,255,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.strokeStyle = on ? '#3dff8f' : '#cfe6ff'; ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = 2; ctx.lineCap = 'round';
    if (b.id === 'shapes') {          // τρίγωνο+ρόμβος+αστέρι miniature (συρρικνωμένα να χωράνε στον κύκλο)
      drawColorGlyph('red', b.x - 7, b.y - 1, 3.5);
      drawColorGlyph('blue', b.x, b.y + 2, 3.5);
      ctx.fillStyle = on ? '#3dff8f' : '#cfe6ff';
      drawColorGlyph('yellow', b.x + 7, b.y - 1, 3.5, ctx.fillStyle);
    } else if (b.id === 'reduceFX') { // "zzz" / μειωμένα εφέ
      ctx.font = 'bold 13px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('FX', b.x, b.y + 5);
    } else {                          // analytics: mini bars
      for (let i = 0; i < 3; i++) { ctx.fillRect(b.x - 8 + i * 6, b.y + 6 - (i + 1) * 4, 4, (i + 1) * 4); }
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = '600 10px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(b.id === 'shapes' ? 'SHAPE' : b.id === 'reduceFX' ? 'CALM' : 'STATS', b.x, b.y + 36);   // label κάτω από τον κύκλο (y=158)
  }

  // v2.2 — RANK/SHOP toggle button (always visible)
  const rb = BASE_UI.rank;
  rr(rb.x, rb.y, rb.w, rb.h, 10);
  ctx.fillStyle = baseTab === 'rank' ? 'rgba(0,210,255,0.22)' : 'rgba(0,210,255,0.10)'; ctx.fill();
  ctx.strokeStyle = '#00d2ff'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#00d2ff'; ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'center';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.fillText(baseTab === 'rank' ? 'SHOP' : 'RANK', rb.x + rb.w / 2, rb.y + 28);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

  if (baseTab === 'shop') {
  // upgrade rows (v2.1 — 2-column compact cards)
  ctx.textAlign = 'left';
  for (const row of BASE_UI.rows) {
    const u = UPGRADES.find(x => x.id === row.id);
    const lvl = SAVE.upgrades[u.id] || 0;
    const maxed = lvl >= u.max;
    const cost = maxed ? 0 : upgradeCost(u);
    const afford = SAVE.coins >= cost;
    ctx.globalAlpha = maxed ? 0.45 : 1;
    ctx.fillStyle = 'rgba(13,18,36,0.9)';
    rr(row.x, row.y, row.w, row.h, 10); ctx.fill();
    ctx.strokeStyle = afford && !maxed ? bc.line : 'rgba(140,180,255,0.25)';
    ctx.lineWidth = 2;
    rr(row.x, row.y, row.w, row.h, 10); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    rr(row.x + 8, row.y + 12, 40, 40, 8); ctx.fill();
    drawUpgradeIcon(u.icon, row.x + 28, row.y + 32, maxed ? 'rgba(255,255,255,0.4)' : bc.line);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(u.name, row.x + 56, row.y + 24);
    for (let i = 0; i < u.max; i++) {
      ctx.beginPath(); ctx.arc(row.x + 62 + i * 14, row.y + 41, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = i < lvl ? '#ffd000' : 'rgba(255,255,255,0.15)';
      ctx.fill();
    }
    ctx.textAlign = 'right';
    if (maxed) {
      ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.fillText('MAX', row.x + row.w - 12, row.y + 45);
    } else {
      ctx.fillStyle = afford ? '#ffd000' : 'rgba(255,255,255,0.35)';
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.fillText(String(cost), row.x + row.w - 26, row.y + 45);
      ctx.beginPath(); ctx.arc(row.x + row.w - 13, row.y + 40, 6, 0, Math.PI * 2);
      ctx.fillStyle = afford ? '#ffd000' : 'rgba(255,255,255,0.3)'; ctx.fill();
    }
    ctx.textAlign = 'left';
  }

  // DAILY challenge button + today's local leaderboard
  const db = BASE_UI.daily;
  rr(db.x, db.y, db.w, db.h, 10);
  ctx.fillStyle = challengeMode ? 'rgba(255,59,92,0.2)' : 'rgba(255,59,92,0.12)'; ctx.fill();
  ctx.strokeStyle = '#ff3b5c'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#ff3b5c'; ctx.font = 'bold 16px system-ui, sans-serif'; ctx.textAlign = 'center';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.fillText('DAILY', db.x + db.w / 2, db.y + 28);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  const board = todayBoard();
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillText(board.length ? 'TODAY BEST: ' + board.slice(0, 3).map(e => 'S' + e.stage + '/' + e.secs + 's').join('  ') : 'DAILY: no runs yet today', W / 2, 208);

  // cosmetics swatches
  for (const sw of BASE_UI.cosSwatches) {
    const c = COSMETICS.find(x => x.id === sw.id);
    const owned = SAVE.owned.includes(c.id);
    const equipped = SAVE.cosmetic === c.id;
    ctx.globalAlpha = owned ? 1 : 0.55;
    rr(sw.x, sw.y, sw.w, sw.h, 10);
    ctx.fillStyle = 'rgba(13,18,36,0.9)'; ctx.fill();
    ctx.strokeStyle = equipped ? c.color : 'rgba(140,180,255,0.25)';
    ctx.lineWidth = equipped ? 3 : 1.5;
    rr(sw.x, sw.y, sw.w, sw.h, 10); ctx.stroke();
    ctx.beginPath(); ctx.arc(sw.x + sw.w / 2, sw.y + 24, 13, 0, Math.PI * 2);
    ctx.fillStyle = c.color; ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(equipped ? 'ON' : (owned ? 'OWN' : c.cost + '$'), sw.x + sw.w / 2, sw.y + 52);
    ctx.globalAlpha = 1;
  }
  } else {
    drawRankPanel(bc);   // v2.2 — leaderboard tab
  }

  // achievements pips
  for (let i = 0; i < ACHIEVEMENTS.length; i++) {
    const a = ACHIEVEMENTS[i];
    const done = !!SAVE.ach[a.id];
    const x = W / 2 - (ACHIEVEMENTS.length - 1) * 16 + i * 32;
    ctx.beginPath(); ctx.arc(x, BASE_UI.achY, 9, 0, Math.PI * 2);
    ctx.fillStyle = done ? '#ffd000' : 'rgba(255,255,255,0.12)';
    ctx.fill();
    if (done) { ctx.fillStyle = '#0a0e1a'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('✓', x, BASE_UI.achY + 4); }
  }

  // GDD v2.3 βήμα 5 — daily streak flame (κάτω αριστερά)
  if (SAVE.streak && SAVE.streak.count > 0) {
    const fx = 52, fy = 850;
    ctx.save();
    ctx.shadowColor = '#ff9a3c'; ctx.shadowBlur = 14;
    ctx.fillStyle = '#ff9a3c';
    ctx.beginPath();
    ctx.moveTo(fx, fy - 16);
    ctx.bezierCurveTo(fx + 12, fy - 2, fx + 10, fy + 12, fx, fy + 14);
    ctx.bezierCurveTo(fx - 10, fy + 12, fx - 12, fy - 2, fx, fy - 16);
    ctx.fill();
    ctx.fillStyle = '#ffd000';
    ctx.beginPath();
    ctx.moveTo(fx, fy - 6);
    ctx.bezierCurveTo(fx + 6, fy + 2, fx + 5, fy + 10, fx, fy + 11);
    ctx.bezierCurveTo(fx - 5, fy + 10, fx - 6, fy + 2, fx, fy - 6);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffd000'; ctx.font = 'bold 18px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('x' + SAVE.streak.count, fx + 16, fy + 6);
  }
  // GDD v2.3 βήμα 6 — weekly modifier chip (ίδιο για όλους όλη τη βδομάδα)
  if (weekMod) {
    const cxm = 128, cym = 850;
    ctx.save();
    rr(cxm - 24, cym - 18, 48, 36, 9);
    ctx.fillStyle = 'rgba(10,16,32,0.7)'; ctx.fill();
    ctx.strokeStyle = weekMod.tint; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = weekMod.tint; ctx.fillStyle = weekMod.tint; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    const id = weekMod.id;
    if (id === 'rush') { for (let i = 0; i < 2; i++) { ctx.beginPath(); ctx.moveTo(cxm - 14 + i * 10, cym - 8); ctx.lineTo(cxm - 8 + i * 10, cym); ctx.lineTo(cxm - 14 + i * 10, cym + 8); ctx.stroke(); } }
    else if (id === 'swarm') { for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(cxm + i * 10, cym, 3.6, 0, Math.PI * 2); ctx.fill(); } }
    else if (id === 'armored') { ctx.beginPath(); ctx.moveTo(cxm, cym - 10); ctx.lineTo(cxm + 9, cym - 4); ctx.lineTo(cxm + 9, cym + 4); ctx.lineTo(cxm, cym + 10); ctx.lineTo(cxm - 9, cym + 4); ctx.lineTo(cxm - 9, cym - 4); ctx.closePath(); ctx.stroke(); }
    else if (id === 'golden') { ctx.beginPath(); ctx.arc(cxm, cym, 8, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(cxm, cym, 3, 0, Math.PI * 2); ctx.fill(); }
    else if (id === 'blackout') { ctx.beginPath(); ctx.arc(cxm, cym, 8, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = 'rgba(10,16,32,1)'; ctx.beginPath(); ctx.arc(cxm + 4, cym - 2, 7, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  // START button
  const st = BASE_UI.start;
  const pulse = 1 + 0.03 * Math.sin(elapsed * 4);
  ctx.save();
  ctx.translate(st.x + st.w / 2, st.y + st.h / 2); ctx.scale(pulse, pulse);
  ctx.shadowColor = '#3dff8f'; ctx.shadowBlur = 24;
  rr(st.x - st.w / 2, st.y - st.h / 2, st.w, st.h, 16);
  ctx.fillStyle = 'rgba(61,255,143,0.18)'; ctx.fill();
  ctx.strokeStyle = '#3dff8f'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#3dff8f';
  ctx.beginPath();
  ctx.moveTo(-14, -20); ctx.lineTo(22, 0); ctx.lineTo(-14, 20); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#3dff8f'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '4px';
  ctx.fillText('START', W / 2, st.y + st.h + 34);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

function draw() {
  if (state === 'base') { drawBase(); if (fxCanvas) ctx.drawImage(fxCanvas, 0, 0, W, H); return; }
  ctx.save();
  // screen shake
  if (shakeMag > 0) ctx.translate(rand(-shakeMag, shakeMag) * 0.5, rand(-shakeMag, shakeMag) * 0.5);

  // background — per-stage theme, smoothly blended on stage change
  const bc = bgColors(elapsed);
  const cosCol = cosmeticColor();   // save.js — equipped cosmetic accent
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, bc.top);
  bg.addColorStop(0.55, bc.mid);
  bg.addColorStop(0.56, bc.bot);
  bg.addColorStop(1, bc.deep);
  ctx.fillStyle = bg;
  ctx.fillRect(-30, -30, W + 60, H + 60);

  // soft colored glow at the top of the battlefield (theme colored)
  const gl = ctx.createRadialGradient(W / 2, -60, 30, W / 2, -60, 460);
  gl.addColorStop(0, bc.glow);
  gl.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gl;
  ctx.fillRect(0, 0, W, WALL_Y + 40);

  // stage theme decoration (vector-neon)
  drawThemeDeco(bc, elapsed);

  // retro grid (static, faint, high-res clean lines)
  ctx.strokeStyle = bc.line;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.085;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 54) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = 0; y <= H; y += 54) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();

  // moving horizontal depth lines in the battlefield
  ctx.globalAlpha = 0.11;
  ctx.beginPath();
  for (let i = 0; i < 7; i++) {
    const y = ((elapsed * 26 + i * 79) % (WALL_Y + 60)) - 30;
    ctx.moveTo(0, y); ctx.lineTo(W, y);
  }
  ctx.stroke();

  // faint lanes in battlefield (aligned with slots)
  ctx.globalAlpha = 0.10;
  ctx.beginPath();
  for (let i = 0; i <= SLOT_N; i++) {
    const x = i * (W / SLOT_N);
    ctx.moveTo(x, 0); ctx.lineTo(x, WALL_Y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  // zone separator
  ctx.strokeStyle = bc.line;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, TOP_H); ctx.lineTo(W, TOP_H); ctx.stroke();
  ctx.globalAlpha = 1;

  // stage progress bar (top) — stage progress in fight, boss HP in boss phase
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  rr(20, 4, W - 40, 6, 3); ctx.fill();
  let prog, pcol;
  if (phase === 'boss' && boss) { prog = Math.max(0, boss.hp / boss.maxHp); pcol = '#ff3b5c'; }
  else { prog = Math.min(1, stageTimer / STAGES.duration); pcol = bc.line; }
  if (prog > 0) {
    ctx.fillStyle = pcol;
    rr(20, 4, Math.max(6, (W - 40) * prog), 6, 3); ctx.fill();
  }

  // stage-clear banner
  if (banner) {
    const a = banner.t < 0.2 ? banner.t / 0.2 : (banner.t > 1.2 ? Math.max(0, 1 - (banner.t - 1.2) / 0.4) : 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '6px';
    ctx.fillStyle = bc.line; ctx.shadowColor = bc.line; ctx.shadowBlur = 18;
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText(banner.text, W / 2, 92);
    ctx.restore();
  }

  // stage indicator (top-left)
  ctx.save();
  ctx.textAlign = 'left';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillStyle = bc.line;
  ctx.globalAlpha = 0.85;
  ctx.fillText('STAGE ' + stage, 20, 27);
  ctx.restore();

  // v2.1 — stage modifier chip (icon only, no text mid-game)
  if (stageMod) {
    const cxm = 118, cym = 22;
    ctx.save();
    rr(cxm - 13, cym - 13, 26, 26, 7);
    ctx.fillStyle = 'rgba(10,16,32,0.7)'; ctx.fill();
    ctx.strokeStyle = stageMod.tint; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = stageMod.tint; ctx.fillStyle = stageMod.tint; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    const id = stageMod.id;
    if (id === 'rush') {
      for (let i = 0; i < 2; i++) { ctx.beginPath(); ctx.moveTo(cxm - 9 + i * 8, cym - 6); ctx.lineTo(cxm - 3 + i * 8, cym); ctx.lineTo(cxm - 9 + i * 8, cym + 6); ctx.stroke(); }
    } else if (id === 'swarm') {
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(cxm + i * 8, cym, 3.2, 0, Math.PI * 2); ctx.fill(); }
    } else if (id === 'armored') {
      ctx.beginPath(); ctx.moveTo(cxm, cym - 8); ctx.lineTo(cxm + 7, cym - 3); ctx.lineTo(cxm + 7, cym + 3); ctx.lineTo(cxm, cym + 8); ctx.lineTo(cxm - 7, cym + 3); ctx.lineTo(cxm - 7, cym - 3); ctx.closePath(); ctx.stroke();
    } else if (id === 'golden') {
      ctx.beginPath(); ctx.arc(cxm, cym, 7, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cxm, cym, 2.5, 0, Math.PI * 2); ctx.fill();
    } else if (id === 'blackout') {
      ctx.beginPath(); ctx.arc(cxm, cym, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(10,16,32,1)';
      ctx.beginPath(); ctx.arc(cxm + 3.5, cym - 2, 6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // spawn telegraphs — colored triangle at the top where an enemy is about to appear
  for (const p of pendingSpawns) {
    if (p.delay > 0.12) {
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.3 * Math.sin(elapsed * 14);
      ctx.fillStyle = PALETTE[p.color] || '#ffffff';
      ctx.beginPath();
      ctx.moveTo(p.x, 18); ctx.lineTo(p.x - 8, 2); ctx.lineTo(p.x + 8, 2);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  // combo pips (no text — gold dots κάτω από την combo bar, μακριά από το "STAGE n")
  if (combo > 1) {
    const n = Math.min(combo, 12);
    for (let i = 0; i < n; i++) {
      ctx.globalAlpha = 0.4 + 0.6 * (i / n) * (0.7 + 0.3 * Math.sin(elapsed * 10));
      ctx.fillStyle = '#ffd000';
      ctx.beginPath(); ctx.arc(30 + i * 16, 48, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // GDD v2.3 βήμα 3 — combo multiplier bar (χωρίς κείμενο: γέμισμα + χρώμα στο ×>1)
  if (combo > 0) {
    const cm = comboMult();
    const bw = 140, fill = Math.min(1, combo / (PACING.streakStep * (PERK_FX.comboMax + 1)));
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    rr(20, 36, bw, 5, 2.5); ctx.fill();
    if (fill > 0) {
      ctx.fillStyle = cm > 1 ? '#ffd000' : 'rgba(255,208,0,0.55)';
      if (cm > 1) { ctx.shadowColor = '#ffd000'; ctx.shadowBlur = 8 + 6 * Math.sin(elapsed * 12); }
      rr(20, 36, Math.max(6, bw * fill), 5, 2.5); ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  // enemies
  for (const e of enemies) drawEnemy(e);

  // projectiles (+ v2.1 cosmetic trail)
  for (const p of projectiles) {
    if (p.trail) {
      for (let ti = 0; ti < p.trail.length; ti++) {
        const tp = p.trail[ti];
        ctx.globalAlpha = (ti / p.trail.length) * 0.3;
        ctx.fillStyle = cosCol;
        ctx.beginPath(); ctx.arc(tp.x, tp.y, 2 + 3 * (ti / p.trail.length), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.save();
    ctx.shadowColor = PALETTE[p.color]; ctx.shadowBlur = 12;
    ctx.fillStyle = PALETTE[p.color];
    ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // v2.1 — floating combat text (damage / coins / combo popups)
  for (const f of floaters) {
    const a = 1 - f.life / f.maxLife;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.font = 'bold ' + f.size + 'px system-ui, sans-serif';
    ctx.fillStyle = f.color;
    ctx.shadowColor = f.color; ctx.shadowBlur = 8;
    ctx.fillText(f.txt, f.x, f.y);
    ctx.restore();
  }

  // v2.1/v2.3 — BLACKOUT modifier dims the battlefield (stage ή weekly)
  { const bo = modOf('blackout');
    if (bo) { ctx.fillStyle = 'rgba(2,4,12,' + (bo.dim || 0.38) + ')'; ctx.fillRect(-30, -30, W + 60, TOP_H + 30); } }

  // ulti shockwave wavefront ring
  if (shockwave) {
    ctx.save();
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = '#ffd000';
    ctx.shadowColor = '#ffd000'; ctx.shadowBlur = 20;
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(W / 2, WALL_Y, WALL_Y - shockwave.y, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // ---- wall ----
  ctx.save();
  ctx.shadowColor = 'rgba(0,210,255,0.35)'; ctx.shadowBlur = 14;
  rr(14, WALL_Y, W - 28, WALL_H, 8);
  ctx.fillStyle = '#141b30';
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(140,180,255,0.35)';
  ctx.lineWidth = 2;
  rr(14, WALL_Y, W - 28, WALL_H, 8);
  ctx.stroke();
  // HP bar inside the wall — scale ως προς το ΜΕΓΙΣΤΟ HP του run + clamp (ποτέ έξω από το track)
  const hpW = (W - 28 - 16) * Math.max(0, Math.min(1, wallHP / META.wallHPMax));
  const pulse = wallHP < 30 ? 0.6 + 0.4 * Math.sin(elapsed * 10) : 1;
  ctx.save();
  rr(22, WALL_Y + WALL_H / 2 - 7, W - 28 - 16, 14, 7);
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill();
  if (wallHP < 30) { ctx.shadowColor = '#ff3b5c'; ctx.shadowBlur = 12 * pulse; }
  if (hpW > 0) {
    rr(22, WALL_Y + WALL_H / 2 - 7, hpW, 14, 7);
    ctx.fillStyle = hpColor();
    ctx.globalAlpha = wallHP < 30 ? pulse : 1;
    ctx.fill();
  }
  ctx.restore();
  // wall base
  rr(0, WALL_Y + WALL_H, W, TOP_H - WALL_Y - WALL_H + 4, 0);
  ctx.fillStyle = '#0d1226';
  ctx.fill();



  // slot markers
  for (let i = 0; i < slots.length; i++) {
    const x = slotX(i), y = SLOT_Y + 16;
    const occ = slots[i] && slots[i] !== 'reserved';
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = occ ? 'rgba(255,255,255,0.05)' : cosCol;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 24, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // slot soldiers + ammo bars — σχεδιασμένοι ΜΕΣΑ στον κύκλο του slot (κέντρο SLOT_Y+16, scale 0.75)
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s || s === 'reserved') continue;
    const fade = s.leaving > 0 ? Math.max(0, s.leaving / PACING.leavingTime) : 1;
    const sc = (s.leaving > 0 ? 1 + (1 - fade) * 0.6 : 1) * 0.75;
    drawSoldierShape(s.x, s.y + 16, PALETTE[s.color], sc, true, fade, s.kind, s.lock || 0);
    // ammo bar
    const aw = 30, ah = 5;
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    rr(s.x - aw / 2, s.y - 14, aw, ah, 2.5); ctx.fill();
    ctx.fillStyle = PALETTE[s.color];
    rr(s.x - aw / 2, s.y - 14, aw * (s.ammo / s.maxAmmo), ah, 2.5); ctx.fill();
  }

  // merging troops
  if (merging) {
    for (const tr of merging.troops) {
      drawSoldierShape(tr.x, tr.y + 16, PALETTE[tr.color], 0.86, true, 1, tr.kind, 0);
    }
    // charging glow at merge point
    ctx.save();
    ctx.globalAlpha = Math.min(1, merging.t * 3);
    ctx.shadowColor = PALETTE[merging.color]; ctx.shadowBlur = 30;
    ctx.fillStyle = PALETTE[merging.color];
    ctx.beginPath(); ctx.arc(merging.mx, merging.my, 10 + merging.t * 30, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // troops που περιμένουν στην ουρά merge — φαίνονται ακίνητοι στις θέσεις τους
  for (const q of mergeQueue) {
    for (const tr of q.troops) drawSoldierShape(tr.x, tr.y + 16, PALETTE[tr.color], 0.75, true, 0.85, tr.kind, 0);
  }

  // flyers + cosmetic trail
  for (const f of flyers) {
    if (f.trail) {
      for (let ti = 0; ti < f.trail.length; ti++) {
        const tp = f.trail[ti];
        ctx.globalAlpha = (ti / f.trail.length) * 0.35;
        ctx.fillStyle = cosCol;
        ctx.beginPath(); ctx.arc(tp.x, tp.y, 4 + 6 * (ti / f.trail.length), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    drawSoldierShape(f.cx, f.cy, PALETTE[f.color], 1, true, 1, f.kind, 0);
  }

  // ---- grid zone ----
  ctx.save();
  rr(GRID.x0 - 12, GRID.y0 - 12, GRID.w + 24, GRID.h + 24, 14);
  ctx.fillStyle = 'rgba(13,18,36,0.9)';
  ctx.fill();
  ctx.strokeStyle = cosCol;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // cells
  for (let c = 0; c < GRID.cols; c++) {
    for (let r = 0; r < GRID.rows; r++) {
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      rr(GRID.x0 + c * GRID.cell + 4, GRID.y0 + r * GRID.cell + 4, GRID.cell - 8, GRID.cell - 8, 10);
      ctx.fill();
    }
  }

  // soldiers in grid
  for (let c = 0; c < GRID.cols; c++) {
    for (let r = 0; r < GRID.rows; r++) {
      const s = grid[c][r];
      if (!s) continue;
      const free = isFree(c, r);
      let ox = 0;
      if (cellShake[c][r] > 0) ox = Math.sin(cellShake[c][r] * 45) * 5 * (cellShake[c][r] / 0.35);
      const pulse = free ? 1 + 0.05 * Math.sin(elapsed * 5 + c) : 1;
      if (free) {
        drawSoldierShape(s.x + ox, s.y, PALETTE[s.color], pulse, true, 1, s.kind, s.lock || 0);
        // glow ring under free soldier
        ctx.save();
        ctx.globalAlpha = 0.5 + 0.3 * Math.sin(elapsed * 5);
        ctx.strokeStyle = cosCol;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(s.x + ox, s.y, 26, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      } else {
        drawSoldierShape(s.x + ox, s.y, PALETTE[s.color], 1, false, 0.38, s.kind, s.lock || 0);
      }
    }
  }

  // ---- ulti bar (στο gap μεταξύ wall και grid) ----
  const ub = ULTI.bar;
  const ufull = ultiCharge >= ULTI.max;
  const ready = ufull && ultiCd <= 0;
  ctx.fillStyle = 'rgba(10,16,32,0.75)';
  rr(ub.x - 6, ub.y - 4, ub.w + 34, ub.h + 8, 9); ctx.fill();
  ctx.strokeStyle = ready ? '#ffd000' : 'rgba(160,200,255,0.4)';
  ctx.lineWidth = ready ? 3.5 : 1.5;
  if (ready) { ctx.shadowColor = '#ffd000'; ctx.shadowBlur = 18 + 8 * Math.sin(elapsed * 10); }
  rr(ub.x - 6, ub.y - 4, ub.w + 34, ub.h + 8, 9); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  rr(ub.x, ub.y, ub.w, ub.h, 7); ctx.fill();
  if (ultiCharge > 0) {
    ctx.fillStyle = ready ? '#ffd000' : '#00d2ff';
    if (ready) { ctx.shadowColor = '#ffd000'; ctx.shadowBlur = 26 + 12 * Math.sin(elapsed * 10); }
    rr(ub.x, ub.y, ub.w * (ultiCharge / ULTI.max), ub.h, 7); ctx.fill();
    ctx.shadowBlur = 0;
  }
  // cooldown overlay (dark, συρρικνώνεται όσο λήγει)
  if (ultiCd > 0) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    rr(ub.x, ub.y, ub.w * Math.min(1, ultiCd / ULTI.cooldown), ub.h, 7); ctx.fill();
  }
  // bolt icon (pulses when ready) — transform isolated in save/restore
  const bx = ub.x + ub.w + 12, by = ub.y + ub.h / 2;
  ctx.save();
  ctx.fillStyle = ready ? '#ffd000' : (ufull ? 'rgba(255,208,0,0.4)' : 'rgba(160,200,255,0.5)');
  if (ready) {
    ctx.shadowColor = '#ffd000'; ctx.shadowBlur = 22;
    const ps = 1 + 0.15 * Math.sin(elapsed * 10);
    ctx.translate(bx, by); ctx.scale(ps, ps); ctx.translate(-bx, -by);
  }
  ctx.beginPath();
  ctx.moveTo(bx - 3, by - 8); ctx.lineTo(bx + 5, by - 1); ctx.lineTo(bx + 1, by - 1);
  ctx.lineTo(bx + 3, by + 8); ctx.lineTo(bx - 5, by + 1); ctx.lineTo(bx - 1, by + 1);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  // GDD v2.3 βήμα 8 — tutorial χωρίς κείμενο (μόνο στο πρώτο run, stage 1): παλμικό ring ανά βήμα
  if (state === 'play' && stage === 1 && SAVE && !SAVE.tutorialDone) {
    ctx.save();
    ctx.globalAlpha = 0.55 + 0.4 * Math.sin(elapsed * 6);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
    if (tutStep === 0) {          // βήμα 1: πατήστε τον ελεύθερο στρατιώτη (πρώτο free cell)
      for (let c = 0; c < GRID.cols; c++) {
        const r = topFree(c);
        if (r >= 0 && grid[c][r]) {
          ctx.beginPath(); ctx.arc(grid[c][r].x, grid[c][r].y, 30 + 4 * Math.sin(elapsed * 6), 0, Math.PI * 2); ctx.stroke();
          break;
        }
      }
    } else if (tutStep === 1) {   // βήμα 2: τα slots στο τείχος
      for (let i = 0; i < slots.length; i++) {
        ctx.beginPath(); ctx.arc(slotX(i), SLOT_Y + 16, 26 + 3 * Math.sin(elapsed * 6), 0, Math.PI * 2); ctx.stroke();
      }
    } else {                      // βήμα 3: φόρτιση ulti / super bomb
      const ub = ULTI.bar;
      ctx.beginPath(); ctx.arc(ub.x + ub.w + 12, ub.y + ub.h / 2, 26 + 3 * Math.sin(elapsed * 6), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  // particles (additive)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of particles) {
    const a = 1 - p.life / p.maxLife;
    if (p.ring) {
      ctx.globalAlpha = a * 0.9;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 4 * a + 1;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * a + 0.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();

  // damage flash
  if (flashA > 0) {
    ctx.fillStyle = flashColor;
    ctx.globalAlpha = flashA * 0.35;
    ctx.fillRect(-30, -30, W + 60, H + 60);
    ctx.globalAlpha = 1;
  }

  // v2.1 — kill-streak gold edge flash
  if (streakFlash > 0) {
    ctx.strokeStyle = '#ffd000';
    ctx.globalAlpha = Math.min(0.5, streakFlash);
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, W - 8, H - 8);
    ctx.globalAlpha = 1;
  }

  // low-HP tension vignette (red edges pulse when wall is hurt)
  if (state === 'play' && wallHP < 50) {
    const a = (50 - wallHP) / 50 * (0.10 + 0.05 * Math.sin(elapsed * 6));
    ctx.strokeStyle = '#ff3b5c';
    ctx.globalAlpha = a;
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, W - 8, H - 8);
    ctx.globalAlpha = 1;
  }

  // mute toggle (top-right corner)
  drawMute();

  // v2.9 — pause + exit buttons (top bar, μόνο στο play)
  if (state === 'play' && !paused) {
    for (const [btn, kind] of [[BASE_UI.pauseBtn, 'pause'], [BASE_UI.exitBtn, 'exit']]) {
      ctx.save();
      ctx.beginPath(); ctx.arc(btn.x, btn.y, btn.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10,16,32,0.65)'; ctx.fill();
      ctx.strokeStyle = 'rgba(160,200,255,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.strokeStyle = '#cfe6ff'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      if (kind === 'pause') {
        ctx.beginPath();
        ctx.moveTo(btn.x - 4, btn.y - 7); ctx.lineTo(btn.x - 4, btn.y + 7);
        ctx.moveTo(btn.x + 4, btn.y - 7); ctx.lineTo(btn.x + 4, btn.y + 7);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(btn.x - 6, btn.y - 6); ctx.lineTo(btn.x + 6, btn.y + 6);
        ctx.moveTo(btn.x + 6, btn.y - 6); ctx.lineTo(btn.x - 6, btn.y + 6);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  ctx.restore(); // end shake

  // soft retro screen texture: scanlines + vignette (pre-rendered, full-res)
  if (fxCanvas) ctx.drawImage(fxCanvas, 0, 0, W, H);

  // WARNING flash before boss (no pause)
  if (state === 'play' && phase === 'warning') {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.globalAlpha = 0.5 + 0.5 * Math.sin(elapsed * 18);
    ctx.fillStyle = '#ff3b5c';
    ctx.shadowColor = '#ff3b5c'; ctx.shadowBlur = 24;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '10px';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.fillText('WARNING', W / 2, 150);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.restore();
  }

  // ---- game over overlay ----
  if (state === 'over') {
    ctx.fillStyle = 'rgba(4,6,13,0.85)';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.textAlign = 'center';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '8px';
    ctx.shadowColor = '#ff3b5c'; ctx.shadowBlur = 30;
    ctx.fillStyle = '#ff3b5c';
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.fillText('GAME OVER', W / 2, H / 2 - 40);
    ctx.shadowBlur = 0;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText('SURVIVED ' + Math.floor(timeAlive) + 's', W / 2, H / 2 + 2);
    ctx.fillText('STAGE ' + stage, W / 2, H / 2 + 30);
    ctx.fillStyle = '#ffd000';
    ctx.fillText('+' + lastBanked + ' COINS', W / 2, H / 2 + 58);
    // v2.2 — mini global leaderboard on the game-over screen
    if (LB.entries.length) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = '600 12px system-ui, sans-serif';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
      ctx.fillText(LB.enabled ? 'GLOBAL TOP' : 'LOCAL TOP', W / 2, H / 2 + 118);
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      LB.entries.slice(0, 5).forEach((e, i) => {
        const y = H / 2 + 138 + i * 18;
        ctx.fillStyle = i === 0 ? '#ffd000' : 'rgba(255,255,255,0.8)';
        ctx.font = (i === 0 ? 'bold ' : '600 ') + '13px system-ui, sans-serif';
        ctx.fillText((i + 1) + '. ' + String(e.name || 'PLAYER').slice(0, 12) + '  S' + e.stage + ' · ' + e.secs + 's', W / 2, y);
      });
      if (LB.enabled && SAVE.lbBest && LB.rank > 0) {
        ctx.fillStyle = '#00d2ff'; ctx.font = 'bold 13px system-ui, sans-serif';
        ctx.fillText('YOU #' + LB.rank + ' — S' + SAVE.lbBest.stage + ' · ' + SAVE.lbBest.secs + 's', W / 2, H / 2 + 138 + 5 * 18 + 4);
      }
    }
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(elapsed * 4);
    ctx.fillStyle = '#00d2ff';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '4px';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('TAP TO RESTART', W / 2, H / 2 + 88);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    // GDD v2.3 — SHARE button (emoji grid result)
    ctx.globalAlpha = 1;
    const sb = BASE_UI.shareBtn;
    rr(sb.x, sb.y, sb.w, sb.h, 10);
    ctx.fillStyle = 'rgba(61,255,143,0.14)'; ctx.fill();
    ctx.strokeStyle = '#3dff8f'; ctx.lineWidth = 2; ctx.stroke();
    // share icon: βέλος έξω από κουτί
    ctx.strokeStyle = '#3dff8f'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(sb.x + 30, sb.y + 30); ctx.lineTo(sb.x + 30, sb.y + 12); ctx.lineTo(sb.x + 22, sb.y + 20); ctx.moveTo(sb.x + 30, sb.y + 12); ctx.lineTo(sb.x + 38, sb.y + 20); ctx.stroke();
    ctx.strokeRect(sb.x + 20, sb.y + 20, 22, 18);
    ctx.fillStyle = '#3dff8f'; ctx.font = 'bold 13px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('SHARE', sb.x + sb.w / 2 + 8, sb.y + 42);
    if (lbShareMsg > 0) {
      ctx.globalAlpha = Math.min(1, lbShareMsg);
      ctx.fillStyle = '#ffd000'; ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.fillText('COPIED!', sb.x + sb.w / 2, sb.y + sb.h + 20);
      ctx.globalAlpha = 1;
    }
    // BASE button (go to meta screen)
    ctx.globalAlpha = 1;
    const bb = BASE_UI.overBase;
    rr(bb.x, bb.y, bb.w, bb.h, 10);
    ctx.fillStyle = 'rgba(0,210,255,0.15)'; ctx.fill();
    ctx.strokeStyle = '#00d2ff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#00d2ff'; ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText('BASE', bb.x + bb.w / 2, bb.y + 29);
    // GDD v2.3 βήμα 10 — rewarded revive button (ορατό μόνο αν Ads.available: native + ADS_ENABLED)
    if (!reviveUsed && typeof Ads !== 'undefined' && Ads.available) {
      const rb = BASE_UI.reviveBtn;
      rr(rb.x, rb.y, rb.w, rb.h, 10);
      ctx.fillStyle = 'rgba(255,208,0,0.16)'; ctx.fill();
      ctx.strokeStyle = '#ffd000'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#ffd000'; ctx.font = 'bold 17px system-ui, sans-serif';
      ctx.fillText('▶ CONTINUE', rb.x + rb.w / 2, rb.y + 29);
    }
    ctx.restore();
  }

  // GDD v2.3 βήμα 2 — perk choice overlay (μετά από κάθε stage, 3 κάρτες με εικονίδιο+περιγραφή)
  if (state === 'play' && phase === 'perks' && perkChoices) {
    ctx.fillStyle = 'rgba(4,6,13,0.78)';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < perkChoices.length; i++) {
      const p = perkChoices[i];
      const c = PERK_UI.cards[i];
      const pulse = 1 + 0.02 * Math.sin(elapsed * 3 + i);
      ctx.save();
      ctx.translate(c.x + c.w / 2, c.y + c.h / 2); ctx.scale(pulse, pulse);   // local coords γύρω από το κέντρο της κάρτας
      ctx.shadowColor = '#ffd000'; ctx.shadowBlur = 16;
      rr(-c.w / 2, -c.h / 2, c.w, c.h, 16);
      ctx.fillStyle = 'rgba(19,26,48,0.95)'; ctx.fill();
      ctx.strokeStyle = '#ffd000'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.shadowBlur = 0;
      drawUpgradeIcon(p.icon, 0, -28, '#ffd000');
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      // περιγραφή σε 2 γραμμές αν χρειάζεται
      const words = p.desc.split(' ');
      const mid = Math.ceil(words.length / 2);
      ctx.fillText(words.slice(0, mid).join(' '), 0, 22);
      ctx.fillText(words.slice(mid).join(' '), 0, 40);
      const lvl = perkCount(p.id);
      for (let k = 0; k < p.max; k++) {
        ctx.beginPath(); ctx.arc(-14 + k * 14, 62, 4, 0, Math.PI * 2);
        ctx.fillStyle = k < lvl ? '#ffd000' : 'rgba(255,255,255,0.15)'; ctx.fill();
      }
      ctx.restore();
    }
  }

  // v2.9 — pause overlay (user-initiated, πάνω από όλα)
  if (state === 'play' && paused) {
    ctx.fillStyle = 'rgba(4,6,13,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.textAlign = 'center';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '8px';
    ctx.shadowColor = '#00d2ff'; ctx.shadowBlur = 24;
    ctx.fillStyle = '#00d2ff';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.fillText('PAUSED', W / 2, H / 2 - 20);
    ctx.shadowBlur = 0;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    // RESUME
    const rb = BASE_UI.resumeBtn;
    const pulse = 1 + 0.03 * Math.sin(elapsed * 4);
    ctx.save();
    ctx.translate(rb.x + rb.w / 2, rb.y + rb.h / 2); ctx.scale(pulse, pulse);
    ctx.shadowColor = '#3dff8f'; ctx.shadowBlur = 18;
    rr(rb.x - rb.w / 2, rb.y - rb.h / 2, rb.w, rb.h, 14);
    ctx.fillStyle = 'rgba(61,255,143,0.16)'; ctx.fill();
    ctx.strokeStyle = '#3dff8f'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#3dff8f'; ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText('RESUME', 0, 7);
    ctx.restore();
    // EXIT TO MENU
    const eb = BASE_UI.pexitBtn;
    rr(eb.x, eb.y, eb.w, eb.h, 14);
    ctx.fillStyle = 'rgba(255,59,92,0.14)'; ctx.fill();
    ctx.strokeStyle = '#ff3b5c'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#ff3b5c'; ctx.font = 'bold 18px system-ui, sans-serif';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
    ctx.fillText('EXIT TO MENU', eb.x + eb.w / 2, eb.y + 36);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText('tap anywhere else to resume', W / 2, eb.y + eb.h + 30);
    ctx.restore();
  }
}

// ---------- Retro screen texture (scanlines + vignette, pre-rendered at full res) ----------
let fxCanvas = null;
function buildFX() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  fxCanvas = document.createElement('canvas');
  fxCanvas.width = Math.round(W * dpr);
  fxCanvas.height = Math.round(H * dpr);
  const c = fxCanvas.getContext('2d');
  c.scale(dpr, dpr);
  // very soft scanlines
  c.fillStyle = 'rgba(0,0,0,0.13)';
  for (let y = 0; y < H; y += 3) c.fillRect(0, y, W, 1);
  // vignette
  const v = c.createRadialGradient(W / 2, H * 0.42, H * 0.3, W / 2, H * 0.5, H * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.42)');
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
}

// ---------- Resize ----------
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  buildFX();
  const sa = safeAreaInsets();   // mobile.js — notch / gesture bar
  const aw = window.innerWidth - sa.l - sa.r;
  const ah = window.innerHeight - sa.t - sa.b;
  const s = Math.min(aw / W, ah / H);
  canvas.style.width = (W * s) + 'px';
  canvas.style.height = (H * s) + 'px';
  // v2.4 — το callsign input μένει πάντα μέσα στο canvas frame (πάνω από το rank panel)
  const csEl = document.getElementById('callsign');
  if (csEl) {
    const r = canvas.getBoundingClientRect();
    csEl.style.left = (r.left + r.width / 2) + 'px';
    csEl.style.top = (r.top + r.height * (232 / 960)) + 'px';
  }
}
window.addEventListener('resize', resize);
resize();
// το save να γράφεται πάντα πριν κλείσει/κρυφτεί η σελίδα (το όνομα να μη χάνεται αν σκοτωθεί το PWA)
window.addEventListener('pagehide', () => { try { persistSave(); } catch (e) {} });
document.addEventListener('visibilitychange', () => { if (document.hidden) { try { persistSave(); } catch (e) {} } });

// ---------- Main loop ----------
loadSave();
applyMeta();
reset();
state = 'base';
// v2.2 — leaderboard init/refresh + callsign input
lbInit();
lbRefresh();
const csInput = document.getElementById('callsign');
if (csInput) {
  csInput.value = SAVE.name || '';
  const saveName = () => {
    const v = csInput.value.toUpperCase().replace(/[^A-Z0-9\-]/g, '').slice(0, 12);
    if (v) { SAVE.name = v; persistSave(); }   // κρατάμε το παλιό αν το καθάρισε
    else csInput.value = SAVE.name;
  };
  csInput.addEventListener('input', saveName);
  csInput.addEventListener('change', saveName);   // iOS "Done"
  csInput.addEventListener('blur', saveName);
}
let last = performance.now();
function loop(t) {
  const dt = Math.min(0.033, (t - last) / 1000);
  last = t;
  if (document.body) {
    document.body.classList.toggle('base', state === 'base');
    document.body.classList.toggle('rank', state === 'base' && baseTab === 'rank');
  }
  if (!paused) update(dt);   // v2.9 — pause: πάγωμα update, το draw συνεχίζει
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
