import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadNetwork, placeTrip, pointAt, offsetFlat, shapeSign, mapScale, MAX_MAG } from './network.js';
import { TrainRenderer, TokenRenderer, TOKEN_ASPECT, consistOf } from './trains.js';
import { createBudget } from './budget.js';
import { initProtos, fetchLive, fetchOutages, routeStatus, TRIP_FEED_NAMES } from './realtime.js';
import { planLiveGap } from './feed-bundle.js';
import * as native from './native.js';
import { createTwoFinger } from './gestures.js';
import { keepUpToDate, persist, savedView, signalLost } from './offline.js';
import { LabelLayer } from './label-layer.js';
import { besideSymbol, printedGap, textAngle } from './label-place.js';

// Trips and alerts come in one request, with only the feeds that changed, while the map is on
// screen: just after each MTA publish (every 10 s, refreshLive), so the map is 1-2 s behind the MTA
// rather than up to 10 s with the old fixed 5 s poll (Simon, 2026-12-11, of a 10 s poll: "I'm not
// sure that ten seconds is fast enough").
const LIVE_REFRESH_MS = 5_000; // fallback, when the relay does not say when the MTA publishes next
// Back on screen after a while away, each train glides along the track to where it is now
// (Simon: "just make the trains zoom to their current position"), over about a second.
const GLIDE_MS = 1_200;
const glide = { pending: false, until: 0 };
const OUTAGE_REFRESH_MS = 120_000;
const STALE_S = 60;        // MTA terms: older data must be flagged as possibly not real time
const KEEP_FAILED_FEED_S = 300; // a failed feed's last trains stay this long (flagged as not real time)
const BASE_Y = 0.1;        // km above ground of the lowest route layer
const TUBE_R = 0.016;      // km
const LANE_W = 0.1;        // map km between parallel services on a shared trunk
// Every service is its own line, side by side where services share a trunk (as on the MTA map).
const LANE_GROUPS = [['1', '2', '3'], ['4', '5', '6', '6X'], ['7', '7X'], ['A', 'C', 'E'], ['B', 'D', 'F', 'FX', 'M'], ['N', 'Q', 'R', 'W'], ['J', 'Z']];
const lane = new Map();    // route -> {slot, off}
for (const g of LANE_GROUPS) g.forEach((r, i) => lane.set(r, { slot: i, off: (i - (g.length - 1) / 2) * LANE_W }));
const laneOf = (r) => lane.get(r) || { slot: 0, off: 0 };
// Palette sampled from the MTA subway maps (mta.info/map/5341 and the late-night map, 2026).
// Everything that carries one of these colours is drawn unlit so it renders at exactly that value.
const C = { ink: 0x000000, grey: 0x939597, white: 0xffffff, adaBlue: 0x155e9b, warn: 0xf3d255 };
const PALETTE = {
  day: { water: 0xc4d7ef, land: 0xfbefe1, park: 0xe8f1cb, airport: 0xe7dabf }, // the official map's fills
  night: { water: 0x8196ad, land: 0xdce3e7, park: 0xc7d6cc, airport: 0xc7b291 },
};
// Flat route colours exactly as printed on the official map (December 2026 PDF stroke colours,
// scripts/build_warp.py COLOURS; the 8 Av blue is its PANTONE 286 as rendered).
const MAP_COLORS = {
  '#006aba': ['A', 'C', 'E'],
  '#f58220': ['B', 'D', 'F', 'FX', 'M'],
  '#7dc242': ['G'],
  '#b0720d': ['J', 'Z'],
  '#939598': ['L'],
  '#6d6f71': ['GS', 'FS', 'H'],
  '#ffd420': ['N', 'Q', 'R', 'W'],
  '#ef3e42': ['1', '2', '3'],
  '#009d57': ['4', '5', '6', '6X'],
  '#9d3d96': ['7', '7X'],
};
// service status box rows, one per trunk line (MTA service status box guidance)
const TRUNKS = [['1', '2', '3'], ['4', '5', '6'], ['7'], ['A', 'C', 'E'], ['B', 'D', 'F', 'M'], ['G'], ['J', 'Z'], ['L'], ['N', 'Q', 'R', 'W'], ['GS', 'FS', 'H']];
let VMAX = 0.025 * MAX_MAG; // map km/s: ≈ 90 km/h where the schematic map is most enlarged (set again once the map's layout is loaded)
// The MTA geographic map is drawn with Manhattan's avenues vertical: screen-up on the ground is
// ~29° east of true north. Ground axes: +x east, +z south.
// screen-up on the home view: the layout follows the MTA map (scripts/build_warp.py), which is printed with Manhattan upright
const MAP_ROT = 0;
const MAP_UP = { x: Math.sin(MAP_ROT), z: -Math.cos(MAP_ROT) };
const MAP_RIGHT = { x: Math.cos(MAP_ROT), z: Math.sin(MAP_ROT) };
const REVEAL_STEP = 0.12;  // s between routes when the first live trains appear

const $ = (s) => document.querySelector(s);
const nyHour = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date());
const state = {
  spacing: 0, // all lines on one level (the stacked-layers view was removed)
  focusRoute: null,
  selected: null,          // {kind:'train', id} | {kind:'station', id}
  follow: false,
  showTrains: true, showLabels: true, showWaiting: false,
  night: nyHour < 6,       // late-night map, about midnight to 6 AM New York time
  ada: false,              // accessible-stations map
  timeScale: 1,
  zoomK: 0, wpp: 0,        // wpp: km per screen pixel at the orbit target
  trips: new Map(),
  alerts: [],
  status: new Map(),       // route -> {type, rank, planned, count}
  outages: null,           // {current, upcoming} from fetchOutages
  feedTime: 0, feedTimes: {}, oldest: 0, newest: 0, moving: 0, feedErrors: [], failingSince: 0,
  revealClock: -1,         // seconds since the first live data arrived (-1: not yet)
};

// ---------- renderer / scene ----------
const canvas = $('#scene');
const renderer = (() => {
  try { return new THREE.WebGLRenderer({ canvas, antialias: true }); } catch (err) {
    $('#status-text').textContent = 'This browser cannot draw the 3D map (WebGL is off or not supported)';
    throw err;
  }
})();
// iOS drops the drawing of a page left in the background; if it does not give it back, start afresh
// rather than show an empty map
canvas.addEventListener('webglcontextlost', () => {
  const check = () => setTimeout(() => {
    if (!renderer.getContext().isContextLost()) return;
    if (document.visibilityState === 'visible') location.reload();
    else document.addEventListener('visibilitychange', check, { once: true });
  }, 3000);
  check();
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(PALETTE.day.water);
scene.fog = new THREE.Fog(PALETTE.day.water, 45, 120);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; // reflections on the stainless cars

const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.05, 400);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 0.04;
controls.maxDistance = 120;
controls.screenSpacePanning = false;
// map-style controls: drag (one finger) moves the map, right-drag turns and tilts the view,
// scroll zooms. On a phone, as in map apps: one finger moves; with two, pinch zooms, twisting turns
// the map, and moving both fingers up or down tilts it, all in the same gesture (see twoFingerGestures
// below; OrbitControls does only the one-finger move on a touch screen).
controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
// Rotation settles quickly so it stops where it is let go; panning keeps its soft glide.
const ROTATING = new Set([0, 3, 6]); // OrbitControls states: ROTATE, TOUCH_ROTATE, TOUCH_DOLLY_ROTATE
function tuneDamping() {
  if (controls.state !== -1) controls.dampingFactor = ROTATING.has(controls.state) ? 0.3 : 0.05;
}

// lighting kept near 1.0 on top faces so route colours render at their true values
scene.add(new THREE.HemisphereLight(0xffffff, 0xcfc6b0, 0.75));
const sun = new THREE.DirectionalLight(0xffffff, 0.4);
sun.position.set(-20, 40, 15);
scene.add(sun);

// True while the camera still shows the opening overview (nothing touched yet), so a resize,
// e.g. a tab that gets its real size only after load, re-frames the map instead of leaving
// the view computed for the old size.
let atHome = false;
addEventListener('resize', () => {
  if (!innerWidth || !innerHeight) return;
  camera.aspect = innerWidth / innerHeight;
  if (viewShift) camera.setViewOffset(innerWidth, innerHeight, 0, viewShift, innerWidth, innerHeight);
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  if (atHome && stationList) {
    computeHome();
    flight = null;
    controls.target.copy(HOME.target);
    camera.position.copy(HOME.pos);
  }
});

const menuEl = $('#left'), serviceEl = $('#service');
// ---------- helpers ----------
let net;
let nightSet = new Set();          // routes with late-night service
const routeColor = new Map();
// Trunks get a polygon offset so fat lines of different colours that overlap at city scale don't z-fight.
const trunkIndex = new Map();
Object.values(MAP_COLORS).forEach((ids, i) => ids.forEach((r) => trunkIndex.set(r, i)));
const heightOf = (route) => BASE_Y + laneOf(route).slot * state.spacing;
// As on the MTA map, each trunk is one line in its colour (the 4, 5 and 6 share one green line).
// Where trunks share a corridor (E/F/R on Queens Blvd, B/Q on Brighton, F/G on Culver, 2/5 and
// 3/4) they run side by side: each trunk has a fixed slot, offset by whole line widths.
const TRUNK_SLOT = new Map();
for (const [ids, slot] of [[['A', 'C', 'E'], -1], [['B', 'D', 'F', 'FX', 'M'], 0], [['N', 'Q', 'R', 'W'], 1], [['G'], 1], [['J', 'Z'], 1],
  [['L'], 0], [['GS'], 1], [['FS', 'H'], 0], [['1', '2', '3'], -0.5], [['4', '5', '6', '6X'], 0.5], [['7', '7X'], 0]]) ids.forEach((r) => TRUNK_SLOT.set(r, slot));
// (when the track follows the MTA map's own lines, they are already side by side as printed: no slots)
const slotOf = (route) => (net?.mapLines ? 0 : TRUNK_SLOT.get(route) ?? 0);
const trunkOf = (route) => trunkIndex.get(route) ?? route;
const SLOT_W = 1.96; // slot spacing in line radii (lines just touch)
// The sideways direction comes from the line's direction averaged over a stretch of track, not
// from the nearest segment, so the offset line stays smooth through corners and the two
// directions of a route land in the same place. Lines, station symbols and trains all use it.
const SIDE_WINDOW = 0.3; // km either side
function sideAt(shape, s) {
  const [x1, z1] = pointAt(shape, s + SIDE_WINDOW), [x0, z0] = pointAt(shape, s - SIDE_WINDOW);
  const tx = x1 - x0, tz = z1 - z0, l = Math.hypot(tx, tz) || 1;
  return [-tz / l, tx / l];
}
// Where the MTA map sets two trunks the other way round from their usual slots, a route's slot
// changes near a station, along a run of stations (`near`, by name, in order), or along a route's
// own track between two stops (`along: [route, from stop id, to stop id]`), blending over `fade`
// km so the line shifts sideways smoothly. The 42 St shuttle has its own slot (1) so it runs beside
// the 7 under 42 St instead of on it.
const SLOT_OVERRIDES = [
  // Queensboro Plaza: the N/W run on the north side of the 7 (they leave north for Astoria, the
  // 7 east along Queens Blvd) and then, past Queens Plaza up to 39 Av, on the west side of the
  // E/F/M/R line that their track runs along here, instead of under the 7 and then on the E
  { routes: ['N', 'W'], near: ['Queensboro Plaza', 'Queens Plaza', '39 Av-Dutch Kills'], within: 0.3, fade: 0.4, slot: -2 },
  { routes: ['7', '7X'], near: ['Queensboro Plaza'], within: 0.5, fade: 0.4, slot: -1 },
  // Manhattan Bridge: the N/Q use the south tracks, the B/D the north ones, so on the bridge the
  // N/Q go on the other side of the B/D (their usual slot would put them on top of the B/D)
  { routes: ['N', 'Q'], along: ['Q', 'Q01', 'R30'], within: 0.15, fade: 0.4, slot: -1 },
  // Flatbush Av, Atlantic Av to Grand Army Plaza: the 2/3, 4/5 and B/Q all run under the same
  // street, so the IRT moves over to make room: 2/3, 4/5, B, Q side by side
  { routes: ['2', '3'], along: ['2', '235', '237'], within: 0.15, fade: 0.35, slot: -2 },
  { routes: ['4', '5'], along: ['2', '235', '237'], within: 0.15, fade: 0.35, slot: -1 },
  // Hoyt-Schermerhorn to Fulton St: the G runs beside the A/C, heading the other way round, so
  // its usual slot would land on the same side as theirs
  { routes: ['G'], along: ['G', 'A42', 'G36'], within: 0.15, fade: 0.35, slot: -1 },
];
let slotZones = [];
/** Points along `route`'s track between two of its stops (either direction), every ~0.1 km. */
function trackBetween(route, from, to) {
  for (const p of net.patterns) {
    if (p.route !== route) continue;
    const i = p.stops.indexOf(from), j = p.stops.indexOf(to);
    if (i < 0 || j < 0) continue;
    const sh = net.shapes.get(p.shape);
    if (!sh) continue;
    const [a, b] = [p.idx[Math.min(i, j)], p.idx[Math.max(i, j)]], pts = [];
    for (let d = sh.cum[a]; d < sh.cum[b] + 0.1; d += 0.1) {
      const [x, z] = pointAt(sh, Math.min(d, sh.cum[b]));
      pts.push({ x, z });
    }
    if (pts.length > 1) return pts;
  }
  return null;
}
function resolveSlotZones() {
  const at = (name) => [...net.stations.values()].find((st) => st.name === name);
  if (net.mapLines) { slotZones = []; return; } // the map's own lines are already side by side
  slotZones = SLOT_OVERRIDES.map((o) => {
    if (o.along) {
      const pts = trackBetween(...o.along);
      if (!pts) console.warn('slot override: no track', o.along);
      return pts ? { ...o, routes: new Set(o.routes), pts } : null;
    }
    const sts = o.near.map(at);
    return sts.every(Boolean) ? { ...o, routes: new Set(o.routes), pts: sts.length > 1 ? sts : [sts[0], sts[0]] } : null;
  }).filter(Boolean);
}
/** A route's slot at a point (its trunk's slot, unless an override applies there). */
function slotAt(route, x, z) {
  let slot = slotOf(route);
  for (const o of slotZones) {
    if (!o.routes.has(route)) continue;
    let d = Infinity;
    for (let i = 0; i + 1 < o.pts.length; i++) {
      const a = o.pts[i], b = o.pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
      const u = l2 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
      d = Math.min(d, Math.hypot(x - a.x - dx * u, z - a.z - dz * u));
    }
    if (d >= o.within + o.fade) continue;
    const t = Math.min(1, Math.max(0, (o.within + o.fade - d) / o.fade));
    slot += (o.slot - slot) * t * t * (3 - 2 * t);
  }
  return slot;
}
/** Sideways offset (km, positive = right of travel along `sid`) of a route's trunk line at a point. */
const slotOffset = (route, sid, x, z) => slotAt(route, x, z) * shapeSign(sid) * SLOT_W * tubeRadius.value;

// ---------- which line is drawn on top at crossings ----------
// Where two trunk lines cross, one is drawn over the other, as on the MTA map (read off
// Weekday_2026-04-03). The map has no single stacking order, so there is a default order
// (bottom to top) plus the places where the map does it differently.
const CROSS_ORDER = [['L'], ['G'], ['1', '2', '3'], ['N', 'Q', 'R', 'W'], ['4', '5', '6', '6X'], ['J', 'Z'], ['A', 'C', 'E'], ['B', 'D', 'F', 'FX', 'M'], ['GS', 'FS', 'H'], ['7', '7X']];
const trunkRank = new Map(); // trunk key -> rank
CROSS_ORDER.forEach((ids, i) => ids.forEach((r) => trunkRank.set(trunkOf(r), i)));
const CROSS_OVERRIDES = [
  { near: 'Cortlandt St', within: 1.2, over: 'R', under: 'A' },        // Broadway line over 8 Av
  { near: 'Prince St', within: 1.2, over: 'R', under: 'D' },           // Broadway line over Houston St
  { near: '42 St-Bryant Pk', within: 0.8, over: 'D', under: '7' },     // 6 Av over the Flushing line
  { near: '42 St-Bryant Pk', within: 0.8, over: 'D', under: 'GS' },    // ... and over the shuttle
  { near: 'Queensboro Plaza', within: 1.6, over: 'N', under: 'E' },    // Astoria line over Queens Blvd
  { near: 'Queensboro Plaza', within: 1.6, over: 'N', under: 'F' },
  // Lower Manhattan, as on the official map: the Lexington and Broadway lines over the 8 Av line,
  // the 8 Av line over the 7 Av line, the Broadway line over the 7 Av line
  { near: 'Fulton St', within: 1.2, over: '4', under: 'A' },
  { near: 'Fulton St', within: 1.2, over: 'R', under: 'A' },
  { near: 'Fulton St', within: 1.2, over: 'A', under: '2' },
  { near: 'Park Place', within: 1.0, over: 'R', under: '2' },
  { near: 'Chambers St', within: 1.0, over: 'R', under: '2' },
];
let crossings = [];            // {x, z, over: trunk key, rank}
const crossGrid = new Map();   // 1 km cells -> crossings
const CROSS_CELL = 1;
const LIFT_MAX = 9;            // km: "no crossing nearby"
/** Find where trunks cross (centrelines of different trunks meeting at a real angle). */
function buildCrossings() {
  const segs = new Map(), seen = new Set(), CELL = 0.3;
  for (const set of Object.values(routeOffsetLines)) for (const [route, list] of set) {
    const trunk = trunkOf(route);
    for (const { flat } of list) for (let i = 0; i + 3 < flat.length; i += 10) {
      const e = Math.min(i + 10, flat.length - 2);
      const x1 = flat[i], z1 = flat[i + 1], x2 = flat[e], z2 = flat[e + 1];
      const key = `${trunk}|${x1.toFixed(3)},${z1.toFixed(3)},${x2.toFixed(3)},${z2.toFixed(3)}`, rkey = `${trunk}|${x2.toFixed(3)},${z2.toFixed(3)},${x1.toFixed(3)},${z1.toFixed(3)}`;
      if (seen.has(key) || seen.has(rkey)) continue;
      seen.add(key);
      const seg = { trunk, x1, z1, x2, z2 };
      for (let cx = Math.floor(Math.min(x1, x2) / CELL); cx <= Math.floor(Math.max(x1, x2) / CELL); cx++) {
        for (let cz = Math.floor(Math.min(z1, z2) / CELL); cz <= Math.floor(Math.max(z1, z2) / CELL); cz++) {
          const k = cx + ',' + cz;
          if (!segs.has(k)) segs.set(k, []);
          segs.get(k).push(seg);
        }
      }
    }
  }
  const found = [];
  for (const list of segs.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (a.trunk === b.trunk) continue;
    const ax = a.x2 - a.x1, az = a.z2 - a.z1, bx = b.x2 - b.x1, bz = b.z2 - b.z1;
    const den = ax * bz - az * bx, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    if (!la || !lb || Math.abs(den) / (la * lb) < 0.3) continue; // parallel or a shallow weave on shared track
    const t = ((b.x1 - a.x1) * bz - (b.z1 - a.z1) * bx) / den, u = ((b.x1 - a.x1) * az - (b.z1 - a.z1) * ax) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) continue;
    const x = a.x1 + t * ax, z = a.z1 + t * az;
    if (found.some((c) => ((c.a === a.trunk && c.b === b.trunk) || (c.a === b.trunk && c.b === a.trunk)) && Math.hypot(c.x - x, c.z - z) < 0.25)) continue;
    found.push({ x, z, a: a.trunk, b: b.trunk });
  }
  const byName = (name) => [...net.stations.values()].filter((st) => st.name === name);
  crossings = found.map((c) => {
    let over = (trunkRank.get(c.a) ?? 0) >= (trunkRank.get(c.b) ?? 0) ? c.a : c.b;
    for (const o of CROSS_OVERRIDES) {
      const ko = trunkOf(o.over), ku = trunkOf(o.under);
      if (!((c.a === ko && c.b === ku) || (c.a === ku && c.b === ko))) continue;
      if (byName(o.near).some((st) => Math.hypot(st.x - c.x, st.z - c.z) < o.within)) over = ko;
    }
    return { x: c.x, z: c.z, a: c.a, b: c.b, over, rank: trunkRank.get(over) ?? 0 };
  });
  crossGrid.clear();
  for (const c of crossings) {
    const k = Math.floor(c.x / CROSS_CELL) + ',' + Math.floor(c.z / CROSS_CELL);
    if (!crossGrid.has(k)) crossGrid.set(k, []);
    crossGrid.get(k).push(c);
  }
}
/** Distance (km) from a point to the nearest crossing where `trunk` passes over (LIFT_MAX: none). */
function liftDistance(x, z, trunk) {
  let best = LIFT_MAX;
  const cx = Math.floor(x / CROSS_CELL), cz = Math.floor(z / CROSS_CELL);
  for (let i = cx - 2; i <= cx + 2; i++) for (let j = cz - 2; j <= cz + 2; j++) {
    for (const c of crossGrid.get(i + ',' + j) || []) {
      if (trunk !== null && c.over !== trunk) continue;
      const d = Math.hypot(c.x - x, c.z - z);
      if (d < best) best = d;
    }
  }
  return best;
}
// The lines stay flat. Which colour shows on top at a crossing is decided only in drawing: in the
// shader the line that goes over is pulled toward the camera along the line of sight (so it
// doesn't move on screen) by a little more than a line's thickness, over the whole crossing.
// Nothing is raised. (Trains and symbols use the hairline below.)
const LIFT_BASE = 0.06, LIFT_RANK = 0.02;
const MAP_KM_PER_PT = 0.0321; // the official map's scale in the app (scripts/build_warp.py)
const DEPTH_BASE = 1.3, DEPTH_RANK = 0.06;
const liftHeight = (d, rank) => {
  const r = tubeRadius.value, t = Math.min(1, Math.max(0, 1 - d / Math.max(0.25, 5 * r)));
  return t * t * (3 - 2 * t) * r * (LIFT_BASE + LIFT_RANK * rank);
};
/** Height a trunk's line (and its trains) is raised at a point. */
const trunkLift = (x, z, route) => { const k = trunkOf(route); return liftHeight(liftDistance(x, z, k), trunkRank.get(k) ?? 0); };
/** Height of the top line at a point, whichever trunk it is (station symbols sit on top). */
function topLift(x, z) {
  let best = 0;
  const cx = Math.floor(x / CROSS_CELL), cz = Math.floor(z / CROSS_CELL);
  for (let i = cx - 2; i <= cx + 2; i++) for (let j = cz - 2; j <= cz + 2; j++) {
    for (const c of crossGrid.get(i + ',' + j) || []) best = Math.max(best, liftHeight(Math.hypot(c.x - x, c.z - z), c.rank));
  }
  return best;
}
const nyTime = (ts) => new Date(ts * 1000).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', second: '2-digit' });
const nyDate = (ts) => new Date(ts * 1000).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** Routes serving a station or complex in the current map mode (late night or all day). */
const routesOf = (st) => (state.night ? st.nightRoutes || [] : st.routes);
const routeRuns = (route) => !state.night || nightSet.has(route);
const ADA_TEXT = ['Not accessible', 'Fully accessible', 'Partially accessible'];
// International Symbol of Access on MTA accessibility blue; `partial` draws it outlined
const isa = (a, cls = '') => a ? `<svg class="isa ${a === 2 ? 'partial' : ''} ${cls}" viewBox="0 0 16 16" role="img" aria-label="${ADA_TEXT[a]}"><title>${ADA_TEXT[a]}</title><rect x=".75" y=".75" width="14.5" height="14.5" rx="2"/><circle cx="8.4" cy="3.3" r="1.35"/><path d="M7.7 5.6v3.6h3.2l1.5 3.2" /><path d="M6.2 7.6a3.3 3.3 0 1 0 4.5 4" /></svg>` : '';
const hasElevatorOutage = (id) => !!state.outages?.current.get(id)?.some((o) => o.type === 'EL');

