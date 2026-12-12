"""Lay the app out like the MTA's official map.

Every station is matched to where the official map draws it (public/data/maplabels.json, from
scripts/build_map_labels.py). A thin-plate spline through those matches carries any true position
(GTFS km) to its place on the official map, then onto the app's world (km, same overall size as
before). Lines, land, water and labels all go through it, so the app is laid out like the map: not
to scale. The spline is written to public/data/warp.json and evaluated in src/network.js.

Run: .venv/bin/python -I scripts/build_warp.py
"""
import json, math, os, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
data = json.load(open(os.path.join(ROOT, 'public/data/subway.json')))
ml = json.load(open(os.path.join(ROOT, 'public/data/maplabels.json')))['stations']

# the old radial magnification, only to keep the app's overall size (zoom levels, line widths)
CORE = (1.0, -1.5); MAG_A, MAG_S = 1.4, 7.0
def old_distort(x, z):
    dx, dz = x - CORE[0], z - CORE[1]; r = math.hypot(dx, dz)
    if r < 1e-9: return x, z
    k = (r + MAG_A * MAG_S * math.sqrt(math.pi) / 2 * math.erf(r / MAG_S)) / r
    return CORE[0] + dx * k, CORE[1] + dz * k

# ---------- the map's own lines ----------
# The coloured line strokes of the official map, in world km, one set per trunk colour. The app snaps
# its track onto them (src/network.js), so the lines run exactly as printed: straight, in parallel
# bundles, with the map's own curves.
import logging
logging.disable(logging.WARNING)
from pypdf import PdfReader
from pypdf.generic import ContentStream
reader = PdfReader(os.path.join(ROOT, 'docs/design/inspiration/mta-subway-map-2026-12.pdf')); reader.decrypt('')
page = reader.pages[0]
COLOURS = {  # stroke colour on the map -> the routes drawn in it
    ('rgb', 0.961, 0.51, 0.124): 'BDFM', ('rgb', 0.937, 0.242, 0.259): '123', ('rgb', 0.0, 0.616, 0.341): '456',
    ('rgb', 0.614, 0.238, 0.59): '7', ('rgb', 1.0, 0.833, 0.127): 'NQRW', ('rgb', 0.691, 0.448, 0.051): 'JZ',
    ('rgb', 0.577, 0.586, 0.596): 'L', ('rgb', 0.49, 0.76, 0.259): 'G', ('rgb', 1.0, 0.805, 0.008): 'NQRW',
    ('rgb', 0.428, 0.434, 0.443): 'S', ('rgb', 0.428, 0.433, 0.443): 'S', ('/CS1', 1.0): 'ACE',  # PANTONE 286: the 8 Av blue
}
def mul(m, n):
    a, b, c_, d, e, f = m; A_, B_, C_, D_, E_, F_ = n
    return [a * A_ + b * C_, a * B_ + b * D_, c_ * A_ + d * C_, c_ * B_ + d * D_, e * A_ + f * C_ + E_, e * B_ + f * D_ + F_]
ctm = [1, 0, 0, 1, 0, 0]; stack = []; stroke = None; scs = None; lw = 1.0; path = []; cur = []
lines = {}
rings = []
def tp(x, y):
    a_, b, c_, d, e, f = ctm; return (a_ * x + c_ * y + e, b * x + d * y + f)
