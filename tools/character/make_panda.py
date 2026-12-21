#!/usr/bin/env python3
"""Dr Panda, the NaviSpace guide: a toy-style panda doctor as a rigged, walking 3D character.

    python -I tools/character/make_panda.py -- --out public/models/panda.glb [--previews DIR] [--samples 12]
                                                              (needs the `bpy` module: pip install bpy==5.3.1)

Everything is made here in code, from smooth round shapes, like a vinyl toy (no outside data):
  1. panda: head, muzzle, nose, ears, painted eye patches, glossy eyes, blush, black paws and feet with pads
  2. doctor: white coat (open collar, lapels, buttons, pockets, back belt) over blue scrubs, a stethoscope
  3. rig: a small game skeleton with the same bone names as the earlier guides; Walk (feet solved onto the floor)
     and Idle. The app plays them (src/three/cinematic/Human.jsx).
Forward is -Y in Blender (+Z in glTF), sizes in metres, 1.66 m tall to the tips of the ears.
"""
import argparse, math, os, sys
import bpy
from mathutils import Quaternion, Vector

p = argparse.ArgumentParser()
p.add_argument('--out', default='')
p.add_argument('--previews', default='')
p.add_argument('--samples', type=int, default=12)
a = p.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])

for o_ in list(bpy.data.objects): bpy.data.objects.remove(o_, do_unlink=True)      # Blender's default cube, light, camera
X, Y, Zx = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
clamp = lambda v, lo=0.0, hi=1.0: max(lo, min(hi, v))
smooth01 = lambda t: (lambda k: k * k * (3 - 2 * k))(clamp(t))
def lin(c): return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)
def rgb(h): return lin(tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)))
COL = {
    'fur': rgb('f7f4ee'), 'black': rgb('24242b'), 'pad': rgb('5a4a52'), 'blush': rgb('f3a3a6'), 'inner_ear': rgb('3a3a44'),
    'eye_white': rgb('ffffff'), 'iris': rgb('3b2a22'), 'pupil': rgb('0c0b0d'), 'nose': rgb('17171c'), 'mouth': rgb('2a2228'),
    'coat': rgb('f1f5fa'), 'coat_line': rgb('aebbcc'), 'button': rgb('dfe6ee'), 'scrubs': rgb('2f7fd0'), 'scrubs_dk': rgb('2668ad'),
    'tube': rgb('243049'), 'metal': rgb('c9d1db'), 'red': rgb('e0313b'), 'pen': rgb('2a6fd6'),
}
MATS = ['toy', 'gloss', 'cloth', 'metal']

# ================================================================ rig (rest pose)
BONE, PARENT = {}, {}
def bone(n, h, t, par=None): BONE[n] = [Vector(h), Vector(t)]; PARENT[n] = par
bone('pelvis', (0, 0, 0.50), (0, 0, 0.62)); bone('spine_01', (0, 0, 0.62), (0, 0, 0.76), 'pelvis')
bone('spine_02', (0, 0, 0.76), (0, 0, 0.90), 'spine_01'); bone('spine_03', (0, 0, 0.90), (0, 0, 1.04), 'spine_02')
bone('neck_01', (0, 0, 1.04), (0, 0, 1.12), 'spine_03'); bone('head', (0, 0, 1.12), (0, 0, 1.50), 'neck_01')
for s, g in (('l', 1), ('r', -1)):
    bone('clavicle_' + s, (0.05 * g, 0, 1.0), (0.22 * g, 0, 1.0), 'spine_03')
    bone('upperarm_' + s, (0.245 * g, 0, 0.985), (0.350 * g, -0.01, 0.80), 'clavicle_' + s)
    bone('lowerarm_' + s, (0.350 * g, -0.01, 0.80), (0.385 * g, -0.05, 0.64), 'upperarm_' + s)
    bone('hand_' + s, (0.385 * g, -0.05, 0.64), (0.395 * g, -0.06, 0.54), 'lowerarm_' + s)
    bone('thigh_' + s, (0.12 * g, 0, 0.52), (0.12 * g, 0, 0.29), 'pelvis')
    bone('calf_' + s, (0.12 * g, 0, 0.29), (0.12 * g, 0.01, 0.095), 'thigh_' + s)
    bone('foot_' + s, (0.12 * g, 0.01, 0.095), (0.12 * g, -0.085, 0.04), 'calf_' + s)
    bone('ball_' + s, (0.12 * g, -0.085, 0.04), (0.12 * g, -0.16, 0.04), 'foot_' + s)
B = lambda n: BONE[n][0]

# ================================================================ geometry helpers
VERTS, VW, POLYS = [], [], []          # positions, {bone: weight}, (indices, colours per corner, material)
def add(verts, polys, color, mat, weight):
    o = len(VERTS)
    for q in verts: q = Vector(q); VERTS.append(q); VW.append(weight(q) if callable(weight) else weight)
    for f in polys: POLYS.append(([o + i for i in f], [color(i) if callable(color) else color for i in f], MATS.index(mat)))
