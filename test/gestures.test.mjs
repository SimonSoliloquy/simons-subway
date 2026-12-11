// Two-finger gestures on a phone, as in Google Maps: parallel drag tilts on its own; pinch zooms and
// twist turns, and those two can go together. Touch events arrive one finger at a time, so the tests feed them that way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTwoFinger, shared } from '../src/gestures.js';

// move both fingers in small steps, one event per finger per step (as touch events arrive)
function run(f, a, b, steps, da, db) {
  const sum = { zoom: 1, twist: 0, tilt: 0, pan: 0 };
  for (let i = 1; i <= steps; i++) {
    for (const [id, p, d] of [[1, a, da], [2, b, db]]) {
      const r = f.move(id, p.x + (d.x * i) / steps, p.y + (d.y * i) / steps);
      if (r) { sum.zoom *= r.zoom; sum.twist += r.twist; sum.tilt += r.tilt; sum.pan += r.pan; }
    }
  }
  return sum;
}
const start = (a, b) => { const f = createTwoFinger(); f.down(1, a.x, a.y); assert.equal(f.down(2, b.x, b.y), true); return f; };
const A = { x: 150, y: 400 }, B = { x: 250, y: 400 };

test('shared motion: same direction only, at the slower finger\'s pace', () => {
  assert.equal(shared(10, 4), 4);
  assert.equal(shared(-3, -8), -3);
  assert.equal(shared(10, -4), 0);
  assert.equal(shared(10, 0), 0);
});

test('both fingers up together tilts, with no zoom', () => {
  const r = run(start(A, B), A, B, 20, { x: 0, y: -200 }, { x: 0, y: -200 });
  assert.ok(Math.abs(r.tilt + 200) < 1, `tilt ${r.tilt}`);
  assert.equal(r.zoom, 1);
  assert.equal(r.twist, 0);
});

test('tilt works with the fingers one above the other and a little uneven', () => {
  const a = { x: 200, y: 300 }, b = { x: 230, y: 420 }; // not side by side
  const r = run(start(a, b), a, b, 20, { x: 10, y: 180 }, { x: -6, y: 150 });
  assert.ok(r.tilt > 140, `tilt ${r.tilt}`);
});

test('a pinch zooms and does not tilt, even when only the thumb moves', () => {
  const T = { x: 200, y: 300 }, U = { x: 200, y: 400 }; // finger above thumb; the thumb moves down
  const r = run(start(T, U), T, U, 20, { x: 0, y: 0 }, { x: 0, y: 150 });
  assert.equal(r.tilt, 0);
  // fingers apart: closer in (a thumb moving alone counts once it is clearly not a drag)
  assert.ok(r.zoom < 0.8, `zoom ${r.zoom}`);
  const r2 = run(start(A, B), A, B, 20, { x: -60, y: 0 }, { x: 60, y: 0 });
  assert.equal(r2.tilt, 0);
  assert.equal(r2.pan, 0);
  // zoom counts from where the 5% dead zone was crossed: just over 100/220 overall
  assert.ok(r2.zoom > 100 / 220 && r2.zoom < 0.5, `zoom ${r2.zoom}`);
});

test('a pinch that drifts up zooms only: no tilt in the same gesture', () => {
  const r = run(start(A, B), A, B, 20, { x: -50, y: -40 }, { x: 50, y: -40 });
  assert.equal(r.tilt, 0);
  assert.ok(r.zoom < 0.6, `zoom ${r.zoom}`);
});

test('a tilt that later spreads the fingers keeps tilting and never zooms', () => {
  const f = start(A, B);
  const t = run(f, A, B, 10, { x: 0, y: -100 }, { x: 0, y: -100 });
  const a2 = { x: A.x, y: A.y - 100 }, b2 = { x: B.x, y: B.y - 100 };
  const z = run(f, a2, b2, 10, { x: -60, y: -40 }, { x: 60, y: -40 });
  assert.ok(Math.abs(t.tilt + 100) < 1, `tilt ${t.tilt}`);
  assert.equal(z.zoom, 1);
  assert.ok(z.tilt < -30, `tilt ${z.tilt}`);
});

