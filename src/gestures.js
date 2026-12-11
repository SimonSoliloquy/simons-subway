// Two fingers on a phone, read the way map apps read them:
// - pinch (fingers apart or together) zooms,
// - twist turns the map,
// - both fingers moving the same way up or down tilts it, and the same way sideways moves it.
// Zoom and tilt never happen in the same gesture (Simon, 2026-12-11): whichever starts first
// (past its dead zone) holds the gesture until the fingers lift. Twist and the sideways move
// still go with either.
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

  // The spread with the movement that is only waiting for the other finger taken out (the first
  // finger of a two-finger drag, before the other catches up). Movement against the other
  // finger's (fingers going apart or together) is a real pinch and counts at once.
  const settledDist = () => {
    const [[ia, a], [ib, b]] = [...pts.entries()];
    const wa = g.acc.get(ia), wb = g.acc.get(ib);
    const waits = (m, o) => (Math.sign(m) === -Math.sign(o) && o !== 0 ? 0 : m);
    const ax = a.x - waits(wa.x, wb.x), ay = a.y - waits(wa.y, wb.y);
    const bx = b.x - waits(wb.x, wa.x), by = b.y - waits(wb.y, wa.y);
    return Math.max(1, Math.hypot(bx - ax, by - ay));
  };

  return {
    get active() { return !!g; },
    /** A finger touched; true when this starts a two-finger gesture. */
    down(id, x, y) {
      pts.set(id, { x, y });
      if (pts.size === 2) {
        const p = pair();
        g = { start: p, last: p, twist: 0, turning: false, mode: null, tiltWait: 0, acc: new Map([...pts.keys()].map((k) => [k, { x: 0, y: 0 }])) };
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
      out.pan = sx;

      // zoom or tilt, never both: the first past its dead zone holds the gesture. Zoom counts from
      // where its dead zone was crossed; tilt held back before the choice is given all at once.
      // The choice uses the fingers' settled places: touch events come one finger at a time, so the
      // first finger of a two-finger drag looks like a pinch until the other catches up.
      if (!g.mode && Math.abs(Math.log(settledDist() / g.start.dist)) > zoomDeadzone) g.mode = 'zoom';
      else if (g.mode === 'zoom') out.zoom = last.dist / p.dist;
      if (!g.mode) {
        g.tiltWait += sy;
        if (Math.abs(g.tiltWait) > tiltDeadzone) { g.mode = 'tilt'; out.tilt = g.tiltWait; }
      } else if (g.mode === 'tilt') out.tilt = sy;

      // twist
      let d = p.ang - last.ang;
      if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
      g.twist += d;
      if (!g.turning && Math.abs(g.twist) > twistDeadzone) { g.turning = true; d = g.twist; }
      if (g.turning) out.twist = d;

      g.last = p;
      return out;
    },
    /** A finger lifted (or the touch was cancelled). */
    up(id) { pts.delete(id); if (pts.size !== 2) g = null; },
  };
}