def rings(R, closed=True, cap0=False, cap1=False):
    n = len(R[0]); V_ = [q for r in R for q in r]; F = []
    for j in range(len(R) - 1):
        for i in range(n if closed else n - 1):
            k = (i + 1) % n; F.append((j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i))
    if cap0: V_.append(sum(R[0], Vector()) / n); F += [(len(V_) - 1, (i + 1) % n, i) for i in range(n)]
    if cap1:
        V_.append(sum(R[-1], Vector()) / n); b = (len(R) - 1) * n; F += [(len(V_) - 1, b + i, b + (i + 1) % n) for i in range(n)]
    return V_, F
def frame(axis):
    w = Vector(axis).normalized(); u = (Zx if abs(w.z) < 0.9 else X).cross(w).normalized(); return u, w.cross(u), w

class Ell:
    """an ellipsoid: centre, radii, optional rotation about Y (tilt) and Z"""
    def __init__(s, c, r, tilt=0.0, turn=0.0):
        s.c, s.r = Vector(c), Vector(r)
        s.m = (Quaternion(Zx, turn) @ Quaternion(Y, tilt)).to_matrix(); s.mi = s.m.inverted()
    def pt(s, th, ph):        # th: around Z from -Y (front), ph: -90..90 latitude, radians
        d = Vector((math.sin(th) * math.cos(ph), -math.cos(th) * math.cos(ph), math.sin(ph)))
        return s.c + s.m @ Vector((d.x * s.r.x, d.y * s.r.y, d.z * s.r.z))
    def normal(s, q):
        l = s.mi @ (q - s.c); return (s.m @ Vector((l.x / s.r.x ** 2, l.y / s.r.y ** 2, l.z / s.r.z ** 2))).normalized()
    def hit(s, o, d):         # first hit of a ray, or None
        o_, d_ = s.mi @ (Vector(o) - s.c), s.mi @ Vector(d)
        o_ = Vector((o_.x / s.r.x, o_.y / s.r.y, o_.z / s.r.z)); d_ = Vector((d_.x / s.r.x, d_.y / s.r.y, d_.z / s.r.z))
        A, Bq, C = d_.dot(d_), 2 * o_.dot(d_), o_.dot(o_) - 1; disc = Bq * Bq - 4 * A * C
        if disc < 0: return None
        return Vector(o) + Vector(d) * ((-Bq - math.sqrt(disc)) / (2 * A))
    def mesh(s, color, mat, weight, nu=56, nv=34, floor=None):
        R = []
        for j in range(1, nv):
            ph = -math.pi / 2 + math.pi * j / nv; ring = []
            for i in range(nu):
                q = s.pt(2 * math.pi * i / nu, ph)
                if floor is not None: q.z = max(q.z, floor)
                ring.append(q)
            R.append(ring)
        bot, top = s.pt(0, -math.pi / 2), s.pt(0, math.pi / 2)
        if floor is not None: bot.z = max(bot.z, floor)
        V_, F = rings(R); n = nu; m = len(V_)
        V_ += [bot, top]; F += [(m, (i + 1) % n, i) for i in range(n)] + [(m + 1, (len(R) - 1) * n + i, (len(R) - 1) * n + (i + 1) % n) for i in range(n)]
        add(V_, F, color, mat, weight)

def decal(E, cx, cz, rx, rz, off, color, mat, weight, rot=0.0, shape=None, bulge=0.0, n=40, nr=6):
    """a painted shape on an ellipsoid, seen from the front: rings of an outline laid on the surface, raised by off"""
    def at(f, t):
        k = shape(t) if shape else 1.0
        x_, z_ = rx * f * k * math.cos(t), rz * f * k * math.sin(t)
        x2, z2 = x_ * math.cos(rot) - z_ * math.sin(rot), x_ * math.sin(rot) + z_ * math.cos(rot)
        h = E.hit(Vector((cx + x2, -2.0, cz + z2)), Y)
        return h + E.normal(h) * (off + bulge * (1 - f * f))
    R = [[at(k / nr, 2 * math.pi * i / n) for i in range(n)] for k in range(nr, 0, -1)]
    V_, F = rings(R); V_.append(at(0, 0)); m = len(V_) - 1 - n
    add(V_, F + [(m + i, m + (i + 1) % n, len(V_) - 1) for i in range(n)], color, mat, weight)

def tube(pts, rad, color, mat, weight, n=10, caps=True):
    R = []
    for k, q in enumerate(pts):
        d = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized(); u, v, _ = frame(d)
        r = rad[k] if isinstance(rad, (list, tuple)) else rad
        R.append([q + (u * math.cos(t) + v * math.sin(t)) * r for t in (2 * math.pi * i / n for i in range(n))])
    add(*rings(R, cap0=caps, cap1=caps), color, mat, weight)
def spline(K, n):
    """Catmull-Rom points through knots K (open)"""
    out = []
    for k in range(n):
        f = k / (n - 1) * (len(K) - 1); i = min(int(f), len(K) - 2); t = f - i
        p0, p1, p2, p3 = K[max(i - 1, 0)], K[i], K[i + 1], K[min(i + 2, len(K) - 1)]
        out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    return out

