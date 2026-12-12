// A train's place comes from the feed's stop times when its VehiclePosition is stale. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitPastStops } from '../src/realtime.js';

const stop = (parent, t) => ({ stop: parent + 'S', seq: -1, parent, arr: t, dep: t });

test('a train still reported stopped at a station it left minutes ago is placed by its stop times', () => {
  // seen live, Dec 2026: a downtown D "STOPPED_AT Bedford Park Blvd" 172 s after its time there
  const now = 1e9;
  const t = { stus: [stop('D01', now - 185), stop('D03', now - 172), stop('D04', now + 294), stop('D05', now + 400)], vehicle: { status: 'STOPPED_AT', stop: 'D03S', seq: -1, parent: 'D03' } };
  splitPastStops(t, now);
  assert.equal(t.stus[0].parent, 'D04');
  assert.deepEqual(t.past.map((s) => s.parent), ['D01', 'D03']);
});

test('a train standing at a station a little past its time stays there', () => {
  const now = 1e9;
  const t = { stus: [stop('D01', now - 185), stop('D03', now - 20), stop('D04', now + 294)], vehicle: { status: 'STOPPED_AT', stop: 'D03S', seq: -1, parent: 'D03' } };
  splitPastStops(t, now);
  assert.equal(t.stus[0].parent, 'D03');
});

test('the VehiclePosition still wins when it is ahead of the stop times', () => {
  const now = 1e9;
  const t = { stus: [stop('D01', now + 10), stop('D03', now + 100), stop('D04', now + 294)], vehicle: { status: 'IN_TRANSIT_TO', stop: 'D03S', seq: -1, parent: 'D03' } };
  splitPastStops(t, now);
  assert.equal(t.stus[0].parent, 'D03');
});
