"""Copy station symbols and name placement from the MTA's official subway map.

Reads the official map PDF (docs/design/inspiration/mta-subway-map-2026-12.pdf, from
https://www.mta.info/map/36946; kept out of git, as it is the MTA's) and writes
public/data/maplabels.json: for each station in our data, as drawn on the official map,
  - "type": "white" (all trains stop / express stop) or "black" (local only)
  - "lines": the name as broken into lines on the map
  - "dx", "dz": where the name's centre sits relative to the station symbol, as a direction
    and distance on our map (world units at the official map's scale, see "scale")
  - "align": left / right / center
Run: .venv/bin/python scripts/build_map_labels.py [path/to/map.pdf]
"""
import json, math, os, re, sys, logging
logging.disable(logging.WARNING)
from pypdf import PdfReader
from pypdf.generic import ContentStream

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs/design/inspiration/mta-subway-map-2026-12.pdf')
NAME_SIZE = 6.91  # station names: Helvetica Bold at this size
ROUTE_SIZE = 5.88  # the lines under a name

reader = PdfReader(PDF); reader.decrypt('')
page = reader.pages[0]

# ---------- text: every text run with its own font, size and place ----------
def mul(m, n):
    a, b, c, d, e, f = m; A, B, C, D, E, F = n
    return [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F]
fonts = page['/Resources']['/Font']
GLYPH = {'space':' ','hyphen':'-','endash':'–','emdash':'—','period':'.','comma':',','slash':'/','ampersand':'&','periodcentered':'·','bullet':'•',
 'quoteright':"'",'quotesingle':"'",'parenleft':'(','parenright':')','colon':':','semicolon':';','zero':'0','one':'1','two':'2','three':'3','four':'4',
 'five':'5','six':'6','seven':'7','eight':'8','nine':'9','plus':'+','numbersign':'#','at':'@','question':'?','exclam':'!'}
cmaps = {}
def decode(fname, raw):
    if fname not in cmaps:
        f = fonts[fname].get_object(); enc = f.get('/Encoding'); table = {i: bytes([i]).decode('cp1252', 'replace') for i in range(256)}
        if enc is not None and not isinstance(enc.get_object(), str) and hasattr(enc.get_object(), 'get'):
            diffs = enc.get_object().get('/Differences', []); code = 0
            for d in diffs:
                if isinstance(d, (int, float)) or hasattr(d, 'as_numeric'): code = int(d)
                else:
                    n = str(d).lstrip('/'); table[code] = n if len(n) == 1 else GLYPH.get(n, '?'); code += 1
        cmaps[fname] = table
    t = cmaps[fname]
    return ''.join(t.get(b, '?') for b in raw)
ctm=[1,0,0,1,0,0]; stack=[]; tm=[1,0,0,1,0,0]; tlm=tm[:]; font=None; size=0; lead=0
out=[]
for ops, op in ContentStream(page.get_contents(), reader).operations:
    op = op.decode() if isinstance(op, bytes) else op
    if op=='q': stack.append(ctm[:])
    elif op=='Q': ctm=stack.pop()
    elif op=='cm': ctm=mul([float(x) for x in ops], ctm)
    elif op=='BT': tm=[1,0,0,1,0,0]; tlm=tm[:]
    elif op=='Tf': font=ops[0]; size=float(ops[1])
    elif op=='TL': lead=float(ops[0])
    elif op=='Tm': tm=[float(x) for x in ops]; tlm=tm[:]
    elif op in ('Td','TD'):
        tx,ty=float(ops[0]),float(ops[1]); tlm=mul([1,0,0,1,tx,ty], tlm); tm=tlm[:]
        if op=='TD': lead=-ty
    elif op=='T*': tlm=mul([1,0,0,1,0,-lead], tlm); tm=tlm[:]
    elif op in ('Tj','TJ',"'",'"'):
        if op in ("'",'"'): tlm=mul([1,0,0,1,0,-lead], tlm); tm=tlm[:]
        arr = ops[0] if op=='TJ' else [ops[-1]]
        txt=''.join(decode(font, x.get_original_bytes() if hasattr(x,'get_original_bytes') else bytes(x)) for x in arr if not isinstance(x,(int,float)) and not hasattr(x,'as_numeric'))
        m=mul(tm, ctm)
        sc=math.hypot(m[0],m[1])*size
        try: fname=fonts[font].get_object()['/BaseFont'].split('+')[-1]
        except Exception: fname='?'
        if txt.strip(): out.append({'t':txt.strip(),'x':round(m[4],2),'y':round(m[5],2),'s':round(sc,2),'ang':round(math.degrees(math.atan2(m[1],m[0])),1),'font':fname})
        # advance roughly (not needed for start positions of later Tm/Td)
