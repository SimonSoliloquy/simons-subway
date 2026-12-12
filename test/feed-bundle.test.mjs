// The live data in one request per MTA publish (src/feed-bundle.js): the format, "unchanged" feeds
// that send no bytes, failed feeds left out, when to ask again, and the dev / Vercel relay serving
// it. Run: npm test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import handler from '../api/mta.js';
import {
  BUNDLE_FEEDS, buildBundle, decodeBundle, encodeBundle, feedHeaderTime, feedVersion, freshUntil, haveParam,
  nextFetchIn, parseHave, planLiveGap,
} from '../src/feed-bundle.js';
import { FEEDS } from '../src/mta-feeds.js';

const bytes = (s) => new TextEncoder().encode(s);

test('a bundle decodes to what was encoded, with unchanged feeds as null', () => {
  const entries = [
    { name: 'gtfs', ver: '0a1b2c3d', bytes: bytes('trains on the 1 2 3') },
    { name: 'gtfs-l', ver: 'ffff0000', bytes: null },
    { name: 'alerts', ver: '12345678', bytes: new Uint8Array(70_000).fill(7) },
  ];
  const out = decodeBundle(encodeBundle(entries));
  assert.equal(out.length, 3);
  assert.deepEqual(out.map((e) => [e.name, e.ver]), entries.map((e) => [e.name, e.ver]));
  assert.deepEqual([...out[0].bytes], [...entries[0].bytes]);
  assert.equal(out[1].bytes, null);
  assert.equal(out[2].bytes.length, 70_000);
});

test('a bad or cut-short bundle throws instead of giving wrong data', () => {
  assert.throws(() => decodeBundle(bytes('nope')), /not a feed bundle/);
  const good = encodeBundle([{ name: 'gtfs', ver: 'aa', bytes: bytes('abcdef') }]);
  assert.throws(() => decodeBundle(good.subarray(0, good.length - 2)), /cut short/);
});

test('"have" keeps only known feeds with hex versions', () => {
  const have = parseHave('gtfs:0a1b2c3d,alerts:XYZ,../etc:12,gtfs-l:ff,ene:12');
  assert.deepEqual([...have], [['gtfs', '0a1b2c3d'], ['gtfs-l', 'ff']]);
  assert.equal(haveParam(have), 'gtfs:0a1b2c3d,gtfs-l:ff');
  assert.equal(parseHave(null).size, 0);
});

test('the bundle sends only changed feeds and leaves out failed ones', async () => {
  const data = Object.fromEntries(BUNDLE_FEEDS.map((n) => [n, bytes('feed ' + n)]));
  const vers = Object.fromEntries(await Promise.all(BUNDLE_FEEDS.map(async (n) => [n, await feedVersion(data[n])])));
  const getFeed = async (n) => { if (n === 'gtfs-g') throw new Error('MTA down'); return { bytes: data[n], ver: vers[n] }; };
  const out = decodeBundle(await buildBundle(getFeed, new Map([['gtfs', vers.gtfs], ['alerts', 'deadbeef']])));
  const by = Object.fromEntries(out.map((e) => [e.name, e]));
  assert.equal(out.length, BUNDLE_FEEDS.length - 1);
  assert.equal(by['gtfs-g'], undefined);        // failed: left out
  assert.equal(by.gtfs.bytes, null);            // same version: no bytes
  assert.equal(by.alerts.ver, vers.alerts);     // different version: sent
  assert.deepEqual([...by.alerts.bytes], [...data.alerts]);
  assert.equal(await buildBundle(async () => { throw new Error('down'); }, new Map()), null);
});

// A FeedMessage as the MTA sends it: header {version "2.0", incrementality 0, timestamp, NYCT
// extension (field 1001)}, then one entity.
function feedBytes(ts) {
  const varint = (n) => { const o = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; o.push(b); } while (n); return o; };
  const header = [0x0a, 3, ...bytes('2.0'), 0x10, 0, 0x18, ...varint(ts), 0xca, 0x3e, 5, 0x0a, 3, ...bytes('1.0')];
  return new Uint8Array([0x0a, header.length, ...header, 0x12, 4, 0x0a, 2, 0x41, 0x42]);
}

