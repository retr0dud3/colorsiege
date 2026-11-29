// ColorSiege — unit tests (GDD v2.3 step 9). Run: node --test tests/
// Φορτώνει τα js modules με minimal DOM/Audio stubs και τεστάρει καθαρή λογική.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const WWW = path.resolve(process.cwd(), 'www');
const order = ['config.js', 'audio.js', 'entities.js', 'grid.js', 'mobile.js', 'save.js', 'leaderboard.js', 'perks.js', 'ads.js', 'game.js'];

function loadGame() {
  let code = order.map(f => fs.readFileSync(path.join(WWW, 'js', f), 'utf8')).join('\n');
  code += `\n;globalThis.__t = { topFree, isFree, compactColumn, checkMerge, comboMult, lbScore, pickMod, seedRNG, mulberry32, makeSoldier, refillColumn,
    get grid(){ return grid; }, get slots(){ return slots; }, set grid(v){ grid = v; }, set slots(v){ slots = v; },
    get stage(){ return stage; }, set stage(v){ stage = v; }, get merging(){ return merging; }, set merging(v){ merging = v; },
    reset, beginRun, GRID, COLOR_KEYS, MODIFIERS, PACING, SOLDIERS, PERKS, applyPerk, runPerks: null,
    get runPerks(){ return runPerks; }, set runPerks(v){ runPerks = v; }, rollPerks, perkCount,
    get combo(){ return combo; }, set combo(v){ combo = v; } };`;
  const mk = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : mk()), apply: () => mk(), set: () => true });
  const fakeParam = () => ({ setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, value: 1 });
  class FakeAC {
    constructor() { this.sampleRate = 44100; this.state = 'suspended'; this.destination = {}; }
    get currentTime() { return 0; }
    resume() { return Promise.resolve(); }
    createBuffer(c, l) { return { getChannelData: () => new Float32Array(l) }; }
    createOscillator() { return { type: '', frequency: fakeParam(), detune: fakeParam(), connect() { return this; }, start() {}, stop() {} }; }
    createGain() { return { gain: fakeParam(), connect() { return this; } }; }
    createBufferSource() { return { buffer: null, connect() { return this; }, start() {}, stop() {} }; }
    createBiquadFilter() { return { type: '', frequency: fakeParam(), Q: fakeParam(), connect() { return this; } }; }
    createDelay() { return { delayTime: fakeParam(), connect() { return this; } }; }
    createDynamicsCompressor() { return { connect() { return this; } }; }
  }
  const store = {};
  globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const fakeCanvas = { addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 540, height: 960 }), style: {}, width: 0, height: 0, getContext: () => mk(), value: '' };
  globalThis.document = { getElementById: () => fakeCanvas, createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => mk() }), addEventListener() {}, hidden: false, body: { classList: { toggle() {} } } };
  globalThis.window = { addEventListener() {}, innerWidth: 540, innerHeight: 960, devicePixelRatio: 1, AudioContext: FakeAC };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '0px' });
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  Object.defineProperty(globalThis, 'requestAnimationFrame', { value: () => {}, configurable: true });
  globalThis.performance = { now: () => 0 };
  eval(code);
  return globalThis.__t;
}

test('grid: topFree/isFree/compactColumn', () => {
  const T = loadGame();
  T.reset();
  assert.equal(T.topFree(0), 0);                    // γεμάτη στήλη → top row 0
  assert.equal(T.isFree(0, 0), true);
  assert.equal(T.isFree(0, 1), false);
  T.grid[0][0] = null; T.compactColumn(0);          // compact: τα κενά πάνε κάτω
  assert.equal(T.topFree(0), 0);
  assert.equal(T.grid[0][T.GRID.rows - 1], null);
});

test('grid: refillColumn προσθέτει από κάτω', () => {
  const T = loadGame();
  T.reset();
  T.grid[2] = [null, null, null, null];
  T.refillColumn(2, 2);
  assert.equal(T.grid[2][3] !== null, true);
  assert.equal(T.grid[2][2] !== null, true);
  assert.equal(T.grid[2][0], null);
});

test('merge: 3 ίδιου χρώματος → super bomb', () => {
  const T = loadGame();
  T.reset();
  T.slots = [null, null, null, null, null];
  for (let i = 0; i < 3; i++) T.slots[i] = { color: 'red', kind: 'normal', x: 0, y: 0 };
  T.merging = null;
  T.checkMerge();
  assert.ok(T.merging, 'merge triggered');
  assert.equal(T.merging.color, 'red');
  assert.equal(T.slots.filter(Boolean).length, 0);
});

test('merge: rainbow = joker (2 red + 1 rainbow → merge)', () => {
  const T = loadGame();
  T.reset();
  T.slots = [null, null, null, null, null];
  T.slots[0] = { color: 'red', kind: 'normal', x: 0, y: 0 };
  T.slots[1] = { color: 'red', kind: 'normal', x: 0, y: 0 };
  T.slots[2] = { color: 'blue', kind: 'rainbow', x: 0, y: 0 };
  T.merging = null;
  T.checkMerge();
  assert.ok(T.merging, 'rainbow joker triggered merge');
  assert.equal(T.merging.color, 'red');
});

test('merge: 2 ίδιων ΔΕΝ κάνουν merge', () => {
  const T = loadGame();
  T.reset();
  T.slots = [null, null, null, null, null];
  T.slots[0] = { color: 'blue', kind: 'normal', x: 0, y: 0 };
  T.slots[1] = { color: 'blue', kind: 'normal', x: 0, y: 0 };
  T.merging = null;
  T.checkMerge();
  assert.equal(T.merging, null);
});

test('combo multiplier: x1, x1.5, x2, x3 (max)', () => {
  const T = loadGame();
  T.combo = 0; assert.equal(T.comboMult(), 1);
  T.combo = 5; assert.equal(T.comboMult(), 1.5);
  T.combo = 10; assert.equal(T.comboMult(), 2);
  T.combo = 15; assert.equal(T.comboMult(), 3);
  T.combo = 99; assert.equal(T.comboMult(), 3);
});

test('seeded RNG: ίδιο seed → ίδια ακολουθία (daily determinism)', () => {
  const T = loadGame();
  // ίδιο seed → ίδια επιλογή modifier (daily determinism)
  T.stage = 2;
  T.seedRNG(777); const m1 = T.pickMod(2);
  T.seedRNG(777); const m2 = T.pickMod(2);
  assert.equal(m1 && m1.id, m2 && m2.id);
});

test('pickMod: stage 1 → μόνο mild modifiers', () => {
  const T = loadGame();
  for (let i = 0; i < 50; i++) {
    T.seedRNG(i);
    const m = T.pickMod(1);
    assert.ok(['golden', 'swarm', 'blackout'].includes(m.id), 'stage1 mild only: ' + m.id);
  }
});

test('lbScore: stage*100000 + secs', () => {
  const T = loadGame();
  assert.equal(T.lbScore(3, 87), 300087);
  assert.equal(T.lbScore(1, 0), 100000);
});

test('perks: 12 perks, roll 3 distinct, apply & count', () => {
  const T = loadGame();
  assert.equal(T.PERKS.length >= 12, true);
  T.seedRNG(9);
  const picks = T.rollPerks();
  assert.equal(picks.length, 3);
  assert.equal(new Set(picks.map(p => p.id)).size, 3);
  T.runPerks = {};
  T.applyPerk(picks[0]);
  assert.equal(T.perkCount(picks[0].id), 1);
});