texts = out
BOLD_W = 0.58  # average width of Helvetica Bold, in ems (good enough for the box centre)
names = [t for t in texts if t['font'] == 'HelveticaLTPro-Bold' and abs(t['s'] - NAME_SIZE) < 0.2]
# join lines of one name: same angle, next line about one line below, lined up left, right or centre
blocks, used = [], set()
for i, t in enumerate(names):
    if i in used: continue
    block = [t]; used.add(i)
    while True:
        last = block[-1]; w0 = len(last['t']) * BOLD_W * NAME_SIZE
        nxt = None
        for j, u in enumerate(names):
            if j in used or abs(u['ang'] - last['ang']) > 2: continue
            # in the text's own frame
            ca, sa = math.cos(math.radians(last['ang'])), math.sin(math.radians(last['ang']))
            dx, dy = u['x'] - last['x'], u['y'] - last['y']
            along, down = dx * ca + dy * sa, -(-dx * sa + dy * ca)
            w1 = len(u['t']) * BOLD_W * NAME_SIZE
            # the next line of the same name: one line below, overlapping it sideways
            if 5.5 < down < 9.5 and along < w0 - 1 and along + w1 > 1:
                nxt = j; break
        if nxt is None: break
        block.append(names[nxt]); used.add(nxt)
    blocks.append(block)

def norm(s):
    s = s.replace('–', '-').replace('—', '-').lower()
    s = re.sub(r'\bstreet\b', 'st', s); s = re.sub(r'\bstation\b', 'stn', s)
    return re.sub(r'[^a-z0-9]', '', s)

def block_box(block):
    """Centre of a name block (and its line list under it) in PDF space, and its alignment."""
    ang = math.radians(block[0]['ang']); ca, sa = math.cos(ang), math.sin(ang)
    lefts = [0.0]; widths = []
    for t in block:
        dx, dy = t['x'] - block[0]['x'], t['y'] - block[0]['y']
        lefts.append(dx * ca + dy * sa); widths.append(len(t['t']) * BOLD_W * NAME_SIZE)
    lefts = lefts[1:]
    l = min(lefts); r = max(a + w for a, w in zip(lefts, widths))
    al = 'left' if max(lefts) - min(lefts) < 2.5 else 'right' if max(abs((a + w) - r) for a, w in zip(lefts, widths)) < 4 else 'center'
    n = len(block) + 1  # plus the line list
    cx_local, cy_local = (l + r) / 2, NAME_SIZE * 0.35 - (n - 1) * 7.2 / 2
    return (block[0]['x'] + cx_local * ca - cy_local * sa, block[0]['y'] + cx_local * sa + cy_local * ca), al

# ---------- shapes: station symbols ----------
def mul(m, n):
    a, b, c, d, e, f = m; A, B, C, D, E, F = n
    return [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F]
