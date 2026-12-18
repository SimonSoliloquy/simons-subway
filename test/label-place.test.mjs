import test from 'node:test';
import assert from 'node:assert/strict';
import { besideSymbol, edgeAlong, printedGap, textAngle, MAX_GAP_PX } from '../src/label-place.js';

// distance from a point to a (turned) box
const toBox = (ax, ay, cx, cy, w, h, t = 0) => {
  const x = ax - cx, y = ay - cy, c = Math.cos(t), s = Math.sin(t);
  return Math.hypot(Math.max(0, Math.abs(x * c + y * s) - w / 2), Math.max(0, Math.abs(y * c - x * s) - h / 2));
};

test('a name stays beside its symbol however the map is turned', () => {
  for (const [w, h] of [[140, 38], [40, 25], [60, 50]]) for (const turn of [0, -0.8]) for (let d = 0; d < 360; d += 3) {
    const a = (d * Math.PI) / 180;
    const [cx, cy] = besideSymbol({ ax: 100, ay: 200, ux: Math.cos(a), uy: Math.sin(a), w, h, gap: 80, clear: 6, turn });
    const dist = toBox(100, 200, cx, cy, w, h, turn);
    assert.ok(dist <= 6 + MAX_GAP_PX + 1e-6, `${d} deg: ${dist}`);
    assert.ok(dist > 0, `${d} deg: name is on its symbol`);
  }
});

test('unturned, a name sits exactly where the map prints it', () => {
  const w = 60, h = 25, dx = 33, dy = 5, d = Math.hypot(dx, dy);
  const [cx, cy] = besideSymbol({ ax: 0, ay: 0, ux: dx / d, uy: dy / d, w, h, gap: printedGap(dx, dy, w, h) });
  assert.ok(Math.hypot(cx - dx, cy - dy) < 1e-9);
});

test('edges and angles', () => {
  assert.equal(edgeAlong(60, 20, 1, 0), 30);
  assert.equal(edgeAlong(60, 20, 0, -1), 10);
  assert.equal(printedGap(0, 0, 10, 10), 0);
  assert.ok(Math.abs(textAngle(45, 0) + Math.PI / 4) < 1e-12);
  assert.equal(Math.abs(textAngle(45, Math.PI / 2)), 0);
});