function bullet(route, cls = '') {
  const r = net.routes[route];
  if (!r) return `<span class="bullet sm" style="--c:#555">${esc(route)}</span>`;
  const label = r.short.replace(/X$/, '');
  const express = /X$/.test(route) ? ' express' : '';
  const wide = label.length > 2 ? ' wide' : '';
  return `<span class="bullet ${cls}${express}${wide}" style="--c:${r.color};--t:${r.text}"><span>${esc(label)}</span></span>`;
}
// "[N][R] trains are delayed" → inline bullets
function richText(text) {
  return esc(text)
    .replace(/\[accessibility icon\]/gi, isa(1, 'inline'))
    .replace(/\[([A-Z0-9]{1,3})\]/g, (m, id) => {
      const key = id === 'S' ? 'GS' : id;
      const r = net.routes[key];
      return r ? `<span class="inline-bullet" style="background:${r.color};color:${r.text}">${esc(r.short.replace(/X$/, ''))}</span>` : m;
    });
}

// ---------- static scene ----------
const lineSets = { day: new Map(), night: new Map() };          // route -> Group of tubes
const routeOffsetLines = { day: new Map(), night: new Map() };  // route -> [{sid, shape, a, b, flat}] drawn stretch of each shape
const routeMats = new Map();
const groundMats = {};
// Line thickness follows zoom: thinner up close, a bold map stroke far out.
// Tubes are built at TUBE_R and re-inflated in the vertex shader along their radial normals.
const tubeRadius = { value: TUBE_R };
function zoomableTube(mat, k = 1) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRadius = tubeRadius;
    sh.vertexShader = 'uniform float uRadius;\nattribute vec3 aSide;\nattribute vec2 aLift;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      `vec3 transformed = position + normal * (uRadius * ${k.toFixed(2)} - ${TUBE_R.toFixed(4)}) + aSide * (${SLOT_W.toFixed(2)} * uRadius);
      float liftR1 = max(0.3, 10.0 * uRadius);
      float liftT = clamp((liftR1 - aLift.x) / (liftR1 - 4.0 * uRadius), 0.0, 1.0);
      float depthPull = liftT * liftT * (3.0 - 2.0 * liftT) * uRadius * (${DEPTH_BASE} + ${DEPTH_RANK} * aLift.y);`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      mvPosition.xyz *= 1.0 - depthPull / max(length(mvPosition.xyz), 1e-4);
      gl_Position = projectionMatrix * mvPosition;`);
  };
  return mat;
}

/** Tube along a centreline, with a per-vertex sideways unit vector × trunk slot (aSide) so the
 *  shader can set trunks side by side at whatever line width the zoom calls for. `sign` is the
 *  shape's direction sign (shapeSign). */
function trunkTube(shape, a, b, sign, route, y = 0, radial = 6) {
  const pts = [];
  for (let i = a; i <= b; i++) pts.push(new THREE.Vector3(shape.pts[2 * i], y, shape.pts[2 * i + 1]));
  if (pts.length < 2) return null;
  const curve = new PolylineCurve(pts);
  const segs = Math.min(4000, Math.max(16, Math.round(curve.total / 0.05)));
  const geo = new THREE.TubeGeometry(curve, segs, TUBE_R, radial, false);
  const ring = radial + 1, n = geo.attributes.position.count;
  const side = new Float32Array(n * 3), lift = new Float32Array(n * 2);
  const trunk = trunkOf(route), rank = trunkRank.get(trunk) ?? 0, pos = geo.attributes.position;
  const s0 = shape.cum[a], s1 = shape.cum[b];
  for (let i = 0; i <= segs; i++) {
    const [sx, sz] = sideAt(shape, s0 + (i / segs) * (s1 - s0));
    // ring centre: where this ring sits on the centreline
    let cx = 0, cz = 0;
    for (let j = 0; j < radial; j++) { cx += pos.getX(i * ring + j); cz += pos.getZ(i * ring + j); }
    const d = liftDistance(cx / radial, cz / radial, trunk), slotSigned = slotAt(route, cx / radial, cz / radial) * sign;
    for (let j = 0; j < ring; j++) {
      const k = i * ring + j;
      side[k * 3] = sx * slotSigned; side[k * 3 + 2] = sz * slotSigned;
      lift[k * 2] = d; lift[k * 2 + 1] = rank;
    }
  }
  geo.setAttribute('aSide', new THREE.BufferAttribute(side, 3));
  geo.setAttribute('aLift', new THREE.BufferAttribute(lift, 2));
  return geo;
}

class PolylineCurve extends THREE.Curve {
  constructor(points) {
    super();
    this.points = points;
    this.cum = [0];
    for (let i = 1; i < points.length; i++) this.cum.push(this.cum[i - 1] + points[i].distanceTo(points[i - 1]));
    this.total = this.cum[this.cum.length - 1] || 1;
  }
  getPoint(t, target = new THREE.Vector3()) {
    const d = t * this.total, c = this.cum;
    let lo = 0, hi = c.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] < d) lo = m; else hi = m; }
    const seg = c[hi] - c[lo] || 1;
    return target.lerpVectors(this.points[lo], this.points[hi], (d - c[lo]) / seg);
  }
}

function buildGround() {
  // flat, unlit layers: water < land < parks / airports, as on the printed map
  const toV = (flat) => { const v = []; for (let i = 0; i < flat.length; i += 2) v.push(new THREE.Vector2(flat[i], -flat[i + 1])); return v; };
  const layer = (polys, key, y, order) => {
    const geos = polys.map((rings) => {
      const shape = new THREE.Shape(toV(rings[0]));
      for (const h of rings.slice(1)) shape.holes.push(new THREE.Path(toV(h)));
      return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    });
    groundMats[key] = new THREE.MeshBasicMaterial({ color: PALETTE.day[key], fog: true, depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(mergeGeometries(geos), groundMats[key]);
    mesh.position.y = y;
    mesh.renderOrder = order - 10;
    scene.add(mesh);
  };
  // The ground layers are a few metres apart, far below depth-buffer precision at city scale, so
  // they are painted in order (water, land, parks) with no depth test; everything else sits above.
  groundMats.water = new THREE.MeshBasicMaterial({ color: PALETTE.day.water, depthTest: false, depthWrite: false });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), groundMats.water);
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.01;
  water.renderOrder = -10;
  scene.add(water);
  if (net.mapGround) {
    // the official map's own ground, layer by layer in the order it paints them (water, land, parks,
    // lakes and rivers on land, airports), so the coastline is the printed map's
    const groups = new Map();
    net.mapGround.layers.forEach((l, i) => {
      const key = l.kind === 'land' ? 'land' : l.kind === 'park' ? 'park' : l.kind === 'airport' ? 'airport' : 'water';
      const geos = l.polys.map((rings) => {
        const shape = new THREE.Shape(toV(rings[0]));
        for (const h of rings.slice(1)) shape.holes.push(new THREE.Path(toV(h)));
        return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
      });
      if (!groundMats[key]) groundMats[key] = new THREE.MeshBasicMaterial({ color: PALETTE.day[key], fog: true, depthTest: false, depthWrite: false });
      const mesh = new THREE.Mesh(mergeGeometries(geos), groundMats[key]);
      mesh.renderOrder = i - 10;
      scene.add(mesh);
      groups.set(i, mesh);
    });
    return;
  }
  layer(net.ground.land, 'land', 0, 1);
  layer(net.ground.parks, 'park', 0.002, 2);
  layer(net.ground.airports, 'airport', 0.002, 2);
}

function buildLineSet(lines, key) {
  for (const [route, shapeIds] of Object.entries(lines)) {
    if (!net.routes[route]) continue;
    if (!routeColor.has(route)) routeColor.set(route, new THREE.Color(net.routes[route].color));
    if (!routeMats.has(route)) {
      const gi = trunkRank.get(trunkOf(route)) ?? 0;
      routeMats.set(route, zoomableTube(new THREE.MeshBasicMaterial({
        color: routeColor.get(route), transparent: true, polygonOffset: true, polygonOffsetFactor: -gi, polygonOffsetUnits: -2 * gi,
      })));
    }
    const mat = routeMats.get(route);
    const group = new THREE.Group();
    for (const { sid, shape, a, b } of routeOffsetLines[key].get(route) || []) {
      const geo = trunkTube(shape, a, b, shapeSign(sid), route);
      if (geo) group.add(new THREE.Mesh(geo, mat));
    }
    group.userData.route = route;
    lineSets[key].set(route, group);
    scene.add(group);
  }
}
function buildLines() {
  resolveSlotZones();
  // centrelines first, so the crossings are known before the tubes are built
  // a shape is drawn from its first stop to its last (a few run on past the terminal)
  const range = new Map();
  for (const p of net.patterns) {
    const r = range.get(p.shape) || [Infinity, -Infinity];
    r[0] = Math.min(r[0], p.idx[0]); r[1] = Math.max(r[1], p.idx[p.idx.length - 1]);
    range.set(p.shape, r);
  }
  for (const [key, lines] of [['day', net.lines], ['night', net.nightLines || {}]]) {
    for (const [route, shapeIds] of Object.entries(lines)) {
      if (!net.routes[route]) continue;
      routeOffsetLines[key].set(route, shapeIds.flatMap((sid) => {
        const shape = net.shapes.get(sid);
        if (!shape) return [];
        const last = shape.cum.length - 1, r = range.get(sid);
        const a = r && r[1] > r[0] ? Math.max(0, r[0]) : 0, b = r && r[1] > r[0] ? Math.min(last, r[1]) : last;
        const whole = [{ sid, shape, a, b, flat: shape.pts.subarray(2 * a, 2 * b + 2) }];
        if (key !== 'day') return whole;
        // the day map draws a route only between stations it serves on weekdays (the E's late-night
        // local run past 36 St is the night map's)
        const p = net.patterns.filter((q) => q.shape === sid && q.route === route).sort((x, y) => y.stops.length - x.stops.length)[0];
        if (!p) return whole;
        const base = route.replace(/X$/, '');
        const weekday = (id) => (net.stations.get(id)?.routes || []).some((q) => q.replace(/X$/, '') === base);
        const parts = [];
        for (let i = 0; i + 1 < p.stops.length; i++) {
          if (!weekday(p.stops[i]) || !weekday(p.stops[i + 1])) continue;
          const [ia, ib] = [p.idx[i], p.idx[i + 1]];
          if (parts.length && parts[parts.length - 1][1] === ia) parts[parts.length - 1][1] = ib;
          else parts.push([ia, ib]);
        }
        if (!parts.length) return [];
        // the first and last parts keep any track the shape runs past its end stops
        if (parts[0][0] === p.idx[0]) parts[0][0] = a;
        if (parts[parts.length - 1][1] === p.idx[p.idx.length - 1]) parts[parts.length - 1][1] = b;
        return parts.filter(([x, y]) => y > x).map(([x, y]) => ({ sid, shape, a: x, b: y, flat: shape.pts.subarray(2 * x, 2 * y + 2) }));
      }));
    }
  }
  buildExpress();
  buildCrossings();
  buildLineSet(net.lines, 'day');
  buildLineSet(net.nightLines || {}, 'night');
  buildMapStrands();
}
// The day map is drawn from the official map's own strokes, exactly as printed: every strand of a
// bundle, express strands, curves and junctions (round 13: route lines drawn beside the printed
// stroke made lenses, dashes and stubs). Kept: strokes that run along a route of their colour
// (within 0.25 km; the legend's samples and PATH do not). Route track with no printed stroke of its
// colour nearby stays drawn from the route. Trains still run on their routes' track.
function strokeGroup(route) {
  if (['GS', 'FS', 'H'].includes(route)) return 'S';
  return Object.keys(STROKE_ROUTE).find((k) => k !== 'S' && k.includes(route.replace(/X$/, '')[0]));
}
const STROKE_ROUTE = { 123: '1', 456: '4', 7: '7', ACE: 'A', BDFM: 'B', NQRW: 'N', JZ: 'J', L: 'L', G: 'G', S: 'GS' };
function buildMapStrands() {
  if (!net.mapStrokes) return;
  const CELL = 0.05, gkey = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  const fill = (set, flat) => {
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const dx = flat[i + 2] - flat[i], dz = flat[i + 3] - flat[i + 1], n = Math.ceil(Math.hypot(dx, dz) / (CELL / 2));
      for (let k = 0; k <= n; k++) set.add(gkey(flat[i] + (dx * k) / n, flat[i + 1] + (dz * k) / n));
    }
  };
  const near = (set, x, z, R) => { const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) if (set.has(`${cx + a},${cz + b}`)) return true; return false; };
  const groupOf = strokeGroup;
  // each colour's route track, and each colour's printed strokes
  const routeCov = new Map(), strokeCov = new Map();
  for (const [route, parts] of routeOffsetLines.day) {
    const k = groupOf(route); if (!k) continue;
    if (!routeCov.has(k)) routeCov.set(k, new Set());
    for (const { flat } of parts) fill(routeCov.get(k), flat);
  }
  for (const [k, strokes] of Object.entries(net.mapStrokes)) { strokeCov.set(k, new Set()); for (const pl of strokes) fill(strokeCov.get(k), pl); }
  const tube = (run, route, sign = 0, min = 0.15) => {
    const flat = new Float32Array(run.flat()), cum = new Float32Array(run.length);
    for (let i = 1; i < run.length; i++) cum[i] = cum[i - 1] + Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1]);
    // (a printed stroke is already where it is drawn: no sideways slot)
    return cum[cum.length - 1] > min ? trunkTube({ pts: flat, cum }, 0, run.length - 1, sign, route) : null;
  };
  const dense = (pl) => {
    const pts = [];
    for (let i = 0; i + 3 < pl.length; i += 2) {
      const dx = pl[i + 2] - pl[i], dz = pl[i + 3] - pl[i + 1], n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.04));
      for (let j = 0; j < n; j++) pts.push([pl[i] + (dx * j) / n, pl[i + 1] + (dz * j) / n]);
    }
    pts.push([pl[pl.length - 2], pl[pl.length - 1]]);
    return pts;
  };
  const runs = (pts, keep) => { const out = []; let run = []; for (const p of pts) { if (keep(p)) run.push(p); else { if (run.length > 3) out.push(run); run = []; } } if (run.length > 3) out.push(run); return out; };
  const added = new Map(); // route -> meshes from the printed strokes and leftovers
  const add = (route, geo) => { if (!geo) return; if (!added.has(route)) added.set(route, []); added.get(route).push(geo); };
  for (const [k, strokes] of Object.entries(net.mapStrokes)) {
    const route = STROKE_ROUTE[k], cov = routeCov.get(k);
    if (!cov || !routeMats.get(route)) continue;
    for (const pl of strokes) for (const run of runs(dense(pl), ([x, z]) => near(cov, x, z, 9))) add(route, tube(run, route));
  }
  // route track no printed stroke of its colour covers (within 0.15 km) stays, from the route
  for (const [route, parts] of routeOffsetLines.day) {
    const k = groupOf(route), sc = strokeCov.get(k);
    if (!k || !sc) continue;
    for (const { flat } of parts) {
      const pts = []; for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
      // (short leftovers between printed strokes are specks at crossings; one that reaches the end of
      // its line is the line's last stretch to its terminal, kept)
      const first = pts[0], last = pts[pts.length - 1];
      for (const run of runs(pts, ([x, z]) => !near(sc, x, z, 3))) {
        const atEnd = run[0] === first || run[run.length - 1] === last;
        add(route, tube(run, route, 1, atEnd ? 0.05 : 0.5));
      }
    }
  }
  // the day groups now hold these instead of the routes' own track
  for (const [route, group] of lineSets.day) {
    for (const m of [...group.children]) { group.remove(m); m.geometry.dispose(); }
    for (const geo of added.get(route) || []) group.add(new THREE.Mesh(geo, routeMats.get(route)));
  }
}

