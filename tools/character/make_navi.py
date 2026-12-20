#!/usr/bin/env python3
"""Navi, the NaviSpace guide: the team's cartoon hospital hero as a rigged, walking 3D character.

    python -I tools/character/make_navi.py -- --data <mpfb2>/src/mpfb/data --out public/models/navi.glb \
        [--previews DIR] [--stage body]                 (needs the `bpy` module: pip install bpy==5.3.1)

Modelled after the team's own picture (tools/character/navi-reference.webp): white suit with navy panels and glowing
blue lines, red shield with a white cross, belt with the N, blue cape, curly dark hair, glowing headphones.
Everything is made in code, so it can be rebuilt and changed:
  1. body: MakeHuman's CC0 base mesh, shaped to cartoon proportions (big head, eyes, hands), smoothed like a toy
  2. suit: one texture painted in 3D (the panels and lines are drawn on the body, then baked into its UV map)
  3. parts modelled here: eyes, brows, hair locks, headphones, shield, belt, gauntlets, boots, mantle and cape
  4. rig: MakeHuman's game skeleton plus three chains of cape bones; Walk (relaxed, feet solved onto the floor;
     the cape swings and stays clear of the legs) and Idle
Data: MPFB2 (https://github.com/makehumancommunity/mpfb2), assets CC0 1.0. No MPFB code is used.
"""
import argparse, gzip, json, math, os, random, sys
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

p = argparse.ArgumentParser()
p.add_argument('--data', required=True)
p.add_argument('--out', default='')
p.add_argument('--previews', default='')
p.add_argument('--samples', type=int, default=16)
p.add_argument('--tex', type=int, default=1024)
a = p.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
D = a.data
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
random.seed(7)
X, Y, Zx = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
clamp = lambda v, lo=0.0, hi=1.0: max(lo, min(hi, v))
smooth01 = lambda t: (lambda k: k * k * (3 - 2 * k))(clamp(t))
def lin(c): return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)
def rgb(h): return lin(tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)))

# ================================================================ 1. body
V, UV, FACES, cur = [], [], [], None
for line in open(os.path.join(D, '3dobjs', 'base.obj')):
    if line.startswith('v '): V.append([float(x) for x in line.split()[1:4]])
    elif line.startswith('vt '): UV.append([float(x) for x in line.split()[1:3]])
    elif line.startswith('g '): cur = line.split()[1]
    elif line.startswith('f '):
        t = [q.split('/') for q in line.split()[1:]]
        FACES.append(([int(q[0]) - 1 for q in t], [int(q[1]) - 1 for q in t], cur))
both = lambda d, n, w: [(f'{d}/l-{n}.target.gz', w), (f'{d}/r-{n}.target.gz', w)]
TARGETS = [
    ('macrodetails/caucasian-male-young.target.gz', 0.55), ('macrodetails/african-male-young.target.gz', 0.10), ('macrodetails/asian-male-young.target.gz', 0.35),
    ('macrodetails/universal-male-young-maxmuscle-averageweight.target.gz', 0.28),
    ('macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions.target.gz', 1.0),
    ('torso/torso-vshape-incr.target.gz', 0.5), ('head/head-age-decr.target.gz', 1.0), ('head/head-round.target.gz', 0.45), ('head/head-fat-incr.target.gz', 0.15),
    ('chin/chin-width-decr.target.gz', 0.35), ('chin/chin-height-decr.target.gz', 0.35), ('nose/nose-scale-horiz-decr.target.gz', 0.5), ('nose/nose-scale-vert-decr.target.gz', 0.5),
    ('nose/nose-point-up.target.gz', 0.4), ('nose/nose-hump-decr.target.gz', 0.6), ('mouth/mouth-angles-up.target.gz', 1.0), ('mouth/mouth-scale-horiz-incr.target.gz', 0.45),
    *both('eyes', 'eye-scale-incr', 1.0), *both('eyes', 'eye-height2-incr', 0.8), *both('eyes', 'eye-height1-incr', 0.5), *both('eyes', 'eye-height3-incr', 0.5),
    *both('eyes', 'eye-bag-decr', 1.0), *both('cheek', 'cheek-volume-incr', 0.35), *both('hands', 'hand-fingers-diameter-incr', 1.0), *both('hands', 'hand-fingers-length-decr', 0.3),
]
for rel, w in TARGETS:
    fn = os.path.join(D, 'targets', rel)
    if not os.path.exists(fn): print('missing target', rel); continue
    for line in gzip.open(fn, 'rt'):
        s = line.split()
        if len(s) == 4 and not line.startswith('#'):
            i = int(s[0])
            for k in range(3): V[i][k] += w * float(s[1 + k])
P = [Vector((v[0] * 0.1, -v[2] * 0.1, v[1] * 0.1)) for v in V]      # dm, Y-up, facing +Z -> m, Z-up, facing -Y
VG = json.load(open(os.path.join(D, 'mesh_metadata', 'basemesh_vertex_groups.json')))
def vrange(name): return [i for lo, hi in VG[name] for i in range(lo, hi + 1)]
def mean(ix): return sum((P[i] for i in ix), Vector()) / len(ix)
RIG = json.load(open(os.path.join(D, 'rigs', 'standard', 'rig.game_engine.json')))
def joint(s):
    if s['strategy'] == 'CUBE': return mean(vrange(s['cube_name']))
    if s['strategy'] == 'MEAN': return mean(s['vertex_indices'])
    if s['strategy'] == 'VERTEX': return P[s['vertex_index']].copy()
    return Vector(s['default_position'])
BONE = {n: [joint(d['head']), joint(d['tail'])] for n, d in RIG.items()}
W = {}
for bone, lst in json.load(open(os.path.join(D, 'rigs', 'standard', 'weights.game_engine.json')))['weights'].items():
    for i, w in lst: W.setdefault(i, {})[bone] = w
eyes = {s: vrange(f'helper-{s}-eye') for s in 'lr'}
for s in 'lr':
    for i in eyes[s]: W[i] = {'head': 1.0}

# cartoon proportions: head, hands and feet grow about their joint (bones included)
FINGER = ('index', 'middle', 'ring', 'pinky', 'thumb')
def grow(centre, scale, vw, bones):
    c = centre.copy()
    for i, v in enumerate(P):
        k = vw(W.get(i, {}))
        if k > 0: P[i] = Vector([c[j] + (v[j] - c[j]) * (1 + (scale[j] - 1) * k) for j in range(3)])
    for n, ends in bones:
        for e in ends: BONE[n][e] = Vector([c[j] + (BONE[n][e][j] - c[j]) * scale[j] for j in range(3)])
HEAD_S = 1.74
grow(BONE['head'][0], (HEAD_S * 1.0, HEAD_S * 1.0, HEAD_S * 0.96), lambda w: w.get('head', 0) + 0.45 * w.get('neck_01', 0) * (1 if w.get('head', 0) > 0 else 0), [('head', (1,))])
for s in 'lr':
    hb = [n for n in BONE if n.endswith('_' + s) and n.startswith(FINGER)]
    grow(BONE['hand_' + s][0], (1.24,) * 3, lambda w: w.get('hand_' + s, 0) + sum(x for b, x in w.items() if b in hb), [('hand_' + s, (1,))] + [(n, (0, 1)) for n in hb])
