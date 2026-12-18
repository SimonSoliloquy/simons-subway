// Getting on screen, and staying there, with the signal a phone has in the subway
// (Simon, 2026-12-18: "a friend couldn't get it to work on the phone in the subway").

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** fetch with a time limit that covers the body too: a request that hangs in a tunnel gives up. */
export async function fetchWithin(url, ms, read, opts = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error('timed out')), ms);
  try { return await read(await fetch(url, { ...opts, signal: ctl.signal })); } finally { clearTimeout(timer); }
}

/** Keep trying fn until it works, waiting 1, 2, 4 then 8 s (or until the phone is back online). */
export async function persist(fn, { onRetry = () => {}, waitFor = (ms) => Promise.race([wait(ms), backOnline()]) } = {}) {
  for (let n = 0; ; n++) {
    try { return await fn(); } catch (err) {
      if (err?.fatal) throw err;
      onRetry(err, n);
      await waitFor(Math.min(8000, 1000 * 2 ** n));
    }
  }
}
const backOnline = () => new Promise((r) => {
  if (typeof addEventListener === 'function' && globalThis.navigator?.onLine === false) addEventListener('online', r, { once: true });
});

/**
 * A data file of the site. A dropped connection or a server error throws (so persist() tries again);
 * only a file that really is not there gives null when it is optional. Before, any hiccup while
 * loading an optional file quietly drew the map without its layout or names.
 */
export function getJson(url, { optional = false, ms = 30_000 } = {}) {
  return fetchWithin(url, ms, async (r) => {
    if (r.status === 404 && optional) return null;
    if (!r.ok) throw Object.assign(new Error(`${url} → HTTP ${r.status}`), { fatal: r.status === 404 });
    return r.json();
  });
}

// ---- the last live data, kept on the phone ----
// Opened with no signal, the map starts from the last feeds it saw: each trip carries its predicted
// times, so the trains can still be placed. It is marked as not real time (isStale in main.js).
const FEED_CACHE = 'subway-feeds', FEED_KEY = 'https://saved.simons-subway/feeds';
export const SAVED_FEED_MAX_S = 20 * 60;
export async function saveFeeds(bytes) {
  try {
    const c = await caches.open(FEED_CACHE);
    await c.put(FEED_KEY, new Response(bytes, { headers: { 'X-Saved': String(Math.round(Date.now() / 1000)) } }));
  } catch { /* private browsing, or no room: nothing is kept */ }
}
export async function savedFeeds(now = Date.now() / 1000) {
  try {
    const r = await (await caches.open(FEED_CACHE)).match(FEED_KEY);
    if (!r || now - Number(r.headers.get('X-Saved')) > SAVED_FEED_MAX_S) return null;
    return new Uint8Array(await r.arrayBuffer());
  } catch { return null; }
}

// ---- new versions ----
// public/sw.js keeps the whole page on the phone and opens it from there. When a new version has
// been downloaded, the page reloads itself at a moment nobody is using it.
const VIEW_KEY = 'subway-view';
const IDLE_MS = 60_000, CHECK_MS = 30 * 60_000;
/** busy(): true while a reload would interrupt something; view(): what to restore after it. */
export function keepUpToDate({ base, busy, view }) {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  let ready = false, hadOne = !!sw.controller, lastTouch = Date.now(), lastCheck = Date.now();
  for (const ev of ['pointerdown', 'keydown', 'wheel']) addEventListener(ev, () => { lastTouch = Date.now(); }, { passive: true, capture: true });
  const apply = (returning) => {
    if (!ready || busy() || (!returning && Date.now() - lastTouch < IDLE_MS)) return;
    ready = false;
    try { sessionStorage.setItem(VIEW_KEY, JSON.stringify({ at: Date.now(), ...view() })); } catch { /* opens on the whole map */ }
    location.reload();
  };
  sw.addEventListener('controllerchange', () => { if (hadOne) ready = true; hadOne = true; });
  sw.register(base + 'sw.js', { scope: base }).catch((err) => console.warn('not kept for offline use', err));
  const check = (returning) => {
    apply(returning);
    if (Date.now() - lastCheck < CHECK_MS) return;
    lastCheck = Date.now();
    sw.getRegistration(base).then((r) => r?.update()).catch(() => {});
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(true); });
  setInterval(() => { if (document.visibilityState === 'visible') check(false); }, 20_000);
}
/** The view kept across such a reload (once, and only just after it). */
export function savedView() {
  try {
    const v = JSON.parse(sessionStorage.getItem(VIEW_KEY) || 'null');
    sessionStorage.removeItem(VIEW_KEY);
    return v && Date.now() - v.at < 30_000 && [...v.target, ...v.position].every(Number.isFinite) ? v : null;
  } catch { return null; }
}