// Station symbols as on the MTA map: one per trunk line at each station. A black dot is a local
// stop; a white circle with a black outline is where express trains stop too. The stations of
// a transfer complex are joined by thin black connector lines.
// A route counts as express along its whole express stretch: from the first place it runs past
// a stop that another route makes, to the last (so the A is express from 168 St to Euclid Av,
// the 4 and 5 through Lower Manhattan, the 2 and 3 only between 96 St and Chambers St).
let expressStops = new Map(); // route -> Set of station ids
function buildExpress() {
  const sig = new Map();
  for (const [r, ps] of net.byRoute) { if (/X$/.test(r)) continue; const top = Math.max(1, ...ps.map((p) => p.count)); sig.set(r, ps.filter((p) => p.count >= top * 0.15)); }
  expressStops = new Map();
  for (const [r, ps] of sig) {
    const set = new Set();
    expressStops.set(r, set);
    for (const pr of ps) {
      let lo = Infinity, hi = -1;
      for (let i = 0; i + 1 < pr.stops.length; i++) {
        const a = pr.stops[i], b = pr.stops[i + 1];
        let skips = false;
        for (const [q, qs] of sig) {
          if (q === r) continue;
          // q also runs from a to b, stopping somewhere in between
          if (qs.some((pq) => { const ia = pq.pos.get(a), ib = pq.pos.get(b); return ia !== undefined && ib !== undefined && ib > ia + 1; })) { skips = true; break; }
        }
        if (skips) { lo = Math.min(lo, i); hi = Math.max(hi, i + 1); }
      }
      for (let i = lo; i <= hi; i++) set.add(pr.stops[i]);
    }
  }
}
// white or black as on the official map where it was read from it (scripts/build_map_labels.py);
// otherwise worked out from the timetable
const isExpressStop = (id, group) => {
  const m = net.mapLabels?.get(id);
  // only where the match to the map's symbol was close (sd: points from where the station should be)
  if (m?.type && m.sd <= 10) return m.type === 'white';
  // one colour for the whole station (a pill is all white or all black): white if any of its lines makes an express stop here
  const st = net.stations.get(id);
  return (st ? routesOf(st) : group).some((r) => expressStops.get(r)?.has(id));
};
let nodeHalo, nodeMesh, nodeInner, linkOuter, pillInner, stationList, nodeList, linkList;
const nodeLists = { day: [], night: [] }, linkLists = { day: [], night: [] };
const adaMeshes = {};
function buildNodes(mode) {
  const list = [];
  for (const st of stationList) {
    const routes = mode === 'night' ? st.nightRoutes || [] : st.routes;
    const groups = new Map();
    for (const r of routes) { const k = trunkOf(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    for (const group of groups.values()) {
      // nearest point on the trunk's centreline, with the line's sideways direction there
      let bx = st.x, bz = st.z, bd = 0.25 ** 2, sx = 0, sz = 0, sid = null, route = group[0];
      for (const r of group) {
        for (const { flat, sid: id, shape, a } of routeOffsetLines[mode].get(r) || routeOffsetLines.day.get(r) || []) {
          let hit = -1;
          for (let i = 0; i < flat.length; i += 2) {
            const d = (flat[i] - st.x) ** 2 + (flat[i + 1] - st.z) ** 2;
            if (d < bd) { bd = d; hit = i; }
          }
          if (hit < 0) continue;
          bx = flat[hit]; bz = flat[hit + 1]; sid = id; route = r;
          [sx, sz] = sideAt(shape, shape.cum[a + hit / 2]);
        }
      }
      const slot = sid ? slotAt(route, bx, bz) * shapeSign(sid) : 0;
      list.push({ st, route, routes: group, bx, bz, sx, sz, slot, x: bx, z: bz, express: isExpressStop(st.id, group) });
    }
  }
  // transfers: the symbols of a complex are joined to their nearest neighbours (a minimum
  // spanning tree, skipping members far apart)
  const byComplex = new Map();
  list.forEach((n, i) => { if (!byComplex.has(n.st.complex)) byComplex.set(n.st.complex, []); byComplex.get(n.st.complex).push(i); });
  const links = [];
  for (const ids of byComplex.values()) {
    if (ids.length < 2) continue;
    const inTree = new Set([ids[0]]);
    while (inTree.size < ids.length) {
      let best = null, bd = Infinity;
      for (const a of inTree) for (const b of ids) {
        if (inTree.has(b)) continue;
        const d = Math.hypot(list[a].bx - list[b].bx, list[a].bz - list[b].bz);
        if (d < bd) { bd = d; best = [a, b]; }
      }
      inTree.add(best[1]);
      if (bd < 1.2) links.push(best);
    }
  }
  // one station on several side-by-side lines is one long symbol on the official map ("M·R" on Queens
  // Blvd): its symbols are joined by a bar as wide as the symbol
  const byStation = new Map();
  list.forEach((n, i) => { if (!byStation.has(n.st.id)) byStation.set(n.st.id, []); byStation.get(n.st.id).push(i); });
  for (const ids of byStation.values()) {
    for (let i = 0; i + 1 < ids.length; i++) {
      const a = list[ids[i]], b = list[ids[i + 1]];
      if (Math.hypot(a.bx - b.bx, a.bz - b.bz) < 0.35) links.push([ids[i], ids[i + 1], 'pill']);
    }
  }
  // transfers the map prints between stations that are separate complexes in the data: the
  // Times Sq - 42 St-Bryant Pk passage (with 5 Av on the 7)
  for (const [x, y] of EXTRA_LINKS) {
    const ia = list.findIndex((n) => n.st.id === x), ib = list.findIndex((n) => n.st.id === y);
    if (ia >= 0 && ib >= 0 && !links.some(([p, q]) => (p === ia && q === ib) || (p === ib && q === ia))) links.push([ia, ib]);
  }
  linkLists[mode] = links;
  return list;
}
function buildStations() {
  stationList = [...net.stations.values()];
  nodeLists.day = buildNodes('day');
  nodeLists.night = buildNodes('night');
  nodeList = nodeLists.day;
  linkList = linkLists.day;
  const maxNodes = Math.max(nodeLists.day.length, nodeLists.night.length);
  // map symbols: black dot = local stop; white circle with black outline = express & local stop.
  // Node colour is per instance so the accessible map can grey out non-accessible stops.
  const disc = new THREE.CylinderGeometry(1, 1, 1, 24).translate(0, 0.5, 0);
  nodeMesh = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color: C.white }), maxNodes);
  nodeInner = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color: C.white }), maxNodes);
  // the thin white edge the map gives every black stop, lifting it off its line
  nodeHalo = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color: C.white, transparent: true, depthTest: false, depthWrite: false }), maxNodes);
  nodeHalo.frustumCulled = false; nodeHalo.renderOrder = 19; nodeHalo.count = 0;
  scene.add(nodeHalo);
  const bar = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const maxLinks = Math.max(linkLists.day.length, linkLists.night.length, 1);
  linkOuter = new THREE.InstancedMesh(bar, new THREE.MeshBasicMaterial({ color: C.white }), maxLinks);
  pillInner = new THREE.InstancedMesh(bar, new THREE.MeshBasicMaterial({ color: C.white }), maxLinks);
  for (const m of [nodeMesh, nodeInner, linkOuter, pillInner]) m.frustumCulled = false;
  // station symbols are always drawn whole, over the lines and over a train standing at the
  // station, as on the map: black parts first, then the white insides
  for (const [m, order] of [[linkOuter, 20], [nodeMesh, 20], [nodeInner, 21], [pillInner, 21]]) {
    Object.assign(m.material, { transparent: true, depthTest: false, depthWrite: false });
    m.renderOrder = order;
  }
  // accessible-stations symbols: ring/disc (fully accessible), diamond (partly), triangle (elevator out)
  const flat = (segs) => new THREE.CylinderGeometry(1, 1, 1, segs).translate(0, 0.5, 0);
  const mk = (geo, color) => {
    const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color }), stationList.length);
    m.count = 0;
    // three computes an InstancedMesh's bounding sphere once, on first render: these start empty,
    // so with culling on they would stay invisible after the accessible map is switched on
    m.frustumCulled = false;
    scene.add(m);
    return m;
  };
  const ring = flat(32), diamond = flat(4), tri = flat(3);
  Object.assign(adaMeshes, {
    fullOuter: mk(ring, C.adaBlue), fullInner: mk(ring, C.white),
    partOuter: mk(diamond, C.adaBlue), partInner: mk(diamond, C.white),
    warnOuter: mk(tri, C.ink), warnInner: mk(tri, C.warn),
  });
  scene.add(nodeMesh, nodeInner, linkOuter, pillInner);
  // the thin black ring round a big transfer complex (Fulton St, Canal St, Atlantic Av), as on the map
  const ringMat = new THREE.LineBasicMaterial({ color: C.ink, transparent: true, depthTest: false, depthWrite: false });
  for (const [x, z, rr] of net.mapLines?.rings || []) {
    const pts = [];
    for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; pts.push(new THREE.Vector3(x + Math.cos(a) * rr, BASE_Y, z + Math.sin(a) * rr)); }
    const loop = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), ringMat);
    loop.renderOrder = 19;
    scene.add(loop);
  }
  layoutStations();
}
function stationTop(st) {
  const routes = routesOf(st);
  return Math.max(...(routes.length ? routes : st.routes).map(heightOf));
}
const _ink = new THREE.Color(C.ink), _grey = new THREE.Color(C.grey);
// stations the official map draws on the crossing of their line with another (station id -> a route of the other line)
const EXTRA_LINKS = [['725', 'D16'], ['D16', '724']];
const AT_CROSSING = { D21: 'R' };
// the official map's transfer ovals (centre x, z, angle, length; scripts/build_warp.py): the one within
// 0.6 km of a group of symbols, if any
function officialPill(x, z) {
  let best = null, bd = 0.3; // (symbols now sit at the map's places: its oval is within a few points)
  for (const pl of net.mapGround?.pills || []) {
    const d = Math.hypot(pl[0] - x, pl[1] - z);
    if (d < bd) { bd = d; best = pl; }
  }
  return best;
}
// Where the official map prints a symbol: its station's dot (maplabels.json, PDF points), moved onto
// the printed stroke of the symbol's own colour (the day lines are those strokes). Once per symbol.
function pdfWorld(X, Y) {
  const t = net.mapGround?.pdf;
  if (!t) return null;
  const qx = X - t[2], qz = -Y - t[3];
  return [t[0] * qx - t[1] * qz + t[4], t[0] * qz + t[1] * qx + t[5]];
}
function officialDot(st) {
  const rec = net.mapLabels?.get(st.id);
  return rec && rec.X !== undefined ? pdfWorld(rec.X, rec.Y) : null;
}
function strokeDist(strokes, tx, tz) {
  let bd = Infinity;
  for (const pl of strokes) for (let i = 0; i + 3 < pl.length; i += 2) {
    const ax = pl[i], az = pl[i + 1], dx = pl[i + 2] - ax, dz = pl[i + 3] - az, L = dx * dx + dz * dz || 1;
    const u = Math.max(0, Math.min(1, ((tx - ax) * dx + (tz - az) * dz) / L));
    bd = Math.min(bd, Math.hypot(ax + dx * u - tx, az + dz * u - tz));
  }
  return bd;
}
function onStroke(n) {
  if (n.onStroke !== undefined) return n.onStroke;
  n.onStroke = null;
  const k = net.mapStrokes && strokeGroup(n.route);
  if (!k) return null;
  const dot = officialDot(n.st), tx = dot ? dot[0] : n.bx, tz = dot ? dot[1] : n.bz;
  // the map's own dot, where it prints one near (a local stop on the edge of its trunk: 50 St on
  // the 1, 49 St on the N·R·W); onto the stroke only without one
  // (a station on one trunk only: one on several has a symbol per trunk, each on its own stroke)
  // (and not in a complex: a complex's members can share one printed point, which would fold its
  // oval to a circle; and only where that dot is on or beside its own colour's stroke, not another
  // line's: 8 St-NYU's record points at the 6)
  if (dot && net.mapLabels?.get(n.st.id)?.anchor && Math.hypot(dot[0] - n.bx, dot[1] - n.bz) < 0.5
    && nodeList.filter((m) => m.st.id === n.st.id).length === 1
    && !nodeList.some((m) => m.st.id !== n.st.id && m.st.complex === n.st.complex)
    && k && strokeDist(net.mapStrokes[k], dot[0], dot[1]) < 0.09) return (n.onStroke = dot);
  let best = null, bd = Infinity;
  for (const pl of net.mapStrokes[k]) for (let i = 0; i + 3 < pl.length; i += 2) {
    const ax = pl[i], az = pl[i + 1], dx = pl[i + 2] - ax, dz = pl[i + 3] - az, L = dx * dx + dz * dz || 1;
    const u = Math.max(0, Math.min(1, ((tx - ax) * dx + (tz - az) * dz) / L)), x = ax + dx * u, z = az + dz * u;
    const d = Math.hypot(x - tx, z - tz);
    if (d < bd) { bd = d; best = [x, z]; }
  }
  // (only near: a dot the data puts far off, or a stroke of the colour elsewhere, is not used)
  if (best && bd < 0.3 && Math.hypot(best[0] - n.bx, best[1] - n.bz) < 0.5) n.onStroke = best;
  return n.onStroke;
}
function inPill(n, pl, r) {
  const ux = Math.cos(pl[2]), uz = Math.sin(pl[2]), dx = n.x - pl[0], dz = n.z - pl[1];
  const along = Math.abs(dx * ux + dz * uz), across = Math.abs(-dx * uz + dz * ux);
  return along <= pl[3] / 2 + r && across <= r * 2.5 + 0.03;
}
function layoutStations() {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  // flat as printed (Simon, 2026-12-12: the ovals "are not flat"): the symbols are drawn in order
  // over everything, so they need no thickness of their own
  const r = tubeRadius.value, top = r * 1.12, t = r * 0.02;
  let w = 0;
  // bold symbols when zoomed in; zoomed out, where the map puts stations only a few pixels apart,
  // a local stop shrinks to a small dot inside the line (Simon, 2026-12-12: "huge and ugly black
  // dots") and the white transfer symbols shrink toward the line width
  const far = Math.min(1, Math.max(0, (state.wpp - 0.01) / 0.04));
  // (local stops by their own ramp: as wide as the line with Manhattan filling a phone, a small dot
  // inside it with the whole city in view)
  const dotFar = Math.min(1, Math.max(0, (state.wpp - 0.025) / 0.055));
  const kLocal = 1.3 - 0.75 * dotFar, kExpress = 1.6 - 0.3 * far, kInner = 1.05 - 0.2 * far;
  const off = SLOT_W * r;
  for (const n of nodeList) {
    // sit on the trunk's slot at the current line width, on top of whatever crosses there
    n.x = n.bx + n.sx * n.slot * off; n.z = n.bz + n.sz * n.slot * off;
    n.hide = false;
    // a station the map draws right where two lines cross (B'way-Lafayette St on Broadway)
    const at = AT_CROSSING[n.st.id], os = onStroke(n);
    if (os) { n.x = os[0]; n.z = os[1]; }
    else if (at) {
      if (n.cross === undefined) {
        const k = trunkOf(n.route), ko = trunkOf(at);
        n.cross = crossings.filter((c) => (c.a === k && c.b === ko) || (c.a === ko && c.b === k))
          .reduce((b, c) => (!b || Math.hypot(c.x - n.bx, c.z - n.bz) < Math.hypot(b.x - n.bx, b.z - n.bz) ? c : b), null);
        if (n.cross && Math.hypot(n.cross.x - n.bx, n.cross.z - n.bz) > 0.6) n.cross = null;
      }
      if (n.cross) { n.x = n.cross.x; n.z = n.cross.z; }
    }
    n.y = heightOf(n.route) + topLift(n.bx, n.bz) + top;
    n.white = n.express;
  }
  // Symbols are never drawn overlapping (the official map never does). The symbols of one station
  // on side-by-side lines, and symbols of a complex that would touch at this zoom, become ONE
  // straight oval laid across the lines (Jay St, Hoyt-Schermerhorn, 59 St-Columbus Circle): its
  // symbols are put on one straight line through them and joined by a bar as wide as a symbol,
  // white if any of them is white. Symbols further apart stay joined by the thin transfer line.
  const up0 = nodeList.map((_, i) => i);
  const find = (i) => (up0[i] === i ? i : (up0[i] = find(up0[i])));
  const merged = new Set();
  linkList.forEach(([a, b, kind], li) => {
    const A = nodeList[a], B = nodeList[b];
    const reach = r * ((A.white ? kExpress : kLocal) + (B.white ? kExpress : kLocal)) + r * 0.6;
    // a white and a black symbol of different stations are never merged (a local stop would read as
    // an express one): the black one is drawn smaller so the two stay apart
    if (kind === 'pill' || (A.white === B.white && Math.hypot(B.x - A.x, B.z - A.z) < reach)) { merged.add(li); up0[find(a)] = find(b); }
  });
  // every pair of symbols in one complex, not only the joined ones (Fulton St 2·3 and J·Z)
  if (!nodeList.pairs) {
    const byC = new Map();
    nodeList.forEach((n, i) => { const c = n.st.complex; if (!byC.has(c)) byC.set(c, []); byC.get(c).push(i); });
    nodeList.pairs = [];
    for (const ids of byC.values()) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) nodeList.pairs.push([ids[i], ids[j]]);
  }
  for (const n of nodeList) { n.shrink = 1; n.big = undefined; }
  nodeList.pairs.forEach(([a, b]) => {
    const A = nodeList[a], B = nodeList[b];
    if (A.white === B.white) return;
    const W = A.white ? A : B, K = A.white ? B : A, d = Math.hypot(B.x - A.x, B.z - A.z);
    const room = (d - r * kExpress - r * 0.25) / (r * kLocal);
    K.shrink = Math.min(K.shrink, Math.max(0.6, room));
    // still no room: the black one moves out along the transfer line until the two just clear
    const need = r * kExpress + r * kLocal * K.shrink + r * 0.25;
    if (d < need) {
      const ux = d > 1e-6 ? (K.x - W.x) / d : 1, uz = d > 1e-6 ? (K.z - W.z) / d : 0;
      K.x = W.x + ux * need; K.z = W.z + uz * need;
    }
  });
  // (after any black symbol has moved clear, so that what touches now is merged)
  for (const [a, b] of nodeList.pairs) {
    const A = nodeList[a], B = nodeList[b];
    if (A.white !== B.white || find(a) === find(b)) continue;
    const reach = r * 2 * (A.white ? kExpress : kLocal) + r * 0.6;
    if (Math.hypot(B.x - A.x, B.z - A.z) < reach) up0[find(a)] = find(b);
  }
  // symbols of a complex that one printed oval covers are one oval (Atlantic Av's long one across the
  // 2·3·4·5 and B·Q lines)
  for (const [a, b] of nodeList.pairs) {
    const A = nodeList[a], B = nodeList[b];
    if (A.white !== B.white || find(a) === find(b)) continue;
    const pl = officialPill((A.x + B.x) / 2, (A.z + B.z) / 2);
    if (pl && inPill(A, pl, r) && inPill(B, pl, r)) up0[find(a)] = find(b);
  }
  const groups = new Map();
  nodeList.forEach((n, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(n); });
  const ovals = [];
  for (const ms of groups.values()) {
    if (ms.length < 2) continue;
    // the straight line that best fits the symbols (principal axis)
    const cx = ms.reduce((a, n) => a + n.x, 0) / ms.length, cz = ms.reduce((a, n) => a + n.z, 0) / ms.length;
    let sxx = 0, szz = 0, sxz = 0;
    for (const n of ms) { const dx = n.x - cx, dz = n.z - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
    // Laid straight ACROSS the lines, as on the map: along the lines' sideways direction where they
    // run side by side; otherwise the best-fit direction, squared to the nearest 45 degrees
    let vx = 0, vz = 0;
    for (const n of ms) { const sg = Math.sign(n.sx * ms[0].sx + n.sz * ms[0].sz) || 1; vx += n.sx * sg; vz += n.sz * sg; }
    let th;
    // the official map's own oval here, when it has one: its angle exactly
    const pill = officialPill(cx, cz);
    const white0 = ms.some((n) => n.white);
    if (!pill && net.mapGround) {
      // no oval on the map here: a white stop is one round circle over its strands (Times Sq, DeKalb
      // Av), black stops stay one round dot per strand, as printed
      if (white0) {
        let ext = 0;
        for (const n of ms) ext = Math.max(ext, Math.hypot(n.x - cx, n.z - cz));
        const y = Math.max(...ms.map((n) => n.y));
        ms.forEach((n, i) => { n.x = cx; n.z = cz; n.y = y; n.white = true; n.big = i === 0 ? Math.max(1, (ext + r * 0.9) / (r * kExpress)) : 0; });
      } else {
        // black stops that would touch: ONE dot, where the map prints it (Queens Blvd's M·R stops,
        // the 2·5 in the Bronx, Court Sq)
        const dots = ms.map((n) => officialDot(n.st)).filter(Boolean);
        const at = dots.length ? [dots.reduce((a, d) => a + d[0], 0) / dots.length, dots.reduce((a, d) => a + d[1], 0) / dots.length] : [cx, cz];
        // on the nearest of the group's own strand places
        const keep = ms.reduce((b, n) => (Math.hypot(n.x - at[0], n.z - at[1]) < Math.hypot(b.x - at[0], b.z - at[1]) ? n : b));
        for (const n of ms) if (n !== keep) { n.hide = true; n.x = keep.x; n.z = keep.z; }
      }
      continue;
    }
    if (pill) th = pill[2];
    else if (Math.hypot(vx, vz) / ms.length > 0.85) th = Math.atan2(vz, vx);
    else th = Math.round((0.5 * Math.atan2(2 * sxz, sxx - szz)) / (Math.PI / 4)) * (Math.PI / 4);
    const ux = Math.cos(th), uz = Math.sin(th);
    let t0 = Infinity, t1 = -Infinity;
    const y = Math.max(...ms.map((n) => n.y)), white = ms.some((n) => n.white);
    for (const n of ms) {
      const tt = (n.x - cx) * ux + (n.z - cz) * uz;
      n.x = cx + ux * tt; n.z = cz + uz * tt; n.y = y; n.white = white;
      t0 = Math.min(t0, tt); t1 = Math.max(t1, tt);
    }
    if (t1 - t0 > 1e-6) ovals.push({ x: cx + ux * (t0 + t1) / 2, z: cz + uz * (t0 + t1) / 2, len: t1 - t0, ang: th, y, white, ada: ms.every((n) => n.st.ada !== 0) });
  }
  let nh = 0;
  nodeList.forEach((n, i) => {
    const y = n.y;
    const dim = state.ada && n.st.ada === 0; // non-accessible: a small grey dot
    const big = n.big ?? 1;
    const rad = n.hide ? 0 : dim ? r * 0.8 : r * (n.white ? kExpress * (big || 1) : kLocal * n.shrink);
    m.compose(p.set(n.x, y, n.z), q, s.set(rad, t, rad));
    nodeMesh.setMatrixAt(i, m);
    if (!n.white && !n.hide && rad > 0) {
      m.compose(p.set(n.x, y - t * 0.2, n.z), q, s.set(rad + r * 0.22, t, rad + r * 0.22));
      nodeHalo.setMatrixAt(nh++, m);
      m.compose(p.set(n.x, y, n.z), q, s.set(rad, t, rad));
    }
    nodeMesh.setColorAt(i, dim ? _grey : _ink);
    if (n.white && !dim) {
      const ri = r * kInner + r * kExpress * ((big || 1) - 1);
      m.compose(p.set(n.x, y + t * 0.5, n.z), q, s.set(ri, t, ri));
      nodeInner.setMatrixAt(w++, m);
    }
  });
  // transfer connectors: a thin black line joining the station symbols of a complex, drawn
  // just under the symbols
  let nl = 0, pl = 0;
  const up = new THREE.Vector3(0, 1, 0);
  // transfer lines between symbols that stay apart: thin, just under the symbols
  linkList.forEach(([a, b], li) => {
    if (merged.has(li) || find(a) === find(b)) return;
    const A = nodeList[a], B = nodeList[b];
    const dx = B.x - A.x, dz = B.z - A.z, len = Math.hypot(dx, dz);
    if (len < 1e-6) return;
    q.setFromAxisAngle(up, -Math.atan2(dz, dx));
    // a hairline, as printed
    m.compose(p.set((A.x + B.x) / 2, Math.max(A.y, B.y) - t * 0.4, (A.z + B.z) / 2), q, s.set(len, t, Math.max(r * 0.45, (state.wpp || 0) * 2)));
    linkOuter.setMatrixAt(nl, m);
    linkOuter.setColorAt(nl, state.ada ? _grey : _ink);
    nl++;
  });
  // the ovals: a bar as wide as the symbols between the two end symbols, white inside a white one
  for (const o of ovals) {
    if (state.ada && !o.ada) continue;
    q.setFromAxisAngle(up, -o.ang);
    const rad = r * (o.white ? kExpress : kLocal);
    m.compose(p.set(o.x, o.y, o.z), q, s.set(o.len, t, rad * 2));
    linkOuter.setMatrixAt(nl, m);
    linkOuter.setColorAt(nl, state.ada ? _grey : _ink);
    nl++;
    if (o.white) {
      m.compose(p.set(o.x, o.y + t * 0.5, o.z), q, s.set(o.len, t, r * kInner * 2));
      pillInner.setMatrixAt(pl++, m);
    }
  }
  pillInner.count = pl;
  pillInner.instanceMatrix.needsUpdate = true;
  q.identity();
  linkOuter.count = nl;
  nodeMesh.count = nodeList.length;
  nodeInner.count = w;
  nodeHalo.count = nh; nodeHalo.instanceMatrix.needsUpdate = true;
  for (const mesh of [nodeMesh, nodeInner, linkOuter]) mesh.instanceMatrix.needsUpdate = true;
  if (nodeMesh.instanceColor) nodeMesh.instanceColor.needsUpdate = true;
  if (linkOuter.instanceColor) linkOuter.instanceColor.needsUpdate = true;
  layoutAda();
}
// accessible-station symbols, sized to stay legible at city scale
function layoutAda() {
  const A = adaMeshes;
  const counts = { fullOuter: 0, fullInner: 0, partOuter: 0, partInner: 0, warnOuter: 0, warnInner: 0 };
  if (state.ada) {
    const m = new THREE.Matrix4(), q0 = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    // point the diamond and triangle at screen-up of the map view
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI - MAP_ROT);
    const r = tubeRadius.value, t = r * 0.25;
    const R = Math.max(r * 2.4, state.wpp * 5.5);
    const put = (key, x, y, z, rad, rot = q0) => { m.compose(p.set(x, y, z), rot, s.set(rad, t, rad)); A[key].setMatrixAt(counts[key]++, m); };
    for (const st of stationList) {
      if (!routesOf(st).length) continue;
      const y = stationTop(st) + r * 1.3 + t;
      if (st.ada === 1) { put('fullOuter', st.x, y, st.z, R); put('fullInner', st.x, y + t * 0.5, st.z, R * 0.58); }
      else if (st.ada === 2) { put('partOuter', st.x, y, st.z, R * 1.2, q); put('partInner', st.x, y + t * 0.5, st.z, R * 0.72, q); }
      if (hasElevatorOutage(st.id)) {
        const d = st.ada ? R * 1.7 : R * 0.6;
        const x = st.x + MAP_RIGHT.x * d, z = st.z + MAP_RIGHT.z * d;
        put('warnOuter', x, y + t, z, R * 1.0, q);
        put('warnInner', x, y + t * 1.5, z, R * 0.66, q);
      }
    }
  }
  for (const [k, mesh] of Object.entries(A)) { mesh.count = counts[k]; mesh.instanceMatrix.needsUpdate = true; }
}
function layoutLines() {
  for (const set of Object.values(lineSets)) for (const [route, g] of set) g.position.y = heightOf(route);
  layoutStations();
}

// labels: major stations always; in the accessible map, every accessible station too
const labelEls = [];
let labelLayer, labelsDirty = true; // the names are drawn with the map itself (src/label-layer.js)
const LABEL_FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';
function buildLabels() {
  labelLayer = new LabelLayer(renderer);
  const add = (item) => {
    labelEls.push({ shown: false, ...item });
  };

  const addBorough = (borough) => {
    const g = document.createElement('canvas').getContext('2d');
    g.font = `700 26px ${LABEL_FONT}`;
    add({ borough, w: g.measureText(borough.name).width + 2, h: 30 });
  };
  // the borough names first, as on the map at any size (station names keep clear of them)
  if (net.mapGround) {
    for (const p of net.mapGround.places) if (p.kind === 'borough') addBorough({ name: p.lines.join(' '), pos: p.pos });
  } else for (const b of net.ground.labels) if (b.name !== 'Staten Island') addBorough(b);
  // One label per station complex (Union Sq's three platforms would otherwise be labelled three
  // times), for every station. Major stations show from further out; the rest appear as you
  // zoom in. Busier stations are placed first and a label that would overlap one already
  // placed is left out until there is room.
  const major = (st) => st.routes.length >= 4 || /Terminal|Coney Island|Jamaica Center|Flushing|Inwood|Van Cortlandt/.test(st.name);
  const ctx = document.createElement('canvas').getContext('2d');
  const FONT = LABEL_FONT;
  // within a transfer complex each differently named station gets its own label beside its own
  // symbols (Chambers St, Park Place, World Trade Center, Cortlandt St), as on the MTA map
  const all = [];
  for (const c of net.complexes.values()) {
    // one name per name block on the official map (168 St and 168 St-Washington Hts share one; the two
    // 14 Sts of one complex have one each), otherwise one per name
    const byName = new Map();
    for (const m of c.members) {
      const blk = net.mapLabels?.get(m.id)?.blk, key = blk !== undefined ? 'b' + blk : m.name;
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(m);
    }
    for (const [, ms] of byName) {
      const name = ms.reduce((a, m) => (m.name.length < a.length ? m.name : a), ms[0].name);
      const uniq = (f) => [...new Set(ms.flatMap(f))];
      const st = byName.size === 1 ? c : {
        id: ms[0].id, name, routes: uniq((m) => m.routes), nightRoutes: uniq((m) => m.nightRoutes),
        x: ms.reduce((t, m) => t + m.x, 0) / ms.length, z: ms.reduce((t, m) => t + m.z, 0) / ms.length,
        ada: ms.every((m) => m.ada === 1) ? 1 : ms.every((m) => m.ada === 0) ? 0 : 2,
      };
      // where the official map puts this name: the member it was read for (and that member's place)
      const anchor = ms.find((m) => net.mapLabels?.get(m.id)?.lines) || ms[0];
      all.push({ st, anchor, ids: new Set(ms.map((m) => m.id)), rec: net.mapLabels?.get(anchor.id), major: ms.some(major) || st.routes.length >= 4 });
    }
  }
  all.sort((a, b) => (b.major - a.major) || (b.st.routes.length - a.st.routes.length) || a.st.name.localeCompare(b.st.name));
  for (const item of all) {
    item.lines = item.rec?.lines?.length ? item.rec.lines : nameLines(item.st.name);
    // a line too long for a phone beside its station is broken at the space or dash nearest its middle
    item.lines = item.lines.flatMap((t) => {
      if (t.length <= 22) return [t];
      const cuts = [...t.matchAll(/[ \-\/]/g)].map((m) => m.index);
      const c = cuts.reduce((b, i) => (Math.abs(i - t.length / 2) < Math.abs(b - t.length / 2) ? i : b), cuts[0] ?? -1);
      return c > 0 ? [t.slice(0, c + (t[c] === ' ' ? 0 : 1)).trim(), t.slice(c + 1).trim()] : [t];
    });
    ctx.font = `700 12px ${FONT}`;
    const nw = Math.max(...item.lines.map((t) => ctx.measureText(t).width));
    ctx.font = `700 10px ${FONT}`;
    add({ ...item, w: Math.max(nw, ctx.measureText(labelRoutes(item.st)).width + 14) + 4, h: item.lines.length * 13 + 12 });
  }
  // (the official map's neighbourhood, water and park names, after the station names so a station's
  // name always wins the space (the map's type sizes: 12 px for its 6.9 pt station names)
  for (const p of net.mapGround?.places || []) {
    if (p.kind === 'borough') continue;
    const px = PLACE_PX[p.kind](p.pt);
    ctx.font = `${p.kind === 'hood' ? 700 : 400} ${px}px ${FONT}`;
    add({ place: p, px, w: Math.max(...p.lines.map((t) => ctx.measureText(t).width)) + 2, h: p.lines.length * px * 1.05 + 2 });
  }
  applyLabelModes();
}
const adaOf = (st) => st.ada || 0;
// as on the official map: the name in bold, on the lines the map breaks it into, and under it the
// lines that stop there on weekdays ("B·D·N·Q·R"), then the accessibility symbol
const nameLines = (name) => name.length > 13 && name.includes('-') ? [name.slice(0, name.indexOf('-')), name.slice(name.indexOf('-') + 1)] : [name];
// in the map's order: letters A to Z, then numbers
const labelRoutes = (st) => [...new Set(routesOf(st).filter((r) => !/X$/.test(r)).map((r) => net.routes[r]?.short || r))]
  .sort((a, b) => (/\d/.test(a) - /\d/.test(b)) || a.localeCompare(b, 'en', { numeric: true })).join('·');