HEADW = {'head': 1.0}
def spine_w(q):
    """torso and coat: the spine by height, the pelvis below; the coat's skirt follows the legs a little"""
    K = [('pelvis', 0.56), ('spine_01', 0.69), ('spine_02', 0.83), ('spine_03', 0.97)]
    z = q.z; out = {}
    if z <= K[0][1]: out = {'pelvis': 1.0}
    elif z >= K[-1][1]: out = {'spine_03': 1.0}
    else:
        for (b0, z0), (b1, z1) in zip(K, K[1:]):
            if z0 <= z <= z1: t = smooth01((z - z0) / (z1 - z0)); out = {b0: 1 - t, b1: t}
    leg = 0.42 * smooth01((0.60 - z) / 0.16) * clamp(abs(q.x) / 0.20)
    if leg > 0:
        out = {b: w * (1 - leg) for b, w in out.items()}; out['thigh_' + ('l' if q.x > 0 else 'r')] = leg
    return out
def chain_w(b0, b1, joint, q, axis, span=0.05):
    t = smooth01(((q - joint).dot(axis) + span) / (2 * span)); return {b0: 1 - t, b1: t} if 0 < t < 1 else ({b0: 1.0} if t <= 0 else {b1: 1.0})

# ================================================================ 1. panda
HEAD = Ell((0, 0, 1.335), (0.305, 0.268, 0.268))
HEAD.mesh(COL['fur'], 'toy', HEADW, 80, 50)
MUZ = Ell((0, -0.192, 1.262), (0.118, 0.092, 0.080))
MUZ.mesh(COL['fur'], 'toy', HEADW, 48, 30)
Ell((0, -0.278, 1.296), (0.041, 0.026, 0.028)).mesh(COL['nose'], 'gloss', HEADW, 32, 18)                       # nose
for s, g in (('l', 1), ('r', -1)):
    ear = Ell((0.215 * g, 0.03, 1.555), (0.092, 0.050, 0.088), tilt=-0.35 * g)
    ear.mesh(COL['black'], 'toy', HEADW, 36, 22)
    # eye patch: a tilted teardrop, wider towards the outer, lower side
    decal(HEAD, 0.112 * g, 1.345, 0.068, 0.088, 0.0022, COL['black'], 'toy', HEADW, rot=0.50 * g,
          shape=lambda t: 1 + 0.20 * max(0.0, -math.sin(t)))
    ex, ez = 0.104 * g, 1.358                                                                                   # the eye itself
    decal(HEAD, ex, ez, 0.040, 0.046, 0.0045, COL['eye_white'], 'gloss', HEADW, bulge=0.003)
    decal(HEAD, ex - 0.004 * g, ez - 0.004, 0.031, 0.036, 0.0080, COL['iris'], 'gloss', HEADW, bulge=0.004)
    decal(HEAD, ex - 0.005 * g, ez - 0.005, 0.017, 0.020, 0.0118, COL['pupil'], 'gloss', HEADW, bulge=0.003)
    decal(HEAD, ex + 0.010 * g, ez + 0.014, 0.0095, 0.0105, 0.0150, COL['eye_white'], 'gloss', HEADW, n=20, nr=2)
    decal(HEAD, ex - 0.012 * g, ez - 0.016, 0.0045, 0.0045, 0.0150, COL['eye_white'], 'gloss', HEADW, n=14, nr=2)
    decal(HEAD, 0.185 * g, 1.262, 0.036, 0.022, 0.0020, COL['blush'], 'toy', HEADW, n=28, nr=3)                # blush
# mouth: from under the nose, a small smile
def on_muz(x, z, off=0.0025):
    h = MUZ.hit(Vector((x, -1, z)), Y); return h + MUZ.normal(h) * off
tube([on_muz(0, 1.271), on_muz(0, 1.258)], 0.0035, COL['mouth'], 'toy', HEADW, n=8)
tube(spline([on_muz(-0.036, 1.262), on_muz(-0.026, 1.251), on_muz(-0.013, 1.248), on_muz(0, 1.256), on_muz(0.013, 1.248), on_muz(0.026, 1.251), on_muz(0.036, 1.262)], 24),
     0.0034, COL['mouth'], 'toy', HEADW, n=8)

# torso (blue scrubs), round shoulders; it is mostly under the coat
PROF = [(0.47, 0.17), (0.52, 0.235), (0.60, 0.265), (0.72, 0.280), (0.84, 0.280), (0.94, 0.272), (1.00, 0.256), (1.05, 0.222), (1.09, 0.172), (1.12, 0.11)]
def prof(z, P=PROF):
    if z <= P[0][0]: return P[0][1]
    for (z0, r0), (z1, r1) in zip(P, P[1:]):
        if z <= z1: t = (z - z0) / (z1 - z0); t = t * t * (3 - 2 * t); return r0 + (r1 - r0) * t
    return P[-1][1]
def sect(z, r, th, ky=0.80, belly=0.0):
    return Vector((math.sin(th) * r, -math.cos(th) * r * ky - belly, z))
NU = 64
ZS = [0.47 + (1.12 - 0.47) * j / 30 for j in range(31)]
R = [[sect(z, prof(z), 2 * math.pi * i / NU, belly=0.02 * math.exp(-((z - 0.72) / 0.15) ** 2) * max(0, math.cos(2 * math.pi * i / NU))) for i in range(NU)] for z in ZS]
add(*rings(R, cap0=True, cap1=True), COL['scrubs'], 'cloth', spine_w)

