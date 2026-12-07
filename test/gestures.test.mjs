// Two-finger gestures on a phone: pinch zooms, both fingers the same way tilts, and the two can
// happen together. Touch events arrive one finger at a time, so the tests feed them that way.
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
  const r = run(start(A, B), A, B, 20, { x: 0, y: 0 }, { x: 0, y: 150 }); // one finger moves down
  assert.equal(r.tilt, 0);
  assert.ok(r.zoom < 0.7, `zoom ${r.zoom}`); // fingers apart: closer in
  const r2 = run(start(A, B), A, B, 20, { x: -60, y: 0 }, { x: 60, y: 0 });
  assert.equal(r2.tilt, 0);
  assert.equal(r2.pan, 0);
  // zoom counts from where the 5% dead zone was crossed: just over 100/220 overall
  assert.ok(r2.zoom > 100 / 220 && r2.zoom < 0.5, `zoom ${r2.zoom}`);
});

test('pinch and tilt together: zoom and tilt in one gesture', () => {
  const r = run(start(A, B), A, B, 20, { x: -50, y: -120 }, { x: 50, y: -120 });
  assert.ok(Math.abs(r.tilt + 120) < 1, `tilt ${r.tilt}`);
  assert.ok(r.zoom > 0.5 && r.zoom < 0.56, `zoom ${r.zoom}`);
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

test('lifting a finger ends the gesture', () => {
  const f = start(A, B);
  f.up(2);
  assert.equal(f.active, false);
  assert.equal(f.move(1, 0, 0), null);
});
