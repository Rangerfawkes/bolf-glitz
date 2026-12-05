'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGame } = require('./helpers/game.cjs');
const { player, room, finishHole, sync } = require('./helpers/multiplayer.cjs');
const clone = value => JSON.parse(JSON.stringify(value));
const progress = game => clone({
  matches: game.t.Save.matches, wins: game.t.Save.wins, trophies: game.t.Save.trophies,
  xp: game.t.Save.xp, level: game.t.Save.level, pts: game.t.Save.pts,
  holes: game.t.Save.holes, holeWins: game.t.Save.holeWins,
});

test('Start stays disabled until connected and always includes the host without a presence echo', async () => {
  const game = createGame({ session: { 'bolf.id': 'host' }, expose: ['goOnline', 'hostStartMatch', 'showScreen'] });
  let resolveConnection;
  const transport = {
    on() {}, onPeers() {}, leave() {}, send() {}, track: () => Promise.resolve(),
    connect: () => new Promise(resolve => { resolveConnection = resolve; }),
  };
  game.ctx.BolfNet.open = () => transport;
  game.t.showScreen('online');
  game.ctx.document.getElementById('oName').value = 'Host';
  const connecting = game.t.goOnline('host', 'TEST');
  assert.equal(game.t.Online.ready, false);
  assert.equal(game.el.get('oGo').disabled, true);
  game.t.hostStartMatch();
  assert.equal(game.t.Online.started, false);
  assert.equal(game.t.G.mode, 'menu');
  resolveConnection();
  await connecting;
  assert.equal(game.el.get('oGo').disabled, false);
  game.t.hostStartMatch();
  assert.equal(game.t.G.me, 0);
  assert.equal(game.t.G.roster[0].id, 'host');
  assert.equal(game.t.G.roster.filter(r => r.bot).length, 3);
});

test('one sync recovers several missed holes after the host has advanced, without rolling back', async () => {
  const { network, host, guest } = await room(20);
  network.drop(message => message.t === 'ev');
  finishHole(host, 1);
  const firstHole = clone(host.t.matchInfo());
  host.t.advance();
  finishHole(host, 0);
  host.t.advance();
  network.flush();
  assert.equal(guest.t.Save.holes, 0);
  network.drop(() => false);
  sync(host, network);
  assert.equal(guest.t.Save.holes, 2);
  assert.equal(guest.t.Save.holeWins, 1);
  assert.equal(guest.t.G.match.hole, 2);
  assert.equal(guest.t.Online.hid, 2);
  assert.equal(guest.t.G.overlay, null);
  const world = guest.t.G.world, recorded = progress(guest);
  host.t.Online.room.send('sync', firstHole);
  network.flush();
  sync(host, network);
  assert.equal(guest.t.G.world, world);
  assert.equal(guest.t.G.match.hole, 2);
  assert.equal(guest.t.G.overlay, null);
  assert.deepEqual(progress(guest), recorded);
});

test('delayed packets from a previous match cannot replace a rematch or apply its commands', async () => {
  const { network, host, guest } = await room();
  const oldPlaying = clone(host.t.matchInfo());
  const oldSnapshot = clone(host.t.G.world.snapshot());
  finishHole(host);
  const oldHole = clone(host.t.matchInfo());
  host.t.advance();
  network.flush();
  const oldFinal = clone(host.t.matchInfo());
  host.t.hostStartMatch();
  network.flush();
  const current = guest.t.G.match, world = guest.t.G.world, recorded = progress(guest);
  for (const [event, payload] of [['start', oldPlaying], ['next', oldPlaying], ['hole', oldHole], ['final', oldFinal], ['sync', oldFinal]]) {
    host.t.Online.room.send(event, payload);
  }
  host.t.Online.room.send('snap', { mid: oldPlaying.mid, h: 0, s: oldSnapshot });
  host.t.Online.room.send('act', { mid: oldPlaying.mid, h: 0, t: 0, c: { type: 'shot', pid: 1, seq: 1, vx: 300, vy: -200 } });
  guest.t.Online.room.send('cmd', { mid: oldPlaying.mid, h: 0, from: 'guest', type: 'shot', pid: 1, seq: 1, vx: 300, vy: -200, x: 0, y: 0 });
  network.flush();
  assert.equal(guest.t.G.match, current);
  assert.equal(guest.t.G.world, world);
  assert.equal(guest.t.G.overlay, null);
  assert.deepEqual(progress(guest), recorded);
  assert.equal(host.t.Online.inbox.length, 0);
});

