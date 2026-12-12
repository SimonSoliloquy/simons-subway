// Server-side relay for the MTA subway feeds, with a short shared cache.
//
// The MTA data-feed terms do not allow an app to serve end users data directly from MTA
// servers, so the browser reads the feeds from here. Runs as a Vercel function in production
// and as Vite middleware in development (see vite.config.js), so it uses only Node's own
// request/response API.
import { brotliCompressSync, gzipSync, constants as zlib } from 'node:zlib';

const MTA = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/';
import { FEEDS } from '../src/mta-feeds.js';
import { BUNDLE_TRIP_FEEDS, buildBundle, feedHeaderTime, feedVersion, freshUntil, nextFetchIn, parseHave } from '../src/feed-bundle.js';
export { FEEDS };

// `?feed=bundle`: the trip feeds and alerts in one response, as on Cloudflare (src/feed-bundle.js).
// No shared cache here: the dev server and Vercel fetch each feed from the MTA every time. Trip
// feeds also give their header time (s) and until when (ms) they are current, as on Cloudflare.
async function getFeed(name) {
  const feed = FEEDS[name];
  const upstream = await fetch(MTA + feed.path, { signal: AbortSignal.timeout(8000) });
  if (!upstream.ok) throw new Error('MTA responded ' + upstream.status);
  const bytes = new Uint8Array(await upstream.arrayBuffer());
  const now = Date.now(), ts = feed.trips ? feedHeaderTime(bytes) : 0;
  return { bytes, ver: await feedVersion(bytes), ts, fresh: feed.trips ? freshUntil(ts, now) : now + feed.ttl * 1000 };
}

// the store apps (Capacitor) load the page from their own origin and read the feeds from here
const APP_ORIGINS = new Set(['capacitor://localhost', 'https://localhost', 'ionic://localhost']);

export default async function handler(req, res) {
  const origin = req.headers?.origin;
  res.setHeader('Vary', 'Origin');
  if (origin && APP_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Expose-Headers', 'X-Feed-Next');
  }
  const params = new URL(req.url, 'http://localhost').searchParams;
  const name = params.get('feed');
  const bundle = name === 'bundle';
  const feed = bundle ? { type: 'application/octet-stream', ttl: 0 } : Object.hasOwn(FEEDS, name) ? FEEDS[name] : null;
  if (!feed) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain');
    res.end('Unknown feed');
    return;
  }
  try {
    let body, ttl = feed.ttl;
    if (bundle) {
      const trips = [];
      const b = await buildBundle(async (n) => {
        const f = await getFeed(n);
        if (BUNDLE_TRIP_FEEDS.includes(n)) trips.push(f);
        return f;
      }, parseHave(params.get('have')));
      if (!b) throw new Error('every feed failed');
      body = Buffer.from(b);
      const next = nextFetchIn(trips, Date.now());
      if (next != null) res.setHeader('X-Feed-Next', String(next)); // ms until the next MTA copy is out
    } else {
      const f = await getFeed(name);
      body = Buffer.from(f.bytes);
      // a trip feed is shared until just after the MTA's next publish, as on Cloudflare
      if (feed.trips) ttl = Math.min(feed.ttl * 2, Math.max(1, Math.ceil((f.fresh - Date.now()) / 1000)));
    }
    // the CDN does not compress protobuf itself, and the feeds shrink about 7x (gtfs: 400 KB -> 55 KB)
    const accept = String(req.headers?.['accept-encoding'] || '');
    res.setHeader('Vary', 'Origin, Accept-Encoding');
    if (/\bbr\b/.test(accept)) {
      body = brotliCompressSync(body, { params: { [zlib.BROTLI_PARAM_QUALITY]: 5 } });
      res.setHeader('Content-Encoding', 'br');
    } else if (/\bgzip\b/.test(accept)) {
      body = gzipSync(body, { level: 6 });
      res.setHeader('Content-Encoding', 'gzip');
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', feed.type);
    res.setHeader('Cache-Control', bundle ? 'no-store' : `public, max-age=0, s-maxage=${ttl}, stale-while-revalidate=${feed.trips ? 1 : ttl * 2}`);
    res.end(body);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'text/plain');
    res.setHeader('Cache-Control', 'no-store');
    res.end('MTA feed unavailable: ' + err.message);
  }
}