function applyLabelModes() { labelsDirty = true; } // the lines listed, the colours or the symbols change: drawn again
// the name's box at 12 px type, and how to draw it
function stationLabel(l) {
  const a = adaOf(l.st), dim = (state.ada && !a) || !routesOf(l.st).length;
  // the map's dash between the two parts of a name ("Times Sq–42 St")
  const names = l.lines.map((t) => t.replace(/-/g, '–')), routes = labelRoutes(l.st);
  const align = l.rec?.align || (l.rec?.ux < -0.35 ? 'right' : 'left');
  return { key: l, w: l.w, h: l.h, draw(g) {
    const at = (w) => (align === 'right' ? l.w - 2 - w : align === 'center' ? (l.w - w) / 2 : 2);
    g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; g.lineWidth = 3.5;
    g.strokeStyle = cssHex((state.night ? PALETTE.night : PALETTE.day).land); g.fillStyle = dim ? '#8a8c8e' : '#111';
    // every outline first, so no line's outline cuts into the line above it
    for (const pass of ['strokeText', 'fillText']) {
      g.font = `700 12px ${LABEL_FONT}`;
      names.forEach((t, i) => g[pass](t, at(g.measureText(t).width), i * 13 + 10.5));
      g.font = `700 10px ${LABEL_FONT}`;
      const rw = g.measureText(routes).width, x = at(rw + (a ? 13 : 0)), y = names.length * 13 + 9;
      g[pass](routes, x, y);
      if (a && pass === 'fillText') drawIsa(g, x + rw + 3, y - 8.5, 10, a);
    }
  } };
}
const ISA_PATHS = typeof Path2D === 'function' ? [new Path2D('M7.7 5.6v3.6h3.2l1.5 3.2'), new Path2D('M6.2 7.6a3.3 3.3 0 1 0 4.5 4')] : [];
/** The accessibility symbol, as isa() draws it in the panels. */
function drawIsa(g, x, y, size, a) {
  const blue = cssHex(C.adaBlue), ink = a === 2 ? blue : '#fff';
  g.save();
  g.translate(x, y); g.scale(size / 16, size / 16);
  g.fillStyle = a === 2 ? '#fff' : blue; g.strokeStyle = blue; g.lineWidth = 1.5;
  g.beginPath(); g.rect(0.75, 0.75, 14.5, 14.5); g.fill(); g.stroke();
  g.fillStyle = ink; g.beginPath(); g.arc(8.4, 3.3, 1.35, 0, Math.PI * 2); g.fill();
  g.strokeStyle = ink; g.lineWidth = 1.4; g.lineCap = 'round';
  for (const p of ISA_PATHS) g.stroke(p);
  g.restore();
}
const PLACE_STYLE = {
  hood: (px) => ['#3d86c6', `700 ${px}px ${LABEL_FONT}`],
  park: (px) => ['#4a7fbd', `${px}px "Times New Roman", Times, serif`],
  water: (px) => ['#4a7fbd', `italic ${px}px "Times New Roman", Times, serif`],
};
function drawLabels() {
  labelsDirty = false;
  const centred = (l, color, font, lines, lh) => ({ key: l, w: l.w, h: l.h, draw(g) {
    g.fillStyle = color; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((t, i) => g.fillText(t, l.w / 2, l.h / 2 + (i - (lines.length - 1) / 2) * lh));
  } });
  labelLayer.build(labelEls.map((l) => {
    if (l.st) return stationLabel(l);
    if (l.borough) return centred(l, '#939597', `700 26px ${LABEL_FONT}`, [l.borough.name], 30);
    const [color, font] = PLACE_STYLE[l.place.kind](l.px);
    return centred(l, color, font, l.place.lines, l.px * 1.05);
  }));
}
// the map's place names: px size from the map's points (station names 6.9 pt = 12 px), and how far
// out each kind shows (km per pixel): water names from city scale, neighbourhoods and parks closer in
const PLACE_PX = { hood: (pt) => Math.round(pt * 1.75), park: (pt) => Math.round(pt * 1.6), water: (pt) => Math.min(17, Math.round(pt * 1.2)) };
const PLACE_WPP = { water: 0.13, hood: 0.055, park: 0.035 };
const _pa = new THREE.Vector3();
function placeLabel(l) {
  const p = l.place;
  if (state.wpp > PLACE_WPP[p.kind]) { showLabel(l, false); return; }
  _v.set(p.pos[0], 0, p.pos[1]);
  const a = (p.angle * Math.PI) / 180;
  _pa.set(p.pos[0] + Math.cos(a) * 0.3, 0, p.pos[1] - Math.sin(a) * 0.3);
  _v.project(camera); _pa.project(camera);
  if (_v.z > 1 || Math.abs(_v.x) > 1.1 || Math.abs(_v.y) > 1.1) { showLabel(l, false); return; }
  const sx = ((_v.x + 1) / 2) * innerWidth, sy = ((1 - _v.y) / 2) * innerHeight;
  let ang = Math.atan2(((_v.y - _pa.y) / 2) * innerHeight, ((_pa.x - _v.x) / 2) * innerWidth);
  if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI; // never upside down
  // its box on screen (turned names: the box they sweep), clear of station names and symbols
  const c = Math.abs(Math.cos(ang)), si = Math.abs(Math.sin(ang));
  const w = l.w * c + l.h * si, h = l.w * si + l.h * c;
  const x0 = sx - w / 2, y0 = sy - h / 2, x1 = x0 + w, y1 = y0 + h;
  if (placedLabels.some((r) => x0 < r[2] && x1 > r[0] && y0 < r[3] && y1 > r[1])) { showLabel(l, false); return; }
  for (const [dx, dy] of dotScreen) if (dx > x0 - 3 && dx < x1 + 3 && dy > y0 - 3 && dy < y1 + 3) { showLabel(l, false); return; }
  placedLabels.push([x0, y0, x1, y1]);
  showLabel(l, true);
  labelLayer.put(l, sx, sy, 1, ang);
}
const _v = new THREE.Vector3();
function showLabel(l, on) {
  l.shown = on;
}
const placedLabels = [], _lb = new THREE.Vector3(), _lb2 = new THREE.Vector3(), _mc = new THREE.Vector3(), _md = new THREE.Vector3();
const dotScreen = [], drawnAt = new Map(), nodesAt = new Map();
function updateLabels() {
  const show = state.showLabels;
  if (labelsDirty) drawLabels();
  labelLayer.begin();
  camera.updateMatrixWorld(); // this frame's camera: the renderer only updates it after the names are placed
  const bearing = controls.getAzimuthalAngle();
  placedLabels.length = 0;
  // where every station symbol is on screen, so names keep off other stations' symbols
  dotScreen.length = 0;
  drawnAt.clear(); nodesAt.clear();
  if (show) for (const n of nodeList) {
    // where each station's symbol is actually drawn (shifted onto its line's slot, or into an oval)
    const d = drawnAt.get(n.st.id) || [0, 0, 0, 0];
    d[0] += n.x; d[1] += n.y; d[2] += n.z; d[3]++;
    drawnAt.set(n.st.id, d);
    if (!nodesAt.has(n.st.id)) nodesAt.set(n.st.id, []);
    nodesAt.get(n.st.id).push(n);
    _lb.set(n.x, n.y, n.z).project(camera);
    if (_lb.z < 1 && Math.abs(_lb.x) < 1.2 && Math.abs(_lb.y) < 1.2) dotScreen.push([((_lb.x + 1) / 2) * innerWidth, ((1 - _lb.y) / 2) * innerHeight, n.st.id]);
  }
  // start the text clear of the station symbol, whatever size it is at this zoom
  const gap = Math.min(22, (tubeRadius.value * 1.7) / (state.wpp || 1)) + 4;
  for (const l of labelEls) {
    const { st, borough } = l;
    if (!show) { showLabel(l, false); continue; }
    if (l.place) { placeLabel(l); continue; }
    if (borough) _v.set(borough.pos[0], 0, borough.pos[1]);
    else _v.set(st.x, (st.members ? complexTop(st) : stationTop(st)) + 0.08, st.z);
    const dist = _v.distanceTo(camera.position);
    _v.project(camera);
    // how far out a label shows: major stations (and accessible ones on the accessible map) from
    // 22 km, every other station from 10 km
    // (any station name shows wherever it has room, as on the printed map; busier stations claim
    // the room first. Simon, 2026-12-12: "why would there not be any place names?")
    const range = Infinity;
    // names are full strength or not shown: never half faded (Simon: no greying out)
    const alpha = borough ? Math.min(1, Math.max(0, (dist - 4) / 6)) : dist < range ? 1 : 0;
    if (_v.z > 1 || alpha <= 0 || Math.abs(_v.x) > 1.1 || Math.abs(_v.y) > 1.1) { l.why = "view"; showLabel(l, false); continue; }
    let sx = ((_v.x + 1) / 2) * innerWidth; const sy = ((1 - _v.y) / 2) * innerHeight;
    if (borough) {
      // over open ground only, as printed: not over station names or symbols
      const bw = l.w, bh = l.h;
      // kept whole on screen (it is a name for the whole borough: nudged in from the edge)
      sx = Math.min(Math.max(sx, bw / 2 + 4), innerWidth - bw / 2 - 4);
      const x0 = sx - bw / 2, y0 = sy - bh / 2, x1 = x0 + bw, y1 = y0 + bh;
      let dots = 0;
      for (const [dx, dy] of dotScreen) if (dx > x0 && dx < x1 && dy > y0 && dy < y1) dots++;
      // (zoomed out the map prints them across its lines, as here; closer in, over open ground only)
      if ((dots > 3 && (state.wpp || 0) < 0.04) || placedLabels.some((q) => x0 < q[2] && x1 > q[0] && y0 < q[3] && y1 > q[1])) { showLabel(l, false); continue; }
      placedLabels.push([x0, y0, x1, y1]);
      showLabel(l, true);
      labelLayer.put(l, sx, sy, 1, 0, alpha);
      continue;
    }
    // Where the official map puts the name: the same direction from the station (turning with the
    // map, the text staying upright) and the same distance, at this map's type size (12 px for the
    // map's 6.9 pt). Names the map does not show are put to the right.
    const rec = l.rec, a = l.anchor;
    // As printed (Simon, 2026-12-12: names "way too far from the dots and way too big"): the
    // map's own name block, at its place and its size, growing and shrinking with the map like
    // the map itself; only beyond legible sizes (under 7 px, over 15 px) is the size held. Turned or
    // tilted, it keeps its printed side and gap (src/label-place.js).
    if (net.mapGround && rec?.cX !== undefined) {
      const c = pdfWorld(rec.cX, rec.cY), d0 = pdfWorld(rec.X, rec.Y);
      // from the symbol as drawn (the one nearest the printed dot), at its own height
      let n = null, nd = Infinity;
      for (const q of nodesAt.get(a.id) || []) { const e = Math.hypot(q.x - d0[0], q.z - d0[1]); if (e < nd) { nd = e; n = q; } }
      _md.set(n ? n.x : d0[0], n ? n.y : stationTop(a), n ? n.z : d0[1]);
      // the map's scale at this station, not at the middle of the view: tilted, they differ many times over
      const depth = -_mc.copy(_md).applyMatrix4(camera.matrixWorldInverse).z;
      if (depth <= camera.near) { l.why = 'view'; showLabel(l, false); continue; }
      const pxPerKm = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * depth);
      // the way the name lies from its symbol, on the ground and then on screen
      let wx = c[0] - d0[0], wz = c[1] - d0[1];
      const wl = Math.hypot(wx, wz), step = 4 / pxPerKm;
      if (wl > 1e-6) { wx /= wl; wz /= wl; } else { wx = 1; wz = 0; }
      _mc.set(_md.x + wx * step, _md.y, _md.z + wz * step).project(camera); _md.project(camera);
      const dxs = ((_md.x + 1) / 2) * innerWidth, dys = ((1 - _md.y) / 2) * innerHeight;
      let ux = ((_mc.x + 1) / 2) * innerWidth - dxs, uy = ((1 - _mc.y) / 2) * innerHeight - dys;
      const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
      const f = Math.min(15, Math.max(7, 6.91 * MAP_KM_PER_PT * pxPerKm)), sc = f / 12, w = l.w * sc, h = l.h * sc;
      const gap = printedGap(rec.cX - rec.X, rec.cY - rec.Y, (l.w * 6.91) / 12, (l.h * 6.91) / 12) * MAP_KM_PER_PT * pxPerKm;
      const turn = rec.ang ? textAngle(rec.ang, bearing) : 0;
      const [cx, cy] = besideSymbol({ ax: dxs, ay: dys, ux, uy, w, h, gap, clear: tubeRadius.value * 1.7 * pxPerKm + 2, turn });
      const bx0 = cx - w / 2, by0 = cy - h / 2;
      // (our type sets a little wider than the map's: a name that would meet another gives way to
      // the busier one; a slight touch is allowed)
      const ix = w * 0.12, iy = h * 0.15;
      if (placedLabels.some((q) => bx0 + ix < q[2] && bx0 + w - ix > q[0] && by0 + iy < q[3] && by0 + h - iy > q[1])) { l.why = 'overlap'; showLabel(l, false); continue; }
      if (bx0 + w < 0 || bx0 > innerWidth || by0 + h < 0 || by0 > innerHeight) { l.why = 'view'; showLabel(l, false); continue; }
      placedLabels.push([bx0, by0, bx0 + w, by0 + h]);
      showLabel(l, true);
      l.box = [bx0, by0, bx0 + w, by0 + h];
      labelLayer.put(l, cx, cy, sc, turn);
      continue;
    }
    // from the symbol as drawn, not the station's own point
    const da = drawnAt.get(a.id);
    if (da) _lb.set(da[0] / da[3], da[1] / da[3], da[2] / da[3]);
    else _lb.set(a.x, (st.members ? complexTop(st) : stationTop(st)) + 0.08, a.z);
    _lb2.copy(_lb);
    if (rec?.ux !== undefined) _lb2.x += rec.ux * 0.05, _lb2.z += rec.uz * 0.05; else _lb2.x += 0.05;
    _lb.project(camera); _lb2.project(camera);
    const ax = ((_lb.x + 1) / 2) * innerWidth, ay = ((1 - _lb.y) / 2) * innerHeight;
    let ux = ((_lb2.x + 1) / 2) * innerWidth - ax, uy = ((1 - _lb2.y) / 2) * innerHeight - ay;
    const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    const dotPx = gap - 4;
    let x0, y0, x1, y1, nx, ny, ok = false, size = 1;
    // the name at its size, or a size smaller when that does not fit (more names, as on the map)
    // (zoomed far out the map's names are small: the whole city on a phone takes the smaller sizes)
    const far = (state.wpp || 0) > 0.045;
    for (const k of far ? [0.8, 0.68] : [1, 0.8]) {
    const w = l.w * k, h = l.h * k;
    // never closer than just clear of the symbol
    // (the map's distance in its own points: as drawn at this zoom, now that the layout is the map's,
    // but never further than at the map's printed size, 12 px for its 6.9 pt names)
    const ptPx = rec?.pt ? Math.min(rec.pt * (12 / 6.91), net.mapLines ? (rec.pt * MAP_KM_PER_PT) / (state.wpp || 1) : Infinity) : 0;
    // where the map puts it; if that covers a symbol (another station's, or its own long oval) a
    // little further out, then the other side; otherwise it waits until zoomed in
    // (another side only when close in, where there is room: further out a name waits rather than
    // move away from the map's place)
    const steps = [[ux, uy, 0], [ux, uy, 8], [ux, uy, 16], [ux, uy, 26], [ux, uy, 36]];
    if (dist < 12) {
      const sides = [[-ux, -uy], [-uy, ux], [uy, -ux]];
      for (const [px, py] of sides) for (const extra of [0, 8, 20]) steps.push([px, py, extra]);
    }
    for (const [vx, vy, extra] of steps) {
      const reach = Math.max(ptPx, dotPx + 3 + Math.abs(vx) * w / 2 + Math.abs(vy) * h / 2) + extra;
      let cx = ax + vx * reach;
      // a name just past the edge of the screen is nudged back in rather than hidden
      cx = Math.min(Math.max(cx, w / 2 + 2), innerWidth - w / 2 - 2);
      const cy = ay + vy * reach;
      x0 = cx - w / 2; y0 = cy - h / 2; x1 = x0 + w; y1 = y0 + h;
      nx = Math.max(x0, Math.min(ax, x1)); ny = Math.max(y0, Math.min(ay, y1));
      l.why = 'dot';
      if (Math.abs(cx - (ax + vx * reach)) > w / 2) { l.why = 'edge'; continue; }
      let hit = false;
      for (const [dx, dy] of dotScreen) {
        if (dx > x0 - dotPx + 1 && dx < x1 + dotPx - 1 && dy > y0 - dotPx + 1 && dy < y1 + dotPx - 1 && Math.hypot(Math.max(x0, Math.min(dx, x1)) - dx, Math.max(y0, Math.min(dy, y1)) - dy) < dotPx - 1) { hit = true; break; }
      }
      if (hit) continue;
      l.why = 'overlap';
      if (placedLabels.some((r) => x0 < r[2] && x1 > r[0] && y0 < r[3] && y1 > r[1])) continue;
      l.why = ''; ux = vx; uy = vy; ok = true; break;
    }
    if (ok) {
      size = k;
      break;
    }
    }
    if (!ok) { showLabel(l, false); continue; }
    placedLabels.push([x0, y0, x1, y1]);
    showLabel(l, true);
    l.box = [x0, y0, x1, y1];
    labelLayer.put(l, (x0 + x1) / 2, (y0 + y1) / 2, size);
    // a name the map sets well away from its symbol is joined to it by a thin line, as on the map
    if (rec?.gap > 0) {
      const sx2 = ax + ux * (dotPx + 1), sy2 = ay + uy * (dotPx + 1);
      if (Math.hypot(nx - sx2, ny - sy2) > 6) labelLayer.line(sx2, sy2, nx, ny);
    }
  }
}

// ---------- trains ----------
let trainRenderer, trainTokens;
// The 3D cars start when a real 150 m car would be this long on screen. From 2.5 px when the map is
// tilted (8x further out than the old 20 px, nearly the whole city; Simon, 2026-12-18: "need to start rendered in 3d
// from further out"). Straight down a far-off car is only a thin outline on its line, so there the
// dots stay until 14 px.
const CARS_FROM_PX = { tilted: 2.5, flat: 14 }, TILTED = THREE.MathUtils.degToRad(25);
const trainView = new Map();   // trip id -> {x,z,h,y,s,speed,shape,pos}
let drawnTrains = [];          // {id, head, tail} of each train drawn this frame (for picking)
const revealIndex = new Map(); // route -> position in the legend, for the line-by-line reveal
function buildTrains() {
  trainTokens = new TokenRenderer(scene);
  trainRenderer = new TrainRenderer(scene, (route) => {
    const r = net.routes[route] || { short: route, color: '#6d6e71', text: '#ffffff' };
    return { label: r.short.replace(/X$/, ''), color: r.color, text: r.text, express: /X$/.test(route) };
  });
}
const revealed = (route) => state.revealClock >= REVEAL_STEP * (revealIndex.get(route) ?? revealIndex.size);

const _p = new THREE.Vector3(), _c = new THREE.Color(), _sc = new THREE.Color(), _w = new THREE.Color(0xffffff);
const _red = new THREE.Color(0xdc4d4a);
function lerpAngle(a, b, t) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; }

// Place each car of the consist on the track: position and heading come from the two bogie
// points, so the train bends through curves instead of sliding as a rigid block.
/** Sideways place of a train: on its trunk's slot, on the right-hand half of the line. */
const trainOffset = (trip, x, z) => slotOffset(trip.route, trip.pattern.shape, x, z) + tubeRadius.value * 0.6;
function consistCars(v, trip, len, lenK, n) {
  const cars = [];
  const L = len * lenK;
  if (v.shape) {
    // only the cars that fit on the track behind the front: a train just out of its terminal is not
    // drawn past the end of the line (Simon, 2026-12-12: the L "sticking out" at 8 Av)
    n = Math.max(1, Math.min(n, Math.floor(v.s / L + 0.15)));
    for (let i = 0; i < n; i++) {
      const c = Math.max(L * 0.5, v.s - (i + 0.5) * L);
      const [xf, zf] = pointAt(v.shape, c + L * 0.35), [xb, zb] = pointAt(v.shape, c - L * 0.35);
      const h = Math.atan2(zf - zb, xf - xb);
      const mx = (xf + xb) / 2, mz = (zf + zb) / 2, [sx, sz] = sideAt(v.shape, c), off = trainOffset(trip, mx, mz);
      cars.push({ x: mx + sx * off, z: mz + sz * off, y: v.y + trunkLift(mx, mz, trip.route), h });
    }
  } else {
    for (let i = 0; i < n; i++) {
      const d = (i + 0.5) * L;
      cars.push({ x: v.x - Math.cos(v.h) * d, z: v.z - Math.sin(v.h) * d, y: v.y, h: v.h });
    }
  }
  return cars;
}

// ---------- creeping and arrival glows ----------
const CREEP = 0.0025; // map km/s, a slow roll (~5-9 km/h)
/** How far along its shape a train may creep: partway to the station after its next one. */
function creepLimit(trip, pos, waiting) {
  const p = trip.pattern, cum = pos.shape.cum;
  if (waiting) return pos.sNext + 0.02;
  const j = p?.pos.get(pos.to);
  const sAfter = j !== undefined && j + 1 < p.idx.length ? cum[p.idx[j + 1]] : null;
  if (sAfter === null || sAfter <= pos.sNext) return Math.min(pos.sNext + 0.03, cum[cum.length - 1]);
  return pos.sNext + Math.min(0.25 * (sAfter - pos.sNext), 0.2);
}

