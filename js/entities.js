'use strict';
/* ============================================================
   ColorSiege v2.0 — entities.js
   Enemies (normal/sprinter/tank/shifter + per-stage boss),
   projectiles, particles, super bomb, entity drawing
   ============================================================ */

let enemies, projectiles, particles, pendingSpawns, floaters;
let spawnTimer;
let boss;           // active boss enemy object or null

// ---------- Spawning ----------
function spawnEnemy(color, x, delay, type, elite) {
  pendingSpawns.push({ color, x, delay: delay || 0, type: type || 'normal', elite: elite || null });
}
function pickElite() { const k = Object.keys(ELITES); return k[(RNG() * k.length) | 0]; }
function pickType() {
  if (stage <= 1) return RNG() < PACING.stage1SprinterChance ? 'sprinter' : 'normal';   // v2.6 — λίγη ποικιλία από το stage 1
  const w = [['normal', 1], ['sprinter', 0.25], ['shifter', 0.2], ['tank', 0.15]];
  if (stage >= 2) w.push(['bomber', 0.07]);
  if (stage >= 3) w.push(['shielded', 0.12]);    // GDD v2.3 βήμα 4
  if (stage >= 5) w.push(['splitter', 0.10]);    // GDD v2.3 — splitter από stage 5
  if (stage >= 7) w.push(['thief', 0.08]);       // GDD v2.3 βήμα 4
  let sum = 0; for (const pair of w) sum += pair[1];
  let r = RNG() * sum;
  for (const pair of w) { r -= pair[1]; if (r <= 0) return pair[0]; }
  return 'normal';
}
function spawnTick(dt) {
  // regular spawns μόνο στο fight phase (boss & perks phases pause them; pending/minions always process)
  if (phase === 'fight') {
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      const d = difficulty();
      const sw = modOf('swarm'); const im = sw ? sw.intervalMul : 1;   // v2.1/v2.3 SWARM modifier (stage ή weekly)
      spawnTimer = d.interval * im * (surge > 0 ? 0.5 : 1) * rand(PACING.intervalJitter[0], PACING.intervalJitter[1]);
      if (Math.random() < d.groupChance) {
        // tight group of same color — bait for a Super Bomb (normals)
        const color = randColor();
        const n = PACING.groupSizeMin + ((Math.random() * PACING.groupSizeVar) | 0); // 3..5
        const baseX = rand(PACING.groupBaseMin, PACING.groupBaseMax);
        for (let i = 0; i < n; i++) {
          const x = Math.max(PACING.groupXMin, Math.min(PACING.groupXMax, baseX + rand(-PACING.groupSpread, PACING.groupSpread)));
          spawnEnemy(color, x, i * rand(PACING.groupDelay[0], PACING.groupDelay[1]), 'normal');
        }
      } else {
        const t = pickType();
        // v2.1 — elite spawn (stage 2+, single spawns only)
        const elite = (stage >= PACING.eliteMinStage && t !== 'mini' && RNG() < PACING.eliteChance) ? pickElite() : null;
        spawnEnemy(randColor(), rand(30, W - 30), 0, t, elite);
      }
    }
  }
  for (let i = pendingSpawns.length - 1; i >= 0; i--) {
    const p = pendingSpawns[i];
    p.delay -= dt;
    if (p.delay <= 0) {
      const T = TYPES[p.type] || TYPES.normal;
      // v2.1 — ARMORED modifier (+1 HP), RUSH modifier (+speed), elite (x2 HP, bigger)
      let hp = T.hp + ((modOf('armored') && p.type !== 'boss') ? 1 : 0);   // ARMORED (stage ή weekly)
      let r = T.r;
      if (p.elite) { hp = Math.round(hp * 2); r = T.r + 4; }
      const ru = modOf('rush'); const rushMul = ru ? ru.speedMul : 1;   // RUSH (stage ή weekly)
      enemies.push({
        x: p.x, y: PACING.enemySpawnY, r,
        color: p.color, hp, maxHp: hp,
        type: p.type, elite: p.elite || null, boost: 1, rage: 1,
        shieldColor: p.type === 'shielded' ? p.color : null, shieldT: TYPES.shielded ? TYPES.shielded.shieldEvery : 3,
        speed: difficulty().speed * T.speed * rushMul * rand(PACING.speedVar[0], PACING.speedVar[1]),
        wobble: Math.random() * Math.PI * 2,
        colorT: T.colorEvery || 0
      });
      pendingSpawns.splice(i, 1);
    }
  }
}

