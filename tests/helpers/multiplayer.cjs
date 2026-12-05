'use strict';
const assert = require('node:assert/strict');
const { createGame } = require('./game.cjs');

// Exercise the real BusRoom and both clients. Only the browser's delivery
// primitive is substituted so selected broadcasts can be dropped or replayed.
function localNetwork() {
  const channels = new Set(), queue = [];
  let drop = () => false;
  class BroadcastChannel {
    constructor(name) { this.name = name; this.closed = false; channels.add(this); }
    postMessage(data) {
      if (this.closed) throw new Error('closed channel');
      for (const peer of channels) if (peer !== this && peer.name === this.name && !peer.closed) {
        const message = structuredClone(data);
        if (!drop(message, peer)) queue.push(() => { if (!peer.closed) peer.onmessage?.({ data: message }); });
      }
    }
    close() { this.closed = true; channels.delete(this); }
  }
  return {
    BroadcastChannel,
    drop: predicate => { drop = predicate; },
    flush() {
      let count = 0;
      while (queue.length) {
        assert.ok(++count < 1000, 'presence updates must not create a broadcast loop');
        queue.shift()();
      }
    },
  };
}

function player(network, id, saved) {
  const game = createGame({
    saved,
    session: { 'bolf.id': id },
    globals: {
      BroadcastChannel: network.BroadcastChannel,
      location: { search: '?bus=1', href: 'http://localhost/?bus=1', origin: 'http://localhost', pathname: '/' },
    },
    expose: ['goOnline', 'leaveOnline', 'hostStartMatch', 'matchInfo', 'store'],
  });
  game.t.Save.name = id;
  game.ctx.document.getElementById('oName').value = id;
  return game;
}

async function room(target = 3) {
  const network = localNetwork();
  const host = player(network, 'host'), guest = player(network, 'guest');
  await host.t.goOnline('host', 'TEST');
  await guest.t.goOnline('guest', 'TEST');
  network.flush();
  host.t.S.CFG.TARGET = target;
  host.t.hostStartMatch();
  network.flush();
  assert.equal(host.t.G.me, 0);
  assert.equal(guest.t.G.me, 1);
  assert.equal(guest.t.G.mode, 'match');
  return { network, host, guest };
}

function finishHole(host, winner = 1) {
  const world = host.t.G.world;
  const order = [winner, ...world.players.map(p => p.pid).filter(pid => pid !== winner)];
  order.forEach((pid, index) => {
    Object.assign(world.players[pid], { place: index + 1, dnf: index === 3, strokes: 2 + index, finishTime: 10 + index });
  });
  world.phase = 'done';
  host.t.showHoleResult();
}

function sync(host, network) {
  host.t.Online.room.send('sync', host.t.matchInfo());
  network.flush();
}

module.exports = { localNetwork, player, room, finishHole, sync };
