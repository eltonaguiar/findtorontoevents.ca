/**
 * Mobile (touch) controls for the FPS Arena forks.
 *
 * Pure mapping functions, no DOM access - so they run under node:test
 * (see mobile-controls.test.mjs) as well as in the browser.
 *
 * In the browser the page wires these to real touch events and replays the
 * results as ordinary KeyboardEvent / mouse events, so the game's existing
 * PC input pipeline does all the work and the game logic needs no change.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MobileControls = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * Stick displacement (dx, dy in pixels, y down) -> movement axes.
   * Returns { forward, strafe } each in [-1, 1], clamped to the unit circle,
   * with a dead zone so a resting thumb does not drift.
   */
  function joystickToMove(dx, dy, radius, deadZone) {
    deadZone = (deadZone === undefined) ? 0.15 : deadZone;
    radius = radius || 60;
    var mag = Math.sqrt(dx * dx + dy * dy) / radius;
    if (mag <= deadZone) return { forward: 0, strafe: 0 };
    var scale = Math.min(mag, 1) / (mag * radius) ;
    // screen y is down: pushing up (negative dy) is forward
    var forward = -dy * scale;
    var strafe = dx * scale;
    var m = Math.sqrt(forward * forward + strafe * strafe);
    if (m > 1) { forward /= m; strafe /= m; }
    return { forward: round3(forward), strafe: round3(strafe) };
  }

  /**
   * Look-drag delta (dx, dy in pixels) -> yaw/pitch deltas in radians,
   * with the pitch clamped to +-maxPitch (default ~85 degrees) so the
   * camera cannot flip over.
   */
  function touchToLook(dx, dy, sensitivity, currentPitch, maxPitch) {
    // Dead zone: sub-pixel finger jitter otherwise drifts the camera forever.
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return { yaw: 0, pitch: 0 };
    sensitivity = sensitivity || 0.0035;
    maxPitch = (maxPitch === undefined) ? 1.4835 : maxPitch;
    var yaw = -dx * sensitivity;
    var pitch = -dy * sensitivity;
    if (currentPitch !== undefined && currentPitch !== null) {
      var next = currentPitch + pitch;
      if (next > maxPitch) pitch = maxPitch - currentPitch;
      if (next < -maxPitch) pitch = -maxPitch - currentPitch;
    }
    // normalize -0 so downstream comparisons (Object.is) see a plain 0
    if (yaw === 0) yaw = 0;
    if (pitch === 0) pitch = 0;
    return { yaw: yaw, pitch: pitch };
  }

  /** Movement axes -> the keyboard codes the PC build listens for. */
  function moveToKeyCodes(axes, threshold) {
    threshold = (threshold === undefined) ? 0.25 : threshold;
    var down = [];
    if (axes.forward > threshold) down.push('KeyW');
    if (axes.forward < -threshold) down.push('KeyS');
    if (axes.strafe > threshold) down.push('KeyD');
    if (axes.strafe < -threshold) down.push('KeyA');
    return down;
  }

  /** Touch buttons -> the key/mouse action each one replays. */
  var BUTTONS = {
    fire:   { kind: 'mouse', code: 'Fire' },
    ads:    { kind: 'mouse', code: 'Ads' },
    jump:   { kind: 'key', code: 'Space' },
    reload: { kind: 'key', code: 'KeyR' },
    grenade:{ kind: 'key', code: 'KeyG' },
    crouch: { kind: 'key', code: 'ControlLeft' },
    sprint: { kind: 'key', code: 'ShiftLeft' },
    weapon: { kind: 'key', code: 'KeyQ' },
    pause:  { kind: 'key', code: 'Escape' }
  };

  function buttonAction(name) {
    return BUTTONS[name] || null;
  }

  function isTouchDevice(nav) {
    nav = nav || {};
    if ('maxTouchPoints' in nav) return nav.maxTouchPoints > 0;
    return !!(nav.userAgent && /Mobi|Android|iPhone|iPad|Touch/i.test(nav.userAgent));
  }

  function round3(v) { return Math.round(v * 1000) / 1000; }

  return {
    joystickToMove: joystickToMove,
    touchToLook: touchToLook,
    moveToKeyCodes: moveToKeyCodes,
    buttonAction: buttonAction,
    isTouchDevice: isTouchDevice,
    BUTTONS: BUTTONS
  };
}));
