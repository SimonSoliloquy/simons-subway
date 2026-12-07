// The AR view's geometry: where a station is from where you stand, which way the camera points,
// and how wide the camera picture is on screen. The camera and sensors themselves only run on a phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { toMap, distanceBearing, fmtDistance, coverFov, angleDiff, iosAlphaOffset, nearbyPlaces, labelElevation, orientationQuaternion, DECLINATION } from '../src/ar.js';

const data = JSON.parse(readFileSync(new URL('../public/data/subway.json', import.meta.url)));
const places = Object.entries(data.stations).map(([id, s]) => ({ id, name: s[0], x: s[1], z: s[2] }));
const near = (m, v, tol) => assert.ok(Math.abs(m - v) <= tol, `${m} not within ${tol} of ${v}`);

test('distance and compass bearing from a street corner to a station', () => {
  // standing at 7th Av and W 40th St, two blocks south of Times Sq-42 St (1 2 3, platform near 42nd)
  const me = toMap(40.75400, -73.98783, data.origin);
  const [first] = nearbyPlaces(places, me);
  assert.ok(['127', '725', '902', 'R16'].includes(first.p.id), `got ${first.p.id}`);
  const ts = distanceBearing(me, places.find((p) => p.id === '127'));
  near(ts.m, 200, 60);           // a little under two short blocks
  // up 7th Av is ~29° east of true north (Manhattan's grid)
  near(angleDiff(29, ts.bearing), 0, 25);
});

test('bearings: east is 90, south 180, west 270', () => {
  const o = { x: 0, z: 0 };
  near(distanceBearing(o, { x: 1, z: 0 }).bearing, 90, 1e-9);
  near(distanceBearing(o, { x: 0, z: 1 }).bearing, 180, 1e-9);
  near(distanceBearing(o, { x: -1, z: 0 }).bearing, 270, 1e-9);
  near(distanceBearing(o, { x: 0, z: -1 }).bearing, 0, 1e-9);
});

test('distances read like the street: tens of metres, then km', () => {
  assert.equal(fmtDistance(3), '10 m');
  assert.equal(fmtDistance(347), '350 m');
  assert.equal(fmtDistance(1240), '1.2 km');
});

test('the camera picture\'s field of view on screen (object-fit: cover)', () => {
  // portrait phone, 1080x1920 stream on a 390x844 screen: the picture's height fills the screen
  near(coverFov(1080, 1920, 390, 844, 65), 65, 1e-6);
  // a landscape-shaped stream on a portrait screen: the long side is across, the height is less
  assert.ok(coverFov(1920, 1080, 390, 844, 65) < 40);
  // a wider screen than the stream crops the top and bottom: less than the full height
  assert.ok(coverFov(1080, 1920, 820, 1180, 65) < 65);
});

test('iPhone compass: relative alpha plus the offset is absolute alpha', () => {
  // phone pointing east (compass 90) while its relative alpha reads 30: absolute alpha is 270
  const off = iosAlphaOffset(30, 90);
  assert.equal((30 + off) % 360, 270);
  assert.equal(angleDiff(350, 10), 20);
  assert.equal(angleDiff(10, 350), -20);
});

test('device orientation: upright phone at absolute alpha a looks toward heading 360 - a', () => {
  const q = new THREE.Quaternion(), fwd = new THREE.Vector3();
  for (const alpha of [0, 90, 200]) {
    orientationQuaternion(q, alpha, 90, 0, 0);
    fwd.set(0, 0, -1).applyQuaternion(q);
    const heading = (Math.atan2(fwd.x, -fwd.z) * 180 / Math.PI + 360) % 360;
    near(angleDiff(heading, (360 - alpha) % 360), 0, 1e-6);
    near(fwd.y, 0, 1e-9); // level
  }
  // flat on a table: looking straight down
  orientationQuaternion(q, 0, 0, 0, 0);
  near(fwd.set(0, 0, -1).applyQuaternion(q).y, -1, 1e-9);
  // NYC: magnetic north is ~13° west of true north
  assert.ok(DECLINATION < -12 && DECLINATION > -14);
});

test('labels float higher up close and near the horizon far away', () => {
  assert.ok(labelElevation(40) > labelElevation(400));
  assert.ok(labelElevation(1500) >= 2.5);
});

test('pin on the map: the stretched map position turns back into the true position', async () => {
  const { distort, undistort } = await import('../src/network.js');
  for (const [x, z] of [[1.37, -5.24], [0, 0], [-3, 8], [12, -20], [1.0, -1.5]]) {
    const [sx, sz] = distort(x, z);
    const [tx, tz] = undistort(sx, sz);
    near(Math.hypot(tx - x, tz - z) * 1000, 0, 0.5); // within half a metre
  }
});