ctm = [1, 0, 0, 1, 0, 0]; stack = []; fill = None; pts = []; curves = 0; shapes = []
stroke = None; lw = 1.0; leaders = []  # thin black straight strokes: leader lines from names to symbols
for ops, op in ContentStream(page.get_contents(), reader).operations:
    op = op.decode() if isinstance(op, bytes) else op
    if op == 'q': stack.append((ctm[:], fill, stroke, lw))
    elif op == 'Q': ctm, fill, stroke, lw = stack.pop()
    elif op == 'RG': stroke = tuple(round(float(x), 3) for x in ops)
    elif op == 'G': stroke = (round(float(ops[0]), 3),) * 3
    elif op == 'K': stroke = (0.0,) * 3 if float(ops[3]) > 0.8 and max(float(x) for x in ops[:3]) < 0.3 else (1.0, 1.0, 1.0)
    elif op == 'w': lw = float(ops[0]) * math.hypot(ctm[0], ctm[1])
    elif op == 'cm': ctm = mul([float(x) for x in ops], ctm)
    elif op == 'rg': fill = tuple(round(float(x), 3) for x in ops)
    elif op == 'g': fill = (round(float(ops[0]), 3),) * 3
    elif op == 'm':
        a, b, c, d, e, f = ctm; x, y = float(ops[0]), float(ops[1]); pts = [(a * x + c * y + e, b * x + d * y + f)]; curves = 0
    elif op in ('l', 'c', 'v', 'y'):
        a, b, c, d, e, f = ctm; v = [float(x) for x in ops]
        pts += [(a * v[i] + c * v[i + 1] + e, b * v[i] + d * v[i + 1] + f) for i in range(0, len(v), 2)]
        curves += op != 'l'
    elif op in ('f', 'F', 'f*', 'B', 'B*', 'b', 'b*'):
        if pts and curves >= 2 and fill:
            xs = [p[0] for p in pts]; ys = [p[1] for p in pts]; w, h = max(xs) - min(xs), max(ys) - min(ys)
            black = fill[0] < 0.3 and fill[1] < 0.3 and fill[2] < 0.3; white = min(fill) > 0.95
            if (black or white) and 2 < max(w, h) < 26 and min(w, h) > 2:
                shapes.append({'x': (max(xs) + min(xs)) / 2, 'y': (max(ys) + min(ys)) / 2, 'w': w, 'h': h, 'white': white})
        pts = []; curves = 0
    elif op in ('S', 's'):
        if len(pts) == 2 and curves == 0 and stroke and max(stroke) < 0.3 and lw < 0.9:
            (x0, y0), (x1, y1) = pts
            if math.hypot(x1 - x0, y1 - y0) > 6: leaders.append((x0, y0, x1, y1))
        pts = []; curves = 0
    elif op == 'n': pts = []; curves = 0

# ---------- our stations ----------
data = json.load(open(os.path.join(ROOT, 'public/data/subway.json')))
stations = {sid: {'name': v[0], 'x': v[1], 'z': v[2], 'routes': v[3], 'complex': v[4]} for sid, v in data['stations'].items() if v[3]}

def solve_affine(pairs):
    """Least squares (x, z) -> (X, Y)."""
    import itertools
    n = len(pairs); S = [[0.0] * 3 for _ in range(3)]; bx = [0.0] * 3; by = [0.0] * 3
    for (x, z), (X, Y) in pairs:
        v = (x, z, 1.0)
        for i in range(3):
            for j in range(3): S[i][j] += v[i] * v[j]
            bx[i] += v[i] * X; by[i] += v[i] * Y
    def solve(M, b):
        M = [row[:] + [b[i]] for i, row in enumerate(M)]
        for c in range(3):
            p = max(range(c, 3), key=lambda r: abs(M[r][c])); M[c], M[p] = M[p], M[c]
            for r in range(3):
                if r != c:
                    k = M[r][c] / M[c][c]; M[r] = [a - k * bb for a, bb in zip(M[r], M[c])]
        return [M[i][3] / M[i][i] for i in range(3)]
    return solve(S, bx), solve(S, by)
def apply(T, x, z): return (T[0][0] * x + T[0][1] * z + T[0][2], T[1][0] * x + T[1][1] * z + T[1][2])

# first fit: names that appear once on the map and once in our data
by_norm = {}
for sid, s in stations.items(): by_norm.setdefault(norm(s['name']), []).append(sid)
blk_norm = {}
for b in blocks: blk_norm.setdefault(norm(''.join(t['t'] for t in b)), []).append(b)
pairs = []
for k, bl in blk_norm.items():
    if len(bl) == 1 and len(by_norm.get(k, [])) >= 1:
        cx = {stations[s]['complex'] for s in by_norm[k]}
        if len(cx) == 1:
            s = stations[by_norm[k][0]]; c, _ = block_box(bl[0]); pairs.append(((s['x'], s['z']), c))
T = solve_affine(pairs)
det = lambda M: M[0][0] * M[1][1] - M[0][1] * M[1][0]
def inv_lin(M, dX, dY):
    a, b, c, d = M[0][0], M[0][1], M[1][0], M[1][1]; D = a * d - b * c
    return ((d * dX - b * dY) / D, (-c * dX + a * dY) / D)
# The official map is stretched (Manhattan especially), so one fit for the whole map is not enough:
# each station uses a small fit from its nearest known neighbours. Start from the names found
# once on both maps, then snap stations to their symbols and fit again, tighter each time.
def local_T(x, z, known, k=8):
    near = sorted(known, key=lambda p: (p[0][0] - x) ** 2 + (p[0][1] - z) ** 2)[:k]
    return solve_affine(near) if len(near) >= 6 else T