// A pulse at a station when a train arrives: a soft glow and a ripple ring in the route colour
// that swell and fade, with a quick sparkle at the centre. Sprites keep a constant screen size.
function glowTexture(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (kind === 'ring') {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.62, 'rgba(255,255,255,0)'); r.addColorStop(0.8, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  } else if (kind === 'spark') {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.7)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(32, 2); g.lineTo(32, 62); g.moveTo(2, 32); g.lineTo(62, 32); g.stroke();
  } else {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,.9)'); r.addColorStop(0.45, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(c);
}
const GLOW_LIFE = 1.6; // s
const GLOW_SIZE = 3;   // overall size of the arrival ping
const glowPool = [];
let glowTex, sparkTex, ringTex;
function arrivalGlow(trip, shape, s) {
  if (state.revealClock < 2) return; // not while the trains are first appearing
  if (!glowTex) { glowTex = glowTexture('glow'); sparkTex = glowTexture('spark'); ringTex = glowTexture('ring'); }
  let g = glowPool.find((x) => x.t >= GLOW_LIFE);
  if (!g) {
    if (glowPool.length >= 96) return;
    const mk = (map) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false, fog: false }));
      sp.renderOrder = 5;
      scene.add(sp);
      return sp;
    };
    g = { disc: mk(glowTex), ring: mk(ringTex), spark: mk(sparkTex), t: GLOW_LIFE };
    glowPool.push(g);
  }
  const [x, z] = pointAt(shape, s), [sx, sz] = sideAt(shape, s);
  const off = trainOffset(trip, x, z);
  const y = heightOf(trip.route) + tubeRadius.value * 2;
  g.disc.position.set(x + sx * off, y, z + sz * off);
  g.spark.position.copy(g.disc.position);
  g.ring.position.copy(g.disc.position);
  const col = routeColor.get(trip.route) || _w;
  g.disc.material.color.copy(col);
  g.ring.material.color.copy(col);
  g.spark.material.color.copy(col).lerp(_w, 0.55);
  g.t = 0;
}
// My train: a gold aura and sparkles that ride with the train, for the rider and anyone with the link
const GOLD = new THREE.Color('#d99400'), GOLD_LIGHT = new THREE.Color('#fff2b0'), GOLD_BODY = new THREE.Color('#ffc21a');
const SPARKS = 10;
let aura = null;
function updateRideGlow(dt) {
  const r = state.ride;
  const d = r && !r.ended && state.showTrains ? drawnTrains.find((x) => x.id === r.trip) : null;
  if (!d) { if (aura) aura.group.visible = false; return; }
  if (!aura) {
    if (!glowTex) { glowTex = glowTexture('glow'); sparkTex = glowTexture('spark'); ringTex = glowTexture('ring'); }
    // The glow is drawn in the opaque pass right after the ground (custom blending keeps it see-through),
    // so the lines and the train itself are painted over it; the sparkles twinkle on top of everything.
    const mk = (map, color, order, under = true) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial(under
        ? { map, color, transparent: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthWrite: false, depthTest: false, fog: false }
        : { map, color, transparent: true, depthWrite: false, depthTest: false, fog: false }));
      sp.renderOrder = order;
      return sp;
    };
    aura = { group: new THREE.Group(), t: 0, halo: [], sparks: [] };
    // a glow at each end and the middle so the aura follows the consist's length
    for (let i = 0; i < 3; i++) aura.halo.push(mk(glowTex, GOLD, -2));
    aura.ring = mk(ringTex, GOLD, -2);
    for (let i = 0; i < SPARKS; i++) aura.sparks.push({ sp: mk(sparkTex, GOLD_LIGHT, 6, false), t: Math.random(), life: 0.7 + Math.random() * 0.6, u: Math.random(), o: [0, 0] });
    for (const sp of [...aura.halo, aura.ring, ...aura.sparks.map((x) => x.sp)]) aura.group.add(sp);
    scene.add(aura.group);
  }
  aura.group.visible = true;
  aura.t += dt;
  const px = state.wpp || 0.01;
  const [hx, hy, hz] = d.head, [tx, ty, tz] = d.tail;
  const len = Math.hypot(hx - tx, hz - tz);
  const size = Math.max(px * 30, len * 0.5);
  const pulse = 0.5 + 0.5 * Math.sin(aura.t * 3);
  aura.halo.forEach((sp, i) => {
    const u = i / 2;
    sp.position.set(hx + (tx - hx) * u, hy + (ty - hy) * u, hz + (tz - hz) * u);
    sp.scale.setScalar(size * (1 + 0.2 * pulse));
    sp.material.opacity = 0.8 + 0.2 * pulse;
  });
  // a ring that swells out from the middle every two seconds
  const k = (aura.t % 2) / 2;
  aura.ring.position.copy(aura.halo[1].position);
  aura.ring.scale.setScalar(size * (0.8 + 1.8 * k));
  aura.ring.material.opacity = 0.9 * (1 - k) ** 1.5;
  // sparkles twinkle at random spots along the train, each re-seeded when it fades
  for (const s of aura.sparks) {
    s.t += dt;
    if (s.t >= s.life) {
      Object.assign(s, { t: 0, life: 0.7 + Math.random() * 0.6, u: Math.random() });
      const a = Math.random() * Math.PI * 2, rr = (0.25 + Math.random() * 0.5) * size * 0.6;
      s.o = [Math.cos(a) * rr, Math.sin(a) * rr];
    }
    const f = s.t / s.life, tw = Math.sin(Math.PI * f);
    s.sp.position.set(hx + (tx - hx) * s.u + s.o[0], hy + (ty - hy) * s.u + px * 3 + Math.abs(s.o[1]) * 0.3, hz + (tz - hz) * s.u + s.o[1]);
    s.sp.scale.setScalar(px * 18 * (0.4 + tw));
    s.sp.material.opacity = tw;
    s.sp.material.rotation = s.t * 2;
  }
}
function updateGlows(dt) {
  const px = state.wpp || 0.01;
  for (const g of glowPool) {
    if (g.t >= GLOW_LIFE) { g.disc.visible = g.ring.visible = g.spark.visible = false; continue; }
    g.t += dt;
    const k = Math.min(1, g.t / GLOW_LIFE), ease = 1 - (1 - k) ** 3;
    g.disc.visible = g.ring.visible = g.spark.visible = true;
    g.disc.scale.setScalar(px * GLOW_SIZE * (30 + 30 * ease));
    g.disc.material.opacity = 0.6 * (1 - k) ** 1.5;
    g.ring.scale.setScalar(px * GLOW_SIZE * (14 + 62 * ease));
    g.ring.material.opacity = 0.85 * (1 - k) ** 1.4;
    const ks = Math.min(1, g.t / 0.8);
    g.spark.scale.setScalar(px * GLOW_SIZE * 26 * (1 - ks * 0.5));
    g.spark.material.opacity = (1 - ks) ** 2;
    g.spark.material.rotation = g.t * 1.5;
  }
}

function updateTrains(dt) {
  const now = Date.now() / 1000;
  const k = Math.min(1, dt * 2.5);
  if (state.revealClock >= 0) state.revealClock += dt;
  // Cars are drawn as symbols: R62 proportions, scaled with zoom so they stay legible
  // (about 1.5x real length up close, 6x at city scale), cross-section fattened further.
  const far = Math.min(1, Math.max(0, (state.wpp - 0.01) / 0.04)); // 1 when the whole city is on screen
  // Cars keep their real R62 proportions, scaled up evenly so a car is a little wider than half
  // the line (one half per direction) and at least a few pixels wide. Zoomed out, a full consist would be kilometres long, so only
  // the front cars are drawn: as many as fit in ~40 px, or the whole train up close.
  const r = tubeRadius.value;
  const maxLen = Math.max(state.wpp * 40, 0.35);
  const showing = state.showTrains && !noSignal();
  drawnTrains = [];
  trainRenderer.begin();
  trainTokens.begin();
  // zoomed out, trains are the map's route bullets (dots); closer in, the 3D cars. Simon, 2026-12-14:
  // "make the trains 3d again", then "I want the dots when you're zoomed out".
  const tilt = Math.min(1, controls.getPolarAngle() / TILTED);
  const tokens = 0.15 / (state.wpp || 1) < CARS_FROM_PX.flat + (CARS_FROM_PX.tilted - CARS_FROM_PX.flat) * tilt;
  // a little wider than the line, and never under 8 px
  const tokW = Math.max(r * 2 * 1.2, state.wpp * 5.5);
  for (const trip of state.trips.values()) {
    const pos = placeTrip(net, trip, now);
    if (!pos) continue;
    // v2 feeds give every trip a VehiclePosition, even ones not due out for half an hour, so a
    // train counts as waiting until it has left (or is standing at) its first stop
    const waiting = pos.state === 'origin';
    const sel = (state.selected?.kind === 'train' && state.selected.id === trip.id) || state.ride?.trip === trip.id;
    const visible = showing && (sel || ((state.showWaiting || !waiting) && routeRuns(trip.route) && revealed(trip.route)
      && (!state.focusRoute || trip.route === state.focusRoute)));
    let v = trainView.get(trip.id);
    const y = heightOf(trip.route) + tubeRadius.value * 0.45; // riding on the line
    if (!v) { v = { x: pos.x, z: pos.z, h: pos.h, y, speed: 0 }; trainView.set(trip.id, v); }
    if (pos.shape) {
      // Drive along the real track: speed is chosen so the train reaches its next station at
      // the predicted arrival time (faster when behind the estimate, slower when ahead).
      // Trains never stand still: early, dwelling or stalled trains creep on very slowly.
      // New feed data often moves the estimate; a train that is behind speeds up to catch it
      // and one that is ahead waits, so trains never jump. Only a large error snaps.
      const fresh = v.shape !== pos.shape || v.s === undefined;
      const behind = pos.sEst - v.s;
      if (!fresh && performance.now() < glide.until) {
        // just back on screen: ease to the new place (most of the way in ~0.6 s), no jump
        v.s += behind * Math.min(1, dt * 5); v.speed = 0;
      } else if (fresh || behind > 3 || behind < -1.5) {
        v.shape = pos.shape; v.s = pos.sEst; v.speed = 0;
      } else {
        const left = pos.sNext - v.s;
        const stalled = trip.vehicle?.ts && state.feedTime - trip.vehicle.ts > 90;
        const timeLeft = pos.state === 'moving' ? Math.max(4, pos.arr - now) : 3;
        let want = left <= 0 || stalled ? 0 : Math.min(VMAX, left / timeLeft);
        if (behind > 0.05 && left > 0) want = Math.min(left / 2, Math.max(want, behind / 6)); // close the gap in ~6 s
        // creep: a little way past the next station at most (part of the way to the one after),
        // ever slower as it nears that limit, so it never visibly stops and never runs far ahead
        const limit = creepLimit(trip, pos, waiting);
        want = Math.max(want, Math.min(CREEP, Math.max(0, limit - v.s) * 0.004));
        v.speed += (want - v.speed) * Math.min(1, dt * 1.5); // ease acceleration
        const before = v.s;
        v.s = Math.min(Math.max(v.s, limit), v.s + v.speed * dt * state.timeScale);
        // arrival: the train just reached its next station
        const at = pos.sNext - 0.004;
        if (before < at && v.s >= at && visible && v.arrived !== pos.to) { v.arrived = pos.to; arrivalGlow(trip, pos.shape, pos.sNext); }
      }
      const [x, z, h] = pointAt(pos.shape, v.s);
      const off = trainOffset(trip, x, z), [sx, sz] = sideAt(pos.shape, v.s);
      v.x = x + sx * off; v.z = z + sz * off;
      v.h = h;
    } else {
      // off-pattern trip: ease toward the next station
      v.x += (pos.x - v.x) * k; v.z += (pos.z - v.z) * k;
      v.h = lerpAngle(v.h, pos.h, k);
      v.shape = null; v.s = undefined; v.speed = 0;
    }
    v.y += (y - v.y) * Math.min(1, dt * 6);
    v.pos = pos;
    if (!visible) continue;
    const mineT = state.ride?.trip === trip.id && !state.ride.ended;
    if (tokens) {
      // map zoom: a capsule in the route's colour lying on the line, its front where the train is,
      // never past either end of the track
      const L = tokW * TOKEN_ASPECT;
      let cx = v.x, cz = v.z, hh = v.h;
      if (v.shape) {
        const end = v.shape.cum[v.shape.cum.length - 1];
        const c = Math.min(Math.max(v.s - L / 2, L / 2), Math.max(L / 2, end - L / 2));
        const [xf, zf] = pointAt(v.shape, c + L * 0.3), [xb, zb] = pointAt(v.shape, c - L * 0.3);
        [cx, cz] = pointAt(v.shape, c);
        hh = Math.atan2(zf - zb, xf - xb);
      }
      const col = mineT ? GOLD : routeColor.get(trip.route) || _grey;
      trainTokens.add(cx, v.y + trunkLift(cx, cz, trip.route), cz, hh, tokW * (sel ? 1.25 : 1), col, sel ? (mineT ? GOLD : col) : null, trip.route);
      const hx = Math.cos(hh) * L / 2, hz = Math.sin(hh) * L / 2;
      drawnTrains.push({ id: trip.id, head: [cx + hx, v.y, cz + hz], tail: [cx - hx, v.y, cz - hz] });
      continue;
    }
    const { len, cars: nCars } = consistOf(trip.route);
    // never thinner than ~7 px on screen up close (~5 px with the whole city in view), so trains stand out
    const S = Math.max(1.5, Math.max(r * 1.8 * (1 - 0.4 * far), state.wpp * (7 - 2 * far)) / (0.169 * len)) * (sel ? 1.2 : 1);
    const lenK = S, girth = S;
    const shown = Math.max(1, Math.min(nCars, Math.floor(maxLen / (len * S))));
    _c.set(waiting ? 0xeef0f2 : 0xb4bac0);
    const mine = state.ride?.trip === trip.id && !state.ride.ended; // my train is gold
    if (mine) _c.copy(GOLD);
    _sc.copy(_w);
    if (trip.delayed) _sc.set(0xff8a80); // the sign glows red on a delayed train
    const cars = consistCars(v, trip, len, lenK, shown);
    const g = girth;
    // a selected train glows in its route's colour (gold for my train), pulsing gently
    const glow = sel ? { color: mine ? GOLD : routeColor.get(trip.route) || _grey, size: Math.max(len * g * 0.169 * 7, state.wpp * 70),
      strength: 0.85 + 0.15 * Math.sin(performance.now() / 380) } : null;
    trainRenderer.add(cars, len, lenK, g, _c, trip.route, _sc, 1, glow, routeColor.get(trip.route) || _grey, mine ? GOLD_BODY : null);
    const last = cars[cars.length - 1] || v, first = cars[0] || v;
    drawnTrains.push({ id: trip.id, head: [v.x, first.y, v.z], tail: [last.x, last.y, last.z] });
  }
  trainRenderer.end();
  trainTokens.end();
  for (const id of trainView.keys()) if (!state.trips.has(id)) trainView.delete(id);
}

// highlighted path for the selected train
let pathMesh = null;
function updatePath() {
  if (pathMesh) { scene.remove(pathMesh); pathMesh.geometry.dispose(); pathMesh = null; }
  const sel = state.selected;
  if (sel?.kind !== 'train') return;
  const trip = state.trips.get(sel.id);
  const p = trip?.pattern;
  if (!p || !p.pos.has(trip.stus[0].parent)) return;
  const j = p.pos.get(trip.stus[0].parent);
  const shape = net.shapes.get(p.shape);
  const a = p.idx[Math.max(0, j - 1)], b = p.idx[p.idx.length - 1];
  const geo = trunkTube(shape, a, b, shapeSign(p.shape), trip.route, heightOf(trip.route), 8);
  if (!geo) return;
  pathMesh = new THREE.Mesh(
    geo,
    zoomableTube(new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0.3 }), 1.9),
  );
  scene.add(pathMesh);
}

// ---------- focus / dimming ----------
function applyFocus() {
  for (const [route, mat] of routeMats) {
    // (the day map's printed strokes are shared by a colour's routes: a route lights its colour)
    const on = !state.focusRoute || route === state.focusRoute || (net.mapStrokes && trunkOf(route) === trunkOf(state.focusRoute));
    mat.opacity = on ? 1 : 0.18;
    mat.depthWrite = on;
  }
  document.querySelectorAll('#legend .bullet').forEach((b) => {
    b.classList.toggle('on', b.dataset.route === state.focusRoute);
    b.classList.toggle('off', !routeRuns(b.dataset.route));
  });
  $('#legend').classList.toggle('focused', !!state.focusRoute);
  renderStatusBox();
  renderAlerts();
}
function toggleFocus(route) {
  state.focusRoute = state.focusRoute === route ? null : route;
  applyFocus();
}

// ---------- map modes ----------
const cssHex = (n) => '#' + n.toString(16).padStart(6, '0');
function setNight(on) {
  state.night = on;
  $('#late-night').checked = on;
  const pal = on ? PALETTE.night : PALETTE.day;
  for (const k of ['water', 'land', 'park', 'airport']) groundMats[k].color.setHex(pal[k]);
  scene.background.setHex(pal.water);
  scene.fog.color.setHex(pal.water);
  document.documentElement.style.setProperty('--bg', cssHex(pal.water));
  document.documentElement.style.setProperty('--land', cssHex(pal.land));
  document.body.classList.toggle('night', on);
  for (const g of lineSets.day.values()) g.visible = !on;
  for (const g of lineSets.night.values()) g.visible = on;
  nodeList = on ? nodeLists.night : nodeLists.day;
  linkList = on ? linkLists.night : linkLists.day;
  layoutLines();
  applyLabelModes();
  updateCaption();
  applyFocus();
  runSearch();
  renderDetails();
  renderBoard();
}
function setAda(on) {
  state.ada = on;
  $('#accessible').checked = on;
  document.body.classList.toggle('ada', on);
  layoutStations();
  applyLabelModes();
  updateCaption();
  renderDetails();
}
function updateCaption() {
  const lines = [];
  if (state.night) lines.push('Late night service, about midnight to 6 AM');
  if (state.ada) lines.push('Accessible stations highlighted, non-accessible stations dimmed');
  const el = $('#mode-caption');
  el.hidden = !lines.length;
  el.innerHTML = lines.map((l) => `<div>${esc(l)}</div>`).join('');
}

// ---------- UI ----------
function buildLegend() {
  const host = $('#legend');
  const ids = Object.keys(net.lines).sort((a, b) => net.routes[a].sort - net.routes[b].sort);
  ids.forEach((r, i) => revealIndex.set(r, i));
  host.innerHTML = ids.map((r) => bullet(r).replace('<span class="bullet', `<button title="${esc(net.routes[r].long)}" data-route="${r}" class="bullet`).replace(/<\/span>$/, '</button>')).join('');
  host.addEventListener('click', (e) => {
    const b = e.target.closest('[data-route]');
    if (b) toggleFocus(b.dataset.route);
  });
}

function setStatus(text, cls) {
  $('#status-text').textContent = text;
  $('#status').className = cls || '';
}

const lineStatus = (r) => [state.status.get(r), state.status.get(r + 'X')].filter(Boolean).reduce((a, b) => (!a || b.rank > a.rank ? b : a), null);
const severityOf = (s) => (!s ? 'none' : !s.planned && s.rank >= 24 ? 'severe' : s.planned ? 'planned' : 'notice');
function renderStatusBox() {
  if (!net) return;
  const rows = TRUNKS.map((trunk) => {
    // lines of a trunk that share a status are listed together
    const segs = new Map();
    for (const r of trunk) {
      if (!net.routes[r]) continue;
      const s = lineStatus(r);
      const text = s ? s.type : 'No Active Alerts';
      if (!segs.has(text)) segs.set(text, { s, routes: [] });
      segs.get(text).routes.push(r);
    }
    return `<div class="trunk">${[...segs].map(([text, { s, routes }]) => `
      <div class="seg ${severityOf(s)}">
        <span class="sbs">${routes.map((r) => bullet(r, 'sm').replace('<span class="bullet', `<button data-route="${r}" title="${esc(net.routes[r].long)}" class="bullet${r === state.focusRoute ? ' on' : ''}${routeRuns(r) ? '' : ' off'}`).replace(/<\/span>$/, '</button>')).join('')}</span>
        <span class="stext">${esc(text)}${s?.count > 1 ? ` <span class="muted">· ${s.count} alerts</span>` : ''}</span>
      </div>`).join('')}</div>`;
  });
  // one-line summary kept in the header so the collapsed box is useful at a glance
  const lines = TRUNKS.flat().filter((r) => net.routes[r]);
  const severe = lines.filter((r) => severityOf(lineStatus(r)) === 'severe').length;
  const affected = lines.filter((r) => lineStatus(r)).length;
  const sum = $('#status-summary');
  sum.textContent = severe ? `${severe} line${severe > 1 ? 's' : ''} with delays or disruptions`
    : affected ? 'No unplanned disruptions' : state.alerts.length || state.status.size ? 'No active alerts' : '';
  sum.classList.toggle('severe', severe > 0);
  const box = $('#status-box');
  box.classList.toggle('focused', !!state.focusRoute);
  box.innerHTML = rows.join('');
}
$('#status-box').addEventListener('click', (e) => {
  const b = e.target.closest('[data-route]');
  if (b) toggleFocus(b.dataset.route);
});

// `more`: include the expandable description (left out of panels that re-render every second)
const alertHtml = (a, extra = '', more = true) => `
  <div class="alert">
    <div class="type ${!a.planned && a.rank >= 24 ? 'severe' : ''}">${esc(a.type)}${extra}${a.period ? ' · ' + esc(a.period) : ''}</div>
    <p>${richText(a.header)}</p>
    ${more && a.description ? `<details><summary>More</summary>${richText(a.description).replace(/\n/g, '<br>')}</details>` : ''}
  </div>`;
function renderAlerts() {
  const list = state.focusRoute ? state.alerts.filter((a) => a.routes.has(state.focusRoute) || a.routes.has(state.focusRoute + 'X')) : state.alerts;
  $('#alert-count').textContent = list.length ? `(${list.length})` : '';
  const now = list.filter((a) => !a.planned), planned = list.filter((a) => a.planned);
  const group = (title, items) => items.length ? `<div class="agroup">${title} <span class="muted">${items.length}</span></div>${items.slice(0, 40).map((a) => alertHtml(a)).join('')}` : '';
  $('#alert-list').innerHTML = list.length
    ? group('Now', now) + group('Planned work', planned)
    : '<p class="muted">No active alerts' + (state.focusRoute ? ' for this route' : '') + '.</p>';
}

const destName = (trip) => {
  // v2 trip updates run to the end of the trip, so the feed's own last stop is the destination (the
  // matched static pattern can end elsewhere, e.g. an A rerouted via the F matched to an F pattern)
  const last = trip.stus.at(-1)?.parent || trip.pattern?.stops.at(-1);
  return net.stations.get(last)?.name || last || '?';
};
// MTA countdown-clock style: whole minutes, rounded down; under 30 s reads "now"
const mins = (t, now) => { const d = t - now; return d < 30 ? 'now' : `${Math.floor(d / 60)} min`; };

/** Live arrivals at a station, split by direction, from every trip's stop_time_updates. */
function stationArrivals(id, now, horizon = 45 * 60) {
  const out = { N: [], S: [] };
  if (noSignal()) return out;
  const ids = complexOf(id)?.ids || new Set([id]);
  for (const t of state.trips.values()) {
    for (const s of t.stus) {
      if (!ids.has(s.parent)) continue;
      if (s === t.stus.at(-1)) break; // terminating here: not a departure, as on the countdown clocks
      if (s.arr >= now - 15 && s.arr - now < horizon) out[s.stop.endsWith('S') ? 'S' : 'N'].push({ t, s });
      break;
    }
  }
  out.N.sort((a, b) => a.s.arr - b.s.arr);
  out.S.sort((a, b) => a.s.arr - b.s.arr);
  return out;
}
const DIR_LABEL = { N: 'Northbound', S: 'Southbound', both: 'Both directions' };
const complexOf = (stationId) => net.complexes.get(net.stations.get(stationId)?.complex);
const complexTop = (c) => Math.max(...c.members.map(stationTop));
const arrivalRow = ({ t, s }, now, cls = '') => `<tr class="click ${cls}" data-trip="${esc(t.id)}"><td class="b">${bullet(t.route, 'sm')}</td><td>${esc(destName(t))}${t.delayed ? ' <span class="tag bad">delayed</span>' : ''}</td><td class="t">${mins(s.arr, now)}</td></tr>`;
const routeBullets = (st) => {
  const rs = routesOf(st);
  return rs.length ? rs.map((r) => bullet(r, 'sm')).join(' ') : '<span class="muted">No late-night service</span>';
};

function freshText() {
  if (!state.newest) return '';
  const age = Math.max(0, Math.round(Date.now() / 1000 - state.newest));
  return `updated ${age < 60 ? age + ' s' : Math.floor(age / 60) + ' min'} ago`;
}
// Out of reach of the live data: the map is shown with no trains and no arrival times, rather than
// guesses (Simon, 2026-12-18: "it should just show the map with no trains on it"). Only when the signal
// is really gone (signalLost, src/offline.js): a slow connection must never wipe the trains.
const noSignal = () => signalLost(state.failingSince, state.newest, navigator.onLine);
const isStale = () => !!state.oldest && Date.now() / 1000 - state.oldest > STALE_S;

function accessibilityHtml(c) {
  const memberLine = (m) => `${isa(m.ada)} <b>${ADA_TEXT[m.ada]}</b>${m.adaNotes ? ` <span class="muted">· ${esc(m.adaNotes)}</span>` : ''}`;
  const uniform = c.members.every((m) => m.ada === c.members[0].ada && !m.adaNotes);
  const status = c.members.length === 1 || uniform
    ? `<div class="ada-line">${memberLine(c.members[0])}</div>`
    : c.members.map((m) => `<div class="ada-line"><span class="ada-routes">${(routesOf(m).length ? routesOf(m) : m.routes).map((r) => bullet(r, 'sm')).join('')}</span>${memberLine(m)}</div>`).join('');
  const kind = (o) => (o.type === 'EL' ? 'Elevator' : 'Escalator');
  let out = '';
  if (state.outages) {
    const cur = [...c.ids].flatMap((i) => state.outages.current.get(i) || []).sort((a, b) => (a.type === 'EL' ? 0 : 1) - (b.type === 'EL' ? 0 : 1));
    const up = [...c.ids].flatMap((i) => state.outages.upcoming.get(i) || []);
    out = cur.length
      ? `<ul class="outages">${cur.map((o) => `<li class="${o.type === 'EL' ? 'el' : ''}"><b>${kind(o)} out of service</b>${o.serving ? ': ' + esc(o.serving) : ''}<div class="sub">${esc(o.reason || 'Outage')}${o.eta ? ` · expected back ${esc(nyDate(o.eta))}` : ''}</div></li>`).join('')}</ul>`
      : '<div class="sub">All elevators and escalators in service.</div>';
    if (up.length) out += `<div class="sub upcoming">Planned: ${up.slice(0, 3).map((o) => `${kind(o).toLowerCase()} ${o.serving ? esc(o.serving) : esc(o.equipment)}${o.since ? ` from ${esc(nyDate(o.since))}` : ''}`).join('; ')}${up.length > 3 ? ` and ${up.length - 3} more` : ''}.</div>`;
  }
  return `<div class="dir">Accessibility</div>${status}${out}`;
}

