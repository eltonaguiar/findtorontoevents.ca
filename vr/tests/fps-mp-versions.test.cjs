/**
 * Checks that the Classic, Parallel MP v2 and Mobile FPS Arena pages all
 * share the same multiplayer server + MP fixes, that the version picker links
 * exist, and that one server instance can host v1 and v2 rooms simultaneously.
 *
 * Run: NODE_PATH=vr/server/node_modules node vr/tests/fps-mp-versions.test.cjs
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { io } = require('socket.io-client');
const FPSGameServer = require('../server/fps-server.js');

const ROOT = path.join(__dirname, '..', '..');
const ARENA = path.join(__dirname, '..', 'game-arena');
const pages = {
  classic: fs.readFileSync(path.join(ARENA, 'fps-arena.html'), 'utf8'),
  parallel: fs.readFileSync(path.join(ARENA, 'fps-arena-parallel.html'), 'utf8'),
  mobile: fs.readFileSync(path.join(ARENA, 'fps-arena-mobile.html'), 'utf8'),
};
const workflow = fs.readFileSync(
  path.join(ROOT, '.github', 'workflows', 'deploy-competition-to-site.yml'), 'utf8');

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log('PASS', name); }
  catch (e) { results.push(['FAIL', name, e]); console.log('FAIL', name, e && e.stack || e); }
}

async function main() {
  await test('all 3 pages use the Render origin (mobile is no longer stuck on hostname:3003)', () => {
    for (const [name, html] of Object.entries(pages)) {
      assert(html.includes("var MP_SERVER_ORIGIN = 'https://fps-server-5t1x.onrender.com';"), `${name}: Render origin`);
      assert(html.includes('function mpServerOriginOverride()'), `${name}: ?mp_server override`);
      assert(html.includes("new URLSearchParams(location.search).get('mp_server')"), `${name}: reads ?mp_server`);
      assert(html.includes("mpHttpBase() + '/api/fps/rooms'"), `${name}: room list uses mpHttpBase`);
      assert(html.includes("mpHttpBase() + '/api/fps/rooms/' + MP.roomId"), `${name}: room refresh uses mpHttpBase`);
      assert(html.includes('serverUrl: mpWsUrl()'), `${name}: socket uses mpWsUrl`);
    }
    assert(!pages.mobile.includes("window.location.hostname + ':3003/api/fps/rooms'"),
      'mobile still has a hard-coded hostname:3003 REST URL');
    assert(!pages.mobile.includes("+ window.location.hostname + ':3003',"),
      'mobile still has a hard-coded hostname:3003 socket URL');
  });

  await test('all 3 pages include the parallel MP fixes', () => {
    for (const [name, html] of Object.entries(pages)) {
      assert(html.includes('padding: 16px 32px; z-index: 2000;'), `${name}: toast z-index 2000`);
      assert(html.includes('reconnect_failed'), `${name}: reconnect_failed handling`);
      assert(html.includes('reconnectionAttempts: 8'), `${name}: reconnect attempts 8`);
      assert(html.includes('MP.pendingCreate = false'), `${name}: pendingCreate cleanup`);
      assert(html.includes('function clearSoloEntitiesForMp()'), `${name}: clearSoloEntitiesForMp`);
      assert(html.includes("if (MP._startingGame) return;"), `${name}: start debounce`);
      assert(html.includes('if (MP._startSentAt && Date.now() - MP._startSentAt < 1500) return;'), `${name}: start button debounce`);
      assert(html.includes('1 - Math.exp(-25 * dt)'), `${name}: remote smoothing`);
      assert(html.includes('rp.velX = vx; rp.velZ = vz;'), `${name}: remote velocity extrapolation`);
      assert(html.includes('intersectObjects(arenaObjects, false)'), `${name}: wall occlusion`);
      assert(html.includes('AudioSys.playHeadshot()'), `${name}: hit/headshot audio`);
      assert(html.includes('botAiVersion: 2'), `${name}: requests bot AI v2`);
      assert(html.includes('45000'), `${name}: 45s cold-start probe`);
      assert(!html.includes('lerp(rp.targetPos, 1 - Math.exp(-20 * dt))'), `${name}: old smoothing removed`);
      assert(!html.includes('var hitDist = Infinity;'), `${name}: old infinite hit distance removed`);
    }
  });

  await test('all 3 pages show the player what version is loading', () => {
    for (const [name, html] of Object.entries(pages)) {
      assert(html.includes('id="age-version-line"'), `${name}: age gate version line`);
      assert(html.includes('id="loading-version-line"'), `${name}: loading screen version line`);
      assert(html.includes('id="lobby-version-line"'), `${name}: lobby version line`);
      assert(html.includes('id="version-badge"'), `${name}: in-game version badge`);
      assert(html.includes('function gameVersionInfo()'), `${name}: gameVersionInfo`);
      assert(html.includes('function updateVersionInfo()'), `${name}: updateVersionInfo`);
      assert(html.includes('__lastServerBotAiVersion(data);'), `${name}: hooks room_created/room_joined`);
      assert(html.includes("var GAME_UI_VERSION = 'v2.1';"), `${name}: UI version`);
      assert(html.includes("var GAME_BUILD_COMMIT = '6bb6936';"), `${name}: build commit`);
      assert(html.includes('You are loading: <b>'), `${name}: player-facing wording`);
      assert(html.includes("mpHttpBase().replace(/^https?:\\/\\//, '')"), `${name}: shows server host`);
    }
    assert(pages.classic.includes("var GAME_VARIANT = 'Classic';"));
    assert(pages.parallel.includes("var GAME_VARIANT = 'Parallel MP Test v2';"));
    assert(pages.mobile.includes("var GAME_VARIANT = 'Mobile';"));
  });

  await test('mobile preserves touch controls and synthetic fire', () => {
    assert(pages.mobile.includes('<script src="mobile-controls.js"></script>'), 'mobile controls script');
    assert(pages.mobile.includes('window.__touchLook = true;'), 'touch look gate');
    assert(pages.mobile.includes('if (e.button === 0 && e.isTrusted && !document.pointerLockElement) return;'),
      'mobile pointer-lock guard must not block synthetic touch fire');
    assert(!pages.mobile.includes('Click to aim'), 'mobile should not show the desktop Click to aim hint');
    assert(pages.mobile.includes('function loginBypassActive()'), 'mobile age gate login bypass');
  });

  await test('all 3 age gates link the versions (version picker)', () => {
    for (const [name, html] of Object.entries(pages)) {
      const gate = html.slice(html.indexOf('id="age-gate"'), html.indexOf('id="loading-screen"'));
      assert(gate.includes('href="fps-arena.html"'), `${name}: link to classic`);
      assert(gate.includes('href="fps-arena-parallel.html"'), `${name}: link to parallel`);
      assert(gate.includes('href="fps-arena-mobile.html"'), `${name}: link to mobile`);
      assert(gate.includes('Versions:'), `${name}: Versions label`);
    }
    assert(pages.classic.includes('<title>FPS Arena - 18+ | Game Arena | Toronto Events</title>'));
    assert(pages.parallel.includes('FPS Arena Parallel Test v2'));
    assert(pages.mobile.includes('<title>FPS Arena Mobile - 18+ | Game Arena | Toronto Events</title>'));
  });

  await test('fps-v5 page, game-arena hub and mobile index list both versions', () => {
    const fpsv5 = fs.readFileSync(path.join(ARENA, 'fps-v5', 'index.html'), 'utf8');
    assert(fpsv5.includes('href="../fps-arena-parallel.html"'));
    assert(fpsv5.includes('href="../fps-arena-mobile.html"'));
    assert(fpsv5.includes('href="../fps-arena.html"'));
    const hub = fs.readFileSync(path.join(ARENA, 'index.html'), 'utf8');
    assert(hub.includes("{ name: 'FPS Arena Parallel MP Test v2', url: '/vr/game-arena/fps-arena-parallel.html' }"));
    assert(hub.includes("{ name: 'FPS Arena Mobile', url: '/vr/game-arena/fps-arena-mobile.html' }"));
    const mobIndex = fs.readFileSync(path.join(ROOT, 'vr', 'mobile-index.html'), 'utf8');
    assert(mobIndex.includes('/vr/game-arena/fps-arena-parallel.html'));
    assert(mobIndex.includes('/vr/game-arena/fps-arena-mobile.html'));
  });

  await test('deploy workflow uploads all edited pages', () => {
    for (const p of [
      "'vr/game-arena/fps-arena.html'", "'vr/game-arena/fps-arena-parallel.html'",
      "'vr/game-arena/fps-arena-mobile.html'", "'vr/game-arena/index.html'",
      "'vr/mobile-index.html'", "'vr/game-arena/fps-v5/index.html'",
    ]) assert(workflow.includes(p), `paths trigger missing ${p}`);
    for (const line of [
      'put vr/game-arena/index.html', 'put vr/mobile-index.html',
      'put vr/game-arena/fps-arena.html', 'put vr/game-arena/fps-arena-parallel.html',
      'put vr/game-arena/fps-arena-mobile.html', 'put vr/game-arena/fps-v5/index.html',
    ]) assert(workflow.includes(line), `upload missing ${line}`);
  });

  await test('one server hosts v1 (classic) and v2 (parallel) rooms simultaneously', async () => {
    const s = new FPSGameServer({ port: 0, corsOrigin: '*' });
    await s.init();
    await new Promise(r => s.server.listen(0, r));
    const base = `http://127.0.0.1:${s.server.address().port}`;
    const c1 = io(base, { transports: ['websocket'], reconnection: false });
    const c2 = io(base, { transports: ['websocket'], reconnection: false });
    try {
      await Promise.all([
        new Promise((res, rej) => { c1.on('connect', res); c1.on('connect_error', rej); }),
        new Promise((res, rej) => { c2.on('connect', res); c2.on('connect_error', rej); }),
      ]);
      const p1 = new Promise((res, rej) => { c1.once('room_created', res); c1.once('error', rej); });
      const p2 = new Promise((res, rej) => { c2.once('room_created', res); c2.once('error', rej); });
      c1.emit('create_room', { userId: 0, userName: 'ClassicGuest', totalXP: 0, options: { botCount: 2, difficulty: 'normal', maxPlayers: 8 } });
      c2.emit('create_room', { userId: 0, userName: 'ParallelGuest', totalXP: 0, options: { botCount: 2, difficulty: 'normal', maxPlayers: 8, botAiVersion: 2 } });
      const [r1, r2] = await Promise.all([p1, p2]);
      assert(r1.roomId && r2.roomId);
      assert.notStrictEqual(r1.roomId, r2.roomId);
      assert.strictEqual(s.rooms.get(r1.roomId).botAiVersion, 1, 'classic room should use v1 AI');
      assert.strictEqual(s.rooms.get(r2.roomId).botAiVersion, 2, 'parallel room should use v2 AI');
      assert.strictEqual(s.rooms.get(r1.roomId).botAiVersion, r1.room.botAiVersion, 'room_created reports actual AI version (v1)');
      assert.strictEqual(s.rooms.get(r2.roomId).botAiVersion, r2.room.botAiVersion, 'room_created reports actual AI version (v2)');
      const resp = await fetch(base + '/api/fps/rooms');
      const data = await resp.json();
      assert.strictEqual(data.rooms.length, 2, 'room list should show both rooms');
      console.log('  [metrics] rooms=' + data.rooms.length + ' aiVersions=' +
        data.rooms.map(r => s.rooms.get(r.id).botAiVersion).sort().join(','));
    } finally {
      c1.disconnect(); c2.disconnect();
      await s.stop();
    }
  });

  const failed = results.filter(r => r[0] === 'FAIL');
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