num = lambda v: hasattr(v, 'as_numeric') or isinstance(v, (int, float))
for ops, op in ContentStream(page.get_contents(), reader).operations:
    op = op.decode() if isinstance(op, bytes) else op
    if op == 'q': stack.append((ctm[:], stroke, scs, lw))
    elif op == 'Q': ctm, stroke, scs, lw = stack.pop()
    elif op == 'cm': ctm = mul([float(x) for x in ops], ctm)
    elif op == 'RG': stroke = ('rgb',) + tuple(round(float(x), 3) for x in ops)
    elif op == 'CS': scs = str(ops[0])
    elif op in ('SC', 'SCN'): stroke = (scs,) + tuple(round(float(x), 3) for x in ops if num(x))
    elif op in ('K', 'G'): stroke = (op,) + tuple(round(float(x), 3) for x in ops)
    elif op == 'w': lw = float(ops[0]) * math.hypot(ctm[0], ctm[1])
    elif op == 'm':
        if cur: path.append(cur)
        cur = [tp(float(ops[0]), float(ops[1]))]
    elif op == 'l': cur.append(tp(float(ops[0]), float(ops[1])))
    elif op == 'c':
        v = [float(x) for x in ops]; p0 = cur[-1]; p1 = tp(v[0], v[1]); p2 = tp(v[2], v[3]); p3 = tp(v[4], v[5])
        for k in range(1, 9):
            t = k / 8; u = 1 - t
            cur.append((u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0], u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]))
    elif op in ('v', 'y'):
        v = [float(x) for x in ops]; cur.append(tp(v[-2], v[-1]))
    elif op in ('S', 's'):
        if cur: path.append(cur)
        key = COLOURS.get(stroke)
        # the thin black rings the map draws round its big transfer complexes
        black = stroke in (('G', 0.0), ('K', 0.0, 0.0, 0.0, 1.0)) or (stroke and stroke[0] == 'rgb' and max(stroke[1:]) < 0.2)
        if black and lw < 1.2:
            for pl in path:
                if len(pl) >= 8:
                    P_ = np.array(pl); c0 = P_.mean(0); rr = np.hypot(*(P_ - c0).T)
                    closed = np.hypot(*(P_[0] - P_[-1])) < 1.5
                    if closed and 5 < rr.mean() < 40 and rr.std() < 0.06 * rr.mean():
                        rings.append((float(c0[0]), float(c0[1]), float(rr.mean())))
        # (the shuttles' dark grey at 3.7 pt is a casing drawn under other lines, not a line)
        if key and 2.7 < lw < 4.0 and not (key == 'S' and lw > 3.3):
            for pl in path:
                if len(pl) >= 2:
                    lines.setdefault(key, []).append(np.array(pl))
        path = []; cur = []
    elif op in ('f', 'F', 'f*', 'n', 'B', 'B*', 'b', 'b*'):
        path = []; cur = []

# a station whose matched symbol is off its own coloured line (a neighbour's symbol was taken) is put
# onto the nearest point of that line; one far from it is left out
def line_key(route):
    if route in ('GS', 'FS', 'H'): return 'S'
    if route == 'SI': return None
    return next((k for k in lines if route[0] in k), None)
seg_cache = {}
def nearest_on(keys, X, Y):
    best, bp = 1e9, None
    for k in keys:
        for pl in lines.get(k, []):
            a = pl[:-1]; b = pl[1:]; d = b - a; l2 = (d ** 2).sum(1); l2[l2 == 0] = 1
            t = np.clip(((np.array([X, Y]) - a) * d).sum(1) / l2, 0, 1)
            q = a + d * t[:, None]; dist = np.hypot(*(q - [X, Y]).T); i = int(dist.argmin())
            if dist[i] < best: best, bp = float(dist[i]), q[i]
    return best, bp

ids, raw, pdf = [], [], []
moved, dropped = [], []
for sid, v in data['stations'].items():
    r = ml.get(sid)
    if not v[3] or not r or not r.get('anchor'): continue
    X, Y = r['X'], r['Y']
    keys = {k for k in (line_key(rt) for rt in v[3]) if k}
    if keys:
        d, q = nearest_on(keys, X, Y)
        if d > 40: dropped.append((sid, v[0], round(d))); continue
        if d > 2: X, Y = float(q[0]), float(q[1]); moved.append((sid, v[0], round(d, 1)))
    ids.append(sid); raw.append((v[1], v[2])); pdf.append((X, Y))
raw = np.array(raw); pdf = np.array(pdf)
print('moved onto their line:', len(moved), sorted([m for m in moved if m[2] > 6], key=lambda m: -m[2]), 'left out (far from their line):', dropped, file=sys.stderr)