// The card is redrawn every second; its HTML is replaced only when it has changed, so a tap that
// spans a redraw is not lost (the element under the finger stays the same).
function setCard(el, html) { if (el._html !== html) { el._html = html; el.innerHTML = html; } }
function renderDetails() {
  const el = $('#details');
  const sel = state.selected;
  if (!sel) { el.hidden = true; return; }
  const now = Date.now() / 1000;
  el.hidden = false;
  // Cards follow the 1970 NYCTA manual and today's MTA signs (docs/design/STANDARDS.md): a white-on-
  // black name band, one message per block, bullet then "to" terminal then minutes, the MTA's own
  // direction words, alerts in their own panel. Each opens short; "All ..." shows everything.
  const close = '<button class="close" aria-label="Close">×</button>';
  const more = (text) => `<button class="more" data-more>${text}</button>`;
  const when = (t) => (t - now < 60 ? 'now' : `${Math.floor((t - now) / 60)} min`);
  if (sel.kind === 'station') {
    const st = complexOf(sel.id);
    const arr = stationArrivals(sel.id, now);
    const ids = [...st.ids];
    const here = state.alerts.filter((a) => ids.some((i) => a.stops.has(i)));
    const lineAlerts = state.alerts.filter((a) => !here.includes(a) && !a.planned && a.rank >= 24 && st.routes.some((r) => a.routes.has(r)));
    const alerts = [...here, ...lineAlerts];
    const elevators = state.outages ? ids.flatMap((i) => state.outages.current.get(i) || []).filter((o) => o.type === 'EL') : [];
    // one block per platform direction, headed in the MTA's words ("Uptown", "Queens"); where the
    // MTA's word is a compass point or missing, the block is headed by where its trains go
    const blocks = new Map();
    for (const d of ['N', 'S']) {
      for (const x of arr[d]) {
        let label = net.stations.get(x.s.parent)?.dirLabel?.[d] || '';
        if (!label || /^(north|south)bound$|^last stop$/i.test(label)) label = 'To ' + destName(x.t);
        if (!blocks.has(label)) blocks.set(label, new Map());
        const g = blocks.get(label), k = x.t.route.replace(/X$/, '') + '|' + destName(x.t); // express and local together
        if (!g.has(k)) g.set(k, []);
        g.get(k).push(x);
      }
    }
    const perBlock = state.more ? 8 : blocks.size > 2 ? 2 : 3;
    const order = [...blocks].sort((a, b) => b[1].size - a[1].size); // the main platforms first
    const row = (xs) => `<div class="row click" data-trip="${esc(xs[0].t.id)}">${bullet(xs[0].t.route, 'sm')}<span class="dest">to ${esc(destName(xs[0].t))}${xs[0].t.delayed ? ' <span class="tag bad">delayed</span>' : ''}</span><span class="tm"><b>${when(xs[0].s.arr)}</b>${xs[1] ? `<span>then ${when(xs[1].s.arr)}</span>` : ''}</span></div>`;
    const blockHtml = order.map(([label, g]) => `<div class="band">${esc(label)}</div>${[...g.values()].slice(0, perBlock).map(row).join('')}`).join('')
      || `<div class="row muted">${noSignal() ? 'No signal: arrival times come back with it' : 'No trains in the next 45 min'}</div>`;
    const alertBox = (a) => `<div class="notice">${a.routes.size ? [...a.routes].filter((r) => net.routes[r]).slice(0, 4).map((r) => bullet(r, 'xs')).join('') : ''}<span><b>${esc(a.type)}</b>${a.period ? ' · ' + esc(a.period) : ''}. ${richText(a.header)}</span></div>`;
    const lift = (o) => `<div class="lift">${isa(1)}<span>Elevator out${o.serving ? ': ' + esc(o.serving) : ''}${o.eta ? ` · back ${esc(nyDate(o.eta))}` : ''}</span></div>`;
    const head = `<div class="sign"><div class="name"><h3>${esc(st.name)} ${isa(st.ada)}</h3>${close}</div><div class="bullets">${routesOf(st).filter((r) => !/X$/.test(r)).map((r) => bullet(r, 'sm')).join('')}</div></div>`;
    const stale = isStale() && !noSignal() ? '<div class="sub stale-note">Live times may not be real time</div>' : '';
    if (!state.more) {
      setCard(el, `${head}${blockHtml}${stale}${alerts.slice(0, 2).map(alertBox).join('')}${elevators.slice(0, 2).map(lift).join('')}${more('All trains and station info')}`);
      return;
    }
    setCard(el, `${head}
      ${WIDGETS ? `<div class="acts"><button class="act ghost" id="widget-station">${widgetStation && complexOf(widgetStation) === st ? '★ On your widget' : '☆ Show on widget'}</button></div>` : ''}
      ${blockHtml}${stale}
      <div class="sub" style="margin:6px 0">Live from MTA feeds${state.newest ? ' · ' + freshText() : ''}</div>
      ${accessibilityHtml(st)}
      ${alerts.length ? `<div class="dir">Service alerts</div>${here.slice(0, 6).map((a) => alertHtml(a, '', false)).join('')}${lineAlerts.slice(0, 3).map((a) => alertHtml(a, '', false)).join('')}` : ''}
      ${more('Show less')}`);
  } else {
    const t = state.trips.get(sel.id);
    if (!t || noSignal()) { setCard(el, `<div class="sign"><div class="name"><h3>${noSignal() ? 'No signal' : 'This train has left the live feed'}</h3>${close}</div></div>`); return; }
    const stale = t.vehicle?.ts && state.feedTime - t.vehicle.ts > 90;
    const next = t.stus[0];
    const dir = (next && net.stations.get(next.parent)?.dirLabel?.[t.dir]) || '';
    const dirText = !dir || /^(north|south)bound$|^last stop$/i.test(dir) ? (t.dir === 'N' ? 'Northbound' : 'Southbound') : dir;
    const color = net.routes[t.route]?.color || '#888';
    const rideActs = !RIDES_ON ? '' : state.ride?.trip === t.id ? '<div class="ride-here acts"><span class="tag gold">my train</span><button class="act ghost" id="ride-send">Send link</button></div>' : '<div class="ride-here acts"><button class="act gold" id="ride-start">I\'m on this train</button><button class="act ghost" id="ride-send">Send link</button></div>';
    // the next stops as a strip in the line's colour, dots on the line, the transfers under each stop
    const stop = (x) => {
      const c = complexOf(x.parent);
      const xfer = c ? routesOf(c).filter((r) => !/X$/.test(r) && r !== t.route.replace(/X$/, '')) : [];
      return `<div class="stop click" data-station="${esc(x.parent)}"><span class="dot"></span><span class="nm">${esc(net.stations.get(x.parent)?.name || x.stop)}${state.more && x.track ? ` <span class="tag">trk ${esc(x.track)}</span>` : ''}</span><span class="tm"><b>${when(x.arr)}</b>${state.more ? `<span>${nyTime(x.arr).replace(/:\d\d /, ' ')}</span>` : ''}</span>${xfer.length ? `<span class="xf">${xfer.map((r) => bullet(r, 'xs')).join('')}</span>` : ''}</div>`;
    };
    const stops = state.more ? t.stus : t.stus.slice(0, 3);
    const head = `<div class="sign train">${bullet(t.route, 'lg')}<div class="name"><h3>${esc(destName(t))}</h3><div class="sub">${esc(dirText)}${t.delayed ? ' · delayed' : ''}${stale ? ' · not moving' : ''}</div></div>${close}</div>`;
    const strip = `<div class="strip" style="--line:${color}">${stops.map(stop).join('')}</div>`;
    if (!state.more) {
      setCard(el, `${head}${strip}${t.stus.length > 3 ? more(`All ${t.stus.length} stops`) : ''}${rideActs}`);
      return;
    }
    const v = trainView.get(t.id);
    setCard(el, `${head}${strip}
      <div class="sub" style="margin:8px 0">${esc(t.trainId || t.id)} · ${t.assigned ? 'assigned' : 'unassigned'} · ${trainWhere(t)}${v?.shape ? ` · about ${Math.round(v.speed * 3600 / mapScale(v.x, v.z))} km/h` : ''}</div>
      ${rideActs}
      <div class="acts"><button class="act" id="follow">${state.follow ? 'Stop following' : 'Follow train'}</button></div>
      ${more('Show less')}`);
  }
}

function trainWhere(t) {
  const v = trainView.get(t.id)?.pos;
  const name = (id) => `<b>${esc(net.stations.get(id)?.name || id)}</b>`;
  if (!v) return '';
  if (v.state === 'moving') return v.from ? `Between ${name(v.from)} and ${name(v.to)}` : `Approaching ${name(v.to)}`;
  if (v.state === 'stopped') return `Stopped at ${name(v.to)}`;
  if (v.state === 'origin') return `Waiting to depart ${name(v.to)}`;
  return `Next stop ${name(v.to)} (position estimated)`;
}

// countdown board floating above the selected station (or train) in the 3D view
const board = $('#board');
function renderBoard() {
  const sel = state.selected;
  if (sel?.kind === 'train') {
    const t = state.trips.get(sel.id);
    if (!t || noSignal()) { board.hidden = true; return; }
    const now = Date.now() / 1000, next = t.stus[0];
    board.innerHTML = `<div class="bhead brow">${bullet(t.route, 'sm')}<span class="bdest">to ${esc(destName(t))}</span></div>
      <div class="bwhere">${trainWhere(t)}</div>
      ${next ? `<div class="brow"><span class="bdest muted">Next: ${esc(net.stations.get(next.parent)?.name || next.stop)}</span><span class="bmin">${mins(next.arr, now)}</span></div>` : ''}`;
    board.hidden = false;
    return;
  }
  if (sel?.kind !== 'station' || noSignal()) { board.hidden = true; return; }
  const st = complexOf(sel.id);
  const now = Date.now() / 1000;
  const arr = stationArrivals(sel.id, now, 30 * 60);
  const rows = (d) => arr[d].slice(0, 4).map((x) => `<div class="brow click" data-trip="${esc(x.t.id)}">${bullet(x.t.route, 'sm')}<span class="bdest">${esc(destName(x.t))}</span><span class="bmin">${mins(x.s.arr, now)}</span></div>`).join('') || '<div class="brow muted">—</div>';
  board.innerHTML = `<div class="bhead">${esc(st.name)}</div><div class="bdir">${DIR_LABEL.N}</div>${rows('N')}<div class="bdir">${DIR_LABEL.S}</div>${rows('S')}`;
  board.hidden = false;
}
function positionBoard() {
  const sel = state.selected;
  if (board.hidden || !sel) return;
  if (sel.kind === 'train') {
    const v = trainView.get(sel.id);
    if (!v) return;
    _v.set(v.x, v.y + tubeRadius.value * 2, v.z).project(camera);
  } else {
    const st = complexOf(sel.id);
    _v.set(st.x, complexTop(st) + tubeRadius.value * 2, st.z).project(camera);
  }
  if (_v.z > 1 || Math.abs(_v.x) > 1.2 || Math.abs(_v.y) > 1.2) { board.style.visibility = 'hidden'; return; }
  board.style.visibility = '';
  board.style.transform = `translate(${((_v.x + 1) / 2) * innerWidth}px, ${((1 - _v.y) / 2) * innerHeight}px) translate(-50%, calc(-100% - 14px))`;
}

function onPanelClick(e) {
  if (e.target.closest('.close')) { select(null); return; }
  if (e.target.id === 'follow') { state.follow = !state.follow; renderDetails(); return; }
  if (e.target.closest("[data-more]")) { state.more = !state.more; renderDetails(); return; }
  if (e.target.id === 'widget-station' && state.selected?.kind === 'station') { setWidgetStation(state.selected.id); return; }
  if (e.target.id === 'ride-start' && state.selected?.kind === 'train') { startRide(state.selected.id); return; }
  if (e.target.id === 'ride-send' && state.selected?.kind === 'train') { shareTrain(e.target, state.selected.id); return; }
  const tr = e.target.closest('[data-trip]');
  if (tr) { select({ kind: 'train', id: tr.dataset.trip }, { fly: true }); return; }
  const st = e.target.closest('[data-station]');
  if (st) select({ kind: 'station', id: st.dataset.station }, { fly: true });
}
$('#details').addEventListener('click', onPanelClick);
board.addEventListener('click', onPanelClick);

// ---------- riding a train: "I'm on this train", a live strip map, a shared link, arrival alerts ----------
// A ride is stored in the rides Worker (worker/, Cloudflare D1) with no accounts: the rider's page
// keeps a random secret that lets it change the destination or end the ride, and the share link is
// ?ride=<id>. The ride ends when the train reaches the rider's stop, reaches its last stop, or the
// rider says they got off. Without the Worker the link falls back to ?trip=<trip id>&to=<stop>.
// Ride tracking is built but not released: it stays off (no card, no button, no Worker calls)
// unless the build sets VITE_RIDES=on, e.g. `VITE_RIDES=on npm run dev`.
const RIDES_ON = import.meta.env.VITE_RIDES === 'on';
const RIDES_API = import.meta.env.VITE_RIDES_API || 'https://simons-subway-rides.ai-wizards.workers.dev/rides';
const RIDE_KEY = 'simons-subway-ride', RIDE_TTL = 4 * 3600, ROW_H = 26;
const rideEl = $('#ride'), rideMini = $('#ride-mini'), toastEl = $('#toast');
const stName = (id) => net.stations.get(id)?.name || id;
const hhmm = (ts) => nyTime(ts).replace(/:\d\d /, ' ');
const idsOf = (id) => complexOf(id)?.ids || new Set([id]);
const END_TEXT = {
  arrived: (s) => `Arrived at ${s}`, got_off: (s) => (s ? `Got off at ${s}` : 'Got off'), last_stop: (s) => `Reached the last stop${s ? `, ${s}` : ''}`,
  left_feed: () => 'The train left the live feed', stopped: () => 'Ride ended', replaced: () => 'Ride ended', expired: () => 'Ride ended', missing: () => 'This ride link is not valid',
};
let ridePick = '';            // route chosen in the "On a train?" picker

// The rides Worker shares the Cloudflare account's free daily request allowance with the games'
// leaderboards, so every page is frugal with it: the rider's page reads the ride once (on load) and
// only writes when something changes; a page watching someone else's ride reads it once a minute,
// only while it is on screen. Any failure backs off (1, 2, 4 … up to 30 minutes) before trying again.
// On top of that, a hard budget no caller can get around, so a bug can never again run the
// allowance down (2026-11-15 a sync that re-ran itself used all 100,000 requests in under an hour):
// reads at least 30 s apart, and at most 40 requests per page per hour, after which the page
// stops calling the Worker altogether.
// test/rides-budget.test.mjs checks both, and that nothing reaches the Worker except through here.
const RIDE_POLL_MS = 60_000;
const ridesBudget = createBudget({ readGapMs: 30_000, perHour: 40 });
let ridesFails = 0, ridesOffUntil = 0;
async function ridesApi(path = '', body) {
  if (Date.now() < ridesOffUntil) throw Object.assign(new Error('rides service backing off'), { status: 0 });
  const over = ridesBudget(!body);
  if (over) {
    console.warn(`rides request skipped: ${over}`);
    throw Object.assign(new Error(over), { status: 0 });
  }
  let res;
  try {
    res = await fetch(RIDES_API + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  } catch (err) { res = null; }
  // 429, 5xx (including Cloudflare's "limit exceeded") or no answer: back off
  if (!res || res.status === 429 || res.status >= 500) {
    ridesFails++;
    ridesOffUntil = Date.now() + Math.min(30 * 60_000, 60_000 * 2 ** (ridesFails - 1));
    throw Object.assign(new Error(res ? `HTTP ${res.status}` : 'rides service unreachable'), { status: res?.status || 0 });
  }
  ridesFails = 0;
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.error || `HTTP ${res.status}`), { status: res.status });
  return j;
}
function saveRide() {
  try {
    if (state.ride) localStorage.setItem(RIDE_KEY, JSON.stringify({ ...state.ride, pendingFly: false, synced: false }));
    else localStorage.removeItem(RIDE_KEY);
  } catch { /* storage blocked: the ride lasts for this page only */ }
}
function loadRide(q = new URLSearchParams(location.search)) {
  if (!RIDES_ON) return;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(RIDE_KEY) || 'null'); } catch { /* none */ }
  if (saved && Date.now() / 1000 - saved.started > RIDE_TTL) saved = null;
  const id = q.get('ride');
  if (id && /^[0-9a-zA-Z]{10}$/.test(id)) {
    // the rider opening their own link keeps their secret
    state.ride = saved?.id === id ? saved : { id, shared: true, started: Date.now() / 1000 };
  } else if (q.get('trip')) {
    state.ride = { trip: q.get('trip'), route: q.get('r') || '', dest: q.get('to') || '', shared: true, started: Date.now() / 1000 };
  } else state.ride = saved;
  if (state.ride) { state.ride.pendingFly = true; saveRide(); }
  if ((id || q.get('trip')) && !narrow()) menuEl.open = true; // opened from a link: show the ride card
  renderRide();
  syncRide();
}
/** Pull the stored ride (destination changes, and ends seen by any page) for rides with an id. */
let lastSync = 0;
async function syncRide() {
  const r = state.ride;
  // an ended ride never changes again; the rider's own page knows its ride, so it reads it only
  // once after loading; a watcher reads once a minute while the page is on screen
  if (!r?.id || r.ended || (!r.shared && r.synced)) return;
  if (document.visibilityState === 'hidden' || Date.now() - lastSync < RIDE_POLL_MS) return;
  lastSync = Date.now();
  r.synced = true;
  try {
    const s = await ridesApi('/' + r.id);
    if (state.ride !== r) return;
    Object.assign(r, { trip: s.trip, route: s.route, dir: s.dir, terminal: s.terminal, start: s.start_station || r.start, started: s.created_at || r.started });
    if (r.shared) r.dest = s.dest || '';
    if (s.status === 'ended' && !r.ended) r.ended = { reason: s.end_reason, station: s.end_station, at: s.ended_at };
    saveRide();
    renderRide();
  } catch (err) {
    if (err.status === 404 && r.shared) { r.ended = { reason: 'missing' }; renderRide(); }
  }
}
async function startRide(tripId) {
  if (!RIDES_ON) return;
  const t = state.trips.get(tripId);
  if (!t) return;
  const old = state.ride;
  if (old?.id && old.secret && !old.ended) ridesApi(`/${old.id}/end`, { reason: 'replaced', secret: old.secret }).catch(() => {});
  native.haptic('success');
  const r = state.ride = { trip: tripId, route: t.route, dir: t.dir, terminal: t.stus.at(-1)?.parent || '', start: prevStop(t) || t.stus[0]?.parent || '', dest: '', shared: false, started: Date.now() / 1000 };
  saveRide();
  menuEl.open = true;
  if (narrow()) select(null); // one panel at a time on phones: the ride card takes over
  renderRide();
  renderDetails();
  try {
    const { id, secret } = await ridesApi('', { trip: r.trip, route: r.route, dir: r.dir, terminal: r.terminal || undefined, start: r.start || undefined, dest: r.dest || undefined });
    Object.assign(r, { id, secret });
    if (r.dest) ridesApi('/' + id, { secret, dest: r.dest }).catch(() => {});
    saveRide();
  } catch (err) { console.warn('ride not stored; sharing by trip link', err); }
}
function endRide(reason, station = '') {
  const r = state.ride;
  if (!r || r.ended) return;
  r.ended = { reason, station, at: Date.now() / 1000 };
  native.cancelArrival();
  native.endLiveRide((END_TEXT[reason] || END_TEXT.stopped)(station ? stName(station) : ''));
  saveRide();
  renderRide();
  if (r.id && (r.secret || !['got_off', 'stopped'].includes(reason))) {
    ridesApi(`/${r.id}/end`, { reason, station: station || undefined, secret: r.secret }).catch((err) => console.warn('ride end not stored', err));
  }
}
function clearRide() {
  const r = state.ride;
  if (r && !r.ended && !r.shared) endRide('stopped');
  state.ride = null;
  native.endLiveRide();
  saveRide();
  if (/[?&](ride|trip)=/.test(location.search)) history.replaceState(null, '', location.pathname);
  renderRide();
  renderDetails();
}
function setRideDest(dest) {
  const r = state.ride;
  Object.assign(r, { dest, near: false, arrived: false });
  saveRide();
  renderRide();
  if (r.id && r.secret) ridesApi('/' + r.id, { secret: r.secret, dest: dest || null }).catch((err) => console.warn('destination not stored', err));
  if (dest) enableAlerts();
}
// links must open the website, also from the store apps (whose own origin is capacitor://localhost)
const SITE_URL = import.meta.env.VITE_SITE_URL || `${location.origin}${location.pathname}`;
const rideUrl = (r) => {
  const q = new URLSearchParams();
  if (r.id) q.set('ride', r.id);
  else { q.set('trip', r.trip); if (r.route) q.set('r', r.route); if (r.dest) q.set('to', r.dest); }
  return `${SITE_URL}?${q}`;
};

/** Where the ride stands: phase 'wait' | 'riding' | 'near' | 'arrived' | 'last' | 'gone'. */
function rideStatus(r, now = Date.now() / 1000) {
  const t = r.trip && state.trips.get(r.trip);
  const name = (id) => `<b>${esc(stName(id))}</b>`;
  if (!t) {
    if (!state.feedTime || !r.trip) return { phase: 'wait', html: 'Waiting for live data…' };
    if (r.dest && r.arrived) return { phase: 'arrived', html: `Arrived at ${name(r.dest)}` };
    // gone from the feed: a train that was at or approaching its last stop has finished its trip
    if (r.lastLeft != null && r.lastLeft <= 1) {
      if (r.dest && r.terminal && idsOf(r.dest).has(r.terminal)) return { phase: 'arrived', html: `Arrived at ${name(r.dest)}` };
      return { phase: 'last', html: `Reached the last stop${r.terminal ? `, ${name(r.terminal)}` : ''}` };
    }
    return { phase: 'gone', html: 'This train has left the live feed.' };
  }
  const where = trainWhere(t) || (t.stus[0] ? `Next stop ${name(t.stus[0].parent)}` : '');
  const pos = trainView.get(t.id)?.pos;
  const at = (s) => s.arr <= now + 20 || (pos?.state === 'stopped' && pos.to === s.parent);
  if (r.dest) {
    const ids = idsOf(r.dest);
    const i = t.stus.findIndex((s) => ids.has(s.parent));
    if (i < 0) {
      if (r.arrived || (t.past || []).some((s) => ids.has(s.parent))) return { phase: 'arrived', html: `Arrived at ${name(r.dest)}` };
      return { phase: 'riding', html: `${where}<br><span class="bad">This train is no longer scheduled to stop at ${name(r.dest)}.</span>` };
    }
    const s = t.stus[i];
    if (i === 0 && at(s)) return { phase: 'arrived', html: `Arrived at ${name(r.dest)}` };
    const eta = `${mins(s.arr, now)} · ${hhmm(s.arr)}`;
    if (i === 0) return { phase: 'near', html: `Next stop ${name(r.dest)} · ${eta}` };
    return { phase: 'riding', html: `${where}<br>${name(r.dest)} in ${eta} · ${i + 1} stops` };
  }
  if (t.stus.length === 1 && at(t.stus[0])) return { phase: 'last', html: `Reached the last stop, ${name(t.stus[0].parent)}` };
  const last = t.stus.at(-1);
  return { phase: 'riding', html: `${where}${last ? `<br>Last stop ${name(last.parent)} · ${hhmm(last.arr)}` : ''}` };
}

