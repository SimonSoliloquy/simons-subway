// What the store apps can do that the website cannot, behind one small module so the page keeps
// working unchanged in a browser. Every call here is a no-op (or falls back to the web API) when
// the page is not running inside the Capacitor app.
//
// - Arrival alerts: local notifications scheduled on the phone for the stop before the rider's
//   stop and for the stop itself, so they fire with the app closed. No server, no Worker request.
// - "My train": an iOS Live Activity (lock screen, Dynamic Island) that counts down to the rider's
//   stop on its own; on Android an ongoing notification with the same text.
// - The station widget (iOS): the app leaves the next arrivals at the saved station where the
//   widget can read them (an App Group); the widget counts them down until they pass.
// - Haptics, the native share sheet, location for "Nearest station" and the AR view, and links that
//   open the app.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Share } from '@capacitor/share';
import { Geolocation } from '@capacitor/geolocation';
import { App } from '@capacitor/app';

export const NATIVE = Capacitor.isNativePlatform();
export const PLATFORM = Capacitor.getPlatform(); // 'ios' | 'android' | 'web'
const IOS = PLATFORM === 'ios', ANDROID = PLATFORM === 'android';
// ios/App/App/SubwayNativePlugin.swift: Live Activity, widget data, links from Siri and widgets
const SubwayNative = registerPlugin('SubwayNative');

const quiet = (p) => Promise.resolve(p).catch((err) => console.warn('native call failed', err?.message || err));

// ---------- haptics ----------
export function haptic(kind = 'tap') {
  if (!NATIVE) { if (kind !== 'tap') try { navigator.vibrate?.([200, 100, 200]); } catch { /* none */ } return; }
  if (kind === 'success') quiet(Haptics.notification({ type: NotificationType.Success }));
  else if (kind === 'warning') quiet(Haptics.notification({ type: NotificationType.Warning }));
  else quiet(Haptics.impact({ style: ImpactStyle.Light }));
}

// ---------- share sheet ----------
/** The system share sheet in the app; false when the caller should fall back to the web ways. */
export async function nativeShare({ title, text, url }) {
  if (!NATIVE) return false;
  try { await Share.share({ title, text, url, dialogTitle: title }); } catch { /* dismissed */ }
  return true;
}

// ---------- arrival notifications ----------
const NEAR_ID = 4101, ARRIVE_ID = 4102, RIDE_ONGOING_ID = 4100;
export async function notificationsAllowed() {
  if (!NATIVE) return false;
  try { return (await LocalNotifications.checkPermissions()).display === 'granted'; } catch { return false; }
}
export async function askNotifications() {
  if (!NATIVE) return false;
  try {
    let p = await LocalNotifications.checkPermissions();
    if (p.display !== 'granted' && p.display !== 'denied') p = await LocalNotifications.requestPermissions();
    return p.display === 'granted';
  } catch { return false; }
}

/**
 * Which alerts to schedule for a ride: one as the train leaves the stop before the rider's stop
 * (or 90 s before arriving when the rider's stop is next), one on arrival. Pure, for tests.
 * stus: the trip's upcoming stops [{parent, arr}] in order; destIds: the rider's stop (all ids of
 * its complex); now: unix seconds. Returns [{id, at, kind}] in the future only.
 */
export function arrivalPlan(stus, destIds, now) {
  const i = stus.findIndex((s) => destIds.has(s.parent));
  if (i < 0) return [];
  const arrive = stus[i].arr;
  const near = i > 0 ? Math.max(stus[i - 1].arr, arrive - 300) : arrive - 90;
  const plan = [];
  if (near > now + 5 && near < arrive - 20) plan.push({ id: NEAR_ID, at: near, kind: 'near' });
  if (arrive > now + 5) plan.push({ id: ARRIVE_ID, at: arrive, kind: 'arrive' });
  return plan;
}

