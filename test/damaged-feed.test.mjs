// A damaged feed in the live data only affects its own lines (2026-12-18: it wiped every train).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import protobuf from 'protobufjs';
import { initProtos, readLive } from '../src/realtime.js';
import { encodeBundle } from '../src/feed-bundle.js';

const dir = fileURLToPath(new URL('../public/proto/', import.meta.url));
const root = new protobuf.Root();
root.resolvePath = (_o, t) => dir + t.replace(/^.*?(com\/google\/)/, 'com/google/');

test('one damaged feed does not take the other trains away', async () => {
  await initProtos(dir);
  await root.load('com/google/transit/realtime/gtfs-realtime.proto');
  const T = root.lookupType('transit_realtime.FeedMessage');
  const feed = (id, routeId) => T.encode(T.fromObject({ header: { gtfsRealtimeVersion: '2.0', timestamp: 1000 },
    entity: [{ id, tripUpdate: { trip: { tripId: id, routeId }, stopTimeUpdate: [{ stopId: '127N', arrival: { time: 1100 } }] } }] })).finish();
  const error = console.error; console.error = () => {};
  try {
    const { trips } = readLive(encodeBundle([
      { name: 'gtfs', ver: 'a', bytes: feed('t1', '1') },
      { name: 'gtfs-l', ver: 'b', bytes: new Uint8Array(40).fill(0xff) },
    ]));
    assert.ok(trips.trips.has('t1'));
    assert.ok(trips.errors.includes('gtfs-l') && !trips.errors.includes('gtfs'));
  } finally { console.error = error; }
});