known = pairs
for radius in (16, 12, 9, 7, 7):
    snapped = []
    for sid, s in stations.items():
        X, Y = apply(local_T(s['x'], s['z'], known), s['x'], s['z'])
        best = min(shapes, key=lambda h: (h['x'] - X) ** 2 + (h['y'] - Y) ** 2)
        if math.hypot(best['x'] - X, best['y'] - Y) < radius: snapped.append(((s['x'], s['z']), (best['x'], best['y'])))
    known = snapped
newpairs = known
scale = math.sqrt(abs(det(T)))  # PDF points per world unit (whole map)
print(f'{len(blocks)} name blocks, {len(shapes)} symbols, {len(pairs)} name matches, {len(newpairs)} stations snapped to a symbol', file=sys.stderr)
def local_fit(x, z): return local_T(x, z, newpairs)

# each station to one symbol: closest pairs first, a symbol used once (or shared within a complex)
pred = {sid: apply(local_fit(st['x'], st['z']), st['x'], st['z']) for sid, st in stations.items()}
cand = []
for sid, (X, Y) in pred.items():
    for i, h in enumerate(shapes):
        d = math.hypot(h['x'] - X, h['y'] - Y)
        if d < 24: cand.append((d, sid, i))
cand.sort()
sym_of, owner = {}, {}
for d, sid, i in cand:
    if sid in sym_of: continue
    if i in owner and stations[owner[i]]['complex'] != stations[sid]['complex']: continue
    sym_of[sid] = i; owner.setdefault(i, sid)
# ---------- names: each block to the right station ----------
# the lines listed under a name block ("B·D·N·Q·R"): bold letters just below its last line
route_items = [t for t in texts if t['font'] == 'HelveticaLTPro-Bold' and abs(t['s'] - ROUTE_SIZE) < 0.05]
def block_routes(block):
    last = block[-1]; ang = math.radians(last['ang']); ca, sa = math.cos(ang), math.sin(ang)
    w0 = max(len(t['t']) for t in block) * BOLD_W * NAME_SIZE
    found = set()
    for t in route_items:
        dx, dy = t['x'] - last['x'], t['y'] - last['y']
        along, down = dx * ca + dy * sa, -(-dx * sa + dy * ca)
        if 2 < down < 11 and -w0 - 4 < along < w0 + 4:
            found |= set(re.findall(r'[A-Z0-9]', t['t'].replace('LIRR', '').replace('SIR', '')))
    return found
blk_routes = {id(b): block_routes(b) for b in blocks}
def weekday(st_ids):
    out = set()
    for i in st_ids:
        v = data['stations'][i]
        day = v[-1] if isinstance(v[-1], list) and v[-1] else v[3]
        for r in day: out.add('S' if r in ('GS', 'FS', 'H', 'S') else r.rstrip('X') if len(r) > 1 else r)
    return out
# a name is shared by the same-named stations of a complex (one label on the map)
# (same-named stations of a complex far apart on the map, like 14 St 1·2·3 and 14 St F·M, keep their own names)
groups = {}
for sid, st in stations.items():
    n = 0
    while (st['complex'], st['name'], n) in groups and min(math.hypot(pred[i][0] - pred[sid][0], pred[i][1] - pred[sid][1]) for i in groups[(st['complex'], st['name'], n)]) > 25: n += 1
    groups.setdefault((st['complex'], st['name'], n), []).append(sid)
group_of = {i: key for key, ids in groups.items() for i in ids}
def name_ok(k, kk):
    return kk == k or (kk.startswith(k) and len(kk) - len(k) <= 3) or (k.startswith(kk) and len(kk) >= 4)
pairs_n = []
for key, ids in groups.items():
    k = norm(key[1]); rs = weekday(ids)
    pts = [pred[i] for i in ids]
    for kk, bl in blk_norm.items():
        if not name_ok(k, kk): continue
        for b in bl:
            c, al = block_box(b)
            d = min(math.hypot(c[0] - X, c[1] - Y) for X, Y in pts)
            if d > 120: continue
            br = blk_routes[id(b)]
            # the lines under the name must be this station's lines, where the map lists them
            mismatch = 0 if not br else len(br ^ rs)
            pairs_n.append((d + 60 * mismatch + (0 if kk == k else 15), key, id(b), b, c, al))
