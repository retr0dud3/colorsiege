'use strict';
/* ============================================================
   ColorSiege v2.0 — audio.js
   Web Audio API: context unlock, SFX, per-stage ambient synth
   loops, mute toggle
   ============================================================ */

let AC = null, noiseBuf = null, masterGain = null, musicGain = null;
let muted = false;
try { muted = localStorage.getItem('colorsiege_muted') === '1'; } catch (e) { muted = false; }

function audio() {
  if (!AC) {
    try {
      AC = new (window.AudioContext || window.webkitAudioContext)();
      const len = AC.sampleRate | 0;
      noiseBuf = AC.createBuffer(1, len, AC.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      masterGain = AC.createGain();
      masterGain.gain.value = muted ? 0 : 1;
      // compressor στο master — "κολλάει" μουσική+SFX και αποφεύγει clipping
      const comp = AC.createDynamicsCompressor();
      comp.threshold.value = -18; comp.knee.value = 22; comp.ratio.value = 8;
      comp.attack.value = 0.003; comp.release.value = 0.24;
      masterGain.connect(comp);
      comp.connect(AC.destination);
      musicGain = AC.createGain();
      musicGain.gain.value = 0;
      musicGain.connect(masterGain);
    } catch (e) { AC = null; }
  }
  if (AC && AC.state === 'suspended') AC.resume();
  if (AC && state === 'play') startMusic();   // `state` lives in game.js (runtime ref)
}
// v3.1 — duck της μουσικής όποτε παίζει SFX, για να ακούγονται καθαρά
function duckMusic() {
  if (!AC || !MUS || !MUS.playing || !musicGain) return;
  musicGain.gain.setTargetAtTime(MUSIC_VOL * 0.45, AC.currentTime, 0.02);
  musicGain.gain.setTargetAtTime(MUSIC_VOL, AC.currentTime + 0.14, 0.06);
}
function tone(f0, f1, dur, type, vol, delay) {
  if (!AC) return;
  duckMusic();
  type = type || 'sine'; vol = vol || 0.2; delay = delay || 0;
  const t = AC.currentTime + delay;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(1, f0), t);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(masterGain);
  o.start(t); o.stop(t + dur + 0.05);
}
function noiseHit(dur, vol, cutoff, delay) {
  if (!AC) return;
  duckMusic();
  dur = dur || 0.2; vol = vol || 0.3; cutoff = cutoff || 1200; delay = delay || 0;
  const t = AC.currentTime + delay;
  const src = AC.createBufferSource(); src.buffer = noiseBuf;
  const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 0.8;
  const g = AC.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(masterGain);
  src.start(t); src.stop(t + dur + 0.05);
}