/** The strip map: the stop behind the train, then each stop up to the rider's (long runs folded). */
function stripHtml(r, t) {
  const color = net.routes[t.route]?.color || '#111';
  const prev = prevStop(t);
  let end = r.dest ? t.stus.findIndex((s) => idsOf(r.dest).has(s.parent)) : t.stus.length - 1;
  if (end < 0) end = Math.min(t.stus.length - 1, 5);
  const list = t.stus.slice(0, end + 1);
  const shown = list.length > 6 ? [...list.slice(0, 3), { more: list.length - 5 }, ...list.slice(-2)] : list;
  const rows = (prev ? [{ parent: prev, past: true }] : []).concat(shown);
  const now = Date.now() / 1000;
  return `<div class="strip" style="--line:${color}" data-at="${esc((prev || '') + '>' + (t.stus[0]?.parent || ''))}">${rows.map((s, k) => s.more
    ? `<div class="srow more"><span class="sdot"></span><span class="sname">${s.more} more stops</span></div>`
    : `<div class="srow${s.past ? ' past' : ''}${k === rows.length - 1 && r.dest ? ' dest' : ''}"><span class="sdot"></span><span class="sname">${esc(stName(s.parent))}</span><span class="stime">${s.past ? '' : mins(s.arr, now)}</span></div>`).join('')}
    <span class="strain" style="background:${color}"></span></div>`;
}
/** The stop behind the train: the feed's last stop made, else the one the map has it leaving. */
const prevStop = (t) => t.past?.at(-1)?.parent || trainView.get(t.id)?.pos?.from || null;
/** Slide the train along the strip, every frame: between the stop behind it (row 0) and the next. */
function animateRide() {
  const r = state.ride;
  const mark = r && !rideEl.hidden && rideEl.querySelector('.strain');
  if (!mark) return;
  const t = state.trips.get(r.trip), v = trainView.get(r.trip), pos = v?.pos;
  if (!t) return;
  // the train has passed a stop since the strip was drawn: redraw it
  const at = (prevStop(t) || '') + '>' + (t.stus[0]?.parent || '');
  if (mark.parentElement.dataset.at !== at && document.activeElement?.id !== 'ride-dest') { renderRide(); return; }
  let k = 0;
  if (prevStop(t)) {
    k = 1;
    if (pos?.state === 'moving') {
      k = pos.sNext > pos.sPrev && v.s !== undefined ? (v.s - pos.sPrev) / (pos.sNext - pos.sPrev) : pos.frac ?? 0.5;
      k = Math.max(0.05, Math.min(1, k));
    }
  }
  mark.style.transform = `translateY(${(k * ROW_H).toFixed(1)}px)`;
}

function routePicker() {
  const order = Object.values(MAP_COLORS).flat();
  const running = new Set([...state.trips.values()].map((t) => t.route));
  const routes = order.filter((x) => running.has(x) && net.routes[x]);
  let list = '';
  if (ridePick) {
    const now = Date.now() / 1000;
    const trips = [...state.trips.values()].filter((t) => t.route === ridePick && t.stus.length > 1 && placeTrip(net, t, now)?.state !== 'origin');
    const group = (d) => trips.filter((t) => t.dir === d).map((t) => `<button class="rtrain" data-ride-trip="${esc(t.id)}"><b>to ${esc(destName(t))}</b><span>${trainWhere(t) || 'Next stop ' + esc(stName(t.stus[0]?.parent))}</span></button>`).join('');
    list = `<div class="dir">${DIR_LABEL.N}</div>${group('N') || '<div class="sub">None running</div>'}<div class="dir">${DIR_LABEL.S}</div>${group('S') || '<div class="sub">None running</div>'}`;
  }
  return `<div class="dir rtitle">On a train?</div>
    <div class="rroutes">${routes.map((x) => `<button class="rpick${x === ridePick ? ' on' : ''}" data-ride-route="${esc(x)}" aria-label="${esc(x)} train">${bullet(x, 'sm')}</button>`).join('')}</div>
    <div class="sub">${ridePick ? 'Which one are you on?' : 'Pick your line, or tap your train on the map.'}</div>
    <div class="rlist">${list}</div>`;
}

function renderRide() {
  if (!RIDES_ON) return;
  if (!net) return;
  const r = state.ride;
  rideEl.hidden = false;
  if (!r) { rideEl.className = 'picker'; rideEl.innerHTML = routePicker(); updateMini(); return; }
  const sel = rideEl.querySelector('#ride-dest');
  if (sel && document.activeElement === sel) { updateRide(); return; }
  rideEl.className = '';
  const t = r.trip && state.trips.get(r.trip);
  if (t) { r.route = t.route; r.dir = t.dir; r.terminal = t.stus.at(-1)?.parent || r.terminal; r.lastLeft = t.stus.length; }
  const title = 'My train';
  const head = `<div class="head">${r.route ? bullet(r.route) : ''}<div><h3>${title}</h3><div class="sub">${t ? `to ${esc(destName(t))} · ${t.dir === 'N' ? 'Northbound' : 'Southbound'}` : r.terminal ? `to ${esc(stName(r.terminal))}` : ''}</div></div><button class="close" id="ride-close" aria-label="${r.shared ? 'Stop tracking' : r.ended ? 'Close' : 'Hide (the ride keeps going)'}">×</button></div>`;
  if (r.ended) {
    const e = r.ended, text = (END_TEXT[e.reason] || END_TEXT.expired)(e.station ? stName(e.station) : '');
    // the link stays up: an ended ride reads as a previous ride
    const to = e.station || r.dest;
    const day = r.started ? new Date(r.started * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' }) : '';
    const when = [day, r.started ? hhmm(r.started) + (e.at ? ' – ' + hhmm(e.at) : '') : ''].filter(Boolean).join(' · ');
    rideEl.className = 'previous';
    rideEl.innerHTML = `${head}<div class="ptag">Previous ride</div>
      ${r.start || to ? `<div class="proute">${r.start ? esc(stName(r.start)) : '…'} <span>→</span> ${to ? esc(stName(to)) : '…'}</div>` : ''}
      ${when ? `<div class="sub">${esc(when)}</div>` : ''}
      <div id="ride-status" class="arrived">${esc(text)}</div>
      <div class="acts">${r.id && e.reason !== 'missing' ? '<button class="act ghost" id="ride-share">Share tracker</button>' : ''}<button class="act" id="ride-done">${r.shared ? 'Close' : 'Done'}</button></div>`;
    updateMini();
    return;
  }
  const now = Date.now() / 1000;
  const stops = t ? t.stus.filter((s, i) => i > 0 || s.arr > now + 20) : [];
  const opts = stops.map((s) => `<option value="${esc(s.parent)}"${s.parent === r.dest ? ' selected' : ''}>${esc(stName(s.parent))} · ${hhmm(s.arr)}</option>`);
  if (r.dest && !stops.some((s) => s.parent === r.dest)) opts.unshift(`<option value="${esc(r.dest)}" selected>${esc(stName(r.dest))}</option>`);
  const destBlock = r.shared
    ? (r.dest ? `<div class="sub ride-dest-ro">Getting off at <b>${esc(stName(r.dest))}</b></div>` : '')
    : `<label class="ride-dest">Getting off at <select id="ride-dest"${t ? '' : ' disabled'}><option value="">No stop chosen</option>${opts.join('')}</select></label>`;
  rideEl.innerHTML = `${head}
    <div id="ride-status"></div>
    ${t ? stripHtml(r, t) : ''}
    ${destBlock}
    <div id="ride-alerts" class="sub"></div>
    <div class="acts"><button class="act" id="ride-share">Share tracker</button><button class="act ghost" id="ride-show"${t ? '' : ' disabled'}>Show train</button>${r.shared ? '' : `<button class="act ghost" id="ride-off"${t ? '' : ' disabled'}>I got off</button>`}</div>`;
  updateRide();
  animateRide();
}

function updateMini() {
  const r = state.ride;
  if (!RIDES_ON || menuEl.open) { rideMini.hidden = true; return; }
  if (!r) { rideMini.innerHTML = '<span class="ride-invite">I\'m on a train</span>'; rideMini.hidden = false; return; }
  const st = r.ended ? null : rideStatus(r);
  const t = state.trips.get(r.trip);
  const text = r.ended ? (END_TEXT[r.ended.reason] || END_TEXT.expired)(r.ended.station ? stName(r.ended.station) : '')
    : st.phase === 'near' || st.phase === 'arrived' ? st.html.replace(/<[^>]+>/g, '')
    : r.dest && t ? `${stName(r.dest)} in ${mins(t.stus.find((s) => idsOf(r.dest).has(s.parent))?.arr || 0, Date.now() / 1000)}`
    : t?.stus[0] ? `Next stop ${stName(t.stus[0].parent)}` : st.html.replace(/<[^>]+>/g, '');
  rideMini.innerHTML = `${r.route ? bullet(r.route, 'sm') : ''}<span>${esc(text)}</span>`;
  rideMini.hidden = false;
}

/** Once a second and on every feed refresh: status text, alerts, and ending the ride. */
function updateRide() {
  const r = state.ride;
  if (!r) return;
  updateMini();
  if (r.ended) return;
  // opened from a link or a reload: fly to the train once it is on the map, and follow it
  if (r.pendingFly && trainView.has(r.trip)) { r.pendingFly = false; select({ kind: 'train', id: r.trip }, { fly: true }); }
  const st = rideStatus(r);
  syncNativeRide(r, st);
  const box = rideEl.querySelector('#ride-status');
  if (box) { box.innerHTML = st.html; box.className = st.phase; }
  const al = rideEl.querySelector('#ride-alerts');
  if (al) al.innerHTML = alertsHtml(r);
  const route = r.route ? `${r.route} train` : 'Train';
  if (r.dest && st.phase === 'near' && !r.near) {
    r.near = true; saveRide();
    notify(`Next stop: ${stName(r.dest)}`, `${route} · arriving in ${mins(state.trips.get(r.trip)?.stus[0]?.arr || 0, Date.now() / 1000)}`);
  }
  if (r.dest && st.phase === 'arrived') {
    if (!r.arrived) { r.arrived = r.near = true; notify(`Arrived at ${stName(r.dest)}`, `${route} has reached ${stName(r.dest)}.`); }
    endRide('arrived', r.dest);
  } else if (st.phase === 'last') {
    endRide('last_stop', r.terminal);
  } else if (st.phase === 'gone') {
    endRide('left_feed');
  }
}
/** The app's own alerts and "My train" (Live Activity on iPhone, ongoing notification on Android). */
function syncNativeRide(r, st) {
  if (!native.NATIVE || r.shared || r.ended) return;
  const t = state.trips.get(r.trip);
  if (!t) return;
  const route = r.route ? `${r.route} train` : 'Train';
  if (r.dest) {
    native.scheduleArrival(native.arrivalPlan(t.stus, idsOf(r.dest), Date.now() / 1000), {
      near: { title: `Next stop: ${stName(r.dest)}`, body: `${route} · get ready to get off` },
      arrive: { title: `Arriving at ${stName(r.dest)}`, body: `${route} is pulling into ${stName(r.dest)}.` },
    });
  } else native.cancelArrival();
  const ids = r.dest ? idsOf(r.dest) : null;
  const i = ids ? t.stus.findIndex((s) => ids.has(s.parent)) : t.stus.length - 1;
  const to = i >= 0 ? t.stus[i] : null, next = t.stus[0];
  native.showLiveRide({
    route: t.route, color: net.routes[t.route]?.color || '#333333', textColor: net.routes[t.route]?.text || '#ffffff',
    headsign: destName(t), destName: to ? stName(to.parent) : '', toLast: !r.dest,
    nextStop: next ? stName(next.parent) : '', arrival: to ? to.arr : 0, stopsLeft: i >= 0 ? i + 1 : 0,
    // the card must stay true while the app is asleep and cannot update it: name the stop, not "next stop"
    status: st.phase === 'near' ? `Next stop: ${stName(r.dest)}` : r.dest ? `Get off at ${stName(r.dest)}` : to ? `Riding to ${stName(to.parent)}` : 'On the way',
  });
}
function alertsHtml(r) {
  if (!r.dest) return r.shared ? '' : 'Choose your stop to get an alert as the train arrives.';
  if (native.NATIVE) return nativeAlertsOk ? 'Your phone will alert you at the stop before and on arrival, even with the app closed.' : '<button class="link" id="ride-allow">Turn on arrival notifications</button>';
  if (!('Notification' in window)) return 'Arrival alerts show on this page while it is open. (On iPhone, add the site to your Home Screen for system alerts.)';
  if (Notification.permission === 'granted') return 'Alerts at the stop before and on arrival, while this page is open.';
  if (Notification.permission === 'denied') return 'Notifications are blocked for this site, so alerts show on this page only.';
  return '<button class="link" id="ride-allow">Turn on arrival notifications</button>';
}

let nativeAlertsOk = false;
async function enableAlerts() {
  if (native.NATIVE) { nativeAlertsOk = await native.askNotifications(); updateRide(); return; }
  if (!('Notification' in window)) return;
  try {
    if (Notification.permission === 'default') await Notification.requestPermission();
  } catch (err) { console.warn('notifications unavailable', err); }
  updateRide();
}
async function notify(title, body) {
  toast(`<b>${esc(title)}</b><br>${esc(body)}`);
  native.haptic('success');
  if (native.NATIVE) return; // the app schedules its own alerts on the phone (syncNativeRide)
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    // Android Chrome only shows notifications through a service worker
    const reg = 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration();
    if (reg) await reg.showNotification(title, { body, tag: 'ride', renotify: true });
    else new Notification(title, { body, tag: 'ride' });
  } catch (err) { console.warn('notification failed', err); }
}
let toastTimer = 0;
function toast(html) {
  toastEl.innerHTML = html;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 12_000);
}
toastEl.addEventListener('click', (e) => { if (e.target.tagName !== 'INPUT') toastEl.hidden = true; });

async function shareRide(btn) {
  const r = state.ride, t = state.trips.get(r.trip);
  const url = rideUrl(r);
  const s = t && r.dest ? t.stus.find((x) => idsOf(r.dest).has(x.parent)) : null;
  const text = r.ended ? `My ${r.route ? r.route + ' ' : ''}train ride${r.start && (r.ended.station || r.dest) ? `, ${stName(r.start)} to ${stName(r.ended.station || r.dest)}` : ''}.` : `Track my ${r.route ? r.route + ' ' : ''}train live${t ? ` (to ${destName(t)})` : ''}${r.dest ? `, getting off at ${stName(r.dest)}${s ? ` around ${hhmm(s.arr)}` : ''}` : ''}.`;
  return shareLink(btn, text, url);
}
/** A link to one train that anyone can open: costs no Worker request (the train is in the link). */
function shareTrain(btn, tripId) {
  const r = state.ride;
  if (r?.trip === tripId && !r.ended) return shareRide(btn); // my train: send my ride's link
  const t = state.trips.get(tripId);
  if (!t) return;
  return shareLink(btn, `Track this ${t.route} train live (to ${destName(t)}).`, rideUrl({ trip: tripId, route: t.route }));
}
async function shareLink(btn, text, url) {
  native.haptic();
  if (await native.nativeShare({ title: "Simon's Subway", text, url })) return;
  if (navigator.share) {
    try { await navigator.share({ title: "Simon's Subway", text, url }); return; } catch (err) { if (err.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    const label = btn.textContent;
    btn.textContent = 'Link copied';
    setTimeout(() => { btn.textContent = label; }, 2500);
  } catch {
    toast(`Copy this link to share the train:<br><input class="copy" readonly value="${esc(url)}">`);
    toastEl.querySelector('input').select();
  }
}
function gotOff() {
  const t = state.trips.get(state.ride.trip), pos = trainView.get(state.ride.trip)?.pos;
  const station = pos?.state === 'stopped' ? pos.to : t?.past?.at(-1)?.parent || t?.stus[0]?.parent || '';
  endRide('got_off', station);
}
rideEl.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.rideRoute) { ridePick = ridePick === b.dataset.rideRoute ? '' : b.dataset.rideRoute; renderRide(); return; }
  if (b.dataset.rideTrip) { ridePick = ''; startRide(b.dataset.rideTrip); return; }
  // × on your own live ride only hides the card: it used to end the ride, and people tapped it
  // to get back to the map (rides "stopped for no reason"). Ending is "I got off".
  if (b.id === 'ride-close' && state.ride && !state.ride.shared && !state.ride.ended) { menuEl.open = false; updateMini(); return; }
  if (b.id === 'ride-close' || b.id === 'ride-done') clearRide();
  else if (b.id === 'ride-share') shareRide(b);
  else if (b.id === 'ride-show') { if (narrow()) menuEl.open = false; select({ kind: 'train', id: state.ride.trip }, { fly: true }); }
  else if (b.id === 'ride-off') gotOff();
  else if (b.id === 'ride-allow') enableAlerts();
});
rideEl.addEventListener('change', (e) => { if (e.target.id === 'ride-dest') setRideDest(e.target.value); });
menuEl.addEventListener('toggle', updateMini);

// ---------- camera flights ----------
let flight = null;
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
function flyTo(target, dist, seconds = 1.4) {
  atHome = false;
  const dir = camera.position.clone().sub(controls.target).normalize();
  if (dir.y < 0.45) { dir.y = 0.6; dir.normalize(); }
  flight = { t0: performance.now(), dur: seconds * 1000, fromT: controls.target.clone(), toT: target.clone(), fromP: camera.position.clone(), toP: target.clone().addScaledVector(dir, dist) };
}
function updateFlight() {
  if (!flight) return;
  const k = Math.min(1, (performance.now() - flight.t0) / flight.dur), e = ease(k);
  controls.target.lerpVectors(flight.fromT, flight.toT, e);
  camera.position.lerpVectors(flight.fromP, flight.toP, e);
  if (k >= 1) flight = null;
}
function flyToSelection() {
  const sel = state.selected;
  if (sel?.kind === 'station') {
    const st = complexOf(sel.id);
    flyTo(new THREE.Vector3(st.x, complexTop(st), st.z), 1.0);
  } else if (sel?.kind === 'train') {
    const v = trainView.get(sel.id);
    if (v) { flyTo(new THREE.Vector3(v.x, v.y, v.z), 0.7); state.follow = true; }
  }
}

// Home view: straight down, rotated like the MTA map, framing every station. On wide screens the
// network is fitted into the gap between the two side panels.
const HOME = { target: new THREE.Vector3(), pos: new THREE.Vector3() };
function computeHome() {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const st of stationList) {
    const u = st.x * MAP_RIGHT.x + st.z * MAP_RIGHT.z, v = st.x * MAP_UP.x + st.z * MAP_UP.z;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  let left = 0, right = innerWidth;
  // fit between the panels that are open (collapsed, they only cover the top corners)
  if (innerWidth > 760) {
    if (menuEl.open) left = menuEl.getBoundingClientRect().right + 8;
    if (serviceEl.open || state.selected) right = $('#right').getBoundingClientRect().left - 8;
  }
  // too narrow a gap: fit the full width, then slide toward the gap as far as the screen allows
  const fitW = right - left >= innerWidth * 0.3 ? right - left : innerWidth, margin = 1.06;
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const d = Math.min(controls.maxDistance, Math.max(((v1 - v0) / 2) * margin / tan, ((u1 - u0) / 2) * margin * innerHeight / (tan * fitW)));
  const wpp = (2 * d * tan) / innerHeight;
  const wPx = ((u1 - u0) * margin) / wpp;
  const cx = wPx < innerWidth ? Math.min(innerWidth - wPx / 2, Math.max(wPx / 2, (left + right) / 2)) : innerWidth / 2;
  const cu = (u0 + u1) / 2 - (cx - innerWidth / 2) * wpp, cv = (v0 + v1) / 2;
  HOME.target.set(cu * MAP_RIGHT.x + cv * MAP_UP.x, 0, cu * MAP_RIGHT.z + cv * MAP_UP.z);
  // OrbitControls derives the azimuth from the camera offset, so it sits a hair off vertical,
  // on the side opposite screen-up.
  const phi = 1e-3;
  HOME.pos.set(HOME.target.x - MAP_UP.x * d * Math.sin(phi), d * Math.cos(phi), HOME.target.z - MAP_UP.z * d * Math.sin(phi));
}
function goHome() {
  select(null);
  computeHome();
  flight = { t0: performance.now(), dur: 1600, fromT: controls.target.clone(), toT: HOME.target.clone(), fromP: camera.position.clone(), toP: HOME.pos.clone() };
  atHome = true;
}
$('#overview').addEventListener('click', goHome);

// selected-station marker
const marker = new THREE.Mesh(new THREE.RingGeometry(1, 1.35, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: C.ink, side: THREE.DoubleSide }));
marker.visible = false;
scene.add(marker);
function updateMarker() {
  const sel = state.selected;
  marker.visible = sel?.kind === 'station';
  if (!marker.visible) return;
  const st = complexOf(sel.id);
  marker.position.set(st.x, complexTop(st) + tubeRadius.value * 1.3, st.z);
  marker.scale.setScalar(Math.max(0.03, tubeRadius.value * 4) * (1 + 0.12 * Math.sin(performance.now() / 250)));
}

function select(sel, { fly = false } = {}) {
  state.selected = sel;
  state.follow = false;
  state.more = false; // each card opens short
  renderDetails();
  renderBoard();
  updatePath();
  if (fly) flyToSelection();
}

// ---------- station search ----------
const searchEl = $('#search'), resultsEl = $('#results'), finderEl = $('#finder');
function openFinder() { menuEl.open = true; finderEl.open = true; searchEl.focus(); }
function closeFinder() { searchEl.value = ''; runSearch(); searchEl.blur(); finderEl.open = false; }
finderEl.addEventListener('toggle', () => { if (finderEl.open) searchEl.focus(); });
const norm = (x) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
let searchIndex = [];
function buildSearch() {
  // one entry per complex, searchable by any member's name
  searchIndex = [...net.complexes.values()].map((c) => ({ c, key: norm([...new Set(c.members.map((m) => m.name))].join(' ')) }))
    .sort((a, b) => a.c.name.localeCompare(b.c.name));
}
function runSearch() {
  const q = norm(searchEl.value);
  if (!q) { resultsEl.innerHTML = ''; return; }
  const hits = searchIndex.filter((x) => x.key.includes(q)).sort((a, b) => (b.key.startsWith(q) - a.key.startsWith(q)) || b.c.routes.length - a.c.routes.length).slice(0, 8);
  resultsEl.innerHTML = hits.map(({ c }) => {
    const rs = routesOf(c);
    return `<button class="result" data-station="${esc(c.members[0].id)}"><span class="rn">${esc(c.name)} ${isa(c.ada)}</span><span class="rb">${rs.length ? rs.map((r) => bullet(r, 'sm')).join('') : '<span class="muted">no late-night service</span>'}</span></button>`;
  }).join('') || '<div class="muted" style="padding:6px 0">No station found</div>';
}
searchEl.addEventListener('input', runSearch);
searchEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const first = resultsEl.querySelector('[data-station]'); if (first) first.click(); }
  if (e.key === 'Escape') { e.preventDefault(); closeFinder(); finderEl.querySelector('summary').focus(); }
});
resultsEl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-station]');
  if (!b) return;
  select({ kind: 'station', id: b.dataset.station }, { fly: true });
  closeFinder();
});

// ---------- nearest station (location stays on the phone: it is never sent anywhere) ----------
const nearestBtn = $('#nearest');
async function findNearest() {
  const label = nearestBtn.textContent;
  nearestBtn.textContent = 'Finding you…';
  nearestBtn.disabled = true;
  try {
    const pos = await native.currentPosition();
    const all = [...net.stations.values()].map((st) => ({ id: st.id, x: st.gx, z: st.gz }));
    const [near] = native.nearestStations(pos, net.origin, all, 1);
    if (!near || near.km > 3) { toast('No subway station within 3 km of you.'); return; }
    native.haptic();
    if (narrow()) menuEl.open = false;
    closeFinder();
    select({ kind: 'station', id: near.id }, { fly: true });
  } catch (err) {
    toast(esc(err.message || 'Could not find your location.'));
  } finally {
    nearestBtn.textContent = label;
    nearestBtn.disabled = false;
  }
}
nearestBtn.addEventListener('click', findNearest);