pairs_n.sort(key=lambda p: p[0])
# a block goes to one group, or to several groups of one complex (168 St and 168 St-Washington Hts: one name on the map)
block_of, used_b = {}, {}
for score, key, bid, b, c, al in pairs_n:
    if key in block_of or (bid in used_b and used_b[bid] != key[0]): continue
    block_of[key] = (b, c, al); used_b[bid] = key[0]
shared_blocks = {bid for bid in used_b if sum(1 for v in block_of.values() if id(v[0]) == bid) > 1}
blk_index = {id(b): i for i, b in enumerate(blocks)}

def block_edge(b, al):
    """The end of a name block that faces its station: right end of right-aligned text, left end of left-aligned."""
    ang = math.radians(b[0]['ang']); ca, sa = math.cos(ang), math.sin(ang)
    lefts = [((t['x'] - b[0]['x']) * ca + (t['y'] - b[0]['y']) * sa, len(t['t']) * BOLD_W * NAME_SIZE) for t in b]
    l = min(a for a, w in lefts); r = max(a + w for a, w in lefts)
    # one line has no alignment to go by: either end (or above or below its middle)
    us = [r] if al == 'right' and len(b) > 1 else [l] if al == 'left' and len(b) > 1 else [l, r, (l + r) / 2]
    yl = NAME_SIZE * 0.35 - (len(b)) * 7.2 / 2
    return [(b[0]['x'] + u * ca - yl * sa, b[0]['y'] + u * sa + yl * ca) for u in us]

# a station whose symbol was not found near where it should be: the symbol just beyond the end of its
# name that faces it (the map puts a name right beside its symbol)
for key, (b, c, al) in list(block_of.items()) * 2:  # twice: a symbol freed on the first pass can be taken on the second
    for sid in groups[key]:
        if sid in sym_of and math.hypot(shapes[sym_of[sid]]['x'] - pred[sid][0], shapes[sym_of[sid]]['y'] - pred[sid][1]) <= 10: continue
        ends = block_edge(b, al)
        best, bd = None, 22
        for i, h in enumerate(shapes):
            if i in owner and stations[owner[i]]['complex'] != stations[sid]['complex']: continue
            d = min(math.hypot(h['x'] - ex, h['y'] - ey) for ex, ey in ends)
            if d < bd: best, bd = i, d
        if best is not None:
            if sid in sym_of and owner.get(sym_of[sid]) == sid: del owner[sym_of[sid]]
            sym_of[sid] = best; owner.setdefault(best, sid); pred[sid] = (shapes[best]['x'], shapes[best]['y'])

def split_like(name, map_lines):
    """Our name, broken into as many lines as the map breaks it into, at the nearest space or dash."""
    if len(map_lines) < 2: return [name]
    if ' / ' in name: return name.split(' / ')[:len(map_lines)]
    cuts, at, prev = [], 0, -1
    for ln in map_lines[:-1]:
        at += len(ln)
        best = min((m.start() for m in re.finditer(r'[ -]', name) if m.start() > prev), key=lambda i: abs(i - at), default=None)
        if best is None: break
        cuts.append(best); prev = best
    out, start = [], 0
    for c in cuts:
        out.append(name[start:c + (1 if name[c] == '-' else 0)].strip()); start = c + 1
    out.append(name[start:].strip())
    # a dash stays at the end of the first part ("42 St-"), as on the map
    return [t for t in out if t]