// ---------- SFX ----------
// v2.3 — ήχος ανά χρώμα: κάθε χρώμα = νότα κλίμακας (FEEL.colorNotes)
function noteFor(color) { return (FEEL.colorNotes && FEEL.colorNotes[color]) || 261.63; }
function semi(base, n) { return base * Math.pow(2, n / 12); }
const sTap    = (color) => { const n = noteFor(color); tone(n * 2, n * 4, 0.08, 'square', 0.12); };
const sDeploy = (color) => { const n = noteFor(color); tone(n, n * 2.7, 0.18, 'sawtooth', 0.10); tone(n * 2.3, n * 5, 0.14, 'sine', 0.08, 0.03); };
const sShoot  = (color) => { const n = noteFor(color); tone(n * 4 + Math.random() * 60, n, 0.09, 'triangle', 0.10); };
const sHit    = (color) => { const n = noteFor(color); noiseHit(0.07, 0.18, 2600); tone(n * 2, n, 0.06, 'square', 0.07); };
const sDie    = (color) => { const n = noteFor(color); noiseHit(0.22, 0.26, 900); tone(n, n / 4, 0.24, 'sine', 0.18); };
const sWall   = (color) => { const n = noteFor(color); tone(n / 2, n / 8, 0.32, 'sawtooth', 0.30); noiseHit(0.22, 0.26, 320); };
// v2.3 — combo melody: ανιούσα κλίμακα πάνω από τη νότα του χρώματος όσο ανεβαίνει το combo
const sCombo  = (n, color) => {
  const base = noteFor(color);
  const steps = Math.min(FEEL.comboScale.length, Math.max(2, Math.floor(n / 2)));
  for (let i = 0; i < steps; i++) tone(semi(base, FEEL.comboScale[i]), semi(base, FEEL.comboScale[i]) * 1.5, 0.16, 'triangle', 0.09, i * 0.05);
};
const sError  = () => { tone(170, 120, 0.11, 'square', 0.18); tone(120, 85, 0.15, 'square', 0.18, 0.12); };
const sSuper  = () => { noiseHit(0.85, 0.5, 520); tone(85, 28, 0.85, 'sine', 0.42); tone(1300, 90, 0.5, 'sawtooth', 0.14, 0.06); tone(1900, 300, 0.4, 'square', 0.08, 0.1); };
const sAlarm  = () => tone(720, 480, 0.12, 'square', 0.11);
const sOver   = () => { tone(420, 46, 1.3, 'sawtooth', 0.30); tone(210, 30, 1.5, 'square', 0.18, 0.15); };
const sMerge  = () => { tone(500, 1500, 0.3, 'sine', 0.16); tone(750, 2200, 0.3, 'sine', 0.10, 0.08); };
// v2.0 SFX
const sUlti    = () => { noiseHit(0.5, 0.4, 900); tone(1200, 200, 0.5, 'sawtooth', 0.22); tone(90, 40, 0.5, 'sine', 0.32); };
const sWarning= () => { for (let i = 0; i < 3; i++) { tone(880, 660, 0.18, 'square', 0.13, i * 0.36); tone(660, 880, 0.18, 'square', 0.13, i * 0.36 + 0.18); } };
const sBlock  = () => tone(1800, 1400, 0.06, 'square', 0.08);
const sBossHit= () => { noiseHit(0.15, 0.3, 500); tone(160, 70, 0.2, 'sawtooth', 0.24); };
const sStage  = () => { tone(392, 784, 0.25, 'square', 0.14); tone(523.25, 1046.5, 0.3, 'square', 0.11, 0.12); tone(659.25, 1318.5, 0.35, 'sine', 0.11, 0.24); };

// ---------- Generative music engine (OrbitalAlchemist-style, v3.0) ----------
// SONGS[i] pairs with THEMES[i]: each theme = own key + 4-chord progression.
// Lookahead scheduler, 16 steps/bar. Pads per bar, bass on beats, wandering arp
// through a feedback delay, kick/hat drums — intensity & tempo scale with stage.
const SONGS = [
  { bpm: 116, chords: [ // Synthwave Sunset — Am F C G
    [220.00, 261.63, 329.63], [174.61, 220.00, 261.63], [130.81, 164.81, 196.00], [98.00, 123.47, 146.83] ] },
  { bpm: 124, chords: [ // Cyber Grid — Cm Ab Eb Bb
    [130.81, 155.56, 196.00], [103.83, 130.81, 155.56], [77.78, 98.00, 116.54], [116.54, 146.83, 174.61] ] },
  { bpm: 100, chords: [ // Crimson Reactor — Em C G D (σκοτεινό)
    [82.41, 103.83, 123.47], [130.81, 164.81, 196.00], [98.00, 123.47, 146.83], [73.42, 92.50, 110.00] ] },
  { bpm: 120, chords: [ // Toxic Wasteland — Dm Bb F C
    [73.42, 87.31, 110.00], [116.54, 146.83, 174.61], [87.31, 110.00, 130.81], [65.41, 82.41, 98.00] ] },
  { bpm: 110, chords: [ // Violet Nebula — F Dm Bb C
    [87.31, 110.00, 130.81], [73.42, 87.31, 110.00], [116.54, 146.83, 174.61], [130.81, 164.81, 196.00] ] },
  { bpm: 128, chords: [ // Arctic Grid — A F#m D E (φωτεινό)
    [110.00, 138.59, 164.81], [92.50, 110.00, 138.59], [73.42, 92.50, 110.00], [82.41, 103.83, 123.47] ] }
];
const MUS = { song: 0, step: 0, nextTime: 0, timer: null, playing: false, delay: null };
const MUSIC_VOL = 0.30;  // v3.1 — χαμηλότερο music bus, τα SFX ακούγονται πάνω του (duck στο tone/noiseHit)

