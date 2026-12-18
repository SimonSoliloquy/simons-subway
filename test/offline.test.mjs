import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fetchBytes, fetchWithin, getJson, persist, signalLost } from '../src/offline.js';

const withFetch = async (fake, run) => { const real = globalThis.fetch; globalThis.fetch = fake; try { return await run(); } finally { globalThis.fetch = real; } };
const now = () => Promise.resolve();

test('a dropped connection is tried again until it works, waiting longer each time', async () => {
  let calls = 0; const waits = [], told = [];
  const out = await withFetch(async () => { if (++calls < 4) throw new TypeError('Load failed'); return Response.json({ ok: 1 }); },
    () => persist(() => getJson('x'), { onRetry: (e, n) => told.push(n), waitFor: (ms) => { waits.push(ms); return now(); } }));
  assert.deepEqual(out, { ok: 1 }); assert.deepEqual(waits, [1000, 2000, 4000]); assert.deepEqual(told, [0, 1, 2]);
});

test('an optional map file is only left out when it does not exist, never because the signal dropped', async () => {
  assert.equal(await withFetch(async () => new Response('', { status: 404 }), () => getJson('x', { optional: true })), null);
  await assert.rejects(withFetch(async () => { throw new TypeError('Load failed'); }, () => getJson('x', { optional: true })));
  await assert.rejects(withFetch(async () => new Response('', { status: 503 }), () => getJson('x', { optional: true })));
});

test('a missing required file stops, instead of trying for ever', async () => {
  await assert.rejects(withFetch(async () => new Response('', { status: 404 }), () => persist(() => getJson('x'), { waitFor: now })), /404/);
});

test('a request that hangs is given up', async () => {
  await assert.rejects(withFetch((u, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))),
    () => fetchWithin('x', 20, (r) => r.text())), /timed out/);
});

const drip = (chunks, gap, hang = false) => async (u, { signal }) => new Response(new ReadableStream({
  async start(c) {
    signal.addEventListener('abort', () => { try { c.error(signal.reason); } catch { /* closed */ } });
    for (const b of chunks) { await new Promise((r) => setTimeout(r, gap)); if (signal.aborted) return; c.enqueue(new Uint8Array([b])); }
    if (!hang) c.close();
  },
}));
test('live data on a slow connection is waited for as long as bytes keep arriving', async () => {
  // 8 pieces 30 ms apart take 240 ms in all, well past the 100 ms allowed without any
  const r = await withFetch(drip([1, 2, 3, 4, 5, 6, 7, 8], 30), () => fetchBytes('x', { stallMs: 100 }));
  assert.deepEqual([...r.bytes], [1, 2, 3, 4, 5, 6, 7, 8]);
});
test('live data that stops arriving is given up as a lost connection; an error answer is not one', async () => {
  await assert.rejects(withFetch(drip([1, 2], 5, true), () => fetchBytes('x', { stallMs: 40 })), (e) => e.lost === true);
  await assert.rejects(withFetch(async () => { throw new TypeError('Load failed'); }, () => fetchBytes('x')), (e) => e.lost === true);
  await assert.rejects(withFetch(async () => new Response('', { status: 502 }), () => fetchBytes('x')), (e) => e.http === 502 && !e.lost);
});
test('the trains are only taken off the map when the signal is really gone', () => {
  const t = 1_000_000;
  assert.equal(signalLost(0, t - 10, true, t), false);
  assert.equal(signalLost(0, t - 10, false, t), false); // replies still come in, whatever the phone says
  assert.equal(signalLost(t - 5, t - 40, true, t), false); // one slow or dropped reply
  assert.equal(signalLost(t - 5, t - 40, false, t), true); // the phone says it is offline
  assert.equal(signalLost(t - 61, t - 90, true, t), true); // nothing for a minute
  assert.equal(signalLost(t - 1, t - 600, true, t), true); // opened again after ten minutes, no connection
});

// public/sw.js, run with a small stand-in for the browser's caches
function worker({ build = 'b1', files = ['./', 'assets/a.js', 'data/d.json'], store = new Map(), net }) {
  const src = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
    .replace("const BUILD = '', FILES = [];", `const BUILD = '${build}', FILES = ${JSON.stringify(files)};`);
  const on = {}, open = (k) => { if (!store.has(k)) store.set(k, new Map()); const m = store.get(k); return { match: async (u) => m.get(u)?.clone(), put: async (u, r) => void m.set(u, r) }; };
  const caches = { open: async (k) => open(k), keys: async () => [...store.keys()], delete: async (k) => store.delete(k),
    match: async (u) => { for (const m of store.values()) if (m.has(u)) return m.get(u).clone(); } };
  const self = { addEventListener: (t, f) => { on[t] = f; }, registration: { scope: 'https://x.test/s/' }, skipWaiting: now, clients: { claim: now } };
  vm.runInNewContext(src, { self, caches, fetch: net, URL, Response, Promise, Error });
  const run = (t) => new Promise((ok, no) => on[t]({ waitUntil: (p) => p.then(ok, no) }));
  const get = (path) => { let out = null; on.fetch({ request: { url: 'https://x.test/s/' + path, method: 'GET' }, respondWith: (p) => { out = p; } }); return out; };
  return { run, get, store };
}

test('kept on the phone: the page opens with no signal, live data always goes to the network', async () => {
  let up = true; const asked = [];
  const net = async (r) => { const u = r.url || r; asked.push(u); if (!up) throw new TypeError('offline'); return new Response('v1 ' + u); };
  const sw = worker({ net });
  await sw.run('install'); await sw.run('activate');
  up = false;
  assert.match(await (await sw.get('?station=127')).text(), /^v1/);
  assert.match(await (await sw.get('data/d.json')).text(), /^v1/);
  assert.equal(sw.get('api/mta?feed=bundle'), null);
  up = true; asked.length = 0;
  const next = worker({ build: 'b2', store: sw.store, net });
  await next.run('install'); await next.run('activate');
  assert.deepEqual(asked, ['https://x.test/s/', 'https://x.test/s/data/d.json']); // assets/a.js is not downloaded twice
  assert.deepEqual([...sw.store.keys()], ['subway-page-b2']);
});

test('an update that does not finish downloading leaves the kept version alone', async () => {
  const ok = async (u) => new Response('v1 ' + (u.url || u));
  const sw = worker({ net: ok });
  await sw.run('install'); await sw.run('activate');
  const bad = worker({ build: 'b2', store: sw.store, net: async (u) => { if (/d\.json/.test(u.url || u)) throw new TypeError('offline'); return ok(u); } });
  await assert.rejects(bad.run('install'));
  assert.match(await (await sw.get('')).text(), /^v1/);
});
