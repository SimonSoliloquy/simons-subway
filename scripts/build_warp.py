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
