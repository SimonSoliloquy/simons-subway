// X-ray view: the live trains near you, drawn where they run, under the street (or up on the El).
//
// Positions come from the same live estimate the map uses (placeTrip), moved from the map's
// schematic layout back to true geography (undistort), so a train under your feet is drawn under
// your feet. Depth, as asked, is approximate but real:
//   - each station's structure (underground, elevated, at grade, open cut, embankment) comes from the
//     MTA Stations dataset, built into subway.json by `npm run data`; a train between two stations
//     blends their depths, so it climbs out of a portal onto the El as it does in life;
//   - typical depths are used for each kind (a cut-and-cover tunnel puts the train about 12 m under
//     the pavement, an El about 9 m above it), and the known deep stations get their own depth
//     (191 St, about 55 m down, is the deepest);
//   - with no structure data yet, a station counts as underground.
import * as THREE from 'three';

// m from the pavement to the middle of the train (negative: underground)
export const STRUCTURE_DEPTH = { 0: -12, 1: -12, 2: 9, 3: 2, 4: -6, 5: 5 };
export const STRUCTURE_CODES = { Subway: 1, Elevated: 2, Viaduct: 2, 'At Grade': 3, 'Open Cut': 4, Embankment: 5 };
// approximate platform depths of the deep stations, m (published figures, rounded)
export const DEEP = {
  110: -55,  // 191 St (1)
  111: -37,  // 181 St (1)
  112: -30,  // 168 St-Washington Hts (1)
  A05: -43,  // 190 St (A)
  A06: -33,  // 181 St (A)
  A09: -25,  // 168 St (A C)
  726: -38,  // 34 St-Hudson Yards
  723: -25,  // Grand Central (7)
  B06: -30,  // Roosevelt Island
  B08: -30,  // Lexington Av/63 St
  F11: -30,  // Lexington Av/53 St
  Q03: -25, Q04: -27, Q05: -20, // Second Av line
  231: -24,  // Clark St
};
const RADIUS_KM = 1.2;    // trains within this distance are drawn
const MAX_TRAINS = 40;
const LONG_CARS = new Set(['A', 'C', 'E', 'B', 'D', 'F', 'FX', 'M', 'N', 'Q', 'R', 'W', 'J', 'Z', 'L', 'G']);

// ---------- pure helpers (tested in test/xray.test.mjs) ----------
/** m from the pavement for a station (its id and structure code), or null for none. */
export function stationDepth(id, structure) {
  if (id == null) return null;
  if (DEEP[id] != null) return DEEP[id];
  return STRUCTURE_DEPTH[structure ?? 0] ?? STRUCTURE_DEPTH[0];
}
/** Depth of a train part way (frac 0..1) between two station depths; either may be missing. */
export function blendDepth(a, b, frac = 0) {
  if (a == null && b == null) return STRUCTURE_DEPTH[0];
  if (a == null) return b;
  if (b == null) return a;
  const f = Math.min(1, Math.max(0, frac));
  // ease, so a train stays at a station's level near it and changes level between them
  const e = f * f * (3 - 2 * f);
  return a + (b - a) * e;
}
/** Length of a train, m: 8 or 10 cars of about 18 m on the lettered lines, 10 of about 15.5 m on the numbered. */
export function trainLength(route) {
  const r = String(route || '').replace(/X$/, '');
  if (r === 'GS' || r === 'FS' || r === 'H') return 2 * 18.4;
  if (r === 'G') return 4 * 18.4;  // G trains are short (about 4 cars of 75 ft)
  if (LONG_CARS.has(r)) return 8 * 18.4;
  return 10 * 15.6;
}
/** Heading in true geography from two points, degrees from north, clockwise (+z is south). */
export function headingOf(x0, z0, x1, z1) {
  return (Math.atan2(x1 - x0, -(z1 - z0)) * 180 / Math.PI + 360) % 360;
}
/** The trains to draw: within radius of the user (both in true km), nearest first, at most max. */
export function trainsNear(trains, user, radiusKm = RADIUS_KM, max = MAX_TRAINS) {
  return trains.map((t) => ({ t, m: Math.hypot(t.x - user.x, t.z - user.z) * 1000 }))
    .filter((o) => o.m <= radiusKm * 1000)
    .sort((a, b) => a.m - b.m)
    .slice(0, max)
    .map((o) => ({ ...o.t, m: o.m }));
}

/**
 * The live trains in true geography, for the X-ray view.
 * deps: { trips, placeTrip, pointAt, undistort, distort, stationStructure(id), maxMag }
 * Returns [{id, route, x, z, heading, depth, len}] near `user` (true km).
 */