# PDF points -> world km: a similarity (scale, rotation, shift) that best matches the old layout
old = np.array([old_distort(x, z) for x, z in raw])
P = pdf.copy(); P[:, 1] = -P[:, 1]  # PDF y is up; world z is down (south)
pm, om = P.mean(0), old.mean(0)
A, B = P - pm, old - om
# complex form: B ≈ c * A, c = sum(conj(a) b) / sum(|a|^2)
a_c = A[:, 0] + 1j * A[:, 1]; b_c = B[:, 0] + 1j * B[:, 1]
c = (np.conj(a_c) * b_c).sum() / (np.abs(a_c) ** 2).sum()
# keep the official map's orientation (Manhattan upright, as printed): scale only, no turn
c = abs(c)
def to_world(XY):
    q = (XY[:, 0] - pm[0]) + 1j * (-XY[:, 1] - pm[1])
    w = c * q
    return np.stack([w.real + om[0], w.imag + om[1]], 1)
target = to_world(pdf)
print(f'{len(ids)} anchors; PDF->world scale {abs(c):.4f} km/pt, rotation {math.degrees(np.angle(c)):.1f} deg', file=sys.stderr)

def U(r2):
    with np.errstate(divide='ignore', invalid='ignore'):
        v = 0.5 * r2 * np.log(r2)
    return np.nan_to_num(v)

def fit(src, dst, lam):
    n = len(src)
    d2 = ((src[:, None, :] - src[None, :, :]) ** 2).sum(-1)
    K = U(d2) + lam * np.eye(n)
    Pm = np.hstack([np.ones((n, 1)), src])
    L = np.zeros((n + 3, n + 3)); L[:n, :n] = K; L[:n, n:] = Pm; L[n:, :n] = Pm.T
    rhs = np.zeros((n + 3, 2)); rhs[:n] = dst
    sol = np.linalg.solve(L, rhs)
    return sol[:n], sol[n:]
def evaluate(src, w, a, pts):
    d2 = ((pts[:, None, :] - src[None, :, :]) ** 2).sum(-1)
    return U(d2) @ w + a[0] + pts @ a[1:]

