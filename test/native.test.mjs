// The store apps' pure helpers: when arrival alerts fire, the nearest station, and which links
// open what. The native calls themselves only run inside the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrivalPlan, nearestStations, parseAppLink, NATIVE } from '../src/native.js';

test('outside the app nothing is native', () => assert.equal(NATIVE, false));

test('arrival alerts: as the train leaves the stop before, and on arrival', () => {
  const now = 1000;
  const stus = [{ parent: 'A', arr: 1100 }, { parent: 'B', arr: 1220 }, { parent: 'C', arr: 1400 }];
  assert.deepEqual(arrivalPlan(stus, new Set(['C']), now).map((p) => [p.kind, p.at]), [['near', 1220], ['arrive', 1400]]);
  // a long gap before the rider's stop: the "next stop" alert comes 5 min before, not earlier
  const long = [{ parent: 'A', arr: 1100 }, { parent: 'B', arr: 2500 }];
  assert.deepEqual(arrivalPlan(long, new Set(['B']), now).map((p) => p.at), [2200, 2500]);
  // the rider's stop is next: 90 s before arriving
  assert.deepEqual(arrivalPlan(stus, new Set(['A']), now).map((p) => p.at), [1010, 1100]);
  // nothing in the past, nothing for a stop the train no longer makes
  assert.deepEqual(arrivalPlan(stus, new Set(['A']), 1099), []);
  assert.deepEqual(arrivalPlan(stus, new Set(['Z']), now), []);
});

test('nearest station uses the map projection from subway.json', () => {
  const data = JSON.parse(readFileSync(new URL('../public/data/subway.json', import.meta.url)));
  const stations = Object.entries(data.stations).map(([id, s]) => ({ id, x: s[1], z: s[2] }));
  // Times Sq-42 St (127), standing at 7th Av and 42nd St
  const [near] = nearestStations({ lat: 40.75553, lon: -73.98727 }, data.origin, stations, 1);
  assert.ok(['127', '725', '902', 'R16'].includes(near.id), `got ${near.id}`);
  assert.ok(near.km < 0.2);
});

test('links: ride and trip links, station links, and the app\'s own scheme', () => {
  assert.equal(parseAppLink('https://simonsoliloquy.com/simons-subway/?ride=Ab3dEf7hJk').kind, 'ride');
  assert.equal(parseAppLink('https://simonsoliloquy.com/simons-subway/?trip=x&r=4').q.get('r'), '4');
  assert.deepEqual(parseAppLink('https://simonsoliloquy.com/simons-subway/?station=127'), { kind: 'station', id: '127' });
  assert.deepEqual(parseAppLink('simonssubway://station/R20'), { kind: 'station', id: 'R20' });
  assert.deepEqual(parseAppLink('simonssubway://ride'), { kind: 'myride' });
  assert.deepEqual(parseAppLink('simonssubway://nearest'), { kind: 'nearest' });
  assert.equal(parseAppLink('https://simonsoliloquy.com/simons-subway/'), null);
  assert.equal(parseAppLink('not a url'), null);
});
