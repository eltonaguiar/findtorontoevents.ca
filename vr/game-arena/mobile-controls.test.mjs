/**
 * Unit tests for mobile-controls.js - run with:
 *   node --test vr/game-arena/mobile-controls.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const MC = require('./mobile-controls.js');

test('joystick dead zone yields no movement', () => {
  assert.deepEqual(MC.joystickToMove(2, 3, 60), { forward: 0, strafe: 0 });
  assert.deepEqual(MC.joystickToMove(0, 0, 60), { forward: 0, strafe: 0 });
});

test('pushing the stick up moves forward, down moves backward', () => {
  const up = MC.joystickToMove(0, -60, 60);
  assert.equal(up.forward, 1);
  assert.equal(up.strafe, 0);
  const down = MC.joystickToMove(0, 60, 60);
  assert.equal(down.forward, -1);
});

test('right is strafe-right, left is strafe-left', () => {
  assert.equal(MC.joystickToMove(60, 0, 60).strafe, 1);
  assert.equal(MC.joystickToMove(-60, 0, 60).strafe, -1);
});

test('diagonal is clamped to the unit circle', () => {
  const d = MC.joystickToMove(60, -60, 60);
  const m = Math.hypot(d.forward, d.strafe);
  assert.ok(m <= 1.0001, `magnitude ${m} exceeds 1`);
  assert.ok(d.forward > 0.6 && d.strafe > 0.6);
});

test('a huge displacement is clamped, not amplified', () => {
  const d = MC.joystickToMove(600, 0, 60);
  assert.equal(d.strafe, 1);
});

test('sub-pixel finger jitter is ignored by the look dead zone', () => {
  assert.deepEqual(MC.touchToLook(1, -1, 0.0035), { yaw: 0, pitch: 0 });
  assert.notEqual(MC.touchToLook(3, 0, 0.0035).yaw, 0);
});

test('look drag: rightward drag turns right (negative yaw), pitch clamps', () => {
  const r = MC.touchToLook(100, 0, 0.0035);
  assert.ok(r.yaw < 0);
  assert.equal(r.pitch, 0);
  const down = MC.touchToLook(0, 1000, 0.0035, 0);
  assert.ok(Math.abs(0 + down.pitch) <= 1.4835 + 1e-9, 'pitch must clamp at maxPitch');
  const up = MC.touchToLook(0, -1000, 0.0035, 0);
  assert.ok(Math.abs(up.pitch) <= 1.4835 + 1e-9);
});

test('pitch clamp accounts for the current pitch, not just the delta', () => {
  const near = MC.touchToLook(0, -1000, 0.0035, 1.4); // already near +max
  assert.ok(1.4 + near.pitch <= 1.4835 + 1e-9);
});

test('axes map to the keyboard codes the PC build listens for', () => {
  assert.deepEqual(MC.moveToKeyCodes({ forward: 1, strafe: 0 }), ['KeyW']);
  assert.deepEqual(MC.moveToKeyCodes({ forward: -1, strafe: -1 }), ['KeyS', 'KeyA']);
  assert.deepEqual(MC.moveToKeyCodes({ forward: 0.1, strafe: 0.1 }), []);
});

test('every advertised button maps to a real action', () => {
  for (const name of Object.keys(MC.BUTTONS)) {
    const a = MC.buttonAction(name);
    assert.ok(a && (a.kind === 'key' || a.kind === 'mouse'), `button ${name} unmapped`);
  }
  assert.equal(MC.buttonAction('nope'), null);
});

test('touch detection reads maxTouchPoints, then the UA', () => {
  assert.equal(MC.isTouchDevice({ maxTouchPoints: 5, userAgent: '' }), true);
  assert.equal(MC.isTouchDevice({ maxTouchPoints: 0, userAgent: 'Mozilla/5.0 (Windows NT 10.0)' }), false);
  assert.equal(MC.isTouchDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' }), true);
});
