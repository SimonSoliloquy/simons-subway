// Simon's Subway at https://simonsoliloquy.com/simons-subway/ on Cloudflare.
//
// The page and data are plain files (served free, no Worker code runs for them). Only
// /simons-subway/api/mta runs this code: the MTA feed relay that api/mta.js is on Vercel, with
// the same feeds and the same cache times, kept in Cloudflare's cache so one MTA fetch serves
// every visitor. A trip-feed copy is kept until just after the MTA's next 10 s publish.
//
// The page asks for `?feed=bundle`: the seven trip feeds and the alerts in one request, with only
// the feeds that changed since its last look (src/feed-bundle.js). The reply says, in X-Feed-Next,
// how many ms until the next copy is out, and the page asks again then: about 6 times a minute for
// an open, visible page (plus elevators every 2 min), half the old 5 s poll. The single feeds
// (`?feed=gtfs` etc.) still work.
//
// ⛔ Every request here is a Worker request on the account (Workers Paid since 2026-12-11, shared
// with the games' leaderboards and the rides Worker). Each address is capped by the rate-limit
// binding (FEEDS_LIMIT: 600 a minute, about 50 open phones; many phones on one mobile network can
// share one address) and gets 429 past it, so a loop in the page or a stuck tab stops there.
import { FEEDS } from '../src/mta-feeds.js';
import { BUNDLE_TRIP_FEEDS, buildBundle, feedHeaderTime, feedVersion, freshUntil, nextFetchIn, parseHave } from '../src/feed-bundle.js';

const MTA = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/';
const APP_ORIGINS = new Set(['capacitor://localhost', 'https://localhost', 'ionic://localhost']);

const text = (status, body, extra = {}) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', ...extra } });

/**
 * A feed's bytes, version, header time (s) and until when (ms) it is current, from Cloudflare's
 * cache or (when the MTA has published since) from the MTA. A trip-feed copy is kept until 1 s
 * after the next 10 s publish (freshUntil, src/feed-bundle.js), not a fixed time; the others keep
 * their fixed ttl. Entries stay in the cache a little longer and are checked against X-Fresh-Until.
 */
async function getFeed(name, ctx) {
  const feed = FEEDS[name];
  const cache = caches.default;
  const key = new Request(`https://cache.simons-subway/${name}`);
  const hit = await cache.match(key);
  if (hit && hit.headers.get('X-Feed-Version') && Number(hit.headers.get('X-Fresh-Until')) > Date.now()) {
    return {
      bytes: new Uint8Array(await hit.arrayBuffer()), ver: hit.headers.get('X-Feed-Version'),
      ts: Number(hit.headers.get('X-Feed-Ts')) || 0, fresh: Number(hit.headers.get('X-Fresh-Until')),
    };
  }
  const upstream = await fetch(MTA + feed.path, { signal: AbortSignal.timeout(8000) });
  if (!upstream.ok) throw new Error('MTA responded ' + upstream.status);
  const bytes = new Uint8Array(await upstream.arrayBuffer());
  const ver = await feedVersion(bytes);
  const now = Date.now();
  const ts = feed.trips ? feedHeaderTime(bytes) : 0;
  const fresh = feed.trips ? freshUntil(ts, now) : now + feed.ttl * 1000;
  ctx.waitUntil(cache.put(key, new Response(bytes, {
    headers: {
      'Content-Type': feed.type, 'Cache-Control': `public, max-age=${Math.ceil((fresh - now) / 1000) + 30}`,
      'X-Feed-Version': ver, 'X-Feed-Ts': String(ts), 'X-Fresh-Until': String(fresh),
    },
  })));
  return { bytes, ver, ts, fresh };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.endsWith('/api/mta')) return env.ASSETS.fetch(request);
    const origin = request.headers.get('Origin');
    const cors = origin && APP_ORIGINS.has(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'X-Feed-Next', Vary: 'Origin' }
      : { Vary: 'Origin' };
    const name = url.searchParams.get('feed');
    const bundle = name === 'bundle';
    const feed = !bundle && Object.hasOwn(FEEDS, name) ? FEEDS[name] : null;
    if (!bundle && !feed) return text(404, 'Unknown feed', cors);

    const who = request.headers.get('CF-Connecting-IP') || 'unknown';
    const { success } = env.FEEDS_LIMIT ? await env.FEEDS_LIMIT.limit({ key: who }) : { success: true };
    if (!success) return text(429, 'Too many requests: slow down', { ...cors, 'Retry-After': '60' });

    let body, type, next = null;
    try {
      if (bundle) {
        const trips = [];
        body = await buildBundle(async (n) => {
          const f = await getFeed(n, ctx);
          if (BUNDLE_TRIP_FEEDS.includes(n)) trips.push(f);
          return f;
        }, parseHave(url.searchParams.get('have')));
        if (!body) throw new Error('every feed failed');
        type = 'application/octet-stream';
        next = nextFetchIn(trips, Date.now());
      } else {
        body = (await getFeed(name, ctx)).bytes;
        type = feed.type;
      }
    } catch (err) {
      return text(502, 'MTA feed unavailable: ' + err.message, cors);
    }
    // Cloudflare does not compress protobuf on its own; the feeds shrink about 7x with gzip
    const gz = /\bgzip\b/.test(request.headers.get('Accept-Encoding') || '');
    const headers = {
      'Content-Type': type, 'Cache-Control': 'no-store',
      ...cors, Vary: 'Origin, Accept-Encoding',
      ...(next == null ? {} : { 'X-Feed-Next': String(next) }), // ms until the next MTA copy is out
    };
    if (!gz) return new Response(body, { headers });
    const stream = new Response(body).body.pipeThrough(new CompressionStream('gzip'));
    return new Response(stream, { headers: { ...headers, 'Content-Encoding': 'gzip' }, encodeBody: 'manual' });
  },
};