# checked by eye against the official map (docs/design/MAP-CHECK.md, round 2): symbol colours
# (round 3 added the second line of each)
OVERRIDE_TYPE = {
    **{i: 'white' for i in '222 415 221 213 608 613 619 701 702 707 710 F09 F11 F12 B08 D40 D43 D01 D03 L22'.split()},
    **{i: 'white' for i in '418 L03 725 723 901 Q01 A40 D05 D07 629 R30 232 D25 239'.split()},
    **{i: 'black' for i in 'J12 J14 J15 J17 J21 J23 J28 J30 D26'.split()},
    **{i: 'black' for i in 'M22 M23 F16 201 624 A17 118 630 724 G19 G22 236 237 247'.split()},
    **{i: 'black' for i in '131 606 G36 H15 S03 F18 R24 R13'.split()},  # round 4
    **{i: 'white' for i in '640 G08'.split()},
}
# which way the name sits from its symbol on the map, where it was not read right (PDF directions: x right, y up)
NAME_DIR = {'A17': (1, 0, 14), 'F16': (1, 0, 16), 'A40': (0.5, 1, 14), 'H02': (-1, 0, 22), '415': (-0.6, 1, 16), '222': (-0.6, 1, 16), 'F18': (1, 0, 18),
            # round 5: sides read off the official map
            'R08': (-1, 0, 14), 'L02': (-1, 0, 14), 'A41': (1, 0, 16), 'A51': (0.7, 1, 16), '639': (1, 0, 14),
            'D42': (1, 0, 22), '227': (1, 0, 18), '726': (-1, 0, 22), 'D03': (0.6, -1, 18), 'M23': (1, 0, 14), 'R05': (-1, 0, 18),
            'D22': (1, 0, 16), 'J21': (1, 0, 16), '604': (1, -0.6, 18), 'B23': (-1, 0, 18), '405': (-1, 0, 22), '201': (1, 0, 16),
            'R24': (1, 0, 14), 'L22': (0.7, 1, 16), 'J27': (0.7, 1, 16),
            'D21': (1, 0.7, 40, 30)}  # (a 4th value: the map joins name and symbol with a leader that long)
NAME_TEXT = {'D21': ['B’way–Lafayette St'], 'D42': ['West 8 St–NY Aquarium'], '227': ['110 St', 'Malcolm X Plaza'], '201': ['Wakefield–241 St'],
             'H02': ['Aqueduct–', 'North Conduit Av'], '604': ['Westchester Sq–', 'East Tremont Av'],
             '214': ['West Farms Sq–', 'East Tremont Av'], '405': ['Bedford Pk Blvd–', 'Lehman College'], '238': ['Eastern Pkwy–', 'Brooklyn Museum']}

PINS = {'236': (725.5, 498.0), '726': (143.4, 828.1),
    # round 10: names set below-right of their dots had been matched one dot off along the line
    '629': (362.05, 927.04), 'R13': (332.87, 931.91), '630': (362.1, 893.8),
    '131': (241.13, 772.82), '132': (241.18, 753.25),
    'H10': (1391.08, 563.85), 'H11': (1393.56, 577.53),
    'H12': (1312.71, 435.05), 'H13': (1305.04, 410.78), 'H14': (1292.7, 387.18), 'H15': (1279.77, 364.97),
    '241': (836.72, 492.72), '242': (849.8, 478.97), '245': (897.05, 430.13), '246': (908.89, 417.72), '248': (843.25, 519.96),
    # Jamaica Bay, which the map squeezes hard (kept, not thrown out by the warp's outlier check)
    'H02': (1211.5, 744.7), 
    # round 11
    'A65': (1225.9, 888.7), 'A64': (1204.6, 870.6), 'A63': (1183.5, 852.7), '117': (136.9, 1166.6), '118': (139.9, 1143.4),
    '724': (332.9, 856.3), '901': (358.5, 858.8), 'H06': (1344.6, 491.4), 'H07': (1354.5, 507.1), '415': (365.4, 1277.7),
    '222': (382.3, 1264.0), 'N04': (766.7, 240.5), '721': (492.5, 856.1), '619': (393.2, 1227.4), '606': (622.7, 1456.4),
    'D25': (742.4, 503.4), '237': (745.9, 491.3), 'D42': (965.6, 133.5), 'R28': (586.0, 539.0), 'M21': (372.8, 600.6),
    'R11': (371.4, 931.7), 'A41': (593.7, 533.8), 
    'G36': (687.8, 547.2), 'Q01': (345.38, 635.77), 'M23': (352.0, 505.4), 'R15': (237.62, 882.61), '126': (222.0, 885.58),
    '239': (808.51, 502.89), 'S03': (794.35, 515.42), 'G15': (698.8, 1006.76), '711': (698.8, 986.9), 'G19': (603.0, 1009.6), 
    'F18': (580.56, 610.37), 'A40': (551.42, 577.92), 'F16': (450.5, 635.58), '228': (315.5, 580.92), 'R24': (333.7, 595.38),
    '418': (346.36, 550.66), 'A38': (355.38, 554.5), 'M22': (361.76, 560.93), '229': (368.56, 547.11), 'A17': (181.5, 1142.4), 'H03': (1223.82, 706.15), 'H04': (1284.87, 518.68)}