let scheduled = ''; // what is scheduled now, so a refresh that changes nothing touches nothing
/** Schedule (or move) the ride's two alerts; texts: {near: {title, body}, arrive: {title, body}}. */
export async function scheduleArrival(plan, texts) {
  if (!NATIVE) return;
  // Feed times wobble by a few seconds every refresh; move an alert only when it shifts by 20 s+.
  const key = plan.map((p) => `${p.id}@${Math.round(p.at / 20)}`).join(',');
  if (key === scheduled) return;
  if (!(await notificationsAllowed())) return;
  scheduled = key;
  await quiet(LocalNotifications.cancel({ notifications: [{ id: NEAR_ID }, { id: ARRIVE_ID }] }));
  if (!plan.length) return;
  await quiet(LocalNotifications.schedule({
    notifications: plan.map((p) => ({
      id: p.id, title: texts[p.kind].title, body: texts[p.kind].body,
      // inexact on Android: an exact alarm would send people to the "Alarms & reminders" settings
      // page first; allowWhileIdle still fires in light sleep, at worst a little late
      schedule: { at: new Date(p.at * 1000), allowWhileIdle: true },
      isExactNotification: false,
      extra: { url: 'simonssubway://ride' },
    })),
  }));
}
export async function cancelArrival() {
  if (!NATIVE || !scheduled) return;
  scheduled = '';
  await quiet(LocalNotifications.cancel({ notifications: [{ id: NEAR_ID }, { id: ARRIVE_ID }] }));
}

// ---------- "My train": Live Activity (iOS) / ongoing notification (Android) ----------
let liveKey = '', liveOn = false;
/**
 * Start or update "My train". ride: {route, color, textColor, headsign, destName, nextStop,
 * arrival (unix s at the rider's stop, or 0), stopsLeft, status}.
 */
export async function showLiveRide(ride) {
  if (!NATIVE) return;
  const key = JSON.stringify({ ...ride, arrival: Math.round((ride.arrival || 0) / 20) });
  if (key === liveKey) return;
  liveKey = key;
  if (IOS) {
    await quiet(liveOn ? SubwayNative.updateRide(ride) : SubwayNative.startRide(ride));
    liveOn = true;
  } else if (ANDROID && (await notificationsAllowed())) {
    liveOn = true;
    await quiet(LocalNotifications.schedule({
      notifications: [{
        id: RIDE_ONGOING_ID, ongoing: true, autoCancel: false, silent: true, isExactNotification: false,
        title: `${ride.route} train to ${ride.headsign}`,
        body: `${ride.status}${ride.arrival ? ` · due ${clock(ride.arrival)}` : ''}`,
        extra: { url: 'simonssubway://ride' },
      }],
    }));
  }
}
export async function endLiveRide(finalStatus = '') {
  // not only when this launch started it: a ride can end after the app was closed and reopened
  if (!NATIVE) return;
  liveOn = false; liveKey = '';
  if (IOS) await quiet(SubwayNative.endRide({ status: finalStatus }));
  else await quiet(LocalNotifications.cancel({ notifications: [{ id: RIDE_ONGOING_ID }] }));
}
const clock = (ts) => new Date(ts * 1000).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });

// ---------- the station widget (iOS) ----------
let widgetKey = '';
/** station: {id, name, arrivals: [{route, color, textColor, headsign, dir, arr}]} or null. */
export async function saveWidgetStation(station) {
  if (!IOS) return;
  const key = JSON.stringify(station && { ...station, arrivals: station.arrivals.map((a) => [a.route, a.headsign, Math.round(a.arr / 30)]) });
  if (key === widgetKey) return;
  widgetKey = key;
  await quiet(SubwayNative.setWidgetStation({ station }));
}

// ---------- location: "Nearest station" ----------
/** {lat, lon} of the phone (or the browser, with permission), or throws with a readable message. */
export async function currentPosition() {
  if (NATIVE) {
    const perm = await Geolocation.requestPermissions({ permissions: ['location'] }).catch(() => null);
    if (perm && perm.location === 'denied') throw new Error('Location is turned off for Simon\'s Subway in Settings.');
    try {
      const p = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 15_000, maximumAge: 60_000 });
      return { lat: p.coords.latitude, lon: p.coords.longitude };
    } catch (err) {
      if (/denied|permission/i.test(err?.message || '')) throw new Error('Location is turned off for Simon\'s Subway in Settings.');
      throw new Error('Could not find your location. Try again above ground or near a window.');
    }
  }
  if (!navigator.geolocation) throw new Error('This browser cannot share its location.');
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
    (err) => reject(new Error(err.code === 1 ? 'Location permission was declined.' : 'Could not find your location.')),
    { enableHighAccuracy: false, timeout: 15_000, maximumAge: 60_000 },
  ));
}
/**
 * Follows the phone's position for the AR view: calls back with {lat, lon, acc} (acc: metres) on each
 * fix, and with an Error when location is off. Returns a function that stops following.
 */