function setSong(i) {
  MUS.song = ((i % SONGS.length) + SONGS.length) % SONGS.length;
  if (AC && MUS.playing) { MUS.step = 0; MUS.nextTime = AC.currentTime + 0.06; } // seamless switch
}
// --- music voices (όλα στο musicGain, το pluck και στο delay για το "space") ---
function padChord(freqs, t, dur) {
  if (!AC) return;
  const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 640; f.Q.value = 0.6;
  const g = AC.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.05, t + Math.min(0.35, dur * 0.25));
  g.gain.setValueAtTime(0.05, t + dur * 0.7);
  g.gain.linearRampToValueAtTime(0, t + dur);
  f.connect(g); g.connect(musicGain);
  for (const freq of freqs) {
    for (const det of [-4, 4]) {
      const o = AC.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = freq; o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.05);
    }
  }
  const sub = AC.createOscillator(); sub.type = 'sine'; sub.frequency.value = freqs[0] / 2;
  const sg = AC.createGain();
  sg.gain.setValueAtTime(0, t);
  sg.gain.linearRampToValueAtTime(0.09, t + 0.2);
  sg.gain.linearRampToValueAtTime(0, t + dur);
  sub.connect(sg); sg.connect(musicGain);
  sub.start(t); sub.stop(t + dur + 0.05);
}
function bassNote(freq, t, dur) {
  if (!AC) return;
  const o = AC.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(freq, t);
  const g = AC.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.15, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(musicGain);
  o.start(t); o.stop(t + dur + 0.05);
}
function pluck(freq, t, dur, vol) {
  if (!AC) return;
  const o = AC.createOscillator(); o.type = 'triangle'; o.frequency.value = freq;
  const g = AC.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(musicGain);
  if (MUS.delay) g.connect(MUS.delay);   // arp με echo
  o.start(t); o.stop(t + dur + 0.05);
}
function kick(t) {
  if (!AC) return;
  const o = AC.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(130, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  const g = AC.createGain();
  g.gain.setValueAtTime(0.28, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
  o.connect(g); g.connect(musicGain);
  o.start(t); o.stop(t + 0.2);
}
function hat(t, vol) {
  if (!AC) return;
  const len = Math.floor(AC.sampleRate * 0.04);
  const buf = AC.createBuffer(1, len, AC.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = AC.createBufferSource(); src.buffer = buf;
  const f = AC.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
  const g = AC.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(musicGain);
  src.start(t);
}
function mnoise(t, dur, vol, cutoff) {
  if (!AC) return;
  const src = AC.createBufferSource(); src.buffer = noiseBuf;
  const f = AC.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = cutoff;
  const g = AC.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(musicGain);
  src.start(t); src.stop(t + dur + 0.05);
}
function scheduleStep(song, step, t, stepDur, intensity) {
  const bar = Math.floor(step / 16) % 4;
  const chord = song.chords[bar];
  if (step % 16 === 0) padChord(chord, t, stepDur * 16);            // pad ανά bar
  if (step % 8 === 0) bassNote(chord[0], t, stepDur * 6);            // bass
  if (intensity >= 2 && step % 8 === 4) bassNote(chord[0] * 1.5, t, stepDur * 3);  // πέμπτη
  const arpNotes = chord.concat(chord.map(fq => fq * 2));
  const every = intensity >= 3 ? 1 : 2;                              // πυκνότητα arp
  if (step % every === 0) pluck(arpNotes[(step * 3 + bar) % arpNotes.length], t, stepDur * 2.2, intensity >= 2 ? 0.075 : 0.055);
  if (intensity >= 2) {                                              // drums από stage 2
    if (step % 8 === 0) kick(t);
    if (step % 2 === 1) hat(t, intensity >= 4 ? 0.06 : 0.04);
  } else if (step % 4 === 2) mnoise(t, 0.03, 0.02, 7000);           // ελαφρύ hat στο stage 1
}
function musicTick() {
  if (!AC || !MUS.playing) return;
  const song = SONGS[MUS.song];
  const st = (typeof stage !== 'undefined' && stage) ? stage : 1;    // game.js — intensity από stage
  const bpm = song.bpm + Math.min(st - 1, 5) * 4;                    // tempo ανεβαίνει με το stage
  const stepDur = 60 / bpm / 4;                                      // 16th
  const ahead = AC.currentTime + 0.15;
  while (MUS.nextTime < ahead) {
    scheduleStep(song, MUS.step, MUS.nextTime, stepDur, st);
    MUS.nextTime += stepDur;
    MUS.step = (MUS.step + 1) % 64;                                  // 4 bars
  }
}
function startMusic() {
  if (!AC || muted || MUS.playing || state !== 'play') return;
  MUS.playing = true;
  MUS.step = 0;
  MUS.nextTime = AC.currentTime + 0.08;
  if (!MUS.delay) {
    // feedback delay για το arp — το "space" feel
    const delay = AC.createDelay(1.0);
    delay.delayTime.value = 0.27;
    const fb = AC.createGain(); fb.gain.value = 0.34;
    const wet = AC.createGain(); wet.gain.value = 0.3;
    delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(musicGain);
    MUS.delay = delay;
  }
  if (musicGain) musicGain.gain.setTargetAtTime(MUSIC_VOL, AC.currentTime, 0.5);
  MUS.timer = setInterval(musicTick, 25);
}
function stopMusic() {
  MUS.playing = false;
  if (MUS.timer) { clearInterval(MUS.timer); MUS.timer = null; }
  if (AC && musicGain) musicGain.gain.setTargetAtTime(0, AC.currentTime, 0.08);
}

// ---------- Mute toggle (icon, top-right corner) ----------
const MUTE = { x: W - 36, y: 30 };
function setMuted(m) {
  muted = m;
  try { localStorage.setItem('colorsiege_muted', m ? '1' : '0'); } catch (e) {}
  if (AC && masterGain) masterGain.gain.setTargetAtTime(m ? 0 : 1, AC.currentTime, 0.03);
  if (m) stopMusic();
  else if (AC && state === 'play') startMusic();
}
function drawMute() { drawMuteAt(MUTE); }
function drawMuteAt(c) {
  ctx.save();
  ctx.beginPath(); ctx.arc(c.x, c.y, 17, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10,16,32,0.65)'; ctx.fill();
  ctx.strokeStyle = 'rgba(160,200,255,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
  // speaker body
  ctx.fillStyle = '#cfe6ff';
  const x = c.x - 8, y = c.y;
  ctx.beginPath();
  ctx.moveTo(x, y - 4); ctx.lineTo(x + 4, y - 4); ctx.lineTo(x + 9, y - 9);
  ctx.lineTo(x + 9, y + 9); ctx.lineTo(x + 4, y + 4); ctx.lineTo(x, y + 4);
  ctx.closePath(); ctx.fill();
  if (muted) {
    ctx.strokeStyle = '#ff3b5c'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(c.x + 1, c.y - 7); ctx.lineTo(c.x + 11, c.y + 7); ctx.stroke();
  } else {
    ctx.strokeStyle = '#cfe6ff'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(c.x + 10, c.y, 4.5, -0.9, 0.9); ctx.stroke();
    ctx.beginPath(); ctx.arc(c.x + 10, c.y, 8.5, -0.9, 0.9); ctx.stroke();
  }
  ctx.restore();
}
