import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stationDepth, blendDepth, trainLength, headingOf, trainsNear, liveTrains, STRUCTURE_DEPTH, DEEP } from '../src/xray.js';
import { distort, undistort, pointAt } from '../src/network.js';

test('station depth: structure, deep stations, unknown counts as underground', () => {
  assert.equal(stationDepth('X1', 1), STRUCTURE_DEPTH[1]);
  assert.ok(stationDepth('X1', 2) > 0, 'elevated is above the street');
  assert.ok(stationDepth('X1', 0) < 0, 'unknown is underground');
  assert.equal(stationDepth('110', 1), DEEP['110']);
  assert.ok(DEEP['110'] <= -50, '191 St is the deepest');
  assert.equal(stationDepth(null, 1), null);
});

test('blend: stays at each station level near it, mid level halfway', () => {
  assert.equal(blendDepth(-12, 9, 0), -12);
  assert.equal(blendDepth(-12, 9, 1), 9);
  assert.equal(blendDepth(-12, 9, 0.5), -1.5);
  assert.ok(Math.abs(blendDepth(-12, 9, 0.05) + 12) < 0.2);
  assert.equal(blendDepth(null, 9, 0.3), 9);
  assert.equal(blendDepth(-30, null, 0.3), -30);
  assert.equal(blendDepth(null, null), STRUCTURE_DEPTH[0]);
});

test('train lengths are roughly right', () => {
  assert.ok(Math.abs(trainLength('1') - 156) < 2);
  assert.ok(Math.abs(trainLength('A') - 147) < 2);
  assert.ok(trainLength('6X') === trainLength('6'));
  assert.ok(trainLength('GS') < 50);
});

test('heading: degrees from north, clockwise; +z is south', () => {
  assert.equal(headingOf(0, 0, 0, -1), 0);
  assert.equal(headingOf(0, 0, 1, 0), 90);
  assert.equal(headingOf(0, 0, 0, 1), 180);
  assert.equal(headingOf(0, 0, -1, 0), 270);
});

test('trainsNear: radius, nearest first, capped', () => {
  const ts = [{ id: 'a', x: 0.5, z: 0 }, { id: 'b', x: 0.1, z: 0 }, { id: 'c', x: 3, z: 0 }];
  const near = trainsNear(ts, { x: 0, z: 0 }, 1.2, 5);
  assert.deepEqual(near.map((t) => t.id), ['b', 'a']);
  assert.equal(Math.round(near[0].m), 100);
  assert.equal(trainsNear(ts, { x: 0, z: 0 }, 1.2, 1).length, 1);
});

test('liveTrains: back to true geography, heading along the track, depth blended', () => {
  // a straight north-south track in true km, drawn on the schematic map
  const truePts = [[2, 1], [2, -1]];
  const pts = new Float32Array(truePts.flatMap(([x, z]) => distort(x, z)));
  const len = Math.hypot(pts[2] - pts[0], pts[3] - pts[1]);
  const shape = { pts, cum: [0, len] };
  const user = { x: 2.1, z: 0 };
  const trip = { id: 't1', route: '1' };
  const placeTrip = () => {
    const s = len / 2, [x, z, h] = pointAt(shape, s);
    return { x, z, h, state: 'moving', from: 'S1', to: 'S2', frac: 0.5, shape, sEst: s };
  };
  const out = liveTrains({ trips: [trip], net: {}, placeTrip, pointAt, undistort, distort, stationStructure: (id) => (id === 'S1' ? 1 : 2) }, user, 0, 1.2);
  assert.equal(out.length, 1);
  const t = out[0];
  assert.ok(Math.abs(t.x - 2) < 0.03 && Math.abs(t.z) < 0.08, `true position ${t.x},${t.z}`);
  assert.ok(Math.min(t.heading, 360 - t.heading) < 5, `heading north, got ${t.heading}`);
  assert.equal(t.depth, blendDepth(STRUCTURE_DEPTH[1], STRUCTURE_DEPTH[2], 0.5));
  assert.ok(Number.isFinite(t.m) && t.m > 50 && t.m < 150, `distance m, got ${t.m}`);
  // a user far away sees nothing
  assert.equal(liveTrains({ trips: [trip], net: {}, placeTrip, pointAt, undistort, distort, stationStructure: () => 1 }, { x: 9, z: 9 }, 0, 1.2).length, 0);
  // trains waiting at their first stop are left out
  const waiting = () => ({ ...placeTrip(), state: 'origin' });
  assert.equal(liveTrains({ trips: [trip], net: {}, placeTrip: waiting, pointAt, undistort, distort, stationStructure: () => 1 }, user, 0, 1.2).length, 0);
});