export function liveTrains(deps, user, now, radiusKm = RADIUS_KM) {
  const { trips, net, placeTrip, pointAt, undistort, distort, stationStructure, maxMag = 2 } = deps;
  const [ux, uz] = distort(user.x, user.z);
  const reach = radiusKm * maxMag + 0.3; // schematic km: a quick first cut before the exact one
  const out = [];
  for (const trip of trips) {
    const pos = placeTrip(net, trip, now);
    if (!pos || pos.state === 'origin') continue;
    if (Math.hypot(pos.x - ux, pos.z - uz) > reach) continue;
    let x, z, heading = 0;
    if (pos.shape) {
      const s = pos.sEst, d = 0.03;
      const [sx, sz] = pointAt(pos.shape, s);
      [x, z] = undistort(sx, sz);
      const [ax, az] = undistort(...pointAt(pos.shape, s - d));
      const [bx, bz] = undistort(...pointAt(pos.shape, s + d));
      heading = headingOf(ax, az, bx, bz);
    } else {
      [x, z] = undistort(pos.x, pos.z);
    }
    if (Math.hypot(x - user.x, z - user.z) > radiusKm) continue;
    const a = stationDepth(pos.from, stationStructure(pos.from));
    const b = stationDepth(pos.to, stationStructure(pos.to));
    out.push({ id: trip.id, route: trip.route, x, z, heading, depth: blendDepth(a, b, pos.frac ?? 1), len: trainLength(trip.route) });
  }
  return trainsNear(out, user, radiusKm); // nearest first, with distance m, capped
}

// ---------- drawing ----------
const _box = new THREE.BoxGeometry(1, 1, 1);
const _edges = new THREE.EdgesGeometry(_box);
/**
 * The X-ray layer for the AR scene. Trains are see-through boxes in their line's colour, drawn over
 * the camera picture (no depth test), with the route bullet above each.
 * colorOf(route) -> {label, color, text}
 */
export function createXRay(scene, colorOf, eye = 1.6) {
  const group = new THREE.Group();
  group.renderOrder = -1;
  scene.add(group);
  const shown = new Map(); // trip id -> {mesh, line, bullet}
  const bullets = new Map(); // route -> texture
  let visible = true;

  function bulletTexture(route) {
    if (bullets.has(route)) return bullets.get(route);
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d');
    const { label, color, text } = colorOf(route);
    g.fillStyle = color; g.beginPath(); g.arc(48, 48, 44, 0, Math.PI * 2); g.fill();
    g.fillStyle = text; g.font = 'bold 58px Helvetica Neue, Helvetica, Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 48, 52);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    bullets.set(route, t);
    return t;
  }

  function make(t) {
    const color = new THREE.Color(colorOf(t.route).color);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.38, depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(_box, mat);
    const line = new THREE.LineSegments(_edges, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: false }));
    mesh.add(line);
    const bullet = new THREE.Sprite(new THREE.SpriteMaterial({ map: bulletTexture(t.route), depthTest: false, transparent: true }));
    bullet.renderOrder = 1;
    group.add(mesh, bullet);
    return { mesh, line, bullet };
  }

  /** Draw these trains (from liveTrains) around `user` (true km). */
  function update(trains, user) {
    const keep = new Set();
    if (visible && user) {
      for (const t of trains) {
        keep.add(t.id);
        let o = shown.get(t.id);
        if (!o) { o = make(t); shown.set(t.id, o); }
        const x = (t.x - user.x) * 1000, z = (t.z - user.z) * 1000, y = t.depth - eye;
        o.mesh.position.set(x, y, z);
        o.mesh.scale.set(3, 3.6, t.len);       // a car is about 3 m wide and 3.6 m tall
        o.mesh.rotation.set(0, -t.heading * Math.PI / 180, 0); // the box runs along -z (north) at heading 0
        // far trains fade, so the near ones read first
        const fade = Math.max(0.25, 1 - t.m / 1400);
        o.mesh.material.opacity = 0.38 * fade;
        o.line.material.opacity = 0.9 * fade;
        // the bullet: a fixed size on screen would hide the street; this keeps it readable to ~1 km
        const s = Math.max(6, t.m * 0.035);
        o.bullet.scale.set(s, s, 1);
        o.bullet.position.set(x, y + 1.8 + s * 0.6, z);
        o.bullet.material.opacity = fade;
      }
    }
    for (const [id, o] of shown) {
      if (keep.has(id)) continue;
      group.remove(o.mesh, o.bullet);
      o.mesh.material.dispose(); o.line.material.dispose(); o.bullet.material.dispose();
      shown.delete(id);
    }
  }

  return {
    update,
    get count() { return shown.size; },
    get visible() { return visible; },
    set visible(v) { visible = v; group.visible = v; if (!v) update([], null); },
    clear() { update([], null); },
  };
}