export function watchPosition(cb) {
  const fix = (c) => cb({ lat: c.latitude, lon: c.longitude, acc: c.accuracy || 0 });
  const fail = (err) => cb(new Error(/denied|permission/i.test(err?.message || '') || err?.code === 1
    ? 'Location is turned off for Simon\'s Subway.' : 'Could not find your location. Try again outdoors.'));
  if (NATIVE) {
    let id = null, stopped = false;
    Geolocation.requestPermissions({ permissions: ['location'] }).catch(() => null).then(() => (stopped ? null
      : Geolocation.watchPosition({ enableHighAccuracy: true, timeout: 20_000, maximumAge: 2_000 }, (p, err) => (err ? fail(err) : p && fix(p.coords)))))
      .then((w) => { id = w; if (stopped && w) Geolocation.clearWatch({ id: w }); })
      .catch(fail);
    return () => { stopped = true; if (id) quiet(Geolocation.clearWatch({ id })); };
  }
  if (!navigator.geolocation) { cb(new Error('This browser cannot share its location.')); return () => {}; }
  const id = navigator.geolocation.watchPosition((p) => fix(p.coords), fail, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 2_000 });
  return () => navigator.geolocation.clearWatch(id);
}
/**
 * The nearest stations to a point. origin: subway.json's [LAT0, LON0, KX, KZ] (the map's linear
 * projection, km); stations: [{id, x, z}] in that projection. Returns [{id, km}] nearest first.
 */
export function nearestStations({ lat, lon }, origin, stations, n = 3) {
  const [LAT0, LON0, KX, KZ] = origin;
  const x = (lon - LON0) * KX, z = -(lat - LAT0) * KZ;
  return stations.map((s) => ({ id: s.id, km: Math.hypot(s.x - x, s.z - z) }))
    .sort((a, b) => a.km - b.km).slice(0, n);
}

// ---------- back from the background ----------
/** Calls back when the app comes back to the front (the page also sees visibilitychange). */
export function onResume(cb) {
  if (NATIVE) quiet(App.addListener('resume', cb));
}

// ---------- links that open the app ----------
/**
 * Calls back with each link that opens the app: a ride link (Universal Link / App Link to
 * simonsoliloquy.com/simons-subway/?ride=…), a tapped notification, the widget, or Siri
 * (simonssubway://station/<id>, simonssubway://ride, simonssubway://nearest).
 */
export function onAppLink(cb) {
  if (!NATIVE) return;
  // the same link can arrive twice (launch URL and appUrlOpen): take it once
  let last = '', lastAt = 0;
  const once = (url) => {
    if (!url || (url === last && Date.now() - lastAt < 3000)) return;
    last = url; lastAt = Date.now();
    cb(url);
  };
  quiet(App.addListener('appUrlOpen', (e) => once(e.url)));
  App.getLaunchUrl().then((r) => once(r?.url)).catch(() => {});
  quiet(LocalNotifications.addListener('localNotificationActionPerformed', (a) => once(a.notification?.extra?.url)));
  if (IOS) {
    quiet(SubwayNative.addListener('link', (e) => once(e.url)));
    const take = () => SubwayNative.takePendingLink().then((r) => once(r?.url)).catch(() => {});
    take();
    quiet(App.addListener('resume', take));
  }
}
/** The link as {kind: 'ride'|'trip'|'station'|'myride'|'nearest', ...}, or null. Pure, for tests. */
export function parseAppLink(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol === 'simonssubway:') {
    const [kind, id] = [u.hostname, decodeURIComponent(u.pathname.replace(/^\//, ''))];
    if (kind === 'station' && id) return { kind: 'station', id };
    if (kind === 'ride') return { kind: 'myride' };
    if (kind === 'nearest') return { kind: 'nearest' };
    return null;
  }
  const q = u.searchParams;
  if (q.get('ride')) return { kind: 'ride', q };
  if (q.get('trip')) return { kind: 'trip', q };
  if (q.get('station')) return { kind: 'station', id: q.get('station') };
  return null;
}