test('a guest recovers final results even when the host already has the locker open', async () => {
  const { network, host, guest } = await room();
  finishHole(host);
  network.flush();
  network.drop(message => message.t === 'ev' && message.ev === 'final');
  host.t.advance();
  network.flush();
  assert.equal(guest.t.G.overlay, 'holeRes');
  host.el.get('bRLocker').click();
  assert.equal(host.t.G.overlay, 'look');
  assert.equal(host.t.matchInfo().phase, 'final');
  network.drop(() => false);
  sync(host, network);
  assert.equal(guest.t.G.overlay, 'results');
  assert.equal(guest.t.Save.matches, 1);
  assert.ok(Number.isFinite(guest.t.Save.xp));
});

test('invalid final scores are ignored before they can corrupt a returning player', async () => {
  const { network, host, guest } = await room();
  guest.t.leaveOnline();
  network.flush();
  finishHole(host);
  host.t.advance();
  network.flush();
  const returning = player(network, 'guest', Object.fromEntries(guest.storage));
  await returning.t.goOnline('guest', 'TEST');
  network.flush();
  const invalid = clone(host.t.matchInfo());
  invalid.points[1] = null;
  host.t.Online.room.send('sync', invalid);
  network.flush();
  assert.equal(returning.t.Online.started, false);
  assert.equal(returning.t.Save.matches, 0);
  assert.ok(Number.isFinite(returning.t.Save.xp));
  sync(host, network);
  assert.equal(returning.t.Save.matches, 1);
});

test('legacy and malformed saves migrate to finite progress and validated reward receipts', () => {
  const legacy = createGame({ saved: { 'teerush.v2': JSON.stringify({ xp: 31, matches: 2 }) } });
  assert.equal(legacy.t.Save.xp, 31);
  assert.deepEqual(clone(legacy.t.Save.receipts), []);
  const malformed = createGame({ saved: { 'teerush.v2': JSON.stringify({ xp: null, receipts: null, trophies: -8 }) } });
  assert.equal(malformed.t.Save.xp, 0);
  assert.equal(malformed.t.Save.trophies, 0);
  assert.deepEqual(clone(malformed.t.Save.receipts), []);
  const saved = { receipts: [
    null, { id: '__proto__', holes: [1] },
    { id: 'match-1', holes: [0, 0, -1, null, 2], final: { gain: 72, delta: 12, place: 2, ups: 0, fresh: ['grenade', 'bogus'], gained: ['Wizard'] } },
    { id: 'match-1', holes: [3], final: null },
    { id: 'match-2', holes: [], final: { gain: null, delta: 12, place: 2 } },
  ] };
  const migrated = createGame({ saved: { 'teerush.v2': JSON.stringify(saved) } });
  assert.deepEqual(clone(migrated.t.Save.receipts), [
    { id: 'match-1', holes: [0, 2], final: { gain: 72, delta: 12, place: 2, ups: 0, fresh: ['grenade'], gained: ['Wizard'] } },
    { id: 'match-2', holes: [], final: null },
  ]);
});

test('offline hole and match results also record progress only once', () => {
  const game = createGame();
  game.t.S.CFG.TARGET = 3;
  game.t.startMatch();
  finishHole(game, 0);
  const holeProgress = progress(game);
  game.t.showHoleResult();
  assert.deepEqual(progress(game), holeProgress);
  assert.equal(game.t.Save.holes, 1);
  game.t.advance();
  const matchProgress = progress(game);
  game.t.showFinal();
  assert.deepEqual(progress(game), matchProgress);
  assert.equal(game.t.Save.matches, 1);
  assert.equal(game.t.Save.wins, 1);
});

test('Supabase re-subscription announces the latest profile, not the original join snapshot', async () => {
  let subscriber;
  const tracked = [];
  const channel = {
    state: 'joined', on() { return this; }, presenceState: () => ({}),
    subscribe(callback) { subscriber = callback; return this; },
    track(meta) { tracked.push(clone(meta)); return Promise.resolve(); },
  };
  const game = createGame({ globals: { supabase: { createClient: () => ({ channel: () => channel }) } } });
  const transport = game.ctx.BolfNet.open('TEST', 'guest');
  const connecting = transport.connect({ id: 'guest', stats: { power: 1 } });
  await subscriber('SUBSCRIBED');
  await connecting;
  await transport.track({ id: 'guest', stats: { power: 2 } });
  await subscriber('SUBSCRIBED');
  assert.equal(tracked.at(-1).stats.power, 2);
});

test('an old protocol version produces a refresh message even with an old payload schema', () => {
  const game = createGame({ expose: ['guestSync', 'showScreen'] });
  game.t.Online.role = 'guest';
  game.t.showScreen('online');
  game.t.guestSync({ ver: '8960566e23', roster: [] });
  assert.match(game.el.get('oMsg').textContent, /different version/);
});