// ---------- Surge burst (rhythm event) ----------
function surgeBurst() {
  const color = randColor();
  const n = 4 + ((RNG() * 3) | 0);
  const baseX = rand(60, W - 60);
  for (let i = 0; i < n; i++) {
    spawnEnemy(color, Math.max(26, Math.min(W - 26, baseX + rand(-70, 70))), i * 0.1, 'normal');
  }
}

// ---------- Boss ----------
function spawnBoss() {
  const alt = stage % 3 === 0;   // every 3rd stage: tankier variant
  const pattern = ['std', 'summoner', 'bruiser'][(stage - 1) % 3];   // GDD v2.3 βήμα 7 — 3 boss patterns
  let hp = STAGES.bossBaseHP + STAGES.bossHPPerStage * (stage - 1);
  if (alt) hp = Math.round(hp * 1.25);
  // GDD v2.3 — 3 φάσεις, κάθε φάση ευάλωτη σε άλλο χρώμα
  const vuln = COLOR_KEYS.slice();
  for (let i = vuln.length - 1; i > 0; i--) { const j = (RNG() * (i + 1)) | 0; const t = vuln[i]; vuln[i] = vuln[j]; vuln[j] = t; }
  boss = {
    type: 'boss', x: W / 2, y: 110, r: TYPES.boss.r,
    color: vuln[0], shieldColor: vuln[0], vuln, phase: 0,   // GDD v2.3 phases
    hp, maxHp: hp, shieldHits: 0,
    shieldEvery: alt ? 4 : STAGES.bossShieldEvery,
    minionEvery: pattern === 'summoner' ? 3 : pattern === 'bruiser' ? 3.5 : (alt ? 2.5 : STAGES.bossMinionEvery),
    minionN: pattern === 'bruiser' ? 2 : STAGES.bossMinions,
    pattern,
    variant: alt ? 'alt' : 'std',
    speed: 0, wobble: 0, sway: 0, minionT: 2, colorT: 0
  };
  enemies.push(boss);
  track('boss_phase', { stage, phase: 0, pattern });   // GDD v2.3 — analytics
}
// GDD v2.3 — αλλαγή φάσης boss στα 2/3 και 1/3 του HP
function bossPhaseCheck(e) {
  const frac = e.hp / e.maxHp;
  const np = frac <= 1 / 3 ? 2 : frac <= 2 / 3 ? 1 : 0;
  if (np > e.phase) {
    e.phase = np;
    e.shieldColor = e.vuln[np];
    e.color = e.shieldColor;
    burst(e.x, e.y, PALETTE[e.color], 24, 320);
    flashA = 0.35; flashColor = PALETTE[e.color];
    shakeMag = Math.min(24, shakeMag + 8);
    slowmo(); sWarning();   // v2.3 juice + alarm
    track('boss_phase', { stage, phase: np });
  }
}
function bossTick(e, dt) {
  e.sway += dt;
  e.x = W / 2 + Math.sin(e.sway * 0.7) * 120;
  e.y = 120 + Math.sin(e.sway * 1.3) * 28;
  e.minionT -= dt;
  if (e.minionT <= 0) {
    e.minionT = e.minionEvery || STAGES.bossMinionEvery;
    const n = e.minionN || STAGES.bossMinions;
    for (let k = 0; k < n; k++) {
      const t = e.pattern === 'bruiser' ? (k % 2 ? 'sprinter' : 'normal') : (Math.random() < 0.5 ? 'normal' : 'sprinter');
      spawnEnemy(randColor(), e.x + rand(-60, 60), 0.2 + k * 0.2, t);
    }
  }
}
// ---------- Projectiles ----------
function projectileTick(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    if (!p.target || p.target.hp <= 0) { p.y -= p.speed * dt; if (p.y < -30) projectiles.splice(i, 1); continue; }
    const dx = p.target.x - p.x, dy = p.target.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist < PACING.hitDist + p.target.r * 0.5) {
      const tgt = p.target;
      if (tgt.type === 'boss') {
        if (tgt.shieldColor === p.color) {   // GDD v2.3 — ευάλωτο μόνο στο χρώμα της τρέχουσας φάσης
          tgt.hp -= perkDmg() * bossDmgMult();   // κλιμακούμενη ζημιά ανά stage, αλλιώς τα υψηλά stage κολλάνε
          burst(tgt.x, tgt.y, p.color, 10, 260);
          floater(tgt.x, tgt.y - tgt.r - 10, '1', PALETTE[tgt.shieldColor], 14);
          sBossHit();
          hitstop();
          shakeMag = Math.min(20, shakeMag + 3);
          if (boss && boss.hp > 0) bossPhaseCheck(tgt);
        } else {
          burst(tgt.x, tgt.y, '#aaaaaa', 4, 120);   // blocked by shield
          sBlock();
        }
      } else if (tgt.type === 'shielded' && tgt.shieldColor !== p.color) {
        burst(tgt.x, tgt.y, '#aaaaaa', 4, 120);   // GDD v2.3 — ασπίδα: μπλοκάρεται
        sBlock();
        projectiles.splice(i, 1);
        continue;
      } else {
        const kd = (p.kind && SOLDIERS.kinds[p.kind]) ? (SOLDIERS.kinds[p.kind].dmgMul || 1) : 1;   // GDD v2.3 — sniper x2, splash/rainbow x0.7/0.6
        const dmg = perkDmg() * kd;
        tgt.hp -= dmg;
        burst(tgt.x, tgt.y, p.color, 6, 160);
        // GDD v2.3 — splash: ζημιά και σε γειτονικούς ίδιου χρώματος
        if (p.kind === 'splash') {
          for (const o of enemies) {
            if (o === tgt || o.hp <= 0 || o.type === 'boss') continue;
            if (o.color === tgt.color && Math.hypot(o.x - tgt.x, o.y - tgt.y) < SOLDIERS.kinds.splash.area) {
              o.hp -= dmg * SOLDIERS.kinds.splash.dmgMul;
              burst(o.x, o.y, p.color, 4, 120);
            }
          }
        }
        floater(tgt.x + rand(-6, 6), tgt.y - tgt.r - 6, '1', 'rgba(255,255,255,0.9)', 12);   // v2.1 damage number
        sHit(tgt.color);   // v2.3 — ήχος ανά χρώμα
        shakeMag = Math.min(20, shakeMag + 1.5);
      }
      projectiles.splice(i, 1);
      continue;
    }
    p.x += dx / dist * p.speed * dt;
    p.y += dy / dist * p.speed * dt;
    // v2.1 — projectile trail
    p.trail = p.trail || [];
    p.trail.push({ x: p.x, y: p.y });
    if (p.trail.length > 6) p.trail.shift();
  }
}

