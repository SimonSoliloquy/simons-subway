// Two fingers on a phone, read the way Google Maps reads them (Simon, 2026-12-11):
// - both fingers moving the same way (parallel) tilts the view up or down, and moves it sideways;
//   a tilt is a gesture of its own: no zoom or turn while tilting,
// - pinch (fingers apart or together) zooms, and twist turns the map; these two go together.
// Whichever starts first (past its dead zone) holds the gesture until a finger lifts.
//
// Only motion that both fingers share counts as a drag. Touch events report one finger at a time,
// so each finger's movement is kept in a small store until the other finger has moved the same way;
// the shared part is then used and taken out of both. In a pinch the fingers move apart, so nothing is
// shared and the view does not tilt, even when only one finger moves (thumb pinches). A drag with the
// fingers a little uneven still tilts, at the pace of the slower finger.
//
// Pure (no DOM, no three.js) so it can be tested; main.js turns each step into camera moves.

const TWIST_DEADZONE = 0.14; // rad (~8°) of twist before the map starts turning, so a pinch doesn't wobble it
const ZOOM_DEADZONE = 0.05;  // change in finger spread (log) before zoom starts, so a drag doesn't creep the zoom
const TILT_DEADZONE = 10;    // px both fingers move up or down together before the view tilts
const CARRY = 28;            // px (at least) of one finger's movement kept waiting for the other finger

const clamp = (v, lim) => Math.max(-lim, Math.min(lim, v));
/** The part of two movements along one axis that both share (same sign, the smaller one). */
export function shared(a, b) {
  if (a === 0 || b === 0 || Math.sign(a) !== Math.sign(b)) return 0;
  return Math.sign(a) * Math.min(Math.abs(a), Math.abs(b));
}

export function createTwoFinger({ twistDeadzone = TWIST_DEADZONE, zoomDeadzone = ZOOM_DEADZONE, tiltDeadzone = TILT_DEADZONE, carry = CARRY } = {}) {
  const pts = new Map(); // pointerId -> {x, y}
  let g = null;          // the gesture while exactly two fingers are down

  const pair = () => {
    const [a, b] = [...pts.values()];
    return { ang: Math.atan2(b.y - a.y, b.x - a.x), dist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };

  // The fingers' spread and angle with the movement that is only waiting for the other finger taken
  // out: touch events come one finger at a time, so the first finger of a parallel drag looks like a
  // pinch or a twist until the other catches up. Movement against the other finger's (apart,
  // together, or round each other) is a real pinch or twist and counts at once.
  const settled = () => {
    const [[ia, a], [ib, b]] = [...pts.entries()];
    const wa = g.acc.get(ia), wb = g.acc.get(ib);
    const waits = (m, o) => (Math.sign(m) === -Math.sign(o) && o !== 0 ? 0 : m);
    const ax = a.x - waits(wa.x, wb.x), ay = a.y - waits(wa.y, wb.y);
    const bx = b.x - waits(wb.x, wa.x), by = b.y - waits(wb.y, wa.y);
    return { dist: Math.max(1, Math.hypot(bx - ax, by - ay)), ang: Math.atan2(by - ay, bx - ax) };
  };
  const turn = (d) => (d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d);

  return {
    get active() { return !!g; },
    /** A finger touched; true when this starts a two-finger gesture. */
    down(id, x, y) {
      pts.set(id, { x, y });
      if (pts.size === 2) {
        const p = pair();
        g = { start: p, last: p, mode: null, dragWait: { x: 0, y: 0 }, zooming: false, turning: false, acc: new Map([...pts.keys()].map((k) => [k, { x: 0, y: 0 }])) };
        return true;
      }
      g = null; // three fingers: not ours
      return false;
    },
    /**
     * A finger moved. Returns null, or what to do this step:
     *   zoom  - multiply the camera distance by this (1: none; > 1 is farther out)
     *   twist - radians to turn the map about the point between the fingers
     *   tilt  - px both fingers moved down together (negative: up)
     *   pan   - px both fingers moved right together (negative: left)
     *   mx, my - the point between the fingers before this step
     */
    move(id, x, y) {
      const prev = pts.get(id);
      if (!prev) return null;
      pts.set(id, { x, y });
      if (!g || pts.size !== 2) return null;
      const p = pair(), last = g.last;
      const out = { zoom: 1, twist: 0, tilt: 0, pan: 0, mx: last.mx, my: last.my };

      // shared drag: this finger's movement waits for the other's
      const mine = g.acc.get(id), [otherId] = [...g.acc.keys()].filter((k) => k !== id), other = g.acc.get(otherId);
      const ddx = x - prev.x, ddy = y - prev.y;
      mine.x += ddx;
      mine.y += ddy;
      const sx = shared(mine.x, other.x), sy = shared(mine.y, other.y);
      mine.x -= sx; other.x -= sx; mine.y -= sy; other.y -= sy;
      // only what is left over waits, and only a little of it: about one step of this finger
      // (a fast drag keeps its full pace; one finger moving alone, in a pinch, never banks much)
      const keep = Math.max(carry, 1.5 * Math.hypot(ddx, ddy));
      mine.x = clamp(mine.x, keep); mine.y = clamp(mine.y, keep);

      // a tilt alone, or a pinch with its twist: the first past its dead zone holds the gesture
      const st = g.mode === 'drag' ? null : settled();
      const twisted = st && turn(st.ang - g.start.ang);
      const spread = st && Math.abs(Math.log(st.dist / g.start.dist)) > zoomDeadzone;
      const turned = st && Math.abs(twisted) > twistDeadzone;
      if (!g.mode) {
        g.dragWait.x += sx; g.dragWait.y += sy;
        if (spread || turned) g.mode = 'pinch';
        else if (Math.hypot(g.dragWait.x, g.dragWait.y) > tiltDeadzone) {
          g.mode = 'drag'; out.tilt = g.dragWait.y; out.pan = g.dragWait.x;
        }
      } else if (g.mode === 'drag') { out.tilt = sy; out.pan = sx; }
      if (g.mode === 'pinch') {
        // zoom counts from where its dead zone was crossed; the turn catches up when it starts
        if (g.zooming) out.zoom = last.dist / p.dist;
        else if (spread) g.zooming = true;
        if (g.turning) out.twist = turn(p.ang - last.ang);
        else if (turned) { g.turning = true; out.twist = twisted; }
      }

      g.last = p;
      return out;
    },
    /** A finger lifted (or the touch was cancelled). */
    up(id) { pts.delete(id); if (pts.size !== 2) g = null; },
  };
}