test('the header time is read from feed bytes without a protobuf library', () => {
  assert.equal(feedHeaderTime(feedBytes(1797049230)), 1797049230);
  assert.equal(feedHeaderTime(bytes('not a feed')), 0);
  assert.equal(feedHeaderTime(new Uint8Array(0)), 0);
  assert.equal(feedHeaderTime(feedBytes(1797049230).subarray(0, 9)), 0); // cut short
});

test('a trip-feed copy is current until 1 s after the next 10 s publish', () => {
  const ts = 1797049230, now = ts * 1000 + 600;
  assert.equal(freshUntil(ts, now), (ts + 11) * 1000);
  // the MTA is late (still the old copy after the publish): look again in 1.5 s
  assert.equal(freshUntil(ts, (ts + 11) * 1000 + 200), (ts + 11) * 1000 + 1700);
  assert.equal(freshUntil(0, now), now + 1500);
});

test('the page is told when the soonest current feed has its next copy, stalled feeds aside', () => {
  const now = 1797049235_000;
  const feed = (ts) => ({ ts, fresh: freshUntil(ts, now) });
  assert.equal(nextFetchIn([feed(1797049230), feed(1797049230)], now), 6000);
  assert.equal(nextFetchIn([feed(1797049230), feed(1797049231)], now), 6000);
  // a feed stuck for a minute does not drag every page into 1.5 s retries
  assert.equal(nextFetchIn([feed(1797049230), feed(1797049175)], now), 6000);
  assert.equal(nextFetchIn([feed(1797049175)], now), null);
  assert.equal(nextFetchIn([], now), null);
});

test('the page plans its next fetch for just after the next copy, within 1.5-15 s', () => {
  assert.equal(planLiveGap(6000, 300, 5000, 0), 6300);
  assert.equal(planLiveGap(6000, 300, 5000, 400), 6700);
  assert.equal(planLiveGap(0, 300, 5000, 0), 1800);         // never hammers the relay
  assert.equal(planLiveGap(60_000, 300, 5000, 0), 15_300);  // never waits forever
  assert.equal(planLiveGap(null, 300, 5000), 5000);         // the relay did not say: every 5 s
  // one request per publish: half the old fixed 5 s poll
  assert.ok(planLiveGap(9000, 200, 5000) >= 9000);
});

test('the dev / Vercel relay serves the bundle', async () => {
  const realFetch = globalThis.fetch;
  const ts = Math.floor(Date.now() / 1000) - 3;
  globalThis.fetch = async (url) => new Response(/gtfs/.test(url) ? feedBytes(ts) : bytes('upstream ' + url));
  const headers = {};
  const body = await new Promise((resolve) => {
    const res = { statusCode: 0, setHeader: (k, v) => { headers[k.toLowerCase()] = v; }, end: resolve };
    handler({ url: '/api/mta?feed=bundle', headers: {} }, res);
  });
  globalThis.fetch = realFetch;
  assert.equal(headers['content-type'], 'application/octet-stream');
  assert.equal(headers['cache-control'], 'no-store');
  const out = decodeBundle(new Uint8Array(body));
  assert.deepEqual(out.map((e) => e.name), BUNDLE_FEEDS);
  assert.ok(out.every((e) => e.bytes?.length > 0));
  // when the next copy is out: 11 s after the header time, 3 s ago (a little slack for the test)
  const next = Number(headers['x-feed-next']);
  assert.ok(next > 6500 && next <= 8000, 'X-Feed-Next ' + headers['x-feed-next']);
});

test('the store apps can read X-Feed-Next across origins', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(feedBytes(Math.floor(Date.now() / 1000)));
  const headers = {};
  await new Promise((resolve) => {
    const res = { statusCode: 0, setHeader: (k, v) => { headers[k.toLowerCase()] = v; }, end: resolve };
    handler({ url: '/api/mta?feed=bundle', headers: { origin: 'capacitor://localhost' } }, res);
  });
  globalThis.fetch = realFetch;
  assert.equal(headers['access-control-expose-headers'], 'X-Feed-Next');
  const worker = readFileSync(new URL('../cf/worker.js', import.meta.url), 'utf8');
  assert.match(worker, /'Access-Control-Expose-Headers': 'X-Feed-Next'/);
});

test('the Cloudflare relay knows the bundle and is capped at 600 a minute per address', () => {
  const worker = readFileSync(new URL('../cf/worker.js', import.meta.url), 'utf8');
  const wrangler = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(worker, /name === 'bundle'/);
  assert.match(wrangler, /"FEEDS_LIMIT".*"limit": 600, "period": 60/);
});