// ---------- Enemies ----------
function enemyTick(dt) {
  // v2.1 — elite auras (haste / healer) υπολογίζονται πριν την κίνηση
  for (const e of enemies) e.boost = 1;
  for (const e of enemies) {
    if (!e.elite || e.hp <= 0 || e.type === 'boss') continue;
    const E = ELITES[e.elite];
    if (!E) continue;
    if (e.elite === 'haste') {
      for (const o of enemies) if (o !== e && o.hp > 0 && Math.hypot(o.x - e.x, o.y - e.y) < E.aura) o.boost *= E.speedMul;
    } else if (e.elite === 'healer') {
      e.healT = (e.healT === undefined ? E.healEvery : e.healT) - dt;
      if (e.healT <= 0) {
        e.healT = E.healEvery;
        for (const o of enemies) {
          if (o !== e && o.hp > 0 && o.type !== 'boss' && o.hp < o.maxHp && Math.hypot(o.x - e.x, o.y - e.y) < E.aura) {
            o.hp++;
            burst(o.x, o.y - o.r - 4, E.color, 4, 120);
          }
        }
      }
    }
  }
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    if (e.hp <= 0) {
      burst(e.x, e.y, PALETTE[e.color] || '#ffffff', e.type === 'boss' ? 40 : 16, e.type === 'boss' ? 460 : 260);
      if (e.type === 'boss') {
        sSuper(); sStage();
        slowmo(); hitstop();   // v2.3 — slow-mo + hit-stop στο boss death
        shakeMag = 26; flashA = 0.6; flashColor = PALETTE[e.color];
        burst(e.x, e.y, '#ffffff', 30, 420);
        boss = null;
        enemies.splice(i, 1);
        statBoss();            // save.js — achievement counter
        stageClear();          // game.js — heal, next stage, theme/music switch
        continue;
      }
      sDie(e.color);   // v2.3 — ήχος ανά χρώμα
      shakeMag = Math.min(20, shakeMag + 3);
      combo++; comboT = perkComboWin();   // game.js — combo chain (GDD v2.3 — perk focus επεκτείνει το window)
      const bonus = Math.floor(combo / 4);
      addUlti(ULTI.perKill + bonus);   // game.js — ulti charge on kill
      // v2.1 — elite kill pays x3, floaters για coins/combo, streak flash
      const eliteMul = e.elite ? 3 : 1;
      const coinGain = ((e.type === 'tank' || e.type === 'shifter' || e.type === 'splitter' || e.type === 'bomber' ? 2 : 1) + bonus) * eliteMul;
      addCoins(coinGain * comboMult() * perkCoinMult());   // GDD v2.3 — combo multiplier + perk rich
      if (perkVamp() > 0 && wallHP > 0) wallHP = Math.min(META.wallHPMax, wallHP + perkVamp());   // perk vamp
      floater(e.x, e.y, '+' + coinGain, '#ffd000', 15);
      if (combo >= 4) floater(e.x, e.y - 22, 'x' + (1 + bonus), '#ffd000', 19);
      if (combo > 0 && combo % PACING.streakStep === 0) { streakFlash = 0.6; shakeMag = Math.min(24, shakeMag + 4); sMerge(); sCombo(combo, e.color); }   // v2.3 — combo melody ανιούσα
      if (e.elite === 'enrage') {
        for (const o of enemies) if (o.hp > 0) o.rage = 1.3;
        burst(e.x, e.y, ELITES.enrage.color, 22, 320);
        floater(e.x, e.y - 40, 'RAGE', ELITES.enrage.color, 17);
      }
      statKills(1);            // save.js — achievements
      if (e.type === 'splitter') {
        for (let k = 0; k < TYPES.splitter.splits; k++) spawnEnemy(randColor(), e.x + rand(-24, 24), 0.05, 'mini');
      }
      enemies.splice(i, 1);
      continue;
    }
    if (e.type === 'boss') { bossTick(e, dt); continue; }
    e.wobble += dt * 3;
    e.y += e.speed * e.boost * (e.rage || 1) * dt;   // v2.1 — aura haste + rage multipliers
    e.x += Math.sin(e.wobble) * 14 * dt;
    if (e.type === 'shielded') {   // GDD v2.3 — η ασπίδα αλλάζει χρώμα κάθε 3s
      e.shieldT -= dt;
      if (e.shieldT <= 0) {
        e.shieldT = TYPES.shielded.shieldEvery;
        let nc; do { nc = randColor(); } while (nc === e.shieldColor);
        e.shieldColor = nc;
        burst(e.x, e.y, PALETTE[nc], 8, 160);
        sBlock();
      }
    }
    if (e.type === 'shifter') {
      e.colorT -= dt;
      if (e.colorT <= 0) {
        e.colorT = TYPES.shifter.colorEvery;
        let nc; do { nc = randColor(); } while (nc === e.color);
        e.color = nc;
        burst(e.x, e.y, PALETTE[nc], 8, 160);
        tone(600, 950, 0.08, 'sine', 0.06);
      }
    }
    if (e.y + e.r >= WALL_Y) {
      // hit the wall (bomber explodes for double damage)
      enemies.splice(i, 1);
      const isBomber = e.type === 'bomber';
      combo = 0; comboT = 0;   // GDD v2.3 βήμα 3 — wall hit μηδενίζει το combo
      wallHP -= Math.max(1, (isBomber ? TYPES.bomber.wallDamage : PACING.wallDamage) - perkWallRed());   // perk guard
      burst(e.x, WALL_Y - 6, '#ffffff', isBomber ? 24 : 12, isBomber ? 380 : 220);
      burst(e.x, WALL_Y - 6, e.color, isBomber ? 26 : 14, isBomber ? 400 : 260);
      sWall(e.color);   // v2.3 — ήχος ανά χρώμα
      if (isBomber) hitstop();
      if (isBomber) { sSuper(); ring(e.x, WALL_Y - 6, '#ffd000'); }
      if (e.type === 'thief') {   // GDD v2.3 — κλειδώνει ένα κατειλημμένο slot για 5s
        const occ = [];
        for (let j = 0; j < slots.length; j++) if (slots[j] && slots[j] !== 'reserved') occ.push(j);
        if (occ.length) {
          const j = occ[(Math.random() * occ.length) | 0];
          slots[j].lock = TYPES.thief.wallLock;
          burst(slotX(j), SLOT_Y, '#cfe6ff', 12, 200);
          sError();
        }
      }
      haptic(isBomber ? 90 : 45);
      shakeMag = Math.min(24, shakeMag + (isBomber ? 16 : 9));
      flashA = 0.25; flashColor = '#ff3b5c';
      if (wallHP <= 0) { wallHP = 0; gameOver(); }
    }
  }
}

