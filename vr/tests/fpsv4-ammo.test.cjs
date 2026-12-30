/**
 * FPSV4 ammo regression test.
 *
 * Round 1 has 6 zombies at 150 HP; the starting M1911 only carries 8 + 32
 * rounds, so a player who finishes round 1 can enter round 2 with 0/0 ammo
 * and no way to shoot. The weapons module must resupply at the round boundary.
 *
 * Runs the real fpsv4-weapons.js + fpsv4-gamemode.js in a Node VM with the
 * minimal DOM/engine stubs below.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const dir = path.join(__dirname, '..', 'game-arena', 'fpsv4');

function makeClassList() {
  const set = new Set();
  return {
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    contains: (c) => set.has(c),
  };
}

function makeElement() {
  const el = {
    style: {},
    textContent: '',
    innerHTML: '',
    classList: makeClassList(),
    offsetWidth: 400,
    width: 400,
    height: 300,
    children: [],
    querySelector: () => makeElement(),
    addEventListener: () => {},
    getContext: () => ctx2d,
  };
  return el;
}

const ctx2d = new Proxy({}, {
  get(target, prop) {
    if (prop in target) return target[prop];
    return () => {};
  },
  set(target, prop, value) { target[prop] = value; return true; },
});

class Vector3 {
  constructor(x, y, z) { this.x = x || 0; this.y = y || 0; this.z = z || 0; }
  applyQuaternion() { return this; }
  clone() { return new Vector3(this.x, this.y, this.z); }
  normalize() { return this; }
}
class Raycaster {
  constructor(origin, dir, near, far) { this.origin = origin; this.dir = dir; this.near = near; this.far = far; }
}

const elements = new Map();
const documentStub = {
  readyState: 'complete',
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, makeElement());
    return elements.get(id);
  },
  addEventListener: () => {},
  exitPointerLock: () => {},
};

const player = {
  alive: true, sprinting: false, health: 100, onGround: true,
  pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0,
  headBobTimer: 0, viewPunchX: 0, viewPunchY: 0,
};

let mouseDown = false;
let gameUpdate = null;
let now = 0;
let activeZombies = 0;

const sandbox = {
  console: { log: () => {}, warn: () => {}, error: () => {} },
  document: documentStub,
  localStorage: { getItem: () => null, setItem: () => {} },
  setTimeout: (fn) => { return 0; },
  clearTimeout: () => {},
  Math,
  Date,
  THREE: { Vector3, Raycaster },
  window: null,
};
sandbox.window = sandbox;
vm.createContext(sandbox);

function load(file) {
  const code = fs.readFileSync(path.join(dir, file), 'utf8');
  vm.runInContext(code, sandbox, { filename: file });
}

load('fpsv4-weapons.js');
sandbox.FPSV4.Engine = {
  getPlayer: () => player,
  getKeys: () => ({}),
  isMouseDown: () => mouseDown,
  isMouseRightDown: () => false,
  getCamera: () => ({ position: new Vector3(), quaternion: {} }),
  getArenaSize: () => 80,
  resetPlayer: () => {
    player.alive = true; player.health = 100;
    player.pos = { x: 0, y: 0, z: 0 };
  },
  lockPointer: () => {},
  start: (fn) => { gameUpdate = fn; },
};
sandbox.FPSV4.Audio = new Proxy({}, { get: () => () => {} });
sandbox.FPSV4.UI = new Proxy({}, { get: () => () => {} });
sandbox.FPSV4.Zombies = {
  clearAll: () => { activeZombies = 0; },
  spawn: () => { activeZombies = 0; },
  update: () => {},
  getActiveCount: () => activeZombies,
  checkHit: () => ({ hit: false, killed: false, headshot: false, zombie: null }),
};

load('fpsv4-gamemode.js');

const W = sandbox.FPSV4.Weapons;
const GM = sandbox.FPSV4.GameMode;

function step(dt, maxSeconds) {
  for (let t = 0; t < maxSeconds; t += dt) {
    gameUpdate(dt);
  }
}

function run() {
  W.init();
  GM.startGame();

  // Countdown (3.5s) -> round 1 playing.
  step(0.05, 4);
  assert.strictEqual(GM.getState(), 'playing', 'round 1 should be playing');
  assert.strictEqual(GM.getRound(), 1);
  assert.strictEqual(W.getClip(), 8);
  assert.strictEqual(W.getReserve(), 32);

  // Spend the whole starting M1911 load (8 clip + 32 reserve) during round 1.
  mouseDown = true;
  let guard = 0;
  while ((W.getClip() > 0 || W.getReserve() > 0) && guard < 2000) {
    W.update(0.5);
    guard++;
  }
  mouseDown = false;
  assert.strictEqual(W.getClip(), 0, 'round 1 firing should empty the clip');
  assert.strictEqual(W.getReserve(), 0, 'round 1 firing should empty the reserve');

  // Now let round 1 finish, intermission elapse and round 2 begin.
  guard = 0;
  while (!(GM.getRound() === 2 && GM.getState() === 'playing') && guard < 20000) {
    gameUpdate(0.05);
    guard++;
  }

  assert.strictEqual(GM.getRound(), 2, 'should reach round 2');
  assert.strictEqual(GM.getState(), 'playing', 'round 2 should be playing');
  const clip = W.getClip();
  const reserve = W.getReserve();
  console.log(`round 2 ammo: ${clip}/${reserve}`);
  assert.ok(clip > 0, `round 2 must start with ammo in the clip (got ${clip}/${reserve})`);
  assert.ok(reserve > 0, `round 2 must start with reserve ammo (got ${clip}/${reserve})`);
  assert.strictEqual(clip, 8, 'M1911 clip should be full at round 2 start');
  assert.strictEqual(reserve, 32, 'M1911 reserve should be full at round 2 start');
  assert.strictEqual(W.isReloading(), false, 'round resupply must clear a pending reload');

  // Direct resupply should also restore an owned weapon.
  W.giveWeapon(1);
  W.refillAmmo();
  assert.strictEqual(W.getClip(), 8);
  assert.strictEqual(W.getReserve(), 32);

  console.log('PASS fpsv4 round 2 resupplies ammo');
}

run();
