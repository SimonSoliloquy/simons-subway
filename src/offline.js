// Getting on screen, and staying there, with the signal a phone has in the subway
// (Simon, 2026-12-18: "a friend couldn't get it to work on the phone in the subway").

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** fetch with a time limit that covers the body too: a request that hangs in a tunnel gives up. */
export async function fetchWithin(url, ms, read, opts = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error('timed out')), ms);
  try { return await read(await fetch(url, { ...opts, signal: ctl.signal })); } finally { clearTimeout(timer); }
}

/**
 * A reply's headers and bytes, however slow the connection: it is given up only when nothing at all
 * has arrived for stallMs (or after maxMs). A fixed limit would cut off every reply on a slow phone.
 * A connection that failed throws with `lost` set; an answer with an error in it throws with `http`.
 */
export async function fetchBytes(url, { stallMs = 15_000, maxMs = 120_000 } = {}) {
  const ctl = new AbortController(), giveUp = () => ctl.abort(new Error('timed out'));
  let stall = setTimeout(giveUp, stallMs);
  const max = setTimeout(giveUp, maxMs);
  const moving = () => { clearTimeout(stall); stall = setTimeout(giveUp, stallMs); };
  try {
    const res = await fetch(url, { cache: 'no-store', signal: ctl.signal });
    moving();
    if (!res.ok) throw Object.assign(new Error(`${url} → HTTP ${res.status}`), { http: res.status });
    const parts = [], reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      moving(); parts.push(value);
    }
    const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { bytes.set(p, o); o += p.length; }
    return { headers: res.headers, bytes };
  } catch (err) {
    throw err.http ? err : Object.assign(new Error(err.message || 'connection failed', { cause: err }), { lost: true });
  } finally { clearTimeout(stall); clearTimeout(max); }
}

/**
 * Is the live data out of reach? failingSince: when (s) connections began to fail with none working
 * since, or 0; newest: the time (s) of the last data. A slow or dropped reply is not "no signal": the
 * trains drive on along their predicted times for a minute, unless the phone says it is offline or
 * the data is too old to place them (a phone opened again after a while).
 */
export const NO_SIGNAL_S = 60, TOO_OLD_S = 5 * 60;
export const signalLost = (failingSince, newest, online, now = Date.now() / 1000) =>
  !!failingSince && (online === false || now - failingSince > NO_SIGNAL_S || now - newest > TOO_OLD_S);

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