for _sid, _xy in PINS.items(): pred[_sid] = _xy  # (SYM_AT, below)
# the map's leader lines: one end at a name block, the other at a symbol; that symbol is the station's
lead_of = {}
cands = []
for li, (x0, y0, x1, y1) in enumerate(leaders):
    for key, (b, c, al) in block_of.items():
        pts_b = block_edge(b, al) + [c]
        for (bx, by), (sx, sy) in (((x0, y0), (x1, y1)), ((x1, y1), (x0, y0))):
            eb = min(math.hypot(bx - px, by - py) for px, py in pts_b)
            if eb > 25: continue
            hi, hd = min(((i, math.hypot(h['x'] - sx, h['y'] - sy)) for i, h in enumerate(shapes)), key=lambda v: v[1])
            # the symbol must be one of this station's (near where it should be), and the stroke a real leader
            near = min(math.hypot(shapes[hi]['x'] - pred[i][0], shapes[hi]['y'] - pred[i][1]) for i in groups[key])
            ln = math.hypot(sx - bx, sy - by)
            if hd < 12 and near < 40 and ln > 10: cands.append((eb + hd + near, li, key, hi, ln))
cands.sort()
used_l = set()
# names whose nearby leader belongs to a station with no name read (Bleecker St: B'way-Lafayette's)
NO_LEADER = {'637', '638', 'G15', 'D25', 'G36'}
for sc, li, key, hi, ln in cands:
    if li in used_l or key in lead_of or any(i in NO_LEADER for i in groups[key]): continue
    lead_of[key] = (hi, ln); used_l.add(li)
# names the map writes shorter than the station's own name
NAME_AS_MAP = {'R08': ['39 Av']}
clean = lambda t: re.sub(r'(?<=[a-z])[A-Z0-9]$', '', t.replace('–', '-')).strip()
# symbols reached by a leader line, read off the map by eye
SYM_AT = PINS
out = {}
for sid, s in stations.items():
    LT = local_fit(s['x'], s['z'])
    X, Y = pred[sid]
    if sid in SYM_AT:
        # onto the map's own symbol there, if there is one
        X, Y = SYM_AT[sid]
        hi, hd = min(((i, math.hypot(h['x'] - X, h['y'] - Y)) for i, h in enumerate(shapes)), key=lambda v: v[1])
        if hd < 8: sym_of[sid] = hi
        else: sym_of.pop(sid, None)
    if group_of[sid] in lead_of and sid not in SYM_AT:
        sym_of[sid] = lead_of[group_of[sid]][0]; X, Y = shapes[sym_of[sid]]['x'], shapes[sym_of[sid]]['y']
    sym = shapes[sym_of[sid]] if sid in sym_of else None
    sd = math.hypot(sym['x'] - X, sym['y'] - Y) if sym else None
    if sym: X, Y = sym['x'], sym['y']
    rec = {}
    if sym: rec['type'] = 'white' if sym['white'] else 'black'; rec['sd'] = round(sd, 1)
    if sid in OVERRIDE_TYPE: rec['type'] = OVERRIDE_TYPE[sid]; rec['sd'] = 0
    # where the map draws this station (PDF points), for the warp that lays the app out like the map
    rec['X'] = round(X, 2); rec['Y'] = round(Y, 2)
    rec['anchor'] = bool((sym and sd is not None and sd <= 10) or sid in SYM_AT or group_of[sid] in lead_of)
    if sid in SYM_AT: rec['pin'] = True
    best = block_of.get(group_of[sid])
    if best:
        b, c, al = best
        maptext = [clean(t['t']) for t in b]
        # a name the map gives two stations of a complex: the shorter name (168 St)
        own = min((stations[i]['name'] for k2, v in block_of.items() if id(v[0]) == id(b) for i in groups[k2]), key=len) if id(b) in shared_blocks else s['name']
        # the map's own words where they are only a different spelling ("Penn Stn")
        lines = NAME_AS_MAP.get(sid) or (maptext if norm(''.join(maptext)) == norm(own) else split_like(own, [t['t'] for t in b]))
        # a leader line where the map draws one
        gap = round(lead_of[group_of[sid]][1], 1) if group_of[sid] in lead_of else 0
        if sid in NAME_DIR:
            ddx, ddy, ppt = NAME_DIR[sid][:3]; ll = math.hypot(ddx, ddy)
            c = (X + ddx / ll * ppt, Y + ddy / ll * ppt); gap = 0
        dx, dz = inv_lin(LT, c[0] - X, c[1] - Y)
        rec.update({'blk': blk_index[id(b)], 'lines': lines, 'dx': round(dx, 4), 'dz': round(dz, 4), 'align': al,
                    'side': 'left' if c[0] - X < -2 else 'right' if c[0] - X > 2 else 'mid',
                    'pt': round(math.hypot(c[0] - X, c[1] - Y), 1), 'gap': round(gap, 1), 'ang': round(b[0]['ang'], 1),
                    # the printed name block's centre (with its line list), PDF points
                    'cX': round(c[0], 2), 'cY': round(c[1], 2)})
    if not best and sid in NAME_DIR:
        # a name not read from the map, put on the side the map puts it
        ddx, ddy, ppt = NAME_DIR[sid][:3]; ll = math.hypot(ddx, ddy)
        dx, dz = inv_lin(LT, ddx / ll * ppt, ddy / ll * ppt)
        rec.update({'lines': NAME_TEXT.get(sid) or [s['name']], 'dx': round(dx, 4), 'dz': round(dz, 4), 'align': 'left' if ddx > 0 else 'right',
                    'side': 'right' if ddx > 0.3 else 'left' if ddx < -0.3 else 'mid', 'pt': ppt, 'gap': NAME_DIR[sid][3] if len(NAME_DIR[sid]) > 3 else 0, 'ang': 0,
                    'cX': round(X + ddx / ll * ppt, 2), 'cY': round(Y + ddy / ll * ppt, 2)})
    if sid in NAME_TEXT and 'lines' in rec: rec['lines'] = NAME_TEXT[sid]
    if rec: out[sid] = rec