// ---------- the iPhone station widget: the saved station's next trains ----------
const WIDGET_KEY = 'simons-subway-widget-station';
let widgetStation = '';
try { widgetStation = localStorage.getItem(WIDGET_KEY) || ''; } catch { /* none */ }
const WIDGETS = native.PLATFORM === 'ios';
function setWidgetStation(id) {
  widgetStation = widgetStation === id ? '' : id;
  try { localStorage.setItem(WIDGET_KEY, widgetStation); } catch { /* none */ }
  native.haptic();
  updateWidget();
  renderDetails();
}
/** Leave the saved station's next arrivals where the widget reads them (it counts them down). */
function updateWidget() {
  if (!WIDGETS) return;
  const st = widgetStation && complexOf(widgetStation);
  if (!st) { native.saveWidgetStation(null); return; }
  const now = Date.now() / 1000, arr = stationArrivals(widgetStation, now, 60 * 60);
  const pick = (d) => arr[d].slice(0, 6).map(({ t, s }) => ({ route: t.route, color: net.routes[t.route]?.color || '#333333', textColor: net.routes[t.route]?.text || '#ffffff', headsign: destName(t), dir: d, arr: Math.round(s.arr) }));
  native.saveWidgetStation({ id: widgetStation, name: st.name, updated: Math.round(now), arrivals: [...pick('N'), ...pick('S')] });
}

// ---------- links that open the app: ride links, notifications, the widget, Siri ----------
function openLink(url) {
  const link = native.parseAppLink(url);
  if (!link) return;
  if (link.kind === 'ride' || link.kind === 'trip') { loadRide(link.q); return; }
  if (link.kind === 'station' && net.stations.has(link.id)) {
    if (narrow()) menuEl.open = false;
    select({ kind: 'station', id: link.id }, { fly: true });
  } else if (link.kind === 'myride' && state.ride?.trip && !state.ride.ended) {
    if (narrow()) menuEl.open = false;
    select({ kind: 'train', id: state.ride.trip }, { fly: true });
  } else if (link.kind === 'nearest') findNearest();
}

// ---------- picking (screen space, forgiving at any zoom) ----------
const tooltip = $('#tooltip');
const toScreen = (x, y, z) => {
  _v.set(x, y, z).project(camera);
  return _v.z > 1 ? null : [((_v.x + 1) / 2) * innerWidth, ((1 - _v.y) / 2) * innerHeight];
};
function pick(cx, cy, touch = false) {
  // A train is hit anywhere along its body, from the lead car to the last, and wins over the
  // station symbols under it (a train standing at a platform covers them).
  let train = null, td = (touch ? 16 : 10) ** 2;
  for (const d of drawnTrains) {
    const a = toScreen(...d.head), b = toScreen(...d.tail);
    if (!a || !b) continue;
    const ex = b[0] - a[0], ey = b[1] - a[1], l = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, ((cx - a[0]) * ex + (cy - a[1]) * ey) / l));
    const dx = a[0] + t * ex - cx, dy = a[1] + t * ey - cy, dd = dx * dx + dy * dy;
    if (dd < td) { td = dd; train = { kind: 'train', id: d.id }; }
  }
  if (train) return train;
  let best = null, bd = (touch ? 20 : 14) ** 2;
  const test = (x, y, z, item) => {
    const p = toScreen(x, y, z);
    if (!p) return;
    const d = (p[0] - cx) ** 2 + (p[1] - cy) ** 2;
    if (d < bd) { bd = d; best = item; }
  };
  for (const n of nodeList) {
    if (state.focusRoute && !routesOf(n.st).includes(state.focusRoute)) continue;
    test(n.x, n.y ?? heightOf(n.route), n.z, { kind: 'station', id: n.st.id });
  }
  return best;
}
let pointer = null, downAt = null;
// The hover tooltip is for a mouse only: on a touch screen a finger on the map would show it wherever it
// lands; there a tap selects, and the station or train card shows the details (Simon, 2026-12-11).
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') { pointer = null; tooltip.hidden = true; return; }
  pointer = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerleave', () => { pointer = null; tooltip.hidden = true; });
// a tap selects only if it was a single finger (a two-finger rotate or pinch never selects)
const touching = new Set();
let multiTouch = false;
canvas.addEventListener('pointerdown', (e) => {
  touching.add(e.pointerId);
  if (touching.size === 1) multiTouch = false; else multiTouch = true;
  downAt = { x: e.clientX, y: e.clientY }; flight = null;
});
for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, (e) => { queueMicrotask(() => touching.delete(e.pointerId)); });
canvas.addEventListener('wheel', () => { flight = null; }, { passive: true });
controls.addEventListener('start', () => { atHome = false; if (state.follow) { state.follow = false; renderDetails(); } });
canvas.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || multiTouch) return; // right-click turns the view; only a plain click or tap selects
  if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) return;
  const hit = pick(e.clientX, e.clientY, e.pointerType === 'touch');
  select(hit, { fly: !!hit });
});
function updateHover() {
  if (!pointer) return;
  const hit = pick(pointer.x, pointer.y);
  canvas.style.cursor = hit ? 'pointer' : '';
  if (!hit) { tooltip.hidden = true; return; }
  let html;
  if (hit.kind === 'station') {
    const st = complexOf(hit.id);
    const now = Date.now() / 1000, arr = stationArrivals(hit.id, now, 30 * 60);
    const line = (d) => arr[d].length ? `<div class="trow"><span class="muted">${d === 'N' ? 'N' : 'S'}</span>${arr[d].slice(0, 3).map((x) => `${bullet(x.t.route, 'sm')}<span>${mins(x.s.arr, now)}</span>`).join('')}</div>` : '';
    const ada = st.ada ? `<div class="trow">${isa(st.ada)}<span>${ADA_TEXT[st.ada]}</span></div>` : '';
    const out = [...st.ids].some(hasElevatorOutage) ? '<div class="trow"><span class="warn-dot"></span><span>Elevator out of service</span></div>' : '';
    html = `<b>${esc(st.name)}</b><div class="row">${routeBullets(st)}</div>${line('N')}${line('S')}${ada}${out}<div class="muted" style="margin-top:3px">Click for live times</div>`;
  } else {
    const t = state.trips.get(hit.id);
    if (!t) return;
    html = `<div class="row" style="margin:0;align-items:center">${bullet(t.route, 'sm')} <b>to ${esc(destName(t))}</b></div><div class="muted">${trainWhere(t)}</div><div class="muted">next: ${esc(net.stations.get(t.stus[0].parent)?.name || '')} · ${mins(t.stus[0].arr, Date.now() / 1000)}</div><div class="muted" style="margin-top:3px">Click for its stops</div>`;
  }
  // only touch the DOM when the content changes; position follows the pointer
  if (tooltip._html !== html) { tooltip._html = html; tooltip.innerHTML = html; }
  tooltip.hidden = false;
  tooltip.style.left = Math.min(pointer.x + 14, innerWidth - 270) + 'px';
  tooltip.style.top = pointer.y + 14 + 'px';
}

// ---------- two fingers on touch screens ----------
// As in Google Maps: pinch zooms toward the fingers and a twist turns the map about the point between
// them, together; both fingers moving the same way up or down tilts it (sideways moves it), and a
// tilt is a gesture of its own (Simon, 2026-12-11). src/gestures.js reads the fingers; this turns
// each step into camera moves. OrbitControls sits out while two fingers are down (it keeps the
// one-finger drag, the mouse and the wheel).
const twoFingerGestures = (() => {
  const fingers = createTwoFinger();
  const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ndc = new THREE.Vector2(), off = new THREE.Vector3(), sph = new THREE.Spherical(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
  const groundAt = (x, y) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.ray.intersectPlane(ground, new THREE.Vector3());
  };
  const pause = (on) => { controls.enablePan = controls.enableZoom = !on; };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    pause(fingers.down(e.pointerId, e.clientX, e.clientY));
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch') return;
    const s = fingers.move(e.pointerId, e.clientX, e.clientY);
    if (!s) return;
    camera.updateMatrixWorld(); // the other finger's step may have moved it since the last frame
    // the ground between the fingers, or the centre of the view when they are above the horizon
    const pivotAt = () => groundAt(s.mx, s.my) || controls.target.clone();
    if (s.twist) {
      const pivot = pivotAt();
      q.setFromAxisAngle(up, s.twist);
      for (const v of [camera.position, controls.target]) v.sub(pivot).applyQuaternion(q).add(pivot);
      camera.lookAt(controls.target); camera.updateMatrixWorld();
    }
    if (s.zoom !== 1) {
      // zoom toward the point between the fingers, within the zoom limits
      const dist = camera.position.distanceTo(controls.target);
      const k = Math.min(controls.maxDistance, Math.max(controls.minDistance, dist * s.zoom)) / dist;
      const pivot = pivotAt();
      for (const v of [camera.position, controls.target]) v.sub(pivot).multiplyScalar(k).add(pivot);
      camera.updateMatrixWorld();
    }
    if (s.pan) {
      const a = groundAt(s.mx, s.my), b = groundAt(s.mx + s.pan, s.my);
      if (a && b) { a.sub(b); camera.position.add(a); controls.target.add(a); }
    }
    if (s.tilt) {
      off.copy(camera.position).sub(controls.target);
      sph.setFromVector3(off);
      // fingers up tilts toward the horizon, as in map apps; 40% of the screen height is ~90°
      // (Simon, 2026-12-11: the whole screen height for 90° was too slow)
      sph.phi = Math.min(controls.maxPolarAngle, Math.max(0.001, sph.phi - s.tilt * (Math.PI / 2) / (0.4 * innerHeight)));
      off.setFromSpherical(sph);
      camera.position.copy(controls.target).add(off);
    }
    camera.lookAt(controls.target);
  });
  // capture phase: un-pause before OrbitControls' own listener restarts the one-finger move
  for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, (e) => {
    if (e.pointerType !== 'touch') return;
    fingers.up(e.pointerId);
    if (!fingers.active) pause(false);
  }, { capture: true });
  return { get active() { return fingers.active; } };
})();

// ---------- collapsible panels (all start closed) ----------
const narrow = () => innerWidth <= 760;
for (const [el, other] of [[menuEl, serviceEl], [serviceEl, menuEl]]) {
  el.addEventListener('toggle', () => {
    if (el.open && narrow()) other.open = false; // one panel at a time on a phone
  });
}
// on a phone, touching the map tucks the panels away
canvas.addEventListener('pointerdown', () => { if (narrow()) menuEl.open = serviceEl.open = false; });

// ---------- controls ----------
$('#show-trains').addEventListener('change', (e) => { state.showTrains = e.target.checked; });
$('#show-labels').addEventListener('change', (e) => { state.showLabels = e.target.checked; });
$('#show-waiting').addEventListener('change', (e) => { state.showWaiting = e.target.checked; });
$('#late-night').addEventListener('change', (e) => setNight(e.target.checked));
$('#accessible').addEventListener('change', (e) => setAda(e.target.checked));
addEventListener('keydown', (e) => {
  if (e.target === searchEl || e.target.matches?.('input[type=text], input[type=search], textarea')) return;
  if (e.key === 'Escape') { select(null); state.focusRoute = null; applyFocus(); }
  if (e.key === '/') { e.preventDefault(); openFinder(); }
});

// ---------- data refresh ----------
function renderLiveStatus() {
  if (!state.newest) return;
  if (noSignal()) { setStatus('No signal · map only', 'stale'); return; }
  const errs = state.feedErrors.length ? ` · ${state.feedErrors.length} feed(s) failed` : '';
  const stale = isStale();
  setStatus(`${state.moving} trains running · ${freshText()}${stale ? ' · may not be real time' : ''}${errs}`,
    state.feedErrors.length === TRIP_FEED_NAMES.length ? 'error' : stale ? 'live stale' : 'live');
}
// The trips and alerts, once per MTA publish: the relay says how long until the next copy is out
// (about every 10 s, src/feed-bundle.js) and the next fetch is planned for just then, so the map is
// within about 1-2 s of each publish. Without that answer (or after a failure) it asks every 5 s.
// Feeds that have not changed are not decoded again, and when no trip feed changed there is
// nothing to redraw (the trains keep driving on the last data).
let liveGap = LIVE_REFRESH_MS; // ms from the start of the last fetch to the next one
let liveTimer = 0, liveBusy = false;
async function refreshLive() {
  if (liveBusy) return; // one at a time: on a weak signal they would only hold each other up
  liveBusy = true;
  const t0 = Date.now();
  let live;
  try {
    live = await fetchLive();
    liveGap = planLiveGap(live.nextIn, Date.now() - t0, LIVE_REFRESH_MS);
  } catch (err) {
    liveGap = LIVE_REFRESH_MS;
    console.error(err);
    // (an answer with an error in it is not a lost signal)
    state.failingSince = err.lost ? state.failingSince || Date.now() / 1000 : 0;
    if (state.newest) { renderLiveStatus(); renderDetails(); renderBoard(); }
    else if (err.lost && navigator.onLine === false) setStatus('No signal · map only', 'stale');
    else setStatus(err.lost ? 'Weak signal, still loading the trains…' : 'Live trains unavailable, trying again…', 'error');
    return;
  } finally {
    liveBusy = false;
    // the 1 s refresh tick is too coarse for this: wake exactly when the next fetch is due
    clearTimeout(liveTimer);
    liveTimer = setTimeout(runRefreshes, Math.max(0, t0 + liveGap - Date.now()) + 5);
  }
  state.failingSince = 0;
  if (live.alerts) applyAlerts(live.alerts);
  if (live.trips) applyTrips(live.trips);
  else renderLiveStatus(); // the data age in the status line still moves on
  if (glide.pending) { glide.pending = false; glide.until = performance.now() + GLIDE_MS; }
}
function applyTrips({ trips, feedTime, feedTimes, newest, errors }) {
  try {
    let oldest = 0;
    if (!trips.size && errors.length === TRIP_FEED_NAMES.length) throw new Error('all feeds failed');
    // a feed that fails once keeps its last trains for up to 5 minutes (flagged by the data age)
    // rather than wiping a whole line off the map
    const nowS = Date.now() / 1000;
    for (const name of errors) {
      const ts = state.feedTimes[name];
      if (!ts || nowS - ts > KEEP_FAILED_FEED_S) continue;
      for (const [id, t] of state.trips) if (t.feed === name && !trips.has(id)) trips.set(id, t);
      feedTimes[name] = ts;
    }
    for (const ts of Object.values(feedTimes)) if (ts) oldest = oldest ? Math.min(oldest, ts) : ts;
    state.trips = trips;
    state.feedTimes = feedTimes;
    state.feedTime = feedTime;
    state.oldest = oldest;
    state.newest = newest || feedTime;
    state.feedErrors = errors;
    // trains on the road: everything except trips still waiting to leave their terminal
    let moving = 0;
    const now = Date.now() / 1000;
    for (const t of trips.values()) if (placeTrip(net, t, now)?.state !== 'origin') moving++;
    state.moving = moving;
    if (state.revealClock < 0 && trips.size) state.revealClock = 0; // trains appear line by line
    renderLiveStatus();
    renderDetails();
    renderBoard();
    updatePath();
    renderRide();
    syncRide();
    updateWidget();
  } catch (err) {
    console.error(err);
    setStatus('Realtime feeds unavailable: ' + err.message, 'error');
  }
}
function applyAlerts(alerts) {
  state.alerts = alerts;
  state.status = routeStatus(state.alerts);
  renderStatusBox();
  renderAlerts();
}
async function refreshOutages() {
  try {
    const o = await fetchOutages(net.elevators || {});
    state.outages = o;
    layoutAda();
    renderDetails();
  } catch (err) { console.error(err); }
}

// A hidden page (another tab, a locked phone, the app in the background) makes no feed requests;
// coming back refreshes at once and the trains glide to where they are now. The one exception
// (kept by Simon, 2026-12-11): during a ride with a stop still ahead, the live data keeps
// refreshing once a minute so the arrival alerts stay right.
const HIDDEN_RIDE_REFRESH_MS = 60_000;
const refreshes = [];
const rideAlertsPending = () => { const r = state.ride; return !!(r && !r.ended && !r.shared && r.dest && !r.arrived); };
// ms: the gap between calls, or a function returning it (read at each check)
function refreshEvery(fn, ms, hiddenMs = () => 0) { refreshes.push({ fn, ms, hiddenMs, last: Date.now() }); }
let wasHidden = document.visibilityState === 'hidden';
function runRefreshes() {
  const hidden = document.visibilityState === 'hidden', now = Date.now();
  if (wasHidden && !hidden) onReturn();
  wasHidden = hidden;
  for (const r of refreshes) {
    const gap = hidden ? r.hiddenMs() : typeof r.ms === 'function' ? r.ms() : r.ms;
    if (gap && now - r.last >= gap) { r.last = now; r.fn(); }
  }
}
// Back on screen: fetch now, not at the next 5 s tick; the trains glide from where they were
// (the map does not draw while hidden) to their new places as soon as the data is in.
let lastReturn = -1e9;
function onReturn() {
  if (performance.now() - lastReturn < 2000) return; // visibilitychange and the app's resume both fire
  lastReturn = performance.now();
  glide.pending = true; glide.until = performance.now() + 10_000; // until the data is in (at most 10 s)
  const live = refreshes.find((r) => r.fn === refreshLive);
  if (live) live.last = 0;
  state.failingSince = 0; // what failed before the page was hidden says nothing about the signal now
}

// On a phone the station card covers the lower half of the screen, so the view is lifted
// (camera view offset) to put the orbit target in the middle of the map that is still visible.
let viewShift = 0;
const detailsEl = $('#details');
function updateViewOffset() {
  const want = innerWidth <= 760 && !detailsEl.hidden ? Math.round($('#right').getBoundingClientRect().height / 2) : 0;
  if (Math.abs(want - viewShift) < 0.5) return;
  viewShift += (want - viewShift) * 0.15;
  if (Math.abs(want - viewShift) < 0.5) viewShift = want;
  if (viewShift) camera.setViewOffset(innerWidth, innerHeight, 0, viewShift, innerWidth, innerHeight);
  else camera.clearViewOffset();
}

// ---------- zoom-dependent sizing ----------
function updateZoom() {
  updateViewOffset();
  const dist = camera.position.distanceTo(controls.target);
  // near plane follows the zoom: a fixed 50 m near plane leaves too little depth precision at
  // city scale and the overlapping lines shimmer
  const near = Math.min(1, Math.max(0.002, dist * 0.01));
  if (Math.abs(near - camera.near) / camera.near > 0.05) { camera.near = near; camera.updateProjectionMatrix(); }
  const k = Math.min(10, Math.max(0.35, dist / 3));
  const wpp = (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / innerHeight;
  if (state.wpp && Math.abs(k - state.zoomK) / state.zoomK < 0.004 && Math.abs(wpp - state.wpp) / state.wpp < 0.004) return;
  state.zoomK = k;
  state.wpp = wpp;
  // far out, parallel services touch like the map's bands, and lines never get thinner than ~3 px
  // along the map's own lines the line is as wide as printed (3 pt strokes, side by side and touching),
  // so the bundles stay solid however close you go
  const minR = net?.mapLines ? 1.5 * MAP_KM_PER_PT : 0;
  tubeRadius.value = Math.max(minR, Math.min(0.065, Math.max(0.008, 0.022 * k)), wpp * (innerWidth <= 760 ? 2.2 : 3.0));
  scene.fog.near = Math.max(45, dist * 1.3);
  scene.fog.far = scene.fog.near + 75;
  layoutStations();
}

// ---------- main loop ----------
const clock = new THREE.Clock();
/** The map, then its names over it, in one picture. */
function draw() {
  renderer.render(scene, camera);
  labelLayer.render(innerWidth, innerHeight);
}
function frame() {
  const dt = Math.min(0.1, clock.getDelta());
  updateFlight();
  updateZoom();
  updateTrains(dt);
  updateGlows(dt);
  updateRideGlow(dt);
  if (state.follow && !flight && state.selected?.kind === 'train') {
    const v = trainView.get(state.selected.id);
    if (v) {
      const delta = _p.set(v.x, v.y, v.z).sub(controls.target).multiplyScalar(Math.min(1, dt * 3));
      controls.target.add(delta);
      camera.position.add(delta);
    }
  }
  tuneDamping();
  controls.update();
  updateLabels();
  updateHover();
  updateMarker();
  positionBoard();
  animateRide();
  draw();
  requestAnimationFrame(frame);
}
// text that ticks: countdowns and data age, once a second (also runs while rAF is paused)
function tick() {
  renderLiveStatus();
  updateRide();
  renderDetails();
  renderBoard();
}

async function start() {
  const weak = () => setStatus('Weak signal, still loading the map…', 'error');
  net = await loadNetwork(weak);
  VMAX = 0.025 * MAX_MAG;
  for (const [color, ids] of Object.entries(MAP_COLORS)) {
    for (const id of ids) if (net.routes[id]) Object.assign(net.routes[id], { color, text: color === '#f8d64f' ? '#000000' : '#ffffff' });
  }
  nightSet = new Set(Object.entries(net.nightLines || {}).filter(([, s]) => s.length).map(([r]) => r));
  buildGround();
  buildLines();
  buildStations();
  buildLabels();
  buildTrains();
  buildLegend();
  buildSearch();
  setNight(state.night);
  setAda(state.ada);
  loadRide();
  // a ride that ended while the app was closed may still have its lock-screen card up
  if (!state.ride || state.ride.ended || state.ride.shared) native.endLiveRide();
  nativeAlertsOk = await native.notificationsAllowed();
  native.onAppLink(openLink);
  native.onResume(() => { wasHidden = true; runRefreshes(); }); // the app back from the background
  // open on the whole network as the printed map: overhead, flat, rotated like the MTA map
  computeHome();
  controls.target.copy(HOME.target);
  camera.position.copy(HOME.pos);
  atHome = true;
  const kept = savedView(); // reloaded itself for a new version: back to the same view
  if (kept) { controls.target.fromArray(kept.target); camera.position.fromArray(kept.position); atHome = false; }
  controls.update();
  if (import.meta.env.DEV) {
    window.__subway = {
      state, labels: labelEls, trainView, ridesApi, get trains() { return trainRenderer; }, get drawn() { return drawnTrains; }, get glows() { return glowPool; }, get crossings() { return crossings; }, camera, controls, net, select, setNight, setAda, goHome,
      lines: routeOffsetLines, nodes: nodeLists, links: linkLists, sideAt, slotOf, slotAt, trunkOf, tubeRadius, SLOT_W,
      step(dt = 0.05) { updateFlight(); updateZoom(); updateTrains(dt); updateGlows(dt); updateRideGlow(dt); tuneDamping(); controls.update(); updateLabels(); updateMarker(); renderBoard(); positionBoard(); draw(); },
    };
  }
  const stationParam = new URLSearchParams(location.search).get('station');
  if (stationParam && net.stations.has(stationParam)) select({ kind: 'station', id: stationParam }, { fly: true });
  frame();
  setInterval(tick, 1000);
  setStatus('Connecting to MTA feeds…');
  refreshOutages();
  await persist(() => initProtos(), { onRetry: () => setStatus('Weak signal, still loading the trains…', 'error') });
  refreshEvery(refreshOutages, OUTAGE_REFRESH_MS);
  refreshEvery(refreshLive, () => liveGap, () => (rideAlertsPending() ? HIDDEN_RIDE_REFRESH_MS : 0)); // first, so the gap counts from this fetch
  setInterval(runRefreshes, 1000);
  document.addEventListener('visibilitychange', runRefreshes);
  // the signal is back, or the page was brought back from the browser's history: fetch at once
  const now = () => { const r = refreshes.find((x) => x.fn === refreshLive); r.last = 0; runRefreshes(); };
  addEventListener('online', now);
  addEventListener('pageshow', (e) => { if (e.persisted) now(); });
  await refreshLive();
  if (!native.NATIVE && import.meta.env.PROD) keepUpToDate({
    base: new URL(import.meta.env.BASE_URL, location.href).pathname,
    busy: () => !!state.selected || document.activeElement === searchEl || menuEl.open || serviceEl.open,
    view: () => ({ target: controls.target.toArray(), position: camera.position.toArray() }),
  });
}
start().catch((err) => { console.error(err); setStatus('Failed to start: ' + err.message, 'error'); });
