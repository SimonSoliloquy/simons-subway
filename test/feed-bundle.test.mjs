// The live data in one request every 5 s (src/feed-bundle.js): the format, "unchanged" feeds that
// send no bytes, failed feeds left out, and the dev / Vercel relay serving it. Run: npm test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import handler from '../api/mta.js';
import { BUNDLE_FEEDS, buildBundle, decodeBundle, encodeBundle, feedVersion, haveParam, parseHave } from '../src/feed-bundle.js';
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

test('trip feeds are cached 5 s, to match the 5 s refresh', () => {
  for (const n of BUNDLE_FEEDS.filter((f) => f.startsWith('gtfs'))) assert.equal(FEEDS[n].ttl, 5);
});

test('the dev / Vercel relay serves the bundle', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => new Response(bytes('upstream ' + url));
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
});

test('the Cloudflare relay knows the bundle and is capped at 600 a minute per address', () => {
  const worker = readFileSync(new URL('../cf/worker.js', import.meta.url), 'utf8');
  const wrangler = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(worker, /name === 'bundle'/);
  assert.match(wrangler, /"FEEDS_LIMIT".*"limit": 600, "period": 60/);
});
