'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim } = require('./helpers/game.cjs');

function shotAfterWallStop(level, kind, angle) {
  const S = loadSim();
  const course = S.buildCourse({ level, seed: 100 });
  const world = new S.World(course, [{ name: 'Golfer', stats: {} }], { practice: true, powers: [kind] });
  const player = world.players[0];
  const speed = S.powerToSpeed(1, kind, player), radians = angle * Math.PI / 180;
  assert.equal(world.apply({
    pid: 0, type: 'shot', seq: 1, kind,
    vx: Math.cos(radians) * speed, vy: -Math.sin(radians) * speed,
  }), true);
  const forecast = S.probe(course, player.x, player.y, player.vx, player.vy,
    { f: player.f, gk: player.gk, dk: player.dk }, S.CFG.MAX_MOVE_TIME, {});
  let stoppedInAir = null;
  for (let tick = 0; tick < 3000 && player.state === S.STATE.MOVE; tick++) {
    world.step();
    if (!stoppedInAir && player.state === S.STATE.MOVE && player.vx === 0 && player.vy === 0) {
      stoppedInAir = { x: player.x, y: player.y };
    }
  }
  assert.ok(stoppedInAir, 'the shot must exercise a collision that zeroes velocity');
  assert.equal(forecast.status, 'rest');
  assert.equal(player.state, S.STATE.REST);
  assert.ok(player.y > stoppedInAir.y, 'the ball must fall below its airborne stopping point');
  assert.ok(Math.hypot(player.x - forecast.x, player.y - forecast.y) < 1e-9,
    `actual endpoint (${player.x}, ${player.y}) must match forecast (${forecast.x}, ${forecast.y})`);
}

test('Heavy balls keep falling after a wall collision stops their velocity', () => {
  shotAfterWallStop(0, 'heavy', 120); // Sky Islands; one player, so no other ball can keep physics awake.
});

test('Power balls follow their forecast after a collision reaches zero velocity', () => {
  shotAfterWallStop(11, 'power', 180); // Ice Slide.
});

test('snapshot restoration preserves 9,000 subsequent states across six courses', () => {
  const S = loadSim();
  const roster = [
    { name: 'A', stats: { speed: 1, power: 1, accuracy: 1, cooldown: 1 } },
    { name: 'B', stats: { speed: 8, power: 8, accuracy: 8, cooldown: 8 } },
  ];
  for (const level of [0, 1, 4, 9, 11, 15]) {
    const course = S.buildCourse({ level, seed: 12345, mirror: level % 2 === 1 });
    const options = { powers: ['heavy', 'sticky', 'antigrav'] };
    const original = new S.World(course, roster, options);
    for (let tick = 0; tick < 800; tick++) original.step();
    for (let pid = 0; pid < 2; pid++) original.apply({ pid, seq: 1, type: 'shot', vx: 310, vy: -390, kind: 'sticky' });
    for (let tick = 0; tick < 170; tick++) original.step();
    const restored = new S.World(course, roster, options);
    restored.load(JSON.parse(JSON.stringify(original.snapshot())));
    for (let tick = 0; tick < 1500; tick++) {
      if (tick % 240 === 0) for (let pid = 0; pid < 2; pid++) {
        const command = { pid, seq: 10 + tick, type: 'shot', vx: -280, vy: -360, kind: 'heavy' };
        assert.equal(original.apply(command), restored.apply(command));
      }
      original.step(); restored.step();
      assert.equal(JSON.stringify(original.snapshot()), JSON.stringify(restored.snapshot()),
        `course ${level}, continuation tick ${tick}`);
    }
  }
});