used = sorted({i for f, _, g in FACES if g == 'body' for i in f})
zmin = min(P[i].z for i in used); K = 1.61 / (max(P[i].z for i in used) - zmin)
P = [Vector((v.x * K, v.y * K, (v.z - zmin) * K)) for v in P]
BONE = {n: [Vector((q.x * K, q.y * K, (q.z - zmin) * K)) for q in e] for n, e in BONE.items()}
B = lambda n, e=0: BONE[n][e]
bsum = lambda i, names: sum(W.get(i, {}).get(b, 0) for b in names)
ARM = {s: [n for n in BONE if n.endswith('_' + s) and (n.startswith(('upperarm', 'lowerarm', 'hand')) or n.startswith(FINGER))] for s in 'lr'}
LEG = {s: [f'{n}_{s}' for n in ('thigh', 'calf', 'foot', 'ball')] for s in 'lr'}
NBR = {}
for f, _, g in FACES:
    if g == 'body':
        for k in range(len(f)): NBR.setdefault(f[k], set()).add(f[k - 1]); NBR.setdefault(f[k - 1], set()).add(f[k])
def relax(sel, n, lam=0.5, mu=-0.52):
    """Taubin smoothing: takes away skin detail (muscles, navel, folds) without shrinking the body."""
    sel = [i for i in sel if i in NBR]
    for k in range(n * 2):
        l = lam if k % 2 == 0 else mu
        new = {i: P[i] + (sum((P[j] for j in NBR[i]), Vector()) / len(NBR[i]) - P[i]) * l for i in sel}
        for i, q in new.items(): P[i] = q
# big cartoon eyes: lids and eyeball grow together, the ball sinking back so its front stays where it was
EYE, EF = {}, 1.50
for s in 'lr':
    c = mean(eyes[s]); R0 = max((P[i] - c).length for i in eyes[s]); sg = 1 if s == 'l' else -1
    c1 = c + Vector((0.004 * sg, R0 * (EF - 1) * 0.86, -0.004)); EYE[s] = (c1, R0 * EF)
    for i in used:
        d = (P[i] - c).length / R0
        if W.get(i, {}).get('head', 0) > 0.5 and d < 3.2 and P[i].y < c.y + R0 * 1.2:
            k = 1 - smooth01((d - 1.25) / 1.9); q = P[i] - c
            P[i] = P[i].lerp(c1 + Vector((q.x * EF * 0.98, q.y * EF * (1.0 + 0.01), q.z * EF * 1.13)), k)
isHead = lambda i: W.get(i, {}).get('head', 0) > 0.35
suit = [i for i in used if not isHead(i)]
relax(suit, 14)
nearEye = lambda i: min((P[i] - EYE[s][0]).length / EYE[s][1] for s in 'lr')
HC = (EYE['l'][0] + EYE['r'][0]) / 2; HC = Vector((0, B('head')[1] - 0.005, HC.z))
lipsZ = HC.z - 0.085 * HEAD_S * K
relax([i for i in used if isHead(i) and nearEye(i) > 1.55 and not (P[i].y < HC.y - 0.07 and P[i].z < HC.z - 0.05 and abs(P[i].x) < 0.06)], 16)   # skull, cheeks, jaw; not eyelids, nose, mouth
relax([i for i in used if isHead(i) and nearEye(i) > 1.3], 3, 0.35, -0.37)                                  # then the whole face a little: soft, clean cartoon forms
# suit and glove thickness
def normals():
    n = {i: Vector() for i in used}
    for f, _, g in FACES:
        if g != 'body': continue
        q = (P[f[1]] - P[f[0]]).cross(P[f[2]] - P[f[0]])
        for i in f: n[i] += q
    return {i: (v.normalized() if v.length else Vector((0, 0, 1))) for i, v in n.items()}
N0 = normals()
for i in suit:
    glove = max(bsum(i, [b for b in ARM[s] if b.startswith(FINGER) or b.startswith('hand')]) for s in 'lr')
    neck = W.get(i, {}).get('neck_01', 0)
    if neck > 0.5: continue
    P[i] = P[i] + N0[i] * (0.004 + 0.0035 * glove)
BODY = BVHTree.FromPolygons([P[i] for i in range(len(P))], [f for f, _, g in FACES if g == 'body'])
TRUNK = BVHTree.FromPolygons([P[i] for i in range(len(P))], [f for f, _, g in FACES if g == 'body' and not any(W.get(i, {}).get('head', 0) > 0.25 for i in f)])
NRM = normals()

# ================================================================ 2. the suit, painted on the body and baked into a texture
COL = {'suit': rgb('dfdde8'), 'seam': rgb('a9a8bb'), 'navy': rgb('25335f'), 'navy2': rgb('31437a'), 'glow': rgb('58c6ff'), 'skin': rgb('e8ad80'), 'blush': rgb('e07f58'),
       'lip': rgb('cb7656'), 'lid': rgb('4a2a1d'), 'cape': rgb('1450c8'), 'cape_in': rgb('0a2a78'), 'hair': rgb('2b1d1b'), 'hair2': rgb('7a5440'), 'white': rgb('f6f6fb'),
       'red': rgb('b3101a'), 'redglow': rgb('ff4a3c'), 'iris': rgb('6b3514'), 'iris2': rgb('b0662b'), 'black': rgb('0c0a0c'), 'pad': rgb('1a2443')}