json.dump({'source': 'https://www.mta.info/map/36946 (MTA subway map, December 2026)', 'scale': round(scale, 3), 'nameSize': NAME_SIZE, 'stations': out},
          open(os.environ.get('MAPLABELS_OUT') or os.path.join(ROOT, 'public/data/maplabels.json'), 'w'), separators=(',', ':'))
have = sum(1 for r in out.values() if 'lines' in r); typ = sum(1 for r in out.values() if 'type' in r)
print(f'{len(stations)} stations: {typ} with a symbol type, {have} with a name placement', file=sys.stderr)
missing = [stations[s]['name'] for s in stations if s not in out or 'lines' not in out[s]]
if os.environ.get('DEBUG_TYPES'):
    import collections
    ds = []
    for sid, st in stations.items():
        if 'type' in out.get(sid, {}): continue
        X, Y = apply(local_fit(st['x'], st['z']), st['x'], st['z'])
        d = min(math.hypot(h['x'] - X, h['y'] - Y) for h in shapes)
        ds.append(round(d))
    print('untyped nearest-symbol distances:', sorted(collections.Counter(ds).items())[:30], file=sys.stderr)
print('no name found for:', sorted(set(missing))[:60], file=sys.stderr)
if os.environ.get('DEBUG_NAME'):
    k = norm(os.environ['DEBUG_NAME'])
    for kk, bl in blk_norm.items():
        if name_ok(k, kk):
            for b in bl: print('block', [t['t'] for t in b], [round(v) for v in block_box(b)[0]], sorted(blk_routes[id(b)]), file=sys.stderr)
    for key, ids in groups.items():
        if norm(key[1]) == k: print('station', key, ids, [tuple(round(v) for v in pred[i]) for i in ids], sorted(weekday(ids)), 'got', [t['t'] for t in block_of[key][0]] if key in block_of else None, file=sys.stderr)
if os.environ.get('DEBUG_IDS'):
    for sid in os.environ['DEBUG_IDS'].split():
        g = group_of[sid]; b = block_of.get(g)
        print('dbg', sid, stations[sid]['name'], 'pred', [round(v) for v in pred[sid]], 'sym', (round(shapes[sym_of[sid]]['x']), round(shapes[sym_of[sid]]['y'])) if sid in sym_of else None,
              'block', [t['t'] for t in b[0]] if b else None, [round(v) for v in b[1]] if b else None, b[2] if b else None, file=sys.stderr)
    print('page', page.mediabox, file=sys.stderr)

if os.environ.get('DUMP_SYMBOLS'):
    json.dump([{k: v for k, v in h.items() if isinstance(v, (int, float, str))} for h in shapes], open(os.environ['DUMP_SYMBOLS'], 'w'))
