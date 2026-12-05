'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGame } = require('./helpers/game.cjs');

function golfer() {
  const h = createGame();
  for (const key of Object.keys(h.t.Save.stats)) h.t.Save.stats[key] = 12;
  const canvas = h.el.get('cv');
  const event = (x, y) => ({ pointerId: 1, clientX: x, clientY: y, preventDefault() {} });
  const point = (degrees, power = 1) => {
    const radians = degrees * Math.PI / 180;
    const distance = power === 1 ? 160 : 14 + (393 * 0.3 - 14) * power;
    return event(200 - distance * Math.cos(radians), 400 - distance * Math.sin(radians));
  };
  const begin = level => {
    h.t.startPractice(level);
    canvas.listeners.pointerdown(event(200, 400));
  };
  const preview = (degrees, power = 1) => {
    canvas.listeners.pointermove(point(degrees, power));
    h.t.aimPreview();
    return h.t.G.aim;
  };
  return { ...h, canvas, event, point, begin, preview };
}

test('release calculates the shot for the final drag coordinates', () => {
  for (const [oldAngle, finalAngle] of [[-50, -40], [-40, -50]]) {
    const h = golfer();
    h.begin(11); // Ice Slide
    h.preview(oldAngle);
    let sent;
    h.t.G.session.send = command => { sent = command; };
    // The pointerup can arrive before the next animation-frame preview.
    h.canvas.listeners.pointerup(h.point(finalAngle));
    assert.ok(sent);
    assert.equal(h.t.G.aim, null);
    h.begin(11);
    const expected = h.preview(finalAngle);
    assert.ok(Math.abs(sent.vx - expected.vx) < 1e-9);
    assert.ok(Math.abs(sent.vy - expected.vy) < 1e-9);
  }
});

test('full pull finds a stronger fitting trajectory beyond a failing power range', () => {
  const h = golfer();
  h.begin(2); // The Basin has disconnected ranges of fitting trajectories.
  const fullPower = h.preview(-40).power;
  h.begin(2);
  const partial = h.preview(-40, 0.79875);
  assert.equal(partial.capped, false);
  assert.ok(fullPower >= partial.power, `${fullPower} should be at least ${partial.power}`);
});

test('holding an unchanged aim reuses its trajectory without changing the shot', () => {
  const h = golfer();
  h.begin(11);
  const probe = h.t.S.probe;
  let probes = 0;
  h.t.S.probe = (...args) => { probes++; return probe(...args); };
  const first = h.preview(-40);
  const expected = { power: first.power, vx: first.vx, vy: first.vy };
  const computed = probes;
  assert.ok(computed > 0 && computed <= 75, `bounded search used ${computed} probes`);
  for (let frame = 0; frame < 60; frame++) h.preview(-40);
  assert.equal(probes, computed);
  const final = h.t.G.aim;
  assert.deepEqual({ power: final.power, vx: final.vx, vy: final.vy }, expected);
});

test('releasing after the golfer is knocked out of rest cannot fire', () => {
  const h = golfer();
  h.begin(11);
  h.preview(-50);
  let sent = 0;
  h.t.G.session.send = () => { sent++; };
  h.t.G.world.players[0].state = h.t.S.STATE.MOVE;
  h.canvas.listeners.pointerup(h.point(-40));
  assert.equal(sent, 0);
  assert.equal(h.t.G.aim, null);
  assert.equal(h.t.G.gest, null);
});

test('a cancelled drag or a tap cannot fire a shot', () => {
  const h = golfer();
  let sent = 0;
  h.begin(11);
  h.t.G.session.send = () => { sent++; };
  h.preview(-50);
  h.canvas.listeners.pointercancel(h.point(-50));
  h.canvas.listeners.pointerup(h.point(-50));
  assert.equal(sent, 0);
  h.begin(11);
  h.t.G.session.send = () => { sent++; };
  h.canvas.listeners.pointerup(h.event(200, 400));
  assert.equal(sent, 0);
});