S = a.tex * 2
def bake():
    tri_v, tri_t = [], []
    for f, t, g in FACES:
        if g != 'body': continue
        for k in range(1, len(f) - 1): tri_v.append((f[0], f[k], f[k + 1])); tri_t.append((t[0], t[k], t[k + 1]))
    tv, uv = np.array(tri_v), np.array(UV)[np.array(tri_t)] * S
    fid = np.full((S, S), -1, np.int32); bary = np.zeros((S, S, 3), np.float32)
    for k in range(len(tv)):
        (x0, y0), (x1, y1), (x2, y2) = uv[k]
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9: continue
        i0, i1 = max(0, int(min(x0, x1, x2)) - 1), min(S - 1, int(max(x0, x1, x2)) + 1)
        j0, j1 = max(0, int(min(y0, y1, y2)) - 1), min(S - 1, int(max(y0, y1, y2)) + 1)
        gx, gy = np.meshgrid(np.arange(i0, i1 + 1) + 0.5, np.arange(j0, j1 + 1) + 0.5)
        l0 = ((y1 - y2) * (gx - x2) + (x2 - x1) * (gy - y2)) / den
        l1 = ((y2 - y0) * (gx - x2) + (x0 - x2) * (gy - y2)) / den
        l2 = 1 - l0 - l1
        m = (l0 >= -0.02) & (l1 >= -0.02) & (l2 >= -0.02)
        fid[j0:j1 + 1, i0:i1 + 1][m] = k
        bary[j0:j1 + 1, i0:i1 + 1][m] = np.stack([l0, l1, l2], -1)[m]
    ok = fid >= 0
    T, L = tv[fid[ok]], bary[ok][..., None]
    arr = np.array([tuple(v) for v in P]); pos = (arr[T] * L).sum(1)
    def field(fn):
        q = np.zeros(len(P))
        for i in used: q[i] = fn(i)
        return (q[T] * L[..., 0]).sum(1)
    x, y, z = pos.T; ax = np.abs(x)
    head = field(lambda i: W.get(i, {}).get('head', 0) + W.get(i, {}).get('neck_01', 0))
    armw = field(lambda i: max(bsum(i, ARM[s]) for s in 'lr')); legw = field(lambda i: max(bsum(i, LEG[s]) for s in 'lr'))
    nfront = -field(lambda i: NRM[i].y)
    col = np.tile(np.array(COL['suit']), (len(pos), 1)); em = np.zeros((len(pos), 3))
    px = 0.0011                                                  # soft edge, metres
    def put(d, c, w=1.0):                                         # d: signed distance (m), negative = inside
        k = (np.clip(0.5 - d / (2 * px), 0, 1) * w)[:, None]; col[:] = col * (1 - k) + np.array(c) * k
    def glow(d, half=0.0042, w=1.0):                              # a glowing line and its soft light on the suit
        k = np.exp(-np.maximum(d - half, 0) / 0.011) * 0.5 * w; col[:] = col * (1 - k[:, None]) + np.array(COL['glow']) * k[:, None]
        e = np.clip(0.5 - (d - half) / (2 * px), 0, 1) * w; col[:] = col * (1 - e[:, None]) + np.array(rgb('d8f4ff')) * e[:, None]
        em[:] = np.maximum(em, np.array(COL['glow']) * e[:, None])
    def seg(u, v, pts):                                           # distance to a polyline in the (u, v) plane
        d = np.full(len(u), 9.0)
        for (ax_, ay_), (bx, by) in zip(pts, pts[1:]):
            ex, ey = bx - ax_, by - ay_; t = np.clip(((u - ax_) * ex + (v - ay_) * ey) / (ex * ex + ey * ey), 0, 1)
            d = np.minimum(d, np.hypot(u - ax_ - ex * t, v - ay_ - ey * t))
        return d
    def poly(u, v, pts):                                          # signed distance to a closed polygon
        d = seg(u, v, pts + [pts[0]]); ins = np.zeros(len(u), bool)
        for (x0, y0), (x1, y1) in zip(pts, pts[1:] + [pts[0]]):
            c = ((y0 > v) != (y1 > v)) & (u < (x1 - x0) * (v - y0) / ((y1 - y0) or 1e-9) + x0); ins ^= c
        return np.where(ins, -d, d)
    far = lambda m: np.where(m, -9.0, 9.0)
    torso = (head < 0.5) & (armw < 0.5) & (legw < 0.75)
    hw, z0, z1 = B('upperarm_l').x, WAIST, B('neck_01').z         # shoulder half width, belt, base of the neck
    u, v = ax, z; Q = lambda pts: [(q[0] * hw, z0 + q[1] * (z1 - z0)) for q in pts]
    # chest: panels from the shoulder in to the ribs and down to the belt, with a lit edge
    put(np.maximum(poly(u, v, Q([(1.02, 0.86), (0.80, 0.83), (0.46, 0.60), (0.30, 0.45), (0.30, -0.1), (0.50, -0.1), (0.50, 0.40), (0.86, 0.60), (1.06, 0.62)])), far(torso)), COL['navy'])
    glow(np.maximum(seg(u, v, Q([(0.56, 0.53), (0.395, 0.40), (0.395, 0.30)])), far(torso & (nfront > 0.1))))
    glow(np.maximum(seg(u, v, Q([(0.50, 0.13), (0.12, -0.03)])), far(torso & (nfront > 0.1))), 0.0035)
    for pts in ([(0.0, 0.0), (0.0, 0.40)], [(0.62, 0.0), (0.66, 0.50)], [(0.30, 0.45), (0.10, 0.47)], [(0.80, 0.83), (0.60, 1.0)]):
        put(np.maximum(seg(u, v, Q(pts)) - 0.0007, far(torso)), COL['seam'])
    # limbs: t runs along the bone, th is the angle round it (0 = front, + = outside)
    for s, sg in (('l', 1), ('r', -1)):
        side = np.sign(x) == sg
        def limb(b0, b1):
            o, e = np.array(b0), np.array(b1); dv = e - o; LL = np.linalg.norm(dv); dv = dv / LL
            r = pos - o; t = r @ dv; perp = r - t[:, None] * dv
            return t / LL, np.degrees(np.arctan2(perp[:, 0] * sg, -perp[:, 1])), np.linalg.norm(perp, axis=1), LL
        hip, knee, ank = B('thigh_' + s), B('calf_' + s), B('foot_' + s)
        t, th, r, LL = limb(hip, knee); m = side & (legw > 0.35) & (z > knee.z + 0.02) & (z < WAIST + 0.02)
        mm = lambda a_: a_ * math.pi / 180 * 0.085                 # degrees -> metres on the thigh
        TH = lambda pts: [(q[1] * math.pi / 180 * 0.085, q[0] * LL) for q in pts]
        uu, vv = th * math.pi / 180 * 0.085, t * LL
        edge = [(-0.22, -6), (-0.02, 10), (0.10, 46), (0.20, 54), (0.50, 60), (0.62, 88)]
        put(np.maximum(poly(uu, vv, TH(edge + [(0.60, 150), (0.10, 176), (-0.3, 176), (-0.3, -6)])), far(m)), COL['navy'])
        glow(np.maximum(seg(uu, vv, TH(edge[:-1] + [(0.60, 84)])), far(m)))
        put(np.maximum(seg(uu, vv, TH([(0.16, -70), (0.45, -30), (0.80, -34)])) - 0.0007, far(m)), COL['seam'])
        put(np.maximum(seg(uu, vv, TH([(0.62, 88), (0.80, 40), (0.86, 36)])) - 0.0007, far(m)), COL['seam'])
        # knee pad
        dz, wx = (z - knee.z), (x - (knee.x)) * sg; f = side & (nfront > 0.15) & (legw > 0.6)
        pad = [(-0.034, 0.062), (0.034, 0.062), (0.056, 0.02), (0.044, -0.055), (0.0, -0.082), (-0.044, -0.055), (-0.056, 0.02)]
        dpad = np.maximum(poly(wx, dz, pad), far(f)); put(dpad - 0.004, COL['seam']); put(dpad, COL['navy']); put(dpad + 0.016, COL['navy2'])
        # shin: a navy panel either side of a white front, lit at its edges
        t, th, r, LL = limb(knee, ank); m = side & (legw > 0.6) & (z < knee.z - 0.02)
        CF = lambda pts: [(q[1] * math.pi / 180 * 0.058, q[0] * LL) for q in pts]
        uu, vv = th * math.pi / 180 * 0.058, t * LL
        for k in (1, -1):
            pts = [(0.20, 60 * k), (0.34, 34 * k), (0.62, 30 * k), (0.95, 40 * k), (0.95, 120 * k), (0.40, 130 * k)]
            put(np.maximum(poly(uu, vv, CF(pts)), far(m)), COL['navy'])
            glow(np.maximum(seg(uu, vv, CF([(0.10, 44 * k), (0.34, 34 * k), (0.62, 30 * k), (0.95, 40 * k)])), far(m)), 0.0034)
        # arm: dark ring at the shoulder, elbow seam
        sh, el, wr = B('upperarm_' + s), B('lowerarm_' + s), B('hand_' + s)
        t, th, r, LL = limb(sh, el); m = side & (armw > 0.5)
        put(np.maximum(np.abs(t * LL - 0.075) - 0.016 - 0.012 * (x * sg < 0), far(m & (t < 0.8))), COL['navy'])
        put(np.maximum(np.abs(t * LL - LL * 0.96) - 0.0009, far(m & (t < 1.1))), COL['seam'])
    # skin: neck and head, a warm blush, lips, the dark upper lid line
    skin = np.clip((head - 0.5) * 12, 0, 1)[:, None]
    sk = np.tile(np.array(COL['skin']), (len(pos), 1))
    def tint(k, c): sk[:] = sk * (1 - k[:, None]) + np.array(c) * k[:, None]
    for s, sg in (('l', 1), ('r', -1)):
        c = EYE[s][0]
        tint(0.12 * np.exp(-(((x - c.x * 1.28) / 0.030) ** 2 + ((z - (c.z - 0.052)) / 0.022) ** 2)) * (nfront > 0), COL['blush'])
        e = np.sqrt((x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2) - EYE[s][1]
        tint(np.clip(1 - np.abs(e - 0.0005) / 0.0030, 0, 1) * np.clip((z - c.z + 0.004) / 0.010, 0, 1) * (np.abs(x - c.x) < EYE[s][1] * 1.2), COL['lid'])
    tint(0.06 * np.exp(-((x / 0.02) ** 2 + ((z - (HC.z - 0.047)) / 0.014) ** 2)) * (nfront > 0.2), COL['blush'])          # nose tip
    lips = field(lambda i: 1.0 if i in LIPS else 0.0)
    tint(np.clip(lips * 1.3 - 0.2, 0, 1) * 0.75, COL['lip'])
    col[:] = col * (1 - skin) + sk * skin; em *= (1 - skin)
    out, eo = np.zeros((S, S, 3)), np.zeros((S, S, 3)); out[ok] = col; eo[ok] = em
    for img in (out, eo):                                         # bleed colours past the islands' edges
        done = ok.copy()
        for _ in range(12):
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                sh_, sd = np.roll(img, (dy, dx), (0, 1)), np.roll(done, (dy, dx), (0, 1)); m = sd & ~done; img[m] = sh_[m]; done |= m
    half = lambda q: q.reshape(a.tex, 2, a.tex, 2, 3).mean((1, 3))
    return half(out), half(eo)
def image(name, arr, size=None):
    n = arr.shape[0]
    im = bpy.data.images.new(name, n, n, alpha=False)
    srgb = np.where(arr <= 0.0031308, arr * 12.92, 1.055 * np.clip(arr, 0, 1) ** (1 / 2.4) - 0.055)
    im.pixels.foreach_set(np.concatenate([srgb, np.ones((n, n, 1))], -1).astype(np.float32).ravel()); im.update()
    if size: im.scale(size, size)
    im.pack(); return im

WAIST = B('thigh_l').z + 0.105
LIPS = set()
from_lips = json.load(gzip.open(os.path.join(D, 'uv_layers', 'lips_solid.json.gz')))
mask = bpy.data.images.load(os.path.join(D, 'textures', 'mpfb_lips.jpg')); mw, mh = mask.size; mpx = np.array(mask.pixels[:]).reshape(mh, mw, 4)[..., :3].mean(-1)
for fi, loops in from_lips.items():
    f = FACES[int(fi)][0] if int(fi) < len(FACES) else []
    for i, uv in zip(f, loops.values()):
        if mpx[min(mh - 1, int(uv[1] * mh)), min(mw - 1, int(uv[0] * mw))] > 0.5: LIPS.add(i)
bpy.data.images.remove(mask)
tex_col, tex_em = bake()

# ================================================================ 3. parts
MATS = ['body', 'toy', 'gloss', 'cape', 'glow_blue', 'glow_red', 'hair']
VERTS, VW, POLYS = [], [], []                    # position, weights; (indices, colours per corner, material, uvs or None)
def add(verts, polys, color, mat, weight):
    """color: one colour, or f(vertex index) -> colour. weight: {bone: w} or f(position) -> {bone: w}."""
    o = len(VERTS)
    for q in verts: VERTS.append(Vector(q)); VW.append(weight(Vector(q)) if callable(weight) else weight)
    for f in polys: POLYS.append(([o + i for i in f], [color(i) if callable(color) else color for i in f], MATS.index(mat), None))
from mathutils.kdtree import KDTree
kd = KDTree(len(used))
for i in used: kd.insert(P[i], i)
kd.balance()
def body_w(q, only=None):
    out = {}
    for co, i, d in kd.find_n(q, 4):
        for b, w in W.get(i, {}).items():
            if only is None or b in only: out[b] = out.get(b, 0) + w / (d + 0.004)
    s = sum(out.values()) or 1
    return {b: w / s for b, w in out.items()} or {'spine_03': 1.0}
def frame(axis, up=Zx):
    n = axis.normalized(); u = up.cross(n)
    if u.length < 1e-4: u = X.cross(n)
    u.normalize(); return u, n.cross(u), n
def rings(R, closed=True, cap0=False, cap1=False):
    """faces of a stack of equal rings of points"""
    n = len(R[0]); V_ = [q for r in R for q in r]; F = []
    for j in range(len(R) - 1):
        for i in range(n if closed else n - 1):
            k = (i + 1) % n; F.append((j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i))
    if cap0: F.append(tuple(range(n))[::-1])
    if cap1: F.append(tuple((len(R) - 1) * n + i for i in range(n)))
    return V_, F
def lathe(c, axis, prof, color, mat, weight, n=28, up=Zx, sy=1.0):
    """prof: (radius, height along the axis)"""
    u, v, w = frame(axis, up)
    R = [[c + u * (r * math.cos(t)) + v * (r * sy * math.sin(t)) + w * h for t in (2 * math.pi * i / n for i in range(n))] for r, h in prof]
    add(*rings(R, cap1=prof[-1][0] > 1e-5), color, mat, weight)
HEADW = {'head': 1.0}

# --- the body itself (feet are replaced by boots)
gone = {i for i in used if max(bsum(i, ('foot_' + s, 'ball_' + s)) for s in 'lr') > 0.55 and P[i].z < B('foot_l').z + 0.012}
idx = {}
for f, t, g in FACES:
    if g != 'body' or all(i in gone for i in f): continue
    for i in f:
        if i not in idx: idx[i] = len(VERTS); VERTS.append(P[i]); VW.append({b: w for b, w in W[i].items() if w > 0.01})
    POLYS.append(([idx[i] for i in f], [(1, 1, 1)] * len(f), 0, [UV[k] for k in t]))

# --- eyes: rings of colour round the line of sight, so the edges are sharp at any distance
for s, sg in (('l', 1), ('r', -1)):
    c, R = EYE[s]; R *= 1.0
    look = Vector((-0.06 * sg, -1, -0.03)).normalized(); u, v, w = frame(look)
    angs = [(0, 'black'), (17, 'black'), (17, 'iris2'), (25, 'iris'), (33.5, 'iris'), (33.5, 'black'), (36.5, 'black'), (36.5, 'white'), (60, 'white'), (100, 'white')]
    Rr = [[c + (u * math.cos(t) + v * math.sin(t)) * R * math.sin(math.radians(g_)) + w * R * math.cos(math.radians(g_)) for t in (2 * math.pi * i / 28 for i in range(28))] for g_, _ in angs]
    add(*rings(Rr), lambda i, A=angs: COL[A[i // 28][1]], 'gloss', HEADW)
    for du, dv, rr in ((-0.20, 0.24, 0.155), (0.22, -0.20, 0.07)):           # the light in his eyes
        hd = (w + u * du * sg * -1 + v * dv).normalized(); hu, hv, hw_ = frame(hd)
        add([c + hd * R * 1.012] + [c + (hd + (hu * math.cos(t) + hv * math.sin(t)) * rr).normalized() * R * 1.012 for t in (2 * math.pi * i / 14 for i in range(14))],
            [(0, 1 + i, 1 + (i + 1) % 14) for i in range(14)], (1, 1, 1), 'gloss', HEADW)
def face_at(x, z, off=0.0):
    h = BODY.ray_cast(Vector((x, -1, z)), Y)[0]
    return Vector((x, (h.y if h else HC.y) - off, z))
def tube(pts, radii, flat, color, mat, weight, n=8, up=None):
    """a tapered strand along points; flat: thickness over width"""
    R = []
    for k, q in enumerate(pts):
        d = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized()
        out = (up[k] if up else -Y); side = d.cross(out).normalized(); out = side.cross(d).normalized()
        R.append([q + side * (radii[k] * math.cos(t)) + out * (radii[k] * flat * math.sin(t)) for t in (2 * math.pi * i / n for i in range(n))])
    add(*rings(R, cap0=True, cap1=True), color, mat, weight)
for s, sg in (('l', 1), ('r', -1)):                                          # brows
    c, R = EYE[s]
    pts = [face_at(c.x + sg * dx * R, c.z + dz * R, 0.002) for dx, dz in ((-0.72, 1.36), (-0.30, 1.50), (0.15, 1.58), (0.62, 1.50), (1.05, 1.22))]
    tube(pts, [0.0088, 0.0108, 0.0102, 0.0078, 0.0020], 0.45, COL['hair'], 'hair', HEADW, n=8)

# --- hair: a cap on the scalp and locks laid over it, each a tapered strand that curls up at its tip
TOP = max(P[i].z for i in used)
EC = Vector((0, B('head')[1] + 0.012, HC.z + 0.028)); ER = Vector((max(abs(P[i].x) for i in used if isHead(i) and abs(P[i].z - HC.z) < 0.02 and bsum(i, ['head']) > 0.9 and abs(P[i].y - EC.y) > 0.02), 0, TOP - EC.z))
ER.y = (max(P[i].y for i in used if isHead(i)) - min(P[i].y for i in used if isHead(i) and P[i].z > HC.z + 0.03)) / 2
EC.y = (max(P[i].y for i in used if isHead(i)) + min(P[i].y for i in used if isHead(i) and P[i].z > HC.z + 0.03)) / 2
def scalp(az, el, lift=0.0):
    """az: 0 front, 90 his left, 180 back; el: 90 the crown"""
    a_, e = math.radians(az), math.radians(el)
    d = Vector((math.sin(a_) * math.cos(e), -math.cos(a_) * math.cos(e), math.sin(e)))
    q = Vector((EC.x + d.x * (ER.x + lift), EC.y + d.y * (ER.y + lift), EC.z + d.z * (ER.z + lift)))
    return q, Vector((d.x / ER.x, d.y / ER.y, d.z / ER.z)).normalized()
def hairline(az):
    """short and neat: a clean line over the forehead, round over the ears, tapered at the nape"""
    k = abs((az + 180) % 360 - 180)
    return 33 if k < 36 else 33 - (k - 36) * 0.65 if k < 76 else 7 - (k - 76) * 0.55 if k < 112 else -13 - min(1, (k - 112) / 50) * 27
def hair_pt(az, el, lift):
    """a point on the skin of the scalp (ears skipped), lifted along the way out"""
    q0 = scalp(az, el)[0]; d = (q0 - EC).normalized(); re = (q0 - EC).length
    h = BODY.ray_cast(EC + d * 0.5, -d, 0.5)[0]
    rr = min((h - EC).length, re + 0.006) if h else re
    return EC + d * (rr + lift)
def thick(az, el):
    a_ = (az + 180) % 360 - 180; k = abs(a_); e = el - hairline(az)
    t = 0.010 + 0.016 * smooth01((el - 5) / 50)                                   # fuller on top
    t += 0.003 * clamp((k - 90) / 60) * smooth01((el + 10) / 40)                  # the back of the crown
    t += 0.026 * math.exp(-((a_ - 12) / 36) ** 2) * math.exp(-((el - 46) / 16) ** 2)   # a soft wave up at the front, to his left
    t *= 1 - 0.40 * math.exp(-((k - 90) / 26) ** 2) * (1 - smooth01((el - 18) / 26))   # short at the sides
    t *= 0.30 + 0.70 * smooth01(e / 8)                                             # a clean, thin edge
    return t + 0.0020 * math.sin(math.radians(a_ + 0.5 * (el - 40)) * 22) * smooth01(e / 6) * (1 - smooth01((el - 78) / 10))   # combed ridges, swept a little
NA, NE = 80, 17
HR, HCOL = [], []
base, hi = np.array(COL['hair']), np.array(COL['hair2'])
for j in range(-1, NE):
    ring = []
    for i in range(NA):
        az = 360 * i / NA; hl = hairline(az); f = 0 if j < 0 else (j / (NE - 1)) ** 0.85 * 0.975; el = hl + (90 - hl) * f
        ring.append(hair_pt(az, el, -0.002 if j < 0 else 0.002 + thick(az, el)))
        a_ = (az + 180) % 360 - 180
        sheen = 0.30 * math.exp(-((el - 55) / 20) ** 2) * (0.6 + 0.4 * math.cos(math.radians(a_))) + 0.25 * math.exp(-((a_ - 10) / 30) ** 2) * math.exp(-((el - 50) / 12) ** 2)
        HCOL.append(tuple((base + (hi - base) * clamp(sheen)) * (0.86 + 0.14 * math.sin(math.radians(a_ + 0.5 * (el - 40)) * 22))))
    HR.append(ring)
add(*rings(HR, cap1=True), lambda i: HCOL[min(i, len(HCOL) - 1)], 'hair', HEADW)

def outline(pts, n):
    L = [(Vector(q), Vector(pts[(i + 1) % len(pts)])) for i, q in enumerate(pts)]; tot = sum((b - a_).length for a_, b in L); out = []
    for a_, b in L:
        m = max(1, round(n * (b - a_).length / tot)); out += [a_.lerp(b, k / m) for k in range(m)]
    return out
# --- sunglasses: wrap-around, dark blue lenses with a cool sheen, a thin navy frame and arms to the headphones
gz = (EYE['l'][0].z + EYE['r'][0].z) / 2 + 0.002; RE = EYE['l'][1]
y0 = min(min(EYE[s][0].y - EYE[s][1] for s in 'lr') - 0.010, face_at(0, gz + 0.3 * RE).y - 0.004)
def gsurf(x, z):
    y = y0 + 1.7 * x * x + 0.6 * (z - gz) ** 2
    return Vector((x, min(y, face_at(x, z).y - 0.004), z))
LENS = [(-1.05, 0.92), (0.30, 1.02), (1.45, 0.98), (1.62, 0.55), (1.40, -0.50), (0.85, -0.92), (-0.30, -0.95), (-0.92, -0.60), (-1.12, 0.20)]
def lens(c, pts, off, colfn, mat, scale=1.0, n=56, nr=4, rim=0.0):
    o = outline(pts, n)
    R = [[gsurf(c[0] + q.x * scale * k / nr, c[1] + q.y * scale * k / nr) - Y * off for q in o] for k in range(nr, 0, -1)]
    if rim: R = [[q + Y * rim for q in R[0]]] + R
    V_, F = rings(R); V_.append(gsurf(c[0], c[1]) - Y * off); m = len(o); b_ = len(V_) - 1 - m
    cols = [colfn(q) for q in V_]
    add(V_, F + [(b_ + i, b_ + (i + 1) % m, len(V_) - 1) for i in range(m)], lambda i: cols[i], mat, HEADW)
top_c, bot_c, sheen_c = np.array(rgb('0a1226')), np.array(rgb('2468b4')), np.array(rgb('8fd8ff'))
def lens_col(q):
    t = clamp((gz + 1.0 * RE - q.z) / (2.0 * RE)); c = top_c + (bot_c - top_c) * t ** 1.4
    band = math.exp(-((q.z - gz - 0.35 * RE + 0.5 * abs(q.x) * 0.0) / (0.10 * RE)) ** 2) * 0.35   # a thin cool reflection across the top
    return tuple(c + (sheen_c - c) * band)
ENDS = {}
for s, sg in (('l', 1), ('r', -1)):
    c = EYE[s][0]; pts = [(sg * dx * RE, dz * RE) for dx, dz in LENS]
    if sg < 0: pts = pts[::-1]
    lens((c.x, gz), pts, 0.0002, lambda q: COL['navy'], 'gloss', 1.10, rim=0.006)
    lens((c.x, gz), pts, 0.0022, lens_col, 'gloss')
    ENDS[s] = (gsurf(c.x - sg * 1.05 * RE, gz + 0.62 * RE) - Y * 0.001, gsurf(c.x + sg * 1.68 * RE, gz + 0.72 * RE) - Y * 0.001)
bl, br_ = ENDS['l'][0], ENDS['r'][0]
tube([bl, gsurf(bl.x * 0.45, bl.z + 0.003) - Y * 0.003, gsurf(0, bl.z + 0.004) - Y * 0.004, gsurf(br_.x * 0.45, br_.z + 0.003) - Y * 0.003, br_], [0.0030] * 5, 0.8, COL['navy'], 'gloss', HEADW, n=8)
for s, sg in (('l', 1), ('r', -1)):                                          # arms along the side of the head into the headphones
    p0 = ENDS[s][1]; z_ = p0.z; pts = [p0]
    for t in (0.25, 0.5, 0.75, 1.0):
        y_ = p0.y + (EC.y - 0.030 - p0.y) * t
        h = BODY.ray_cast(Vector((sg * 0.5, y_, z_)), -X * sg, 0.5)[0]
        pts.append(Vector((sg * max(abs(h.x) if h else ER.x, abs(p0.x) * (1 - t)) + sg * 0.005, y_, z_ - 0.006 * t)))
    tube(pts, [0.0032, 0.0030, 0.0028, 0.0028, 0.0028], 0.7, COL['navy'], 'gloss', HEADW, n=8)

# --- headphones
for sg in (1, -1):
    h = BODY.ray_cast(Vector((sg, EC.y + 0.004, HC.z - 0.030)), -X * sg)[0] or Vector((sg * ER.x, EC.y, HC.z))
    c = Vector((sg * (ER.x + 0.004), EC.y + 0.002, HC.z - 0.028)); ax_ = X * sg
    lathe(c, ax_, [(0.046, -0.016), (0.056, 0.000), (0.058, 0.018), (0.055, 0.030), (0.050, 0.037)], COL['navy'], 'gloss', HEADW)
    lathe(c, ax_, [(0.0505, 0.0365), (0.047, 0.0410), (0.038, 0.0420), (0.036, 0.0385)], (1, 1, 1), 'glow_blue', HEADW)
    lathe(c, ax_, [(0.0365, 0.0375), (0.033, 0.0420), (0.018, 0.0460), (0.004, 0.0470)], rgb('2f6fd0'), 'gloss', HEADW)

# --- parts that follow the body's surface, seen from the front
def plate(c, pts, off, color, mat, weight, scale=1.0, n=48, rim=0.0, nr=4, surf=None):
    o = outline(pts, n); get = surf or (lambda x, z: face_at(x, z))
    R = [[get(c[0] + q.x * scale * k / nr, c[1] + q.y * scale * k / nr) - Y * off for q in o] for k in range(nr, 0, -1)]
    if rim: R = [[q + Y * rim for q in R[0]]] + R
    V_, F = rings(R); V_.append(get(c[0], c[1]) - Y * off); m = len(o); b = len(V_) - 1 - m
    add(V_, F + [(b + i, b + (i + 1) % m, len(V_) - 1) for i in range(m)], color, mat, weight)
CH = (0.0, WAIST + 0.66 * (B('neck_01').z - WAIST)); SH = [(-0.052, 0.074), (0.052, 0.074), (0.088, 0.030), (0.0, -0.084), (-0.088, 0.030)]
chest = lambda q: body_w(q, ('spine_01', 'spine_02', 'spine_03'))
# the chest is smoothed to a soft curve under the shield so it sits like one solid badge
cy = [face_at(x_, CH[1] + z_).y for x_ in (-0.06, 0, 0.06) for z_ in (-0.05, 0, 0.05)]; ymin = min(cy)
badge = lambda x, z: Vector((x, ymin + 1.6 * x * x + 0.25 * (z - CH[1]) ** 2 - 0.004, z))
plate(CH, SH, 0.0040, (1, 1, 1), 'glow_red', chest, 1.0, rim=0.018, surf=badge)
plate(CH, SH, 0.0075, COL['red'], 'gloss', chest, 0.89, rim=0.005, surf=badge)
b_, w_ = 0.0150, 0.045
plate((CH[0], CH[1] + 0.010), [(-b_, w_), (b_, w_), (b_, b_), (w_, b_), (w_, -b_), (b_, -b_), (b_, -w_), (-b_, -w_), (-b_, -b_), (-w_, -b_), (-w_, b_), (-b_, b_)], 0.0125, COL['white'], 'gloss', chest, 1.0, n=60, rim=0.006, nr=3, surf=badge)

# --- belt and buckle
def around(c, axis, n, start, up=Zx):
    u, v, w = frame(axis, up); out = []
    for i in range(n):
        d = u * math.cos(2 * math.pi * i / n) + v * math.sin(2 * math.pi * i / n)
        h = BODY.ray_cast(c + d * start, -d, start)[0]
        out.append((d, (h - c).length if h else 0.1))
    r = [q[1] for q in out]
    return [(out[i][0], (r[i - 1] + 2 * r[i] + r[(i + 1) % n]) / 4) for i in range(n)]
belt_c = Vector((0, B('pelvis').y * 0.5 + B('spine_01').y * 0.5, WAIST))
R = []
for dz, off in ((-0.027, 0.004), (-0.025, 0.011), (0.025, 0.011), (0.027, 0.004)):
    R.append([belt_c + Zx * dz + d * (r + off) for d, r in around(belt_c + Zx * dz * 0.8, Zx, 48, 0.21)])
hipw = {'pelvis': 0.55, 'spine_01': 0.45}
add(*rings(R), COL['pad'], 'toy', hipw)
bc = Vector((0, min(q.y for q in R[1]) - 0.001, WAIST)); ay = -Y
lathe(bc, ay, [(0.045, -0.012), (0.045, 0.006), (0.041, 0.011), (0.036, 0.011), (0.035, 0.008)], COL['navy2'], 'gloss', hipw, 32)
lathe(bc, ay, [(0.0355, 0.0075), (0.001, 0.0085)], rgb('1a7fe0'), 'gloss', hipw, 32)
lathe(bc, ay, [(0.0362, 0.0080), (0.0350, 0.0100), (0.0332, 0.0095), (0.0328, 0.0080)], (1, 1, 1), 'glow_blue', hipw, 32)
def slab(q, c, color, mat, weight, d0, d1):                                # an extruded outline facing the front
    V_ = [Vector((c.x + x_, c.y - d, c.z + z_)) for d in (d0, d1) for x_, z_ in q]; m = len(q)
    add(V_, [tuple(range(m, 2 * m))] + [(i, (i + 1) % m, m + (i + 1) % m, m + i) for i in range(m)], color, mat, weight)
for q in ([(-0.019, -0.016), (-0.012, -0.016), (-0.006, 0.017), (-0.013, 0.017)], [(-0.0125, 0.017), (-0.0045, 0.017), (0.0115, -0.016), (0.0035, -0.016)], [(0.0045, -0.016), (0.0115, -0.016), (0.0185, 0.017), (0.0115, 0.017)]):
    slab([(-x_, z_) for x_, z_ in q][::-1] if False else q[::-1], bc, COL['white'], 'gloss', hipw, 0.0085, 0.0125)

# --- sleeves round a limb: gauntlets and boot tops
def sleeve(b0, b1, prof, color, mat, weight, n=20, start=0.12, cap=False):
    ax_ = (b1 - b0); L = ax_.length; ax_ = ax_ / L; R = []
    for t, off in prof:
        c = b0 + ax_ * (L * t); R.append([c + d * (min(r, start * 0.98) + off) for d, r in around(c, ax_, n, start, up=Y)])
    add(*rings(R), color, mat, weight)
for s in 'lr':
    el, wr = B('lowerarm_' + s), B('hand_' + s); aw = {'lowerarm_' + s: 1.0}
    sleeve(el, wr, [(0.40, 0.002), (0.40, 0.011), (0.47, 0.013), (0.80, 0.012), (0.99, 0.016), (1.00, 0.004)], COL['navy'], 'toy', aw, start=0.085)
    sleeve(el, wr, [(0.885, 0.0135), (0.890, 0.0175), (0.915, 0.0178), (0.920, 0.0140)], COL['navy2'], 'toy', aw, start=0.085)
    sg = 1 if s == 'l' else -1; ax_ = (wr - el).normalized(); out = Vector((sg * 0.8, -0.35, 0.5)); out = (out - ax_ * out.dot(ax_)).normalized()
    q = []
    for t in (0.50, 0.60, 0.70, 0.80):
        c = el.lerp(wr, t); h = BODY.ray_cast(c + out * 0.085, -out, 0.085)[0]; q.append(c + out * (((h - c).length if h else 0.04) + 0.0125))
    tube(q, [0.0028] * 4, 0.8, (1, 1, 1), 'glow_blue', aw, n=6, up=[out] * 4)

# --- boots
GROUND = 0.0; BOOT = {}
for s, sg in (('l', 1), ('r', -1)):
    ank, ball = B('foot_' + s), B('ball_' + s); fwd = (ball - ank); fwd.z = 0; fwd.normalize(); fwd = (fwd * 0.5 + Vector((0.10 * sg, -1, 0)).normalized() * 0.5).normalized(); sd = Zx.cross(fwd)
    o = Vector((ank.x, ank.y, 0)); heel, toe = -0.094, 0.222; BOOT[s] = (o, fwd, heel, toe)
    cut = fwd.dot(ball - o)
    def bw(q, s=s, o=o, fwd=fwd, cut=cut):
        k = smooth01((fwd.dot(q - o) - cut + 0.035) / 0.07); return {'foot_' + s: 1 - k, 'ball_' + s: k} if k > 0 else {'foot_' + s: 1.0}
    def shape(z0, z1, grow_, top):
        R = []; n, m = 24, 15
        for j in range(m):
            u = j / (m - 1); e = math.sin(math.pi * clamp(u, 0.0, 1.0)) ** 0.42 if 0 < u < 1 else 0.0
            wv = (0.047 + 0.018 * smooth01((u - 0.15) / 0.5)) * max(e, 0.02) + grow_ * (e > 0)
            hv = top(u) if top else z1
            c = o + fwd * (heel - grow_ + (toe - heel + 2 * grow_) * u)
            ring = []
            for i in range(n):
                t = 2 * math.pi * i / n; cx, cz = math.cos(t), math.sin(t)
                px_ = abs(cx) ** 0.75 * (1 if cx > 0 else -1) * wv; pz = z0 + (hv - z0) * (0.5 + 0.5 * abs(cz) ** 0.7 * (1 if cz > 0 else -1)) if e > 0 else z0 + (hv - z0) * 0.4
                ring.append(c + sd * px_ + Zx * pz)
            R.append(ring)
        return rings(R, cap0=True, cap1=True)
    topf = lambda u: 0.126 - 0.018 * smooth01((u - 0.30) / 0.25) - 0.026 * smooth01((u - 0.55) / 0.35) - 0.018 * smooth01((u - 0.85) / 0.15)
    add(*shape(0.018, 0, 0.0, topf), COL['suit'], 'toy', bw)
    add(*shape(0.010, 0.030, 0.0055, None), COL['white'], 'toy', bw)
    add(*shape(0.0, 0.013, 0.0035, None), COL['navy'], 'toy', bw)
    kn = B('calf_' + s); cw = {'calf_' + s: 1.0}; fw = lambda q, s=s, z_=ank.z: (lambda k: {'calf_' + s: k, 'foot_' + s: 1 - k})(smooth01((q.z - z_ + 0.015) / 0.05))
    sleeve(kn, ank, [(0.79, 0.003), (0.79, 0.016), (0.85, 0.020), (0.93, 0.019), (0.96, 0.006)], COL['suit'], 'toy', cw, start=0.095)
    sleeve(kn, ank - Zx * 0.03, [(0.86, 0.008), (0.94, 0.011), (1.04, 0.016)], COL['suit'], 'toy', fw, start=0.095)

# --- mantle round the shoulders and the cape
NK = Vector((0, B('neck_01').y, B('neck_01').z))
MANT = {'spine_03': 1.0}
def drop(x, y, off):
    h = TRUNK.ray_cast(Vector((x, y, B('neck_01').z + 0.30)), -Zx, 0.48)[0]          # only the shoulders and the top of the chest
    if y > NK.y and (h is None or h.z < NK.z - 0.17): h = Vector((x, y, NK.z - 0.03 - 0.4 * abs(x)))    # behind: never dip into a gap
    if h is None or h.z < NK.z - 0.17:                                                   # in front of the chest: follow its slope
        h = TRUNK.ray_cast(Vector((x, y - 0.4, NK.z - 0.09)), Y, 0.6)[0]
        return Vector((x, min(y, (h.y if h else y) - 0.006), NK.z - 0.05 - 0.9 * max(0, -(y - NK.y)) + off))
    return Vector((x, y, h.z + off))
def mant_w(q):
    k = clamp((abs(q.x) - 0.09) / 0.10) * 0.55; s = 'l' if q.x > 0 else 'r'
    return {'spine_03': 1 - k, 'clavicle_' + s: k} if k > 0 else MANT
nM, rows = 48, 10; M_ = []
shw = B('upperarm_l').x
for j in range(rows):
    ring = []; t = j / (rows - 1)
    for i in range(nM):
        f = 2 * math.pi * i / nM; front = clamp(math.cos(f)); back = clamp(-math.cos(f)); side = abs(math.sin(f))
        rx = (0.062 + (shw * 1.17 - 0.062) * t) * (1 - 0.30 * front ** 2 * t); ry = 0.062 + (0.060 + 0.042 * back - 0.040 * front) * t
        x_, y_ = NK.x + math.sin(f) * rx, NK.y - math.cos(f) * ry + 0.004
        q = drop(x_, y_, 0.013 + 0.014 * math.sin(math.pi * t) + 0.010 * back * t)
        zc = NK.z + 0.026 + 0.030 * back - 0.062 * front ** 4 - 0.35 * 0.05 * t                     # the collar stands round the neck, open in a V
        k = smooth01(t / 0.30); q.z = zc * (1 - k) + q.z * k
        q.z += (0.0030 * math.sin(t * 17 + 1.6 * math.cos(2 * f)) + 0.0012 * math.sin(t * 31 + 3 * f)) * smooth01(t * 3) * (0.35 + 0.65 * side)   # soft folds across the shoulders
        ring.append(q)
    M_.append(ring)
under = [[q - Zx * 0.030 + (Vector((NK.x, NK.y, q.z)) - q) * 0.03 for q in M_[-1]]]
def mc(i):
    j, k = divmod(i, nM); t = j / (rows - 1); return tuple(np.array(COL['cape']) * (0.82 + 0.20 * (0.5 + 0.5 * math.sin(t * 17 + 1.6 * math.cos(4 * math.pi * k / nM)))))
add(*rings(M_ + under), mc, 'cape', mant_w)
HEM, SEG = 0.40, 4
nu, nv = 33, 22; capeTop = M_[-1]
def back_y(x, z): h = TRUNK.ray_cast(Vector((x, 1, z)), -Y)[0]; return h.y if h else NK.y + 0.05
ztop = M_[-1][nM // 2].z - 0.006
def mant_edge(f):
    """the collar's outer edge at angle f (0 front, pi back), a little under it"""
    g = (f / (2 * math.pi) % 1) * nM; i = int(g) % nM; k = g - int(g)
    q = M_[-1][i].lerp(M_[-1][(i + 1) % nM], k); return q + (Vector((NK.x, NK.y, q.z)) - q) * 0.04 - Zx * 0.008
def cape_pt(u, t):
    """u -1..1 across, t 0..1 from the shoulders to the hem. The top edge is sewn under the collar's edge."""
    q = cape_body(u, t)
    return q + (mant_edge(math.pi - u * math.radians(72)) - cape_body(u, 0)) * (1 - smooth01(t / 0.32))
def cape_body(u, t):
    wide = shw * (1.10 + 0.62 * t ** 0.9); x_ = u * wide; z_ = ztop + (HEM - ztop) * t - 0.030 * (1 - t) * u * u + 0.030 * t * math.cos(u * 2.2)
    body_y = back_y(clamp(x_, -0.13, 0.13), max(z_, WAIST - 0.02)) if t < 0.62 else back_y(clamp(x_ * 0.6, -0.10, 0.10), WAIST - 0.02)
    y_ = max(body_y, NK.y + 0.070) + 0.014 + 0.016 * min(1, t * 6) + 0.235 * t ** 1.5
    y_ -= (0.085 + 0.02 * t) * abs(u) ** 3 * (1 - 0.35 * t)                                              # the sides come forward round the arms
    y_ += (0.006 + 0.034 * t) * math.cos(u * 10.2 + 0.5 * math.sin(3 * t)) * (0.35 + 0.65 * min(1, t * 2)); x_ += 0.010 * t * math.sin(u * 10.2)
    return Vector((x_, y_, z_))
CAPE = {}
for k, u in (('l', 0.72), ('c', 0.0), ('r', -0.72)):
    for j in range(SEG):
        top_, bot = cape_pt(u, j / SEG), cape_pt(u, (j + 1) / SEG)
        n_ = f'cape_{k}_{j + 1}'; BONE[n_] = [top_, bot]; CAPE[n_] = 'spine_03' if j == 0 else f'cape_{k}_{j}'
def cape_w(u, t):
    h = {'l': clamp(u / 0.72), 'r': clamp(-u / 0.72)}; h['c'] = 1 - h['l'] - h['r']; f = t * SEG - 0.5; j = int(math.floor(f)); g_ = smooth01(f - j); out = {}
    for k, w in h.items():
        if w <= 0: continue
        for jj, ww in ((j, 1 - g_), (j + 1, g_)):
            b = 'spine_03' if jj < 0 else f'cape_{k}_{min(jj, SEG - 1) + 1}'
            if w * ww > 0.004: out[b] = out.get(b, 0) + w * ww
    return out
grid = [(u, t) for t in (j / (nv - 1) for j in range(nv)) for u in (2 * i / (nu - 1) - 1 for i in range(nu))]
pts = [cape_pt(u, t) for u, t in grid]
for thick, col_ in ((0.0, 'cape'), (-0.006, 'cape_in')):                     # an outside and a darker lining
    o = len(VERTS)
    for q, (u, t) in zip(pts, grid): VERTS.append(q + Y * thick); VW.append(cape_w(u, t))
    for j in range(nv - 1):
        for i in range(nu - 1):
            f = [j * nu + i, j * nu + i + 1, (j + 1) * nu + i + 1, (j + 1) * nu + i]
            shade = [tuple(np.array(COL[col_]) * (0.80 + 0.24 * (0.5 + 0.5 * math.cos(grid[k][0] * 10.2 + 0.5 * math.sin(3 * grid[k][1]))))) for k in f]
            if col_ == 'cape': f, shade = f[::-1], shade[::-1]
            POLYS.append(([o + k for k in f], shade, MATS.index('cape'), None))

# ================================================================ mesh, materials
me = bpy.data.meshes.new('navi')
me.from_pydata([tuple(q) for q in VERTS], [], [f for f, *_ in POLYS]); me.update()
ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); uvl = me.uv_layers.new(name='UVMap')
for poly, (f, cs, m, uvs) in zip(me.polygons, POLYS):
    poly.material_index = m; poly.use_smooth = True
    for k, li in enumerate(poly.loop_indices):
        ca.data[li].color = (*cs[k], 1.0); uvl.data[li].uv = uvs[k] if uvs else (0.0, 0.0)
obj = bpy.data.objects.new('navi', me); bpy.context.scene.collection.objects.link(obj)
ic, ie = image('suit', tex_col), image('suit_glow', tex_em, a.tex // 2)
for name in MATS:
    m = bpy.data.materials.new('navi_' + name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; m.use_backface_culling = name != 'cape'
    b.inputs['Roughness'].default_value = {'gloss': 0.2, 'cape': 0.72, 'hair': 0.42, 'toy': 0.42}.get(name, 0.46)
    if name == 'body':
        t1, t2 = nt.nodes.new('ShaderNodeTexImage'), nt.nodes.new('ShaderNodeTexImage'); t1.image, t2.image = ic, ie
        nt.links.new(t1.outputs['Color'], b.inputs['Base Color']); nt.links.new(t2.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 1.6
    elif name.startswith('glow'):
        c = COL['glow'] if name == 'glow_blue' else COL['redglow']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = 2.0 if name == 'glow_blue' else 1.3
    else:
        v = nt.nodes.new('ShaderNodeVertexColor'); v.layer_name = 'Col'; nt.links.new(v.outputs['Color'], b.inputs['Base Color'])
    me.materials.append(m)
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'navi_anim.py')).read())
