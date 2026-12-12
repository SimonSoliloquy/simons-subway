// One request for all the live data the map shows: the seven trip feeds and the alerts.
// Shared by the Cloudflare relay (cf/worker.js), the Vercel / dev-server relay (api/mta.js) and the
// page (src/realtime.js), so all three speak the same format.
//
// The page asks once per MTA publish (about every 10 s, see "When to fetch again" below), and the
// bundle sends only what changed: the page
// says which version of each feed it has (`?feed=bundle&have=gtfs:1a2b3c4d,...`) and a feed whose
// bytes are the same comes back as "unchanged", with no bytes. A version is the first 8 hex digits
// of the feed's SHA-1, worked out once when the relay fetches it from the MTA.
//
// Format (all numbers big-endian):
//   "SSB1"
//   per feed: u8 name length, name, u8 version length, version, u32 byte length, bytes
// A byte length of 0 means "unchanged, keep the copy you have". A feed the MTA failed to send is
// left out, and the page treats it as failed this time.

export const BUNDLE_TRIP_FEEDS = ['gtfs', 'gtfs-ace', 'gtfs-bdfm', 'gtfs-g', 'gtfs-jz', 'gtfs-nqrw', 'gtfs-l'];
export const BUNDLE_FEEDS = [...BUNDLE_TRIP_FEEDS, 'alerts'];

const MAGIC = [0x53, 0x53, 0x42, 0x31]; // "SSB1"
const enc = new TextEncoder(), dec = new TextDecoder();

/** First 8 hex digits of the SHA-1 of the bytes. */
export async function feedVersion(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes));
  return [...h.slice(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** "gtfs:1a2b3c4d,alerts:..." -> Map name -> version. Ignores anything malformed. */
export function parseHave(str) {
  const have = new Map();
  for (const part of String(str || '').split(',').slice(0, 32)) {
    const [name, ver] = part.split(':');
    if (BUNDLE_FEEDS.includes(name) && /^[0-9a-f]{1,16}$/.test(ver || '')) have.set(name, ver);
  }
  return have;
}
export const haveParam = (versions) => [...versions].map(([n, v]) => `${n}:${v}`).join(',');

/** entries: [{name, ver, bytes}] (bytes null when unchanged) -> Uint8Array. */
export function encodeBundle(entries) {
  const parts = entries.map((e) => ({ name: enc.encode(e.name), ver: enc.encode(e.ver), bytes: e.bytes || new Uint8Array(0) }));
  const size = 4 + parts.reduce((t, p) => t + 1 + p.name.length + 1 + p.ver.length + 4 + p.bytes.length, 0);
  const out = new Uint8Array(size), view = new DataView(out.buffer);
  out.set(MAGIC, 0);
  let o = 4;
  for (const p of parts) {
    out[o++] = p.name.length; out.set(p.name, o); o += p.name.length;
    out[o++] = p.ver.length; out.set(p.ver, o); o += p.ver.length;
    view.setUint32(o, p.bytes.length); o += 4;
    out.set(p.bytes, o); o += p.bytes.length;
  }
  return out;
}

/** Uint8Array -> [{name, ver, bytes}] (bytes null when unchanged). Throws on a bad bundle. */
export function decodeBundle(buf) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.length < 4 || MAGIC.some((b, i) => buf[i] !== b)) throw new Error('not a feed bundle');
  const out = [];
  let o = 4;
  const need = (n) => { if (o + n > buf.length) throw new Error('feed bundle cut short'); };
  while (o < buf.length) {
    need(1); const nl = buf[o++]; need(nl); const name = dec.decode(buf.subarray(o, o + nl)); o += nl;
    need(1); const vl = buf[o++]; need(vl); const ver = dec.decode(buf.subarray(o, o + vl)); o += vl;
    need(4); const len = view.getUint32(o); o += 4;
    need(len); const bytes = len ? buf.subarray(o, o + len) : null; o += len;
    out.push({ name, ver, bytes });
  }
  return out;
}

