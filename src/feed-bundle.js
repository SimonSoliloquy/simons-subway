// One request for all the live data the map shows: the seven trip feeds and the alerts.
// Shared by the Cloudflare relay (cf/worker.js), the Vercel / dev-server relay (api/mta.js) and the
// page (src/realtime.js), so all three speak the same format.
//
// The page polls every 5 s (Simon, 2026-12-11), so the bundle sends only what changed: the page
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
