// Where a station's name goes on screen, beside its symbol, whatever way the map is turned or tilted.
//
// The official map gives each name a direction from its symbol and a small gap between the two. Both
// are kept: the direction turns with the map (the text stays upright), and the gap is measured from
// the symbol to the edge of the name, at the scale of the map AT THAT STATION. Measuring to the
// name's centre, at the scale of the middle of the view, is what used to send names up to 100 px
// from their stations once the map was turned or tilted (Simon, 2026-12-18: "a lot of drift").

export const MAX_GAP_PX = 5;  // however far apart the map prints them, a name stays this close

/** Distance from the centre of a w x h box to its edge along the unit direction (ux, uy). */
export function edgeAlong(w, h, ux, uy) {
  return Math.min(ux ? w / 2 / Math.abs(ux) : Infinity, uy ? h / 2 / Math.abs(uy) : Infinity);
}

/** The printed gap between a symbol and the edge of its name; dx, dy: symbol to name centre (same unit as w, h). */
export function printedGap(dx, dy, w, h) {
  const d = Math.hypot(dx, dy);
  return d ? Math.max(0, d - edgeAlong(w, h, dx / d, dy / d)) : 0;
}

/**
 * The name's centre on screen. (ax, ay): the symbol; (ux, uy): unit direction to the name; w, h: the
 * name's size; gap: px between the symbol's edge and the name; clear: the symbol's radius;
 * turn: the text's own angle (radians, clockwise on screen).
 */
export function besideSymbol({ ax, ay, ux, uy, w, h, gap = 0, clear = 0, turn = 0 }) {
  const c = Math.cos(turn), s = Math.sin(turn);
  const reach = clear + Math.min(gap, MAX_GAP_PX) + edgeAlong(w, h, ux * c + uy * s, uy * c - ux * s);
  return [ax + ux * reach, ay + uy * reach];
}

/** A diagonal name keeps its printed angle on the map as printed, and levels out as the map is turned. */
export const textAngle = (printedDeg, bearing) =>
  ((-printedDeg * Math.PI) / 180) * Math.max(0, 1 - Math.abs(bearing) / (Math.PI / 6));
