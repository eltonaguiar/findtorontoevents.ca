/**
 * Unit + integration tests for the FPS Arena parallel MP patch.
 * Run: NODE_PATH=<node_modules with express socket.io cors uuid socket.io-client> node vr/tests/fps-mp-parallel.test.cjs
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { io } = require('socket.io-client');
const FPSGameServer = require('../server/fps-server.js');

const CLIENT = path.join(__dirname, '..', 'game-arena', 'fps-arena-parallel.html');
const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log('PASS', name); }
  catch (e) { results.push(['FAIL', name, e]); console.log('FAIL', name, e && e.stack || e); }
}
function makeBotServerRoom(version, humanX, humanZ) {
  const s = new FPSGameServer({ port: 0 });
  const room = s.createRoom('r1', 'host', 'Host', { botCount: 1, difficulty: 'normal', botAiVersion: version });
  const spawn = { x: 0, y: 1.7, z: 0 };
  const human = s.createPlayerState('p_human', 'host', 'Host', 1, 0);
  human.position = { x: humanX, y: 1.7, z: humanZ };
  room.players.set(human.id, human);
  const bot = s.createBotState(0);
  bot.position = { x: 0, y: 0, z: 0 };
  bot.moveDir = { x: 1, z: 0 };
  bot.changeDirTimer = 999;
  bot.fireTimer = 999;
  room.bots.push(bot);
  return { s, room, bot };
}

async function main() {
  await test('client static: guest/UI/cleanup/smoothing/wall patches present', () => {
    const h = fs.readFileSync(CLIENT, 'utf8');
    assert(h.includes('FPS Arena Parallel Test v2'));
    assert(h.includes('padding: 16px 32px; z-index: 2000;'), 'toast z-index above lobby');
    assert(h.includes('botAiVersion: 2'), 'parallel client requests fast bot AI v2');
    assert(h.includes('clearSoloEntitiesForMp'), 'solo entities cleared in MP');
    assert(h.includes('1 - Math.exp(-25 * dt)'), 'shorter interpolation smoothing');
    assert(h.includes('rp.velX = vx; rp.velZ = vz;'), 'velocity extrapolation present');
    assert(h.includes('intersectObjects(arenaObjects, false)'), 'MP wall occlusion');
    assert(h.includes('AudioSys.playHeadshot()'), 'MP hit feedback');
    assert(h.includes('mp-status\').style.display = \'none\''), 'leave cleanup hides MP HUD');
    assert(!h.includes('lerp(rp.targetPos, 1 - Math.exp(-20 * dt))'), 'old 20Hz smoothing replaced');
    assert(!h.includes('var hitDist = Infinity;'), 'old infinite wall-ignoring hit distance removed');
  });

  await test('server unit: v2 bot chase speed ~1.43x v1 at range (normal)', () => {
    const a = makeBotServerRoom(1, 20, 0);
    a.s.updateBots(a.room, 1.0);
    const v1dx = a.bot.position.x;
    const b = makeBotServerRoom(2, 20, 0);
    b.s.updateBots(b.room, 1.0);
    const v2dx = b.bot.position.x;
    assert(Math.abs(v1dx - 4) < 1e-6, `v1 expected 4, got ${v1dx}`);
    assert(Math.abs(v2dx - 5.72) < 1e-6, `v2 expected 5.72 (5.2*1.1), got ${v2dx}`);
    assert(v2dx / v1dx > 1.4, `speed ratio expected >1.4, got ${v2dx / v1dx}`);
  });

  await test('server unit: v2 close combat boost = 1.2x, hard/insane map', () => {
    const b = makeBotServerRoom(2, 8, 0);
    b.s.updateBots(b.room, 1.0);
    assert(Math.abs(b.bot.position.x - 6.24) < 1e-6, `contact expected 6.24, got ${b.bot.position.x}`);
    const h = makeBotServerRoom(2, 30, 0);
    h.room.difficulty = 'hard';
    h.s.updateBots(h.room, 1.0);
    assert(Math.abs(h.bot.position.x - 7.15) < 1e-6, `hard chase expected 7.15, got ${h.bot.position.x}`);
    const ins = makeBotServerRoom(2, 30, 0);
    ins.room.difficulty = 'insane';
    ins.s.updateBots(ins.room, 1.0);
    assert(Math.abs(ins.bot.position.x - 8.8) < 1e-6, `insane chase expected 8.8, got ${ins.bot.position.x}`);
  });

  await test('server unit: v2 retargets/reorients and clamps arena; dead bot frozen', () => {
    const b = makeBotServerRoom(2, 30, 0);
    const dirBefore = b.bot.rotation.y;
    b.bot.changeDirTimer = 0;
    b.s.updateBots(b.room, 0.5);
    assert(b.bot.targetId === 'p_human', 'v2 should target nearest human');
    assert(b.bot.rotation.y !== dirBefore || b.bot.position.x !== 0, 'v2 should move/turn toward target');
    b.bot.position.x = 50; b.bot.position.z = 50; b.bot.moveDir = {x:1,z:1}; b.bot.changeDirTimer=999;
    b.s.updateBots(b.room, 0.5);
    assert(b.bot.position.x <= 39 && b.bot.position.z <= 39, 'v2 arena clamp');
    b.bot.alive = false; const deadX = b.bot.position.x;
    b.s.updateBots(b.room, 1.0);
    assert(b.bot.position.x === deadX, 'dead bot must not move');
  });

  await test('server integration: guest create + v2 room + match snapshots + bot speed + human relay', async () => {
    const s = new FPSGameServer({ port: 0, corsOrigin: '*' });
    await s.init();
    await new Promise(r => s.server.listen(0, r));
    const port = s.server.address().port;
    const base = `http://127.0.0.1:${port}`;
    const c1 = io(base, { transports: ['websocket'], reconnection: false });
    const c2 = io(base, { transports: ['websocket'], reconnection: false });
    try {
      await Promise.all([
        new Promise((res, rej) => { c1.on('connect', res); c1.on('connect_error', rej); }),
        new Promise((res, rej) => { c2.on('connect', res); c2.on('connect_error', rej); })
      ]);
      const roomP = new Promise((res, rej) => { c1.once('room_created', res); c1.once('error', d => rej(new Error('create: ' + JSON.stringify(d)))); });
      c1.emit('create_room', { userId: 0, userName: 'GuestHost', totalXP: 0, options: { botCount: 2, difficulty: 'normal', maxPlayers: 8, botAiVersion: 2 } });
      const created = await roomP;
      assert(created.roomId, 'guest create_room must return roomId');
      const serverRoom = s.rooms.get(created.roomId);
      assert(serverRoom.botAiVersion === 2, 'room should use botAiVersion 2');
      const jP = new Promise((res, rej) => { c2.once('room_joined', res); c2.once('error', d => rej(new Error('join: ' + JSON.stringify(d)))); });
      c2.emit('join_room', { roomId: created.roomId, userId: 0, userName: 'GuestJoiner', totalXP: 0 });
      const joined = await jP;
      assert(joined.playerId, 'guest join works');

      const states = [];
      c1.on('game_state', d => states.push({ t: Date.now(), d }));
      let started = false;
      const startP = new Promise((res, rej) => { c1.once('match_started', d => { started = true; res(d); }); c1.once('error', rej); });
      c1.emit('start_match');
      const startedData = await startP;
      assert(started, 'match_started received');
      // start moving second human at 20Hz from its server spawn
      const jStart = startedData.players.find(p => p.name === 'GuestJoiner');
      const startPos = jStart.position;
      const t0 = Date.now();
      const intv = setInterval(() => {
        const dt = (Date.now() - t0) / 1000;
        c2.emit('player_update', { position: { x: startPos.x + Math.min(5 * dt, 10), y: 0, z: startPos.z }, rotation: { x: 0, y: 0 }, weapon: 'assault' });
      }, 50);
      await new Promise(r => setTimeout(r, 2500));
      clearInterval(intv);
      assert(states.length >= 30, `expected >=30 snapshots, got ${states.length}`);
      const first = states[0].d, last = states[states.length - 1].d;
      const bot0 = first.players.find(p => p.isBot), bot0Last = last.players.find(p => p.id === bot0.id);
      const dist = Math.hypot(bot0Last.position.x - bot0.position.x, bot0Last.position.z - bot0.position.z);
      const botPath = s.rooms.get(created.roomId) ? 1 : 1;
      assert(dist > 0.5, `bots should move (>0.5 units), got ${dist}`);
      const h2first = first.players.find(p => p.name === 'GuestJoiner');
      const h2last = last.players.find(p => p.name === 'GuestJoiner');
      assert(h2last.position.x > h2first.position.x + 0.5, `human relay should move x: ${h2first.position.x} -> ${h2last.position.x}`);
      const dtStates = states.slice(1).map((x, i) => x.t - states[i].t);
      const avgInt = dtStates.reduce((a, b) => a + b, 0) / dtStates.length;
      console.log(`  [metrics] snapshots=${states.length} avgInterval=${avgInt.toFixed(1)}ms botDisplacement=${dist.toFixed(2)} humanDx=${(h2last.position.x - h2first.position.x).toFixed(2)} payload=${JSON.stringify(last).length}B`);
      assert(avgInt > 35 && avgInt < 80, `tick interval expected ~50ms, got ${avgInt}`);
    } finally {
      c1.disconnect(); c2.disconnect();
      await s.stop();
    }
  });

  await test('server integration: default room stays v1 (live compatibility)', async () => {
    const s = new FPSGameServer({ port: 0, corsOrigin: '*' });
    await s.init();
    await new Promise(r => s.server.listen(0, r));
    const port = s.server.address().port;
    const c = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false });
    try {
      await new Promise((res, rej) => { c.on('connect', res); c.on('connect_error', rej); });
      const p = new Promise((res, rej) => { c.once('room_created', res); c.once('error', rej); });
      c.emit('create_room', { userId: 0, userName: 'Guest', totalXP: 0, options: { botCount: 1, difficulty: 'normal', maxPlayers: 8 } });
      const created = await p;
      assert(s.rooms.get(created.roomId).botAiVersion === 1, 'default room must keep v1 AI');
    } finally { c.disconnect(); await s.stop(); }
  });

  const failed = results.filter(r => r[0] === 'FAIL');
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
}
main().catch(e => { console.error(e); process.exit(1); });