# leave out matches that disagree with their neighbours (a wrong symbol read off the map)
keep = np.ones(len(ids), bool)
PINNED = {sid for sid, r in ml.items() if r.get('pin')}  # placed by hand in scripts/build_map_labels.py (SYM_AT)
for rnd in range(3):
    w, a = fit(raw[keep], target[keep], 1e-4)
    # each anchor predicted from a spline without it is too slow; use its 8 nearest kept neighbours' local affine
    bad = []
    for i in np.where(keep)[0]:
        d = np.hypot(*(raw - raw[i]).T); d[i] = 1e9; d[~keep] = 1e9
        nb = np.argsort(d)[:8]
        M = np.hstack([np.ones((8, 1)), raw[nb]])
        coef, *_ = np.linalg.lstsq(M, target[nb], rcond=None)
        pred = np.array([1, *raw[i]]) @ coef
        err = np.hypot(*(pred - target[i])) / abs(c)  # in PDF points
        if err > 45 and ids[i] not in PINNED: bad.append((err, ids[i]))
    if not bad: break
    bad.sort(reverse=True)
    for err, sid in bad[: max(1, len(bad) // 3)]:
        keep[ids.index(sid)] = False
    print(f'round {rnd}: left out {[s for _, s in bad[: max(1, len(bad) // 3)]]}', file=sys.stderr)

src, dst = raw[keep], target[keep]
w, a = fit(src, dst, float(os.environ.get('WARP_LAMBDA', '1e-4')))
res = np.hypot(*(evaluate(src, w, a, src) - dst).T) / abs(c)
print(f'fit: {keep.sum()} anchors, max residual {res.max():.2f} pt', file=sys.stderr)

# folding check: the Jacobian's determinant over a grid covering the network and the land
xs = np.linspace(-26, 26, 261); zs = np.linspace(-26, 26, 261)
G = np.array([(x, z) for z in zs for x in xs]); h = 0.02
fx = (evaluate(src, w, a, G + [h, 0]) - evaluate(src, w, a, G - [h, 0])) / (2 * h)
fz = (evaluate(src, w, a, G + [0, h]) - evaluate(src, w, a, G - [0, h])) / (2 * h)
det = fx[:, 0] * fz[:, 1] - fx[:, 1] * fz[:, 0]
near = np.min(np.hypot(*(G[:, None, :] - raw[None, :, :]).transpose(2, 0, 1)), axis=1) < 2.0
bad = G[near & (det <= 0)]
if len(bad):
    names = {}
    for g in bad:
        i = int(np.argmin(np.hypot(*(raw - g).T))); names[data['stations'][ids[i]][0]] = names.get(data['stations'][ids[i]][0], 0) + 1
    print('folds by nearest station:', sorted(names.items(), key=lambda v: -v[1])[:15], file=sys.stderr)
print(f'folds near the network: {(det[near] <= 0).sum()} of {near.sum()} grid points; min det {det[near].min():.3f}', file=sys.stderr)

out = {'source': 'https://www.mta.info/map/36946 (station positions on the MTA subway map, December 2026)',
       'anchors': np.round(src, 5).tolist(), 'w': np.round(w, 7).tolist(), 'a': np.round(a, 7).tolist(),
       'left_out': [ids[i] for i in np.where(~keep)[0]]}
json.dump(out, open(os.path.join(ROOT, 'public/data/warp.json'), 'w'), separators=(',', ':'))
print('wrote public/data/warp.json', file=sys.stderr)

# ---------- the map's own lines, in world km ----------
lines_world = {k: [[round(float(v), 4) for v in to_world(pl).reshape(-1)] for pl in pls] for k, pls in lines.items()}
print('map lines:', {k: len(v) for k, v in lines_world.items()}, file=sys.stderr)
rings_world = [[round(float(v), 4) for v in to_world(np.array([[x, y]]))[0]] + [round(r * abs(c), 4)] for x, y, r in rings]
print('rings:', len(rings_world), [(round(x), round(y), round(r, 1)) for x, y, r in rings], file=sys.stderr)
json.dump({'source': out['source'], 'lines': lines_world, 'rings': rings_world}, open(os.path.join(ROOT, 'public/data/maplines.json'), 'w'), separators=(',', ':'))
print('wrote public/data/maplines.json', file=sys.stderr)

# ---------- the map's own ground and place names, in world km ----------
# Land, water, parks and airports exactly as the official map paints them (its fills, in paint
# order), and its borough, neighbourhood, water and park names, so the app's background is the
# printed map's and not the real coastline bent to fit (Simon, 2026-12-12: "the coastline of
# Manhattan looks completely weird ... the whole point was to match the official documents").
from shapely.geometry import Polygon, MultiPolygon, box as sbox
from shapely.ops import unary_union
from shapely.validation import make_valid
GROUND = {  # fill colour on the map -> layer
    (0.984, 0.938, 0.884): 'land', (0.988, 0.941, 0.873): 'land',
    (0.912, 0.945, 0.796): 'park', (0.864, 0.897, 0.758): 'park',
    (0.77, 0.842, 0.937): 'water', (0.834, 0.883, 0.954): 'water', (0.731, 0.801, 0.891): 'water',
    (0.906, 0.857, 0.748): 'airport',
}
PAGE = sbox(0, 0, 1440.77, 1741.93)
# boxes that are not the map: the Staten Island inset (bottom left) and the legend (top right)
NOT_MAP = [sbox(0, 0, 372, 396)]
ctm = [1, 0, 0, 1, 0, 0]; stack = []; fill = None; fcs = None; path = []; cur = []
fills = []; pills = []
for ops, op in ContentStream(page.get_contents(), reader).operations:
    op = op.decode() if isinstance(op, bytes) else op
    if op == 'q': stack.append((ctm[:], fill, fcs))
    elif op == 'Q': ctm, fill, fcs = stack.pop()
    elif op == 'cm': ctm = mul([float(x) for x in ops], ctm)
    elif op == 'rg': fill = tuple(round(float(x), 3) for x in ops)
    elif op == 'cs': fcs = str(ops[0])
    elif op in ('sc', 'scn'): fill = tuple(round(float(x), 3) for x in ops if num(x))
    elif op == 'm':
        if cur: path.append(cur)
        cur = [tp(float(ops[0]), float(ops[1]))]
    elif op == 'l': cur.append(tp(float(ops[0]), float(ops[1])))
    elif op == 'c':
        v = [float(x) for x in ops]; p0 = cur[-1]; p1 = tp(v[0], v[1]); p2 = tp(v[2], v[3]); p3 = tp(v[4], v[5])
        for k in range(1, 7):
            t = k / 6; u = 1 - t
            cur.append((u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0], u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]))
    elif op in ('v', 'y'):
        v = [float(x) for x in ops]; cur.append(tp(v[-2], v[-1]))
    elif op == 're':
        x, y, w_, h_ = [float(v) for v in ops]
        if cur: path.append(cur)
        cur = []; path.append([tp(x, y), tp(x + w_, y), tp(x + w_, y + h_), tp(x, y + h_)])
    elif op in ('f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'S', 's', 'n'):
        if cur: path.append(cur)
        kind = GROUND.get(fill) if op not in ('S', 's', 'n') else None
        # the map's white transfer ovals: small white fills, clearly longer than wide
        if op not in ('S', 's', 'n') and fill in ((1.0, 1.0, 1.0), (0.137, 0.123, 0.126), (0.137, 0.122, 0.125)) and len(path) == 1 and len(path[0]) >= 6:
            P_ = np.array(path[0]); c0 = P_.mean(0); ev, evec = np.linalg.eigh(np.cov((P_ - c0).T))
            ax_ = evec[:, 1]; proj = (P_ - c0) @ ax_; width = np.ptp((P_ - c0) @ evec[:, 0]); length = np.ptp(proj)
            if 2.5 < width < 9 and length > 1.35 * width and length < 60:
                pills.append((float(c0[0]), float(c0[1]), float(math.atan2(ax_[1], ax_[0])), float(length - width)))
        if kind and path:
            # even-odd of the subpaths: islands and lakes come out as holes
            geom = None
            for pl in path:
                if len(pl) < 3: continue
                g = make_valid(Polygon(pl))
                geom = g if geom is None else geom.symmetric_difference(g)
            if geom is not None and not geom.is_empty:
                geom = geom.intersection(PAGE) if kind != 'water' or geom.area < 2e6 else geom
                for nm in NOT_MAP: geom = geom.difference(nm)
                if geom.area > 0.5: fills.append((kind, geom))
        path = []; cur = []
# the page ends at the top of the Bronx and at the city's edges east and west: land that runs off the
# page carries on outward (Westchester, New Jersey, Nassau), so the map has no straight cut edge
W_, H_ = 1440.77, 1741.93; FAR = 900
EDGES = [  # strip along the edge, then the box beyond it for a part spanning (lo, hi)
    (sbox(0, H_ - 1, W_, H_), lambda b: sbox(b[0], H_ - 0.5, b[2], H_ + FAR)),
    (sbox(W_ - 1, 0, W_, H_), lambda b: sbox(W_ - 0.5, b[1], W_ + FAR, b[3])),
    (sbox(0, 0, 1, H_), lambda b: sbox(-FAR, b[1], 0.5, b[3])),
]
for i, (kind, geom) in enumerate(fills):
    if kind != 'land': continue
    ext = []
    for strip, beyond in EDGES:
        cut = geom.intersection(strip)
        for g in getattr(cut, 'geoms', [cut]):
            if not g.is_empty and g.area > 0.2: ext.append(beyond(g.bounds))
    if ext: fills[i] = (kind, unary_union([geom] + ext))
# the corners beyond the page: land where both edges beside them run off the page as land
land_all = unary_union([g for k, g in fills if k == 'land'])
for corner, box_ in (((1, H_ - 1), sbox(-FAR, H_ - 0.5, 0.5, H_ + FAR)), ((W_ - 1, H_ - 1), sbox(W_ - 0.5, H_ - 0.5, W_ + FAR, H_ + FAR))):
    from shapely.geometry import Point
    if land_all.contains(Point(*corner)): fills.append(('land', box_))
layers = []
# cut into tiles: the app's polygon filler (earcut) drops pieces of huge, many-holed shapes
TILE = 60
def tiles(geom):
    x0, y0, x1, y1 = geom.bounds
    if (x1 - x0) < TILE * 1.5 and (y1 - y0) < TILE * 1.5: return [geom]
    out_ = []
    for tx in np.arange(math.floor(x0 / TILE) * TILE, x1, TILE):
        for ty in np.arange(math.floor(y0 / TILE) * TILE, y1, TILE):
            part = geom.intersection(sbox(tx, ty, tx + TILE, ty + TILE))
            if not part.is_empty: out_.append(part)
    return out_
for kind, geom in fills:
    if kind == 'water' and geom.area > 2e6: continue  # the page's own water background: the app's sky colour is that already
    geom = make_valid(geom.simplify(0.15))
    polys = [g for t_ in tiles(geom) for g in getattr(t_, 'geoms', [t_]) if isinstance(g, Polygon) and g.area > 0.3]
    if not polys: continue
    rings_out = []
    for pg_ in polys:
        rr = [to_world(np.array(pg_.exterior.coords)[:-1])] + [to_world(np.array(h.coords)[:-1]) for h in pg_.interiors if Polygon(h).area > 0.5]
        rings_out.append([[round(float(v), 4) for v in r.reshape(-1)] for r in rr])
    if layers and layers[-1]['kind'] == kind: layers[-1]['polys'] += rings_out
    else: layers.append({'kind': kind, 'polys': rings_out})
print('ground layers:', [(l['kind'], len(l['polys'])) for l in layers], file=sys.stderr)

# place names, by the map's type style
import collections
runs = []
def visit(text, cm_, tm_, fd, fs):
    if not text.strip(): return
    m_ = mul(tm_, cm_)
    font = str((fd or {}).get('/BaseFont', '')) if fd else ''
    runs.append(dict(t=text, x=m_[4], y=m_[5], s=fs * math.hypot(m_[2], m_[3]), a=math.degrees(math.atan2(m_[1], m_[0])), f=font))
page.extract_text(visitor_text=visit)
def kind_of(r):
    f, s = r['f'], r['s']
    if f.endswith('HelveticaLTPro-Bold') and abs(s - 24) < 0.5: return 'borough'
    if 'TimesNewRomanPS-ItalicMT' in f and s > 9: return 'water'
    if f.endswith('HelveticaLTPro-BoldCond') and 4.9 < s < 10.5: return 'hood'  # (CENTRAL PARK is set larger, LITTLE ITALY smaller)
    # (the blue italic names in HelveticaLTPro-CondensedObl are LIRR, Metro-North and PATH stations)
    if f.endswith('TimesNewRomanPSMT') and abs(s - 6.18) < 0.2: return 'park'
    return None
# a name set on several lines comes as one run per line: join runs of one style that follow on
blocks = []
for r in runs:
    k = kind_of(r)
    if not k or any(nm.contains(Polygon([(r['x'], r['y']), (r['x'] + 1, r['y']), (r['x'], r['y'] + 1)])) for nm in NOT_MAP): continue
    t = r['t'].replace('\n', '').strip()
    if not t: continue
    b = blocks[-1] if blocks else None
    if b and b['kind'] == k and abs(b['a'] - r['a']) < 2 and b['open'] and abs(b['s'] - r['s']) < 0.2 \
            and 0.6 * r['s'] < math.hypot(r['x'] - b['x'][-1], r['y'] - b['y'][-1]) < 2.2 * r['s'] and r['y'] < b['y'][-1]:
        b['lines'].append(t); b['x'].append(r['x']); b['y'].append(r['y'])
    elif b and k == 'water' and b['kind'] == k and abs(b['a'] - r['a']) < 2 and math.hypot(r['x'] - b['x'][-1], r['y'] - b['y'][-1]) < 0.7 * r['s'] * (len(b['lines'][-1]) + 1):
        b['lines'][-1] += t; b['x'][-1] = b['x'][-1]  # a letter-spaced name ("East Ri v e r") comes in pieces
    else:
        blocks.append({'kind': k, 'lines': [t], 'x': [r['x']], 'y': [r['y']], 's': r['s'], 'a': r['a'], 'open': True})
    blocks[-1]['open'] = r['t'].endswith('\n') or k in ('hood', 'park', 'water')
# the legend has no map names; keep blocks whose first point is on land or water of the map
places = []
def tidy(line):
    # letter-spaced type ("East Ri v e r") and a name the PDF runs twice ("HARLEMHARLEM")
    out_ = []
    for tok in line.split(' '):
        if out_ and len(tok) == 1 and tok.isalpha() and tok.islower(): out_[-1] += tok
        elif tok: out_.append(tok)
    line = ' '.join(out_)
    h = len(line) // 2
    line = line.replace('ITALYSOHO', 'ITALY')  # two names the PDF runs together
    return line[:h] if len(line) % 2 == 0 and line[:h] == line[h:] else line
for b in blocks:
    b['lines'] = [tidy(l) for l in b['lines']]
    s_ = b['s']; ang = math.radians(b['a'])
    # the middle of the block: each line about 0.5 em per letter wide (condensed caps a little less)
    em = 0.5 if b['kind'] != 'hood' else 0.45
    cx = sum(x + math.cos(ang) * em * s_ * len(t) / 2 for x, t in zip(b['x'], b['lines'])) / len(b['lines'])
    cy = sum(y + math.sin(ang) * em * s_ * len(t) / 2 + s_ * 0.35 for y, t in zip(b['y'], b['lines'])) / len(b['lines'])
    p = to_world(np.array([[cx, cy]]))[0]
    places.append({'kind': b['kind'], 'lines': [l.replace('  ', ' ') for l in b['lines']], 'pos': [round(float(p[0]), 4), round(float(p[1]), 4)],
                   'pt': round(s_, 2), 'angle': round(b['a'], 1)})
print('place names:', collections.Counter(p['kind'] for p in places), file=sys.stderr)
# ovals in world km: centre, angle (world: z down, so the PDF angle turns the other way), length end to end of the round ends' centres
pills_world = []
for x, y, ang, ln in pills:
    if any(nm.contains(Polygon([(x, y), (x + 0.1, y), (x, y + 0.1)])) for nm in NOT_MAP): continue
    wx, wz = to_world(np.array([[x, y]]))[0]
    a_ = -ang
    while a_ > math.pi / 2: a_ -= math.pi
    while a_ <= -math.pi / 2: a_ += math.pi
    pills_world.append([round(float(wx), 4), round(float(wz), 4), round(a_, 4), round(ln * abs(c), 4)])
print('transfer ovals:', len(pills_world), file=sys.stderr)
json.dump({'source': out['source'], 'layers': layers, 'places': places, 'pills': pills_world,
           # PDF point -> world km: w = c * ((X - pm0) + i(-Y - pm1)) + om (as to_world)
           'pdf': [float(c.real), float(c.imag), float(pm[0]), float(pm[1]), float(om[0]), float(om[1])]}, open(os.path.join(ROOT, 'public/data/mapground.json'), 'w'), separators=(',', ':'))
print('wrote public/data/mapground.json', os.path.getsize(os.path.join(ROOT, 'public/data/mapground.json')) // 1024, 'KB', file=sys.stderr)