# legs: scrub trousers, black feet with pads
for s, g in (('l', 1), ('r', -1)):
    hip, kn, an = B('thigh_' + s), B('calf_' + s), B('foot_' + s)
    K = [hip + Zx * 0.05, kn, an + Zx * 0.012]; pts = spline(K, 14); rad = [0.098 - 0.012 * k / 13 + 0.008 * smooth01((k - 10) / 3) for k in range(14)]
    R = []
    for k, q in enumerate(pts):
        R.append([q + (X * math.cos(t) + Y * math.sin(t)) * rad[k] for t in (2 * math.pi * i / 28 for i in range(28))])
    add(*rings(R, cap0=True, cap1=True), lambda i, s=s: COL['scrubs'] if (i // 28) < 12 else COL['scrubs_dk'], 'cloth',
        lambda q, s=s, kn=kn: chain_w('thigh_' + s, 'calf_' + s, kn, q, -Zx, 0.06))
    foot = Ell((0.12 * g, -0.045, 0.058), (0.078, 0.125, 0.066))
    def fw(q, s=s):
        t = smooth01((-q.y - 0.055) / 0.05); return {'foot_' + s: 1 - t, 'ball_' + s: t} if t > 0 else {'foot_' + s: 1.0}
    foot.mesh(COL['black'], 'toy', fw, 40, 26, floor=0.004)
    for cx, cy, rx_, ry_ in ((0.0, -0.030, 0.042, 0.050), (-0.040, -0.115, 0.014, 0.016), (-0.013, -0.132, 0.014, 0.016), (0.014, -0.132, 0.014, 0.016), (0.041, -0.115, 0.014, 0.016)):
        c = Vector((0.12 * g + cx * g, cy, 0.0028)); ring = [c + Vector((rx_ * math.cos(t), ry_ * math.sin(t), 0)) for t in (2 * math.pi * i / 18 for i in range(18))]
        add(ring + [c], [(18, (i + 1) % 18, i) for i in range(18)], COL['pad'], 'toy', fw)

# ================================================================ 2. doctor's coat
HEM = 0.40
def coat_r(z):
    return (prof(max(z, 0.74)) + 0.020) + max(0, 0.74 - z) * 0.16
def vopen(z):                      # half-angle of the open collar at height z
    return math.radians(40) * smooth01((z - 0.84) / 0.24)
CZ = [HEM + (1.115 - HEM) * j / 40 for j in range(41)]
NC = 96
CG = [[sect(z, coat_r(z), 2 * math.pi * i / NC, 0.82) + Vector((0, 0.0, 0.004 * math.sin(2 * math.pi * i / NC * 6) * smooth01((0.60 - z) / 0.2))) for i in range(NC)] for z in CZ]
def ang(i): a_ = 2 * math.pi * i / NC; return a_ if a_ <= math.pi else a_ - 2 * math.pi
F = []
for j in range(len(CZ) - 1):
    for i in range(NC):
        k = (i + 1) % NC
        if abs(ang(i)) < vopen(CZ[j + 1]) or abs(ang(k)) < vopen(CZ[j + 1]): continue
        F.append((j * NC + i, j * NC + k, (j + 1) * NC + k, (j + 1) * NC + i))
add([q for r in CG for q in r], F, COL['coat'], 'cloth', spine_w)
# the open collar's edges: lapels lying on the coat, and a standing collar round the back
for g in (1, -1):
    pts = []
    for j in range(len(CZ)):
        z = CZ[j]; v = vopen(z)
        if v <= 0.001: continue
        pts.append(sect(z, coat_r(z) + 0.004, g * (v + 0.06)))
    lap = []
    for q in pts:
        th = math.atan2(q.x, -q.y / 0.82); r = coat_r(q.z) + 0.005; lap.append([sect(q.z, r, th - g * 0.07), sect(q.z, r + 0.003, th), sect(q.z, r, th + g * 0.13)])
    V_, F_ = [], []
    for j, row in enumerate(lap):
        V_ += row
        if j: F_ += [((j - 1) * 3 + i, (j - 1) * 3 + i + 1, j * 3 + i + 1, j * 3 + i) if g > 0 else ((j - 1) * 3 + i, j * 3 + i, j * 3 + i + 1, (j - 1) * 3 + i + 1) for i in range(2)]
    add(V_, F_, lambda i: COL['coat'] if i % 3 else COL['coat_line'], 'cloth', spine_w)
CR = []
for z, dr in ((1.085, 0.0), (1.150, 0.006), (1.163, 0.0)):
    ring = []
    for i in range(NC + 1):
        th = math.radians(56) + (2 * math.pi - math.radians(112)) * i / NC
        ring.append(sect(z, 0.168 + dr + 0.02 * (z - 1.085), th, 0.84))
    CR.append(ring)
add(*rings(CR, closed=False), COL['coat'], 'cloth', {'spine_03': 0.7, 'neck_01': 0.3})
# hem and front edge, buttons, pockets, back belt
tube([sect(HEM + 0.003, coat_r(HEM) + 0.002, 2 * math.pi * i / 72) for i in range(73)], 0.0055, COL['coat'], 'cloth', spine_w, n=8, caps=False)
tube([sect(z, coat_r(z) + 0.003, 0.0) for z in [HEM + 0.003 + (0.845 - HEM) * k / 16 for k in range(17)]], 0.0026, COL['coat_line'], 'cloth', spine_w, n=6)
for z in (0.80, 0.68, 0.56):
    c = sect(z, coat_r(z) + 0.004, math.radians(-4))
    add(*rings([[c + (X * math.cos(t) + Zx * math.sin(t)) * 0.0125 for t in (2 * math.pi * i / 16 for i in range(16))],
                 [c - Y * 0.005 + (X * math.cos(t) + Zx * math.sin(t)) * 0.0095 for t in (2 * math.pi * i / 16 for i in range(16))]], cap1=True), COL['button'], 'gloss', spine_w)
def patch(th0, th1, z0, z1, off, color, mat, n=10):
    R = [[sect(z0 + (z1 - z0) * k / 4, coat_r(z0 + (z1 - z0) * k / 4) + off, th0 + (th1 - th0) * i / n) for i in range(n + 1)] for k in range(5)]
    add(*rings(R, closed=False), color, mat, spine_w)
for g in (1, -1):                                                         # hip pockets, with a line at the top
    patch(g * math.radians(42), g * math.radians(78), 0.47, 0.60, 0.006, COL['coat'], 'cloth')
    tube([sect(0.603, coat_r(0.603) + 0.008, g * math.radians(42 + 36 * k / 8)) for k in range(9)], 0.0028, COL['coat_line'], 'cloth', spine_w, n=6)
patch(math.radians(44), math.radians(70), 0.80, 0.88, 0.006, COL['coat'], 'cloth')                       # chest pocket, his left, with a pen
tube([sect(0.883, coat_r(0.883) + 0.008, math.radians(44 + 26 * k / 6)) for k in range(7)], 0.0026, COL['coat_line'], 'cloth', spine_w, n=6)
pc = sect(0.88, coat_r(0.88) + 0.011, math.radians(52)); tube([pc - Zx * 0.03, pc + Zx * 0.035], 0.0062, COL['pen'], 'gloss', spine_w)
tube([pc + Zx * 0.012 - Y * 0.0068, pc + Zx * 0.034 - Y * 0.0068], 0.0022, COL['metal'], 'metal', spine_w, n=6)
# badge, his right: a white card with a red cross
bc = (math.radians(-58), 0.865)
patch(bc[0] - math.radians(9), bc[0] + math.radians(9), bc[1] - 0.035, bc[1] + 0.035, 0.007, COL['eye_white'], 'gloss')
patch(bc[0] - math.radians(2.2), bc[0] + math.radians(2.2), bc[1] - 0.022, bc[1] + 0.022, 0.0085, COL['red'], 'toy', 4)
patch(bc[0] - math.radians(6.5), bc[0] + math.radians(6.5), bc[1] - 0.0075, bc[1] + 0.0075, 0.0086, COL['red'], 'toy', 6)
patch(math.pi - math.radians(30), math.pi + math.radians(30), 0.665, 0.715, 0.006, COL['coat'], 'cloth', 16)   # back belt
for g in (1, -1):
    c = sect(0.69, coat_r(0.69) + 0.009, math.pi + g * math.radians(24))
    add(*rings([[c + (X * math.cos(t) + Zx * math.sin(t)) * 0.010 for t in (2 * math.pi * i / 14 for i in range(14))],
                 [c + Y * 0.004 + (X * math.cos(t) + Zx * math.sin(t)) * 0.0075 for t in (2 * math.pi * i / 14 for i in range(14))]], cap1=True), COL['button'], 'gloss', spine_w)
tube([sect(z, coat_r(z) + 0.003, math.pi) for z in [HEM + 0.003 + (1.06 - HEM) * k / 16 for k in range(17)]], 0.0022, COL['coat_line'], 'cloth', spine_w, n=6)

# sleeves (coat) and black paws
for s, g in (('l', 1), ('r', -1)):
    sh, el, wr, hd = B('upperarm_' + s), B('lowerarm_' + s), B('hand_' + s), BONE['hand_' + s][1]
    pts = spline([sh + Vector((-0.045 * g, 0, 0.022)), sh, el, wr - (wr - el).normalized() * 0.01], 18)
    rad = [0.082 - 0.012 * k / 17 for k in range(18)]
    aw = lambda q, s=s, el=el: chain_w('upperarm_' + s, 'lowerarm_' + s, el, q, (B('hand_' + s) - el).normalized(), 0.05)
    tube(pts, rad, COL['coat'], 'cloth', aw, n=26)
    tube([wr - (wr - el).normalized() * 0.035, wr - (wr - el).normalized() * 0.005], [0.0745, 0.0745], COL['coat'], 'cloth', {'lowerarm_' + s: 1.0}, n=26)  # cuff
    paw = Ell(wr.lerp(hd, 0.45) + Vector((0, -0.005, 0)), (0.068, 0.062, 0.076), tilt=-0.15 * g)
    paw.mesh(COL['black'], 'toy', {'hand_' + s: 1.0}, 36, 22)

# ================================================================ stethoscope
NK = 1.105
def neck_pt(th, z=NK, r=0.178): return sect(z, r, th, 0.86)
ring_pts = [neck_pt(math.radians(a_)) for a_ in range(42, 319, 12)]
L = [sect(0.93, coat_r(0.93) + 0.012, math.radians(-22)), sect(1.02, coat_r(1.02) + 0.012, math.radians(-30))] + ring_pts[::-1] + [sect(1.02, coat_r(1.02) + 0.012, math.radians(31)), sect(0.95, coat_r(0.95) + 0.014, math.radians(27)), sect(0.885, coat_r(0.885) + 0.016, math.radians(22))]
# (left of the list is his right side: the earpieces end; right of the list: the chest piece)
P_ = spline(L, 60)
tube(P_, 0.0072, COL['tube'], 'toy', spine_w, n=10)
cp = P_[-1] - Zx * 0.022; nrm = (P_[-1] - Vector((0, 0, P_[-1].z))).normalized()
u, v, w = frame(nrm)
for r_, d0, col_ in ((0.026, 0.0, 'metal'), (0.021, 0.006, 'metal'), (0.019, 0.0085, 'tube')):
    c = cp + w * d0
    add(*rings([[c + (u * math.cos(t) + v * math.sin(t)) * r_ for t in (2 * math.pi * i / 22 for i in range(22))],
                [c + w * 0.006 + (u * math.cos(t) + v * math.sin(t)) * r_ for t in (2 * math.pi * i / 22 for i in range(22))]], cap0=True, cap1=True),
        COL[col_], 'metal' if col_ == 'metal' else 'gloss', spine_w)
tube([P_[-1], cp + w * 0.004], 0.006, COL['tube'], 'toy', spine_w, n=8)
e0 = P_[0]
for g in (1, -1):                                                                                          # earpieces
    q = [e0, e0 + Vector((0.012 * g, -0.008, -0.020)), e0 + Vector((0.020 * g, -0.012, -0.045))]
    tube(spline(q, 6), 0.0042, COL['metal'], 'metal', spine_w, n=8)
    tip = q[-1]; add(*rings([[tip + (X * math.cos(t) + Y * math.sin(t)) * 0.008 + Zx * h for t in (2 * math.pi * i / 12 for i in range(12))] for h in (0.0, -0.012)], cap0=True, cap1=True), COL['tube'], 'gloss', spine_w)

# ================================================================ mesh and materials
me = bpy.data.meshes.new('panda')
me.from_pydata([tuple(q) for q in VERTS], [], [f for f, *_ in POLYS]); me.update()
ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
for poly, (f, cs, m) in zip(me.polygons, POLYS):
    poly.material_index = m; poly.use_smooth = True
    for k, li in enumerate(poly.loop_indices): ca.data[li].color = (*cs[k], 1.0)
obj = bpy.data.objects.new('panda', me); bpy.context.scene.collection.objects.link(obj)
for name in MATS:
    m = bpy.data.materials.new('panda_' + name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    m.use_backface_culling = name != 'cloth'
    b.inputs['Roughness'].default_value = {'toy': 0.40, 'gloss': 0.16, 'cloth': 0.72, 'metal': 0.30}[name]
    vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'; nt.links.new(vc.outputs['Color'], b.inputs['Base Color'])
    me.materials.append(m)
print('PANDA %d vertices, %d triangles, top %.3f m' % (len(me.vertices), sum(len(f.vertices) - 2 for f in me.polygons), max(v.co.z for v in me.vertices)))

# ================================================================ 3. rig and animation
scene = bpy.context.scene
arm_data = bpy.data.armatures.new('panda_rig'); arm = bpy.data.objects.new('panda_rig', arm_data); scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for n, (h, t) in BONE.items(): eb = arm_data.edit_bones.new(n); eb.head, eb.tail = h, t
for n, par in PARENT.items():
    if par: arm_data.edit_bones[n].parent = arm_data.edit_bones[par]
bpy.ops.object.mode_set(mode='OBJECT')
groups = {n: obj.vertex_groups.new(name=n) for n in BONE}
for i, w in enumerate(VW):
    top4 = sorted(w.items(), key=lambda q: -q[1])[:4]; s_ = sum(q[1] for q in top4) or 1
    for b_, x in top4:
        if x / s_ > 0.004: groups[b_].add([i], x / s_, 'REPLACE')
obj.parent = arm; mod = obj.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
pose = arm.pose
def rest3(n): return arm_data.bones[n].matrix_local.to_3x3()
def qworld(n, rots):
    q = Quaternion()
    for axis, deg in rots: q = Quaternion(Vector(axis), math.radians(deg)) @ q
    R_ = rest3(n); return (R_.inverted() @ q.to_matrix() @ R_).to_quaternion()
def loc_local(n, vec): return rest3(n).inverted() @ Vector(vec)
def key_pose(frame_, ang):
    for pb in pose.bones:
        pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = qworld(pb.name, ang.get(pb.name, []))
        pb.location = loc_local(pb.name, ang['_pelvis_loc']) if pb.name == 'pelvis' else Vector((0, 0, 0))
        pb.keyframe_insert('rotation_quaternion', frame=frame_)
        if pb.name == 'pelvis': pb.keyframe_insert('location', frame=frame_)
def arms(ang, l_swing, r_swing, l_elbow, r_elbow):
    """swing: + = forward; elbow: degrees of bend (forearm forward)"""
    ang['upperarm_l'] = [(Y, 6.0), (X, -l_swing)]; ang['upperarm_r'] = [(Y, -6.0), (X, -r_swing)]
    ang['lowerarm_l'] = [(X, -l_elbow)]; ang['lowerarm_r'] = [(X, -r_elbow)]
# The same measured level-walking joint curves as the earlier guides (knots over one stride, 0 = that heel touches
# down), a little bigger for his short legs, with a toy's waddle in the hips and shoulders.
GAIT_T = (0.0, 0.08, 0.18, 0.30, 0.42, 0.52, 0.62, 0.73, 0.84, 0.93)
HIP    = (28., 27.,  18.,  5.,  -8., -15.,  -9.,  14.,  28.,  30.)
KNEE   = ( 5., 14.,  18., 12.,   7.,  14.,  40.,  60.,  42.,  10.)
ANKLE  = ( 1., -5.,   2.,  7.,  10.,   5., -15.,  -6.,   1.,   3.)
TOES   = ( 0.,  0.,   0.,  0.,   4.,  22.,  16.,   0.,   0.,   0.)
def curve(Kn, t):
    t %= 1.0; n = len(GAIT_T); i = max(k for k in range(n) if GAIT_T[k] <= t)
    T = lambda k: GAIT_T[k % n] + k // n; Q = lambda k: Kn[k % n]
    h = T(i + 1) - T(i); u_ = (t - T(i)) / h
    m0 = (Q(i + 1) - Q(i - 1)) / (T(i + 1) - T(i - 1)) * h; m1 = (Q(i + 2) - Q(i)) / (T(i + 2) - T(i)) * h
    return (2*u_**3 - 3*u_**2 + 1) * Q(i) + (u_**3 - 2*u_**2 + u_) * m0 + (-2*u_**3 + 3*u_**2) * Q(i + 1) + (u_**3 - u_**2) * m1
def walk(phi):
    ang = {}
    for side, t in (('l', phi / (2 * math.pi)), ('r', phi / (2 * math.pi) + 0.5)):
        ang['thigh_' + side] = [(X, -curve(HIP, t))]; ang['calf_' + side] = [(X, curve(KNEE, t))]
        ang['foot_' + side] = [(X, -curve(ANKLE, t))]; ang['ball_' + side] = [(X, -curve(TOES, t))]
    c = math.cos(phi)
    ang['_pelvis_loc'] = (0.012 * math.sin(phi - 0.25), 0.0, 0.0)
    ang['pelvis'] = [(X, 1.0), (Zx, -5.0 * c), (Y, 4.5 * math.sin(phi + 0.1))]                    # the waddle
    ang['spine_01'] = [(Zx, 3.0 * c), (Y, -2.2 * math.sin(phi))]
    ang['spine_02'] = [(X, 1.0 + 0.6 * math.cos(2 * phi)), (Zx, 3.5 * c), (Y, -1.6 * math.sin(phi))]
    ang['spine_03'] = [(Zx, 2.0 * c), (Y, -0.8 * math.sin(phi))]
    ang['neck_01'] = [(Zx, -3.0 * c), (Y, 1.0 * math.sin(phi))]
    ang['head'] = [(X, -1.5 - 1.5 * math.cos(2 * phi)), (Zx, -2.0 * c), (Y, 1.5 * math.sin(phi))]
    cl, ce = math.cos(phi - 0.18), math.cos(phi - 0.55)
    arms(ang, 2.0 - 22.0 * cl, 2.0 + 22.0 * cl, 16.0 - 10.0 * ce, 16.0 + 10.0 * ce)
    return ang
def idle(phi):
    ang = {}; br = math.sin(phi * 2)
    ang['_pelvis_loc'] = (0.006 * math.sin(phi), 0.0, 0.0); ang['pelvis'] = [(Y, 1.5 * math.sin(phi))]
    for side in 'lr': ang['thigh_' + side] = [(Y, -1.5 * math.sin(phi))]; ang['foot_' + side] = [(Y, 1.5 * math.sin(phi))]
    ang['spine_01'] = [(X, -1.0 * br)]; ang['spine_02'] = [(X, -0.8 * br), (Zx, 1.5 * math.sin(phi))]; ang['spine_03'] = [(X, -0.6 * br)]
    ang['neck_01'] = [(Zx, -2.0 * math.sin(phi + 0.6))]; ang['head'] = [(Zx, 4.0 * math.sin(phi + 0.3)), (Y, 3.0 * math.sin(phi * 0.5)), (X, 1.0 * math.sin(phi))]
    arms(ang, 2.0 * math.sin(phi), -2.0 * math.sin(phi), 12.0 + 2.0 * br, 12.0 + 2.0 * br)
    return ang
def posed(b_, q): return pose.bones[b_].matrix @ arm_data.bones[b_].matrix_local.inverted() @ q
SOLE = {s: [('foot_' + s, Vector((0.12 * g, 0.075, 0.0))), ('foot_' + s, Vector((0.12 * g, -0.06, 0.0))), ('ball_' + s, Vector((0.12 * g, -0.10, 0.0))), ('ball_' + s, Vector((0.12 * g, -0.165, 0.004)))]
        for s, g in (('l', 1), ('r', -1))}
def ease(v, n): return [(v[f - 1] + 2 * v[f] + v[(f + 1) % n]) / 4 for f in range(n)]
def ground(frames):
    dz = []
    for f in range(frames): scene.frame_set(f); dz.append(-min(posed(b_, q).z for s in 'lr' for b_, q in SOLE[s]))
    dz = ease(dz, frames); pb = pose.bones['pelvis']
    for f in range(frames + 1):
        scene.frame_set(f); pb.location = pb.location + loc_local('pelvis', (0, 0, dz[f % frames])); pb.keyframe_insert('location', frame=f)
    return dz
def stance_speed(frames):
    ys = []
    for f in range(frames + 1): scene.frame_set(f); ys.append({s: pose.bones['foot_' + s].matrix.translation.y for s in 'lr'})
    v = [(ys[f + 1][s] - ys[f][s]) * scene.render.fps for f in range(frames) for s in 'lr' if 0.10 < (f / frames + (0 if s == 'l' else 0.5)) % 1 < 0.40]
    return sum(v) / len(v)
scene.render.fps = 30; arm.animation_data_create(); ACTIONS = {}
for name, frames, fn in (('Walk', 28, walk), ('Idle', 96, idle)):
    act = bpy.data.actions.new(name); act.use_fake_user = True; arm.animation_data.action = act
    for f in range(frames + 1): key_pose(f, fn(2 * math.pi * f / frames))
    dz = ground(frames)
    if name == 'Walk': print('WALK hips rise %.1f mm; standing foot %.2f m/s' % ((max(dz) - min(dz)) * 1000, stance_speed(frames)))
    ACTIONS[name] = (act, frames); track = arm.animation_data.nla_tracks.new(); track.name = name; track.strips.new(name, 0, act)
arm.animation_data.action = None

def render(path, frame_, action, cam_pos, target=(0, 0, 0.85), size=(420, 640)):
    arm.animation_data.action = ACTIONS[action][0]
    for t in arm.animation_data.nla_tracks: t.mute = True
    scene.frame_set(frame_); cam.location = cam_pos
    cam.rotation_euler = (Vector(target) - Vector(cam_pos)).to_track_quat('-Z', 'Y').to_euler()
    scene.render.resolution_x, scene.render.resolution_y = size; scene.render.filepath = path; bpy.ops.render.render(write_still=True)
if a.previews:
    os.makedirs(a.previews, exist_ok=True)
    scene.render.engine = 'CYCLES'; scene.cycles.samples = a.samples; scene.cycles.device = 'CPU'; scene.cycles.use_denoising = True; scene.view_settings.view_transform = 'Standard'
    world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.86, 0.88, 0.92, 1); world.node_tree.nodes['Background'].inputs[1].default_value = 0.75
    for e, r in ((2.4, (50, 10, -35)), (1.0, (60, 0, 140))):
        sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = e; sun.data.angle = 0.2; sun.rotation_euler = [math.radians(x) for x in r]; scene.collection.objects.link(sun)
    fl = bpy.data.meshes.new('floor'); fl.from_pydata([(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)], [], [(0, 1, 2, 3)]); scene.collection.objects.link(bpy.data.objects.new('floor', fl))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.lens = 50; scene.collection.objects.link(cam); scene.camera = cam
    J = lambda f: os.path.join(a.previews, f)
    render(J('front.png'), 0, 'Idle', (0.9, -3.6, 1.1)); render(J('back.png'), 0, 'Idle', (-0.9, 3.6, 1.35)); render(J('side.png'), 0, 'Idle', (3.7, -0.4, 1.1))
    render(J('face.png'), 0, 'Idle', (0.35, -1.25, 1.42), (0, 0, 1.28), (640, 640)); render(J('headback.png'), 0, 'Idle', (-0.45, 1.3, 1.6), (0, 0, 1.2), (640, 640))
    render(J('torso.png'), 0, 'Idle', (-0.75, -1.2, 1.05), (0, 0, 0.82), (640, 640)); render(J('tback.png'), 0, 'Idle', (0.8, 1.2, 1.15), (0, 0, 0.80), (640, 640))
    for k in range(6): render(J(f'walk{k}.png'), k * 28 // 6, 'Walk', (3.4, 0.9, 1.0), size=(360, 560))
    for k in range(3): render(J(f'wback{k}.png'), k * 9, 'Walk', (0.3, 3.4, 1.6), size=(360, 560))
    for o_ in [x for x in bpy.data.objects if x.type in ('LIGHT', 'CAMERA') or x.name == 'floor']: bpy.data.objects.remove(o_, do_unlink=True)
if a.out:
    for t in arm.animation_data.nla_tracks: t.mute = False
    scene.frame_set(0); os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=a.out, export_format='GLB', export_yup=True, export_skins=True, export_animations=True, export_animation_mode='NLA_TRACKS',
                              export_apply=False, export_force_sampling=True, export_materials='EXPORT')
    print('OUT', a.out, os.path.getsize(a.out))
