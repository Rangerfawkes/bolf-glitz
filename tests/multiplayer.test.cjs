'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { player, room, finishHole, sync } = require('./helpers/multiplayer.cjs');

test('real room sync preserves an open locker and applies final rewards only once', async () => {
  const { network, host, guest } = await room();
  finishHole(host);
  network.flush();
  host.t.advance();
  network.flush();
  assert.equal(guest.t.G.overlay, 'results');
  const earned = { matches: guest.t.Save.matches, wins: guest.t.Save.wins, trophies: guest.t.Save.trophies, xp: guest.t.Save.xp };
  guest.el.get('bRLocker').click();
  assert.equal(guest.t.G.overlay, 'look');
  for (let count = 0; count < 3; count++) sync(host, network);
  assert.equal(guest.t.G.overlay, 'look');
  assert.deepEqual({ matches: guest.t.Save.matches, wins: guest.t.Save.wins, trophies: guest.t.Save.trophies, xp: guest.t.Save.xp }, earned);
  host.el.get('bRLocker').click();
  sync(host, network);
  assert.equal(guest.t.G.overlay, 'look', 'host navigation must not restart or leave the final match phase');
});

test('reconnecting at final results restores the right seat and awards safely once across reloads', async () => {
  const { network, host, guest } = await room();
  guest.t.leaveOnline();
  network.flush();
  const beforeResults = Object.fromEntries(guest.storage);
  finishHole(host);
  host.t.advance();
  network.flush();
  const recovered = player(network, 'guest', beforeResults);
  await recovered.t.goOnline('guest', 'TEST');
  network.flush();
  sync(host, network);
  assert.equal(recovered.t.G.me, 1);
  assert.equal(recovered.t.G.overlay, 'results');
  assert.equal(recovered.t.Save.matches, 1);
  assert.equal(recovered.t.Save.holes, 1);
  assert.equal(recovered.t.Save.holeWins, 1);
  assert.ok(Number.isFinite(recovered.t.Save.xp));
  const totals = JSON.stringify({ xp: recovered.t.Save.xp, matches: recovered.t.Save.matches, trophies: recovered.t.Save.trophies });
  recovered.t.leaveOnline();
  network.flush();
  const again = player(network, 'guest', Object.fromEntries(recovered.storage));
  await again.t.goOnline('guest', 'TEST');
  network.flush();
  sync(host, network);
  assert.equal(JSON.stringify({ xp: again.t.Save.xp, matches: again.t.Save.matches, trophies: again.t.Save.trophies }), totals);
});

test('a dropped hole broadcast is recovered by sync exactly once before the next hole', async () => {
  const { network, host, guest } = await room(10);
  network.drop(message => message.t === 'ev' && message.ev === 'hole');
  finishHole(host);
  network.flush();
  assert.equal(guest.t.Save.holes, 0);
  network.drop(() => false);
  sync(host, network);
  assert.equal(guest.t.G.overlay, 'holeRes');
  assert.equal(guest.t.G.match.hole, 1);
  assert.equal(guest.t.Save.holes, 1);
  assert.equal(guest.t.Save.holeWins, 1);
  sync(host, network);
  assert.equal(guest.t.Save.holes, 1);
  assert.equal(guest.t.Save.holeWins, 1);
  host.t.advance();
  network.flush();
  assert.equal(guest.t.G.overlay, null);
  assert.equal(guest.t.G.match.hole, 1);
  assert.equal(guest.t.Save.holes, 1);
});

test('actual upgrade and locker controls publish fresh stats and appearance for rematches', async () => {
  const { network, host, guest } = await room();
  finishHole(host);
  network.flush();
  host.t.advance();
  network.flush();
  guest.t.Save.pts = 1;
  guest.el.get('bRGolfer').click();
  const powerRow = guest.el.get('gStats').children[1];
  powerRow.children[2].click();
  assert.equal(guest.t.Save.stats.power, 2);
  guest.el.get('gBack').click();
  guest.el.get('bRLocker').click();
  guest.el.get('lkTabs').children.find(tab => tab.textContent === 'Hat').click();
  guest.el.get('lkGrid').children.find(button => button.attributes['aria-label'] === 'Visor').click();
  assert.equal(guest.t.Save.look.hat, 'visor');
  network.flush();
  host.t.hostStartMatch();
  network.flush();
  assert.equal(host.t.G.roster[1].stats.power, 2);
  assert.equal(host.t.G.roster[1].look.hat, 'visor');
  assert.equal(guest.t.G.roster[1].stats.power, 2);
  assert.equal(guest.t.G.roster[1].look.hat, 'visor');
});

test('a current-match guest shot reaches the host and reconciles through its snapshot', async () => {
  const { network, host, guest } = await room(10);
  for (let tick = 0; tick < 800; tick++) {
    host.t.G.session.tick();
    guest.t.G.session.tick();
  }
  const canvas = guest.el.get('cv');
  const event = (x, y) => ({ pointerId: 1, clientX: x, clientY: y, preventDefault() {} });
  canvas.listeners.pointerdown(event(200, 400));
  canvas.listeners.pointerup(event(120, 480));
  assert.equal(guest.t.G.world.players[1].strokes, 1, 'the shot predicts immediately on the guest');
  assert.ok(guest.t.Online.pending);
  network.flush();
  assert.equal(host.t.Online.inbox.length, 1, 'the current match ID permits the command');
  host.t.G.session.tick();
  network.flush();
  assert.equal(host.t.G.world.players[1].strokes, 1);
  assert.equal(guest.t.Online.pending.echo, true, 'the host action acknowledges the prediction');
  host.t.Online.room.send('snap', { mid: host.t.Online.mid, h: host.t.Online.hid, s: host.t.G.world.snapshot() });
  network.flush();
  assert.equal(guest.t.Online.pending, null);
  assert.equal(guest.t.G.world.players[1].strokes, 1);
  assert.ok(Number.isFinite(guest.t.G.world.players[1].x));
  assert.ok(Number.isFinite(guest.t.G.world.players[1].y));
});
