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
      masterGain.connect(AC.destination);
      musicGain = AC.createGain();
      musicGain.gain.value = 0;
      musicGain.connect(masterGain);
    } catch (e) { AC = null; }
  }
  if (AC && AC.state === 'suspended') AC.resume();
  if (AC && state === 'play') startMusic();   // `state` lives in game.js (runtime ref)
}
function tone(f0, f1, dur, type, vol, delay) {
  if (!AC) return;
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
const sTap    = () => tone(520, 940, 0.08, 'square', 0.12);
const sDeploy = () => { tone(280, 760, 0.18, 'sawtooth', 0.10); tone(600, 1300, 0.14, 'sine', 0.08, 0.03); };
const sShoot  = () => tone(880 + Math.random() * 240, 280, 0.09, 'triangle', 0.10);
const sHit    = () => noiseHit(0.07, 0.18, 2600);
const sDie    = () => { noiseHit(0.22, 0.26, 900); tone(220, 55, 0.24, 'sine', 0.18); };
const sWall   = () => { tone(130, 45, 0.32, 'sawtooth', 0.30); noiseHit(0.22, 0.26, 320); };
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

// ---------- Ambient retro music: one synth loop per stage theme ----------
// SONGS[i] pairs with THEMES[i] (cycled for later stages)
const SONGS = [
  { bpm: 116, // Synthwave Sunset — A minor
    bass: [55, 0, 55, 0, 65.41, 0, 55, 0, 49, 0, 49, 0, 82.41, 0, 73.42, 0],
    arp:  [220, 261.63, 329.63, 440, 523.25, 440, 329.63, 261.63,
           220, 261.63, 329.63, 440, 392, 440, 329.63, 261.63] },
  { bpm: 124, // Cyber Grid — C minor, brighter
    bass: [65.41, 0, 65.41, 0, 77.78, 0, 65.41, 0, 58.27, 0, 58.27, 0, 87.31, 0, 73.42, 0],
    arp:  [261.63, 311.13, 392, 523.25, 622.25, 523.25, 392, 311.13,
           261.63, 311.13, 392, 523.25, 466.16, 523.25, 392, 311.13] },
  { bpm: 100, // Crimson Reactor — E, darker
    bass: [41.2, 0, 41.2, 0, 49, 0, 41.2, 0, 55, 0, 55, 0, 65.41, 0, 58.27, 0],
    arp:  [164.81, 196, 246.94, 329.63, 392, 329.63, 246.94, 196,
           164.81, 196, 246.94, 329.63, 311.13, 329.63, 246.94, 196] },
  { bpm: 120, // Toxic Wasteland — D minor
    bass: [73.42, 0, 73.42, 0, 87.31, 0, 73.42, 0, 65.41, 0, 65.41, 0, 98, 0, 82.41, 0],
    arp:  [293.66, 349.23, 440, 587.33, 698.46, 587.33, 440, 349.23,
           293.66, 349.23, 440, 587.33, 523.25, 587.33, 440, 349.23] },
  { bpm: 110, // Violet Nebula — F
    bass: [87.31, 0, 87.31, 0, 103.83, 0, 87.31, 0, 77.78, 0, 77.78, 0, 116.54, 0, 98, 0],
    arp:  [349.23, 415.3, 523.25, 698.46, 830.61, 698.46, 523.25, 415.3,
           349.23, 415.3, 523.25, 698.46, 622.25, 698.46, 523.25, 415.3] },
  { bpm: 128, // Arctic Grid — A minor, bright
    bass: [110, 0, 110, 0, 130.81, 0, 110, 0, 98, 0, 98, 0, 146.83, 0, 123.47, 0],
    arp:  [440, 523.25, 659.25, 880, 1046.5, 880, 659.25, 523.25,
           440, 523.25, 659.25, 880, 830.61, 880, 659.25, 523.25] }
];
const MUS = { song: 0, step: 0, nextTime: 0, timer: null, playing: false };
const MUSIC_VOL = 0.5;   // music bus level — audible but well below SFX

function setSong(i) {
  MUS.song = ((i % SONGS.length) + SONGS.length) % SONGS.length;
  if (AC && MUS.playing) { MUS.step = 0; MUS.nextTime = AC.currentTime + 0.06; } // seamless-ish switch
}
function mtone(f, t, dur, type, vol, cutoff) {
  if (!AC) return;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(1, f), t);
  let head = o;
  if (cutoff) {
    const fl = AC.createBiquadFilter();
    fl.type = 'lowpass'; fl.frequency.value = cutoff; fl.Q.value = 1;
    o.connect(fl); head = fl;
  }
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  head.connect(g); g.connect(musicGain);
  o.start(t); o.stop(t + dur + 0.05);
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
function scheduleStep(song, step, t, stepDur) {
  const b = song.bass[step];
  if (b) {
    mtone(b, t, stepDur * 0.95, 'sawtooth', 0.20, 260);  // filtered bass
    mtone(b / 2, t, stepDur * 0.95, 'sine', 0.12, 0);     // sub octave
  }
  mtone(song.arp[step], t, stepDur * 0.55, 'square', step % 4 === 0 ? 0.045 : 0.030, 5200); // arp
  if (step % 4 === 2) mnoise(t, 0.03, 0.025, 7000);       // hat tick
}
function musicTick() {
  if (!AC || !MUS.playing) return;
  const song = SONGS[MUS.song];
  const stepDur = 60 / song.bpm / 4;                      // 16th note
  const ahead = AC.currentTime + 0.15;                    // lookahead
  while (MUS.nextTime < ahead) {
    scheduleStep(song, MUS.step, MUS.nextTime, stepDur);
    MUS.nextTime += stepDur;
    MUS.step = (MUS.step + 1) % 16;
  }
}
function startMusic() {
  if (!AC || muted || MUS.playing || state !== 'play') return;
  MUS.playing = true;
  MUS.step = 0;
  MUS.nextTime = AC.currentTime + 0.08;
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