// ---------- Super bomb ----------
function superBombBoom(m) {
  if (SAVE && !SAVE.tutorialDone) { SAVE.tutorialDone = true; persistSave(); }   // GDD v2.3 — tutorial done με το πρώτο Super Bomb
  flashA = 0.55; flashColor = PALETTE[m.color];
  shakeMag = 22;
  slowmo(); hitstop();   // v2.3 — slow-mo + hit-stop στη Super Bomb
  ring(m.mx, m.my, PALETTE[m.color]);
  sSuper();
  haptic(60);
  let killed = 0;
  for (let i = enemies.length - 1; i >= 0; i--) {
    if (enemies[i].color === m.color && enemies[i].type !== 'boss') {
      burst(enemies[i].x, enemies[i].y, m.color, 20, 340);
      enemies.splice(i, 1);
      killed++;
    }
  }
  if (boss && boss.hp > 0 && boss.color === m.color) {   // GDD v2.3 — super bomb στην ευάλωτη φάση
    boss.hp -= STAGES.bossShieldEvery * bossDmgMult();
    bossPhaseCheck(boss);
    burst(boss.x, boss.y, PALETTE[boss.color], 20, 340);
    sBossHit();
  }
  burst(m.mx, m.my, '#ffffff', 26, 420);
  burst(m.mx, m.my, m.color, 34, 380);
  addUlti(ULTI.perSuper + killed * ULTI.perKill);
  addCoins(killed * 2 * comboMult() * perkCoinMult());   // GDD v2.3 — super bomb kills δίνουν coins με multipliers
}