// ---- When to fetch again ----
// The MTA publishes every trip feed on one 10 s grid (header times ending in 0), and a new copy can
// be read 0.2-0.7 s after its header time (measured 2026-12-11). So a copy is kept until 1 s after
// the next publish, and the page is told how long that is (`X-Feed-Next`, in ms, relative to the
// response so the phone's clock does not matter). That puts the map within about 1-2 s of each
// publish with one request per publish, where a fixed 5 s poll was up to 10 s behind with two.
export const PUBLISH_MS = 10_000;
export const PUBLISH_LAG_MS = 1_000; // after the header time before the new copy is surely out
export const RETRY_MS = 1_500; // the MTA was late: look again this soon
const RECENT_MS = 15_000; // a feed older than this has stalled and does not set the pace

/** The FeedHeader timestamp (s) of GTFS-realtime bytes, read without a protobuf library; 0 if none. */
export function feedHeaderTime(b) {
  let o = 0;
  const varint = () => {
    let r = 0, s = 1, x;
    do { if (o >= b.length) throw new Error('cut short'); x = b[o++]; r += (x & 127) * s; s *= 128; } while (x & 128);
    return r;
  };
  const skip = (wire) => {
    if (wire === 0) varint();
    else if (wire === 2) { const n = varint(); o += n; }
    else if (wire === 1) o += 8;
    else if (wire === 5) o += 4;
    else throw new Error('bad wire type');
  };
  try {
    while (o < b.length) {
      const key = varint();
      if (key >>> 3 !== 1 || (key & 7) !== 2) { skip(key & 7); continue; }
      const end = o + varint(); // FeedMessage.header
      while (o < end) {
        const k = varint();
        if (k >>> 3 === 3 && (k & 7) === 0) return varint(); // FeedHeader.timestamp
        skip(k & 7);
      }
      return 0;
    }
  } catch { /* not a feed */ }
  return 0;
}

/** Until when (ms) a trip-feed copy with header time ts (s), fetched at now (ms), is current. */
export function freshUntil(ts, now) {
  if (!ts) return now + RETRY_MS;
  return Math.max(ts * 1000 + PUBLISH_MS + PUBLISH_LAG_MS, now + RETRY_MS);
}

/**
 * ms until the page should ask again, from the trip feeds it was just sent ([{ts, fresh}]): the
 * soonest of their next copies, leaving out feeds that have stalled. null when none is current.
 */
export function nextFetchIn(feeds, now) {
  let next = Infinity;
  for (const f of feeds) if (f.ts && now - f.ts * 1000 <= RECENT_MS) next = Math.min(next, f.fresh - now);
  return Number.isFinite(next) ? Math.max(0, Math.round(next)) : null;
}

/**
 * The page's wait (ms, from the start of its fetch) before the next one: nextIn (the relay's
 * X-Feed-Next) after the reply came in tookMs later, spread over 0.4 s so phones do not all reach
 * the relay at once, never under 1.5 s nor over 15 s. fallback when the relay did not say.
 */
export function planLiveGap(nextIn, tookMs, fallback, jitter = Math.random() * 400) {
  if (nextIn == null || !Number.isFinite(nextIn)) return fallback;
  return Math.round(tookMs + Math.min(15_000, Math.max(RETRY_MS, nextIn + jitter)));
}

/**
 * The bundle for a request. getFeed(name) -> Promise<{bytes: Uint8Array, ver}> (it fetches or reads
 * the relay's cache); have: what the page already has. Returns null when every feed failed.
 */
export async function buildBundle(getFeed, have) {
  const got = await Promise.allSettled(BUNDLE_FEEDS.map((name) => getFeed(name)));
  const entries = [];
  got.forEach((r, i) => {
    if (r.status !== 'fulfilled') return;
    const name = BUNDLE_FEEDS[i], { bytes, ver } = r.value;
    entries.push({ name, ver, bytes: have.get(name) === ver ? null : bytes });
  });
  return entries.length ? encodeBundle(entries) : null;
}