test('a quick drag tilts at full pace (40 px per event)', () => {
  const r = run(start(A, B), A, B, 5, { x: 0, y: -200 }, { x: 0, y: -200 });
  assert.ok(Math.abs(r.tilt + 200) < 1, `tilt ${r.tilt}`);
});

test('fingers drifting a little closer while tilting do not zoom', () => {
  const r = run(start(A, B), A, B, 20, { x: 2, y: -200 }, { x: -2, y: -200 });
  assert.equal(r.zoom, 1);
  assert.ok(Math.abs(r.tilt + 200) < 1);
});

test('a twist turns the map past a few degrees, without tilting', () => {
  // turn the pair 30° about its midpoint
  const f = start(A, B), c = { x: 200, y: 400 };
  let twist = 0, tilt = 0;
  for (let i = 1; i <= 30; i++) {
    const t = (i * Math.PI) / 180;
    for (const [id, s] of [[1, -1], [2, 1]]) {
      const r = f.move(id, c.x + s * 50 * Math.cos(t), c.y + s * 50 * Math.sin(t));
      if (r) { twist += r.twist; tilt += r.tilt; }
    }
  }
  assert.ok(Math.abs(twist - Math.PI / 6) < 0.01, `twist ${twist}`);
  assert.equal(tilt, 0);
});

test('a sideways two-finger drag moves the map', () => {
  const r = run(start(A, B), A, B, 10, { x: 80, y: 0 }, { x: 80, y: 0 });
  assert.ok(Math.abs(r.pan - 80) < 1, `pan ${r.pan}`);
  assert.equal(r.tilt, 0);
});

test('twist and pinch together: the map turns and zooms in one gesture', () => {
  const f = start(A, B), c = { x: 200, y: 400 };
  let twist = 0, zoom = 1, tilt = 0;
  for (let i = 1; i <= 30; i++) { // turn 30° while the fingers spread from 100 to 160 px
    const t = (i * Math.PI) / 180, rad = 50 + i;
    for (const [id, s] of [[1, -1], [2, 1]]) {
      const r = f.move(id, c.x + s * rad * Math.cos(t), c.y + s * rad * Math.sin(t));
      if (r) { twist += r.twist; zoom *= r.zoom; tilt += r.tilt; }
    }
  }
  assert.ok(twist > 0.4, `twist ${twist}`);
  assert.ok(zoom < 0.75, `zoom ${zoom}`);
  assert.equal(tilt, 0);
  const r = run(start(A, B), A, B, 20, { x: -60, y: 4 }, { x: 60, y: -4 }); // pinch, a little crooked
  assert.equal(r.twist, 0); // under the turn's dead zone
  assert.ok(r.zoom < 0.6);
});

test('a tilt never zooms or turns, even when the fingers then spread or twist', () => {
  const f = start(A, B);
  const t = run(f, A, B, 10, { x: 0, y: -100 }, { x: 0, y: -100 });
  const a2 = { x: A.x, y: A.y - 100 }, b2 = { x: B.x, y: B.y - 100 };
  const z = run(f, a2, b2, 10, { x: -40, y: -60 }, { x: 40, y: -20 });
  assert.ok(Math.abs(t.tilt + 100) < 1);
  assert.equal(z.zoom, 1);
  assert.equal(z.twist, 0);
});

test('a quick parallel drag with the fingers side by side tilts, never twists', () => {
  const r = run(start(A, B), A, B, 4, { x: 0, y: -160 }, { x: 0, y: -160 });
  assert.equal(r.twist, 0);
  assert.equal(r.zoom, 1);
  assert.ok(Math.abs(r.tilt + 160) < 1, `tilt ${r.tilt}`);
});

test('lifting a finger ends the gesture', () => {
  const f = start(A, B);
  f.up(2);
  assert.equal(f.active, false);
  assert.equal(f.move(1, 0, 0), null);
});