// ---------- Particles ----------
function burst(x, y, color, n, power) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = rand(power * 0.25, power);
    particles.push({
      x, y,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
      life: 0, maxLife: rand(0.35, 0.8),
      size: rand(2, 5), color
    });
  }
}
function ring(x, y, color) {
  particles.push({ ring: true, x, y, r: 10, vr: 620, life: 0, maxLife: 0.5, color });
}
function particlesTick(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life += dt;
    if (p.life >= p.maxLife) { particles.splice(i, 1); continue; }
    if (p.ring) { p.r += p.vr * dt; continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vy += 500 * dt; p.vx *= (1 - 2.2 * dt);
  }
}

// ---------- Floating combat text (v2.1 — damage numbers / coins / combo) ----------
function floater(x, y, txt, color, size) {
  floaters.push({ x, y, txt, color, size: size || 14, life: 0, maxLife: 0.9 });
}
function floatersTick(dt) {
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life += dt; f.y -= 46 * dt;
    if (f.life >= f.maxLife) floaters.splice(i, 1);
  }
}

// ---------- Drawing helpers (entities) ----------
// GDD v2.3 βήμα 8 — σχήμα ανά χρώμα για αχρωματοψία: red=▲, blue=◆, yellow=★
function drawColorGlyph(color, x, y, size, fill) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = fill || 'rgba(8,10,20,0.85)';
  ctx.beginPath();
  if (color === 'red') {          // τρίγωνο
    ctx.moveTo(0, size * 0.8); ctx.lineTo(-size, -size * 0.7); ctx.lineTo(size, -size * 0.7);
  } else if (color === 'blue') {  // ρόμβος
    ctx.moveTo(0, -size); ctx.lineTo(size * 0.8, 0); ctx.lineTo(0, size); ctx.lineTo(-size * 0.8, 0);
  } else {                        // αστέρι (yellow)
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + i * Math.PI * 2 / 5, a2 = a + Math.PI / 5;
      i ? ctx.lineTo(Math.cos(a) * size, Math.sin(a) * size) : ctx.moveTo(Math.cos(a) * size, Math.sin(a) * size);
      ctx.lineTo(Math.cos(a2) * size * 0.45, Math.sin(a2) * size * 0.45);
    }
  }
  ctx.closePath(); ctx.fill();
  ctx.restore();
}
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function drawSoldierShape(x, y, color, scale, glow, alpha, kind, lock) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (glow) { ctx.shadowColor = color; ctx.shadowBlur = 18; }
  rr(-15, -19, 30, 38, 8);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.shadowBlur = 0;
  // visor
  rr(-10, -12, 20, 8, 4);
  ctx.fillStyle = 'rgba(10,14,26,0.85)';
  ctx.fill();
  // chest stripe
  rr(-15, 6, 30, 5, 2);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fill();
  // kind marker (άσπρο, διακριτικό ανά είδος)
  if (kind === 'rainbow') {
    ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2.5; ctx.stroke();
  } else if (kind === 'sniper') {
    ctx.beginPath(); ctx.moveTo(0, -27); ctx.lineTo(-6, -17); ctx.lineTo(6, -17); ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill();
  } else if (kind === 'splash') {
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(-7, -22, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -25, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(7, -22, 2.6, 0, Math.PI * 2); ctx.fill();
  }
  // frozen lock πάνω από τον στρατιώτη
  if (lock > 0) {
    ctx.fillStyle = '#cfe6ff';
    rr(-5, -30, 10, 9, 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -31, 4, Math.PI, 0); ctx.strokeStyle = '#cfe6ff'; ctx.lineWidth = 2.5; ctx.stroke();
  }
  ctx.restore();
}
function drawEnemy(e) {
  ctx.save();
  ctx.translate(e.x, e.y);
  const col = PALETTE[e.color] || '#ffffff';
  const isBoss = e.type === 'boss';
  ctx.shadowColor = col;
  ctx.shadowBlur = isBoss ? 30 : 16;
  ctx.beginPath();
  if (e.type === 'sprinter') {
    // triangle pointing down (toward the wall)
    ctx.moveTo(0, e.r);
    ctx.lineTo(-e.r, -e.r * 0.8);
    ctx.lineTo(e.r, -e.r * 0.8);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
  } else if (e.type === 'tank' || isBoss) {
    // hexagon
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + Math.PI / 3 * i;
      const x = Math.cos(a) * e.r, y = Math.sin(a) * e.r;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = isBoss ? '#1a2138' : col;
    ctx.fill();
  } else {
    // circle (normal / shifter)
    ctx.arc(0, 0, e.r, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
  }
  ctx.shadowBlur = 0;
  ctx.lineWidth = isBoss ? 4 : 3;
  ctx.strokeStyle = 'rgba(5,8,16,0.8)';
  ctx.stroke();
  if (e.type === 'shifter') {
    // shifting ring
    ctx.beginPath(); ctx.arc(0, 0, e.r + 5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 3; ctx.stroke();
  }
  if (e.type === 'shielded') {   // GDD v2.3 — ασπίδα με τρέχον χρώμα (διακεκομμένος δαχτυλίδι)
    ctx.save();
    ctx.setLineDash([7, 6]);
    ctx.beginPath(); ctx.arc(0, 0, e.r + 7, 0, Math.PI * 2);
    ctx.strokeStyle = PALETTE[e.shieldColor] || '#fff'; ctx.lineWidth = 4;
    ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.restore();
  }
  if (e.type === 'thief') {      // GDD v2.3 — κλειδαριά
    ctx.fillStyle = '#0a0e1a';
    rr(-5, -2, 10, 9, 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -3, 4, Math.PI, 0); ctx.strokeStyle = '#0a0e1a'; ctx.lineWidth = 2.5; ctx.stroke();
  }
  if (e.type === 'splitter') {
    // inner core (splits on death)
    ctx.beginPath(); ctx.arc(0, 0, e.r * 0.45, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(5,8,16,0.7)'; ctx.fill();
  }
  if (e.elite && ELITES[e.elite]) {
    // v2.1 — elite: aura radius hint + rotating dashed ring + star marker
    const ec = ELITES[e.elite].color;
    if (ELITES[e.elite].aura) {
      ctx.beginPath(); ctx.arc(0, 0, ELITES[e.elite].aura, 0, Math.PI * 2);
      ctx.strokeStyle = ec; ctx.globalAlpha = 0.10; ctx.lineWidth = 2; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.save();
    ctx.rotate(elapsed * 2);
    ctx.setLineDash([8, 7]);
    ctx.beginPath(); ctx.arc(0, 0, e.r + 8, 0, Math.PI * 2);
    ctx.strokeStyle = ec; ctx.lineWidth = 3;
    ctx.shadowColor = ec; ctx.shadowBlur = 14;
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = ec;
    ctx.shadowColor = ec; ctx.shadowBlur = 10;
    ctx.beginPath();
    const sy = -(e.r + 15);
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + i * (Math.PI * 2 / 5);
      const a2 = a + Math.PI / 5;
      const ox = Math.cos(a) * 6, oy = sy + Math.sin(a) * 6;
      const ix = Math.cos(a2) * 2.6, iy = sy + Math.sin(a2) * 2.6;
      i ? ctx.lineTo(ox, oy) : ctx.moveTo(ox, oy);
      ctx.lineTo(ix, iy);
    }
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
  }
  if (e.type === 'bomber') {
    // blinking fuse spark
    const bl = 0.5 + 0.5 * Math.sin(elapsed * 12);
    ctx.beginPath(); ctx.arc(0, -e.r - 5, 3 + bl * 2, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,${Math.round(120 + 100 * bl)},0,1)`; ctx.fill();
  }
  if (isBoss) {
    // colored shield ring
    ctx.beginPath(); ctx.arc(0, 0, e.r + 9, 0, Math.PI * 2);
    ctx.strokeStyle = col; ctx.lineWidth = 6;
    ctx.shadowColor = col; ctx.shadowBlur = 18; ctx.stroke(); ctx.shadowBlur = 0;
    // GDD v2.3 — phase pips (3 τελείες, γεμάτες όσες φάσεις έμειναν/έγιναν)
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.arc(-12 + i * 12, -e.r - 20, 4, 0, Math.PI * 2);
      ctx.fillStyle = i <= e.phase ? '#ffffff' : 'rgba(255,255,255,0.25)';
      ctx.fill();
    }
    if (e.variant === 'alt') {   // variant boss: extra white ring
      ctx.beginPath(); ctx.arc(0, 0, e.r + 16, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 3; ctx.stroke();
    }
  }
  // GDD v2.3 — color glyph (shapes mode) πάνω στο σώμα
  if (!isBoss && SAVE && SAVE.settings && SAVE.settings.shapes && e.type !== 'mini') {
    drawColorGlyph(e.shieldColor && e.type === 'shielded' ? e.shieldColor : e.color, 0, e.r * 0.25, e.r * 0.55);
  }
  // eyes
  const es = isBoss ? 5 : 3.4;
  ctx.fillStyle = '#0a0e1a';
  ctx.beginPath(); ctx.arc(-e.r * 0.35, -e.r * 0.18, es, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(e.r * 0.35, -e.r * 0.18, es, 0, Math.PI * 2); ctx.fill();
  // hp pips (boss has the top bar instead)
  if (!isBoss) {
    for (let i = 0; i < e.hp; i++) {
      ctx.beginPath();
      ctx.arc((i - (e.maxHp - 1) / 2) * 9, -e.r - 8, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
  }
  ctx.restore();
}
