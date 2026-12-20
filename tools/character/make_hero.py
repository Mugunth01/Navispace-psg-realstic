#!/usr/bin/env python3
"""The NaviSpace guide: one realistic adult man, rigged and animated, built from MakeHuman's CC0 base mesh.

    python -I tools/character/make_hero.py --data <mpfb2>/src/mpfb/data --out public/models/hero.glb \
        --previews tools/character/previews            (needs the `bpy` module: pip install bpy)

What it does, all in code so the character can be rebuilt and changed:
  1. MakeHuman base mesh (hm08) shaped with its macro targets: young adult man, South Indian blend,
     a little taller and fitter than average, ideal proportions.
  2. Clothes as sharp colour zones on the body with a few millimetres of fabric thickness: light blue
     half-sleeve shirt, charcoal trousers, black belt, brown leather shoes; short black hair, brows, eyes.
     One material with vertex colours: one draw call (two with the shadow pass).
  3. MakeHuman's game-engine skeleton (53 bones, Unreal-style names) placed from the shaped mesh's joint
     cubes, with MakeHuman's own skin weights.
  4. A relaxed Walk (1.1 s, 1.2 m/s in place, feet solved onto the floor) and Idle (3.2 s) cycles, keyed on every frame.
  5. GLB (Y-up), metres, feet on the ground, facing -Y in Blender (= -Y in the app after its +90 deg X turn).

Data: MPFB2 (https://github.com/makehumancommunity/mpfb2), assets CC0 1.0. No MPFB code is used.
"""
import argparse, gzip, json, math, os, sys
import bpy
from mathutils import Matrix, Quaternion, Vector

p = argparse.ArgumentParser()
p.add_argument('--data', required=True)
p.add_argument('--out', required=True)
p.add_argument('--previews', default='')
p.add_argument('--samples', type=int, default=24)
a = p.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
D = a.data
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)   # empty the default scene

# ---------------------------------------------------------------- 1. base mesh and targets (MakeHuman units: dm, Y-up)
V, FACES = [], []
cur = None
for line in open(os.path.join(D, '3dobjs', 'base.obj')):
    if line.startswith('v '):
        V.append([float(x) for x in line.split()[1:4]])
    elif line.startswith('g '):
        cur = line.split()[1]
    elif line.startswith('f '):
        FACES.append(([int(t.split('/')[0]) - 1 for t in line.split()[1:]], cur))

TARGETS = [   # (file under targets/, weight)
    ('macrodetails/caucasian-male-young.target.gz', 0.42),
    ('macrodetails/african-male-young.target.gz', 0.38),
    ('macrodetails/asian-male-young.target.gz', 0.20),
    ('macrodetails/universal-male-young-maxmuscle-averageweight.target.gz', 0.10),
    ('macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions.target.gz', 1.0),
]
for rel, w in TARGETS:
    for line in gzip.open(os.path.join(D, 'targets', rel), 'rt'):
        s = line.split()
        if len(s) == 4 and not line.startswith('#'):
            i = int(s[0])
            V[i][0] += w * float(s[1]); V[i][1] += w * float(s[2]); V[i][2] += w * float(s[3])

def bl(v):  # MakeHuman (dm, Y-up, facing +Z) -> Blender (m, Z-up, facing -Y)
    return Vector((v[0] * 0.1, -v[2] * 0.1, v[1] * 0.1))

P = [bl(v) for v in V]
VG = json.load(open(os.path.join(D, 'mesh_metadata', 'basemesh_vertex_groups.json')))
def vrange(name):
    out = []
    for lo, hi in VG[name]: out.extend(range(lo, hi + 1))
    return out
def mean(ix):
    s = Vector((0, 0, 0))
    for i in ix: s += P[i]
    return s / len(ix)

# ---------------------------------------------------------------- 2. skeleton positions from the shaped mesh
RIG = json.load(open(os.path.join(D, 'rigs', 'standard', 'rig.game_engine.json')))
def joint(spec):
    if spec['strategy'] == 'CUBE': return mean(vrange(spec['cube_name']))
    if spec['strategy'] == 'MEAN': return mean(spec['vertex_indices'])
    if spec['strategy'] == 'VERTEX': return P[spec['vertex_index']].copy()
    return Vector(spec['default_position'])
BONE = {n: (joint(d['head']), joint(d['tail'])) for n, d in RIG.items()}
WEIGHTS = json.load(open(os.path.join(D, 'rigs', 'standard', 'weights.game_engine.json')))['weights']
W = {}  # vertex -> {bone: w}
for bone, lst in WEIGHTS.items():
    for i, w in lst: W.setdefault(i, {})[bone] = w

# ground: feet on z = 0
KEEP_GROUPS = {'body', 'helper-l-eye', 'helper-r-eye'}
keep_faces = [f for f, g in FACES if g in KEEP_GROUPS]
used = sorted({i for f in keep_faces for i in f})
zmin = min(P[i].z for i in used)
for v in P: v.z -= zmin
BONE = {n: (h - Vector((0, 0, zmin)), t - Vector((0, 0, zmin))) for n, (h, t) in BONE.items()}
# a 1.74 m man (to the top of the head, before hair)
K = 1.735 / max(P[i].z for i in used)
for v in P: v *= K
BONE = {n: (h * K, t * K) for n, (h, t) in BONE.items()}

# ---------------------------------------------------------------- 3. clothes, hair and face as colour zones
def lin(c):  # sRGB 0..1 -> linear
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)
COL = {
    'skin': lin((0.52, 0.34, 0.24)), 'shirt': lin((0.60, 0.72, 0.85)), 'placket': lin((0.55, 0.66, 0.79)),
    'pants': lin((0.17, 0.18, 0.21)), 'belt': lin((0.07, 0.055, 0.045)), 'buckle': lin((0.62, 0.58, 0.48)),
    'shoes': lin((0.075, 0.058, 0.05)), 'sole': lin((0.13, 0.12, 0.11)), 'hair': lin((0.045, 0.035, 0.03)),
    'brow': lin((0.10, 0.07, 0.05)), 'lips': lin((0.44, 0.27, 0.23)), 'sclera': lin((0.90, 0.88, 0.84)),
    'iris': lin((0.17, 0.10, 0.06)), 'pupil': lin((0.02, 0.02, 0.02)),
}
OFFSET = {'shirt': 0.0072, 'placket': 0.008, 'pants': 0.006, 'belt': 0.0105, 'buckle': 0.0115, 'shoes': 0.009, 'sole': 0.009, 'hair': 0.0085}
SHIRT_B = {'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r'}
PANTS_B = {'pelvis', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r'}
SHOE_B = {'foot_l', 'foot_r', 'ball_l', 'ball_r'}

eye_l, eye_r = set(vrange('helper-l-eye')), set(vrange('helper-r-eye'))
EYE_C = {'l': mean(sorted(eye_l)), 'r': mean(sorted(eye_r))}
E_Z = (EYE_C['l'].z + EYE_C['r'].z) / 2
head_ix = [i for i in range(13380) if W.get(i, {}).get('head', 0) > 0.5]
HC = mean(head_ix)
belt_z = BONE['thigh_l'][0].z + 0.125
ankle_z = BONE['foot_l'][0].z
neck_z = BONE['neck_01'][0].z

# vertex normals of the shaped mesh (face features and the hairline go by which way the surface faces)
NRM = {}
for f in keep_faces:
    a_, b_, c_ = P[f[0]], P[f[1]], P[f[2]]
    n_ = (b_ - a_).cross(c_ - a_)
    for i in f: NRM[i] = NRM.get(i, Vector((0, 0, 0))) + n_
for i in NRM: NRM[i] = NRM[i].normalized() if NRM[i].length else Vector((0, 0, 1))

def zone(i):
    v = P[i]
    if i in eye_l or i in eye_r:
        c = EYE_C['l'] if i in eye_l else EYE_C['r']
        d = (v - c).normalized()
        f = -d.y                                    # forward component (front = -Y)
        return 'pupil' if f > 0.985 else 'iris' if f > 0.93 else 'sclera'
    w = W.get(i, {})
    def s(bones): return sum(w.get(b, 0) for b in bones)
    hw = w.get('head', 0) + w.get('neck_01', 0) * 0.3
    if w.get('head', 0) > 0.5:
        n = NRM.get(i, Vector((0, 0, 1)))
        h = math.hypot(n.x, n.y) or 1.0
        face = n.y / h                              # -1 faces forward .. +1 faces back
        side = abs(v.x - HC.x)
        hairline = E_Z + 0.017 - 0.058 * face       # forehead E+7.5 cm, temples E+1.7 cm, nape E-4.1 cm
        if (v.z > hairline or (n.z > 0.75 and v.z > E_Z + 0.05)) and side < 0.074 and n.z > -0.35:
            return 'hair'
        if face < -0.55 and E_Z + 0.011 < v.z < E_Z + 0.026 and 0.012 < side < 0.052:
            return 'brow'
        if face < -0.8 and E_Z - 0.084 < v.z < E_Z - 0.068 and side < 0.023:
            return 'lips'
        return 'skin'
    arm = s(('upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r')) + sum(x for b, x in w.items() if any(b.startswith(k) for k in ('index', 'middle', 'ring', 'pinky', 'thumb')))
    if arm > 0.5:
        side = 'l' if v.x > 0 else 'r'
        S, E = BONE['upperarm_' + side][0], BONE['lowerarm_' + side][0]
        t = (v - S).dot(E - S) / (E - S).length_squared
        return 'shirt' if t < 0.74 else 'skin'
    if v.z < ankle_z + 0.03 and s(SHOE_B | {'calf_l', 'calf_r'}) > 0.3:
        return 'sole' if v.z < 0.012 else 'shoes'
    if s(SHOE_B) > 0.5:
        return 'shoes'
    if w.get('neck_01', 0) > 0.35 or hw > 0.6:
        return 'shirt' if v.z < neck_z + 0.012 else 'skin'
    if v.z < belt_z:
        if v.z > belt_z - 0.036:
            return 'buckle' if v.y < HC.y - 0.06 and abs(v.x) < 0.028 else 'belt'
        return 'pants'
    if abs(v.x) < 0.007 and v.y < HC.y - 0.05:
        return 'placket'
    return 'shirt'

ZONES = {i: zone(i) for i in used}

# ---------------------------------------------------------------- 4. build the mesh
remap = {old: new for new, old in enumerate(used)}
me = bpy.data.meshes.new('hero')
me.from_pydata([tuple(P[i]) for i in used], [], [[remap[i] for i in f] for f in keep_faces])
me.update()
# fabric thickness: push clothed vertices out along their normals (collar and belt a little more)
for v in me.vertices:
    old = used[v.index]
    z = ZONES[old]
    off = OFFSET.get(z, 0.0)
    if z == 'shirt' and W.get(old, {}).get('neck_01', 0) > 0.2: off += 0.005     # collar
    if z == 'hair' and P[old].z > E_Z + 0.09: off += 0.004                         # crown volume
    if off: v.co = v.co + v.normal * off
me.update()

# Clothes that hang like clothes: straight trouser legs and roomier sleeves (push the surface out to a
# minimum radius round the bone), then smooth the shoes (no toes) and the hair.
NBR = {}
for e in me.edges:
    x, y = e.vertices
    NBR.setdefault(x, set()).add(y); NBR.setdefault(y, set()).add(x)
def smooth(sel, iters, lam=0.5, floor=False):
    sel = [i for i in sel if i in NBR]
    for _ in range(iters):
        new = {i: me.vertices[i].co.lerp(sum((me.vertices[j].co for j in NBR[i]), Vector()) / len(NBR[i]), lam) for i in sel}
        for i, co in new.items():
            if floor: co.z = max(co.z, 0.0)
            me.vertices[i].co = co
def closest_on(pt, a, b):
    ab = b - a; t = max(0.0, min(1.0, (pt - a).dot(ab) / ab.length_squared)); return a + ab * t, t
crotch_z = BONE['thigh_l'][0].z - 0.055
for v in me.vertices:
    old = used[v.index]; z = ZONES[old]; w = W.get(old, {})
    if z == 'pants' and v.co.z < crotch_z + 0.02:
        side = 'l' if w.get('thigh_l', 0) + w.get('calf_l', 0) + w.get('foot_l', 0) >= w.get('thigh_r', 0) + w.get('calf_r', 0) + w.get('foot_r', 0) else 'r'
        hip, knee, ank = BONE['thigh_' + side][0], BONE['calf_' + side][0], BONE['foot_' + side][0]
        c, t = closest_on(v.co, hip, knee) if v.co.z > knee.z else closest_on(v.co, knee, ank)
        r = v.co - c; r.z = 0
        if r.length < 1e-5: continue
        if v.co.z > knee.z: rmin = 0.071 + (0.089 - 0.071) * max(0.0, min(1.0, (v.co.z - knee.z) / (crotch_z - knee.z)))
        else: rmin = 0.066 + (0.071 - 0.066) * max(0.0, min(1.0, (v.co.z - ank.z) / (knee.z - ank.z)))
        near_crotch = max(0.0, min(1.0, (crotch_z - v.co.z) / 0.09))        # inner thighs blend in gently
        if r.length < rmin: v.co = v.co + r.normalized() * (rmin - r.length) * (0.85 * near_crotch + 0.15)
    elif z == 'shirt' and (w.get('upperarm_l', 0) + w.get('upperarm_r', 0)) > 0.4:
        side = 'l' if v.co.x > 0 else 'r'
        S, E = BONE['upperarm_' + side][0], BONE['lowerarm_' + side][0]
        c, t = closest_on(v.co, S, E)
        r = v.co - c
        if 0.38 < t and r.length < 0.05: v.co = c + r.normalized() * (r.length + (0.05 - r.length) * min(1.0, (t - 0.38) / 0.3))
    elif z == 'shirt' and belt_z < v.co.z < belt_z + 0.22:
        v.co = v.co + v.normal * 0.007 * (1 - (v.co.z - belt_z) / 0.22)        # a little drape over the belt
smooth([v.index for v in me.vertices if ZONES[used[v.index]] in ('shoes', 'sole')], 8, 0.55, floor=True)
smooth([v.index for v in me.vertices if ZONES[used[v.index]] == 'hair'], 2, 0.4)
smooth([v.index for v in me.vertices if ZONES[used[v.index]] == 'pants'], 2, 0.35)
me.update()
ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
for poly in me.polygons:
    for li in poly.loop_indices:
        vi = me.loops[li].vertex_index
        ca.data[li].color = (*COL[ZONES[used[vi]]], 1.0)
for poly in me.polygons: poly.use_smooth = True
obj = bpy.data.objects.new('hero', me)

mat = bpy.data.materials.new('hero_mat')
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes.get('Principled BSDF')
attr = nt.nodes.new('ShaderNodeVertexColor'); attr.layer_name = 'Col'
nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.62
me.materials.append(mat)

# ---------------------------------------------------------------- 5. armature and weights
scene = bpy.context.scene
arm_data = bpy.data.armatures.new('hero_rig')
arm = bpy.data.objects.new('hero_rig', arm_data)
scene.collection.objects.link(arm); scene.collection.objects.link(obj)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for n, d in RIG.items():
    eb = arm_data.edit_bones.new(n)
    h, t = BONE[n]
    if (t - h).length < 1e-4: t = h + Vector((0, 0, 0.02))
    eb.head, eb.tail, eb.roll = h, t, d.get('roll', 0)
for n, d in RIG.items():
    if d.get('parent'):
        eb = arm_data.edit_bones[n]; eb.parent = arm_data.edit_bones[d['parent']]; eb.use_connect = bool(d.get('use_connect'))
bpy.ops.object.mode_set(mode='OBJECT')
for bone, lst in WEIGHTS.items():
    g = obj.vertex_groups.new(name=bone)
    for i, w in lst:
        if i in remap and w > 0.001: g.add([remap[i]], w, 'REPLACE')
obj.parent = arm
mod = obj.modifiers.new('Armature', 'ARMATURE'); mod.object = arm

# ---------------------------------------------------------------- 6. animation
pose = arm.pose
def rest3(n): return arm_data.bones[n].matrix_local.to_3x3()
def qworld(n, rots):
    """rots: [(axis, degrees)] in armature space, applied in order; returns the bone-local quaternion."""
    q = Quaternion()
    for axis, deg in rots: q = Quaternion(Vector(axis), math.radians(deg)) @ q
    R = rest3(n)
    return (R.inverted() @ q.to_matrix() @ R).to_quaternion()
def loc_local(n, vec):
    return rest3(n).inverted() @ Vector(vec)
X, Y, Zx = (1, 0, 0), (0, 1, 0), (0, 0, 1)
FINGERS = [f + s for f in ('index_0', 'middle_0', 'ring_0', 'pinky_0') for s in ('1', '2', '3')]
ARM_DOWN = 41.0
FOREARM_OUT = 13.0
ELBOW_REST = 44.0     # MakeHuman's rest pose holds the forearms ~50 deg forward

def key_pose(frame, ang):
    """ang: dict bone -> list of (axis, deg); '_pelvis_loc' -> armature-space offset."""
    for pb in pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = qworld(pb.name, ang.get(pb.name, []))
        pb.location = loc_local(pb.name, ang['_pelvis_loc']) if pb.name == 'pelvis' else Vector((0, 0, 0))
        pb.keyframe_insert('rotation_quaternion', frame=frame)
        if pb.name == 'pelvis': pb.keyframe_insert('location', frame=frame)

# Sole points of each foot: heel (moves with the foot bone) and the ball / toe tip (move with the ball bone).
SOLE = {}
for side, sg in (('l', 1), ('r', -1)):
    pts = [v.co for v in me.vertices if v.co.z < 0.02 and v.co.x * sg > 0]
    by = BONE['ball_' + side][0].y
    heel = [q for q in pts if q.y > by]; toe = [q for q in pts if q.y <= by]
    SOLE[side] = [('foot_' + side, max(heel, key=lambda q: q.y).copy()), ('foot_' + side, min(heel, key=lambda q: q.y).copy()),
                  ('ball_' + side, max(toe, key=lambda q: q.y).copy()), ('ball_' + side, min(toe, key=lambda q: q.y).copy())]
def sole_points(side):
    out = []
    for bone, q in SOLE[side]:
        out.append(pose.bones[bone].matrix @ arm_data.bones[bone].matrix_local.inverted() @ q)
    return out
def ground(frames):
    """Lift / lower the hips on every frame so the lower foot just stands on the floor; then ease the curve."""
    dz = []
    for f in range(frames):
        scene.frame_set(f)
        dz.append(-min(q.z for side in 'lr' for q in sole_points(side)))
    dz = [(dz[f - 1] + 2 * dz[f] + dz[(f + 1) % frames]) / 4 for f in range(frames)]
    pb = pose.bones['pelvis']
    for f in range(frames + 1):
        scene.frame_set(f)
        pb.location = pb.location + loc_local('pelvis', (0, 0, dz[f % frames]))
        pb.keyframe_insert('location', frame=f)
    return dz
def stance_speed(frames):
    """How fast the standing foot moves back under him (m/s): the pace at which his feet do not slide."""
    zs, n = [], 0
    ys = []
    for f in range(frames + 1):
        scene.frame_set(f); ys.append({s: (min(sole_points(s), key=lambda q: q.z).z, pose.bones['foot_' + s].matrix.translation.y) for s in 'lr'})
    v = []
    for f in range(frames):
        for s, o in (('l', 'r'), ('r', 'l')):
            ph = (f / frames + (0 if s == 'l' else 0.5)) % 1
            if 0.10 < ph < 0.40: v.append((ys[f + 1][s][1] - ys[f][s][1]) * scene.render.fps)
    return sum(v) / len(v), min(v), max(v)

def base_arms(ang, l_swing=0.0, r_swing=0.0, l_elbow=12.0, r_elbow=12.0):
    ang['upperarm_l'] = [(Y, ARM_DOWN), (X, -l_swing)]
    ang['upperarm_r'] = [(Y, -ARM_DOWN), (X, -r_swing)]
    ang['lowerarm_l'] = [(X, ELBOW_REST - l_elbow), (Y, -FOREARM_OUT)]   # + straightens the rest bend; keep hands beside the thighs
    ang['lowerarm_r'] = [(X, ELBOW_REST - r_elbow), (Y, FOREARM_OUT)]
    for side in ('l', 'r'):
        for f in FINGERS: ang[f'{f}_{side}'] = [(X, 24.0 if f.endswith('1') else 32.0 if f.endswith('2') else 24.0)]
        ang[f'thumb_02_{side}'] = [(X, 14.0)]; ang[f'thumb_03_{side}'] = [(X, 12.0)]

# Relaxed walk, from measured level-walking joint curves (knots over one stride, 0 = that heel touches down):
# the knee gives a little as the weight comes on, the trailing leg peels off the toes, the swing leg hangs loose.
#            stride %:    0   .08   .18   .30   .42   .52   .62   .73   .84   .93
GAIT_T = (0.0, 0.08, 0.18, 0.30, 0.42, 0.52, 0.62, 0.73, 0.84, 0.93)
HIP    = (26., 25.,  17.,  5.,  -7., -13.,  -8.,  13.,  26.,  28.)      # + = thigh forward
KNEE   = ( 5., 13.,  17., 12.,   7.,  13.,  37.,  58.,  40.,  10.)      # + = bent
ANKLE  = ( 1., -5.,   2.,  7.,  10.,   5., -15.,  -6.,   1.,   3.)      # + = toes up
TOES   = ( 0.,  0.,   0.,  0.,   4.,  22.,  16.,   0.,   0.,   0.)      # + = toes bent back on the floor
def curve(K, t):
    """Periodic cubic through the knots (no corner anywhere in the stride)."""
    t %= 1.0
    n = len(GAIT_T); i = max(k for k in range(n) if GAIT_T[k] <= t)
    T = lambda k: GAIT_T[k % n] + k // n
    P = lambda k: K[k % n]
    h = T(i + 1) - T(i); u = (t - T(i)) / h
    m0 = (P(i + 1) - P(i - 1)) / (T(i + 1) - T(i - 1)) * h
    m1 = (P(i + 2) - P(i)) / (T(i + 2) - T(i)) * h
    return (2*u**3 - 3*u**2 + 1) * P(i) + (u**3 - 2*u**2 + u) * m0 + (-2*u**3 + 3*u**2) * P(i + 1) + (u**3 - u**2) * m1

def walk(phi):
    """phi 0..2pi; the left heel touches down at phi = 0, the right one half a stride later."""
    ang = {}
    for side, t in (('l', phi / (2 * math.pi)), ('r', phi / (2 * math.pi) + 0.5)):
        hip, knee, toes = curve(HIP, t), curve(KNEE, t), curve(TOES, t)
        in_ = 4.2 if side == 'l' else -4.2                         # the rest pose stands with the feet wide apart: bring them under him
        ang['thigh_' + side] = [(X, -hip), (Y, in_)]
        ang['calf_' + side] = [(X, knee)]
        ang['foot_' + side] = [(X, -curve(ANKLE, t)), (Y, -in_)]
        ang['ball_' + side] = [(X, -toes)]
    c, sn = math.cos(phi), math.sin(phi)                          # c = +1 when the left foot is in front
    # Hips: turn with the leading leg (its side comes forward), sway over the standing foot, dip on the swing side.
    # The height is solved per frame so the lower foot is always on the floor (see ground()).
    ang['_pelvis_loc'] = (0.019 * math.sin(phi - 0.25), 0.0, 0.0)
    ang['pelvis'] = [(X, 1.5), (Zx, -4.5 * c), (Y, 3.2 * math.sin(phi + 0.1))]
    # Spine: undoes the dip, and turns the shoulders the other way, against the legs.
    ang['spine_01'] = [(X, 1.0), (Zx, 3.0 * c), (Y, -1.7 * math.sin(phi))]
    ang['spine_02'] = [(X, 1.5 + 0.6 * math.cos(2 * phi)), (Zx, 4.0 * c), (Y, -1.5 * math.sin(phi))]
    ang['spine_03'] = [(Zx, 2.5 * c), (Y, -0.8 * math.sin(phi))]
    ang['neck_01'] = [(X, -1.5), (Zx, -3.0 * c), (Y, 0.5 * math.sin(phi))]
    ang['head'] = [(X, -1.2 - 0.8 * math.cos(2 * phi)), (Zx, -2.0 * c)]
    # Arms swing from the shoulder, a touch behind the legs; the elbow follows the hand, later still.
    cl, ce = math.cos(phi - 0.18), math.cos(phi - 0.55)
    base_arms(ang, 0.5 - 16.0 * cl, 0.5 + 16.0 * cl, 13.0 - 9.0 * ce, 13.0 + 9.0 * ce)
    ang['clavicle_l'] = [(Zx, 2.0 * cl)]; ang['clavicle_r'] = [(Zx, 2.0 * cl)]
    ang['hand_l'] = [(X, -4.0 * ce)]; ang['hand_r'] = [(X, 4.0 * ce)]
    return ang

def idle(phi):
    ang = {}
    br = math.sin(phi * 2)                                          # two breaths per cycle
    ang['_pelvis_loc'] = (0.006 * math.sin(phi), 0.0, -0.004)
    ang['pelvis'] = [(Y, 1.2 * math.sin(phi))]
    for side, sg in (('l', 1), ('r', -1)):
        ang['thigh_' + side] = [(X, -2.0), (Y, sg * 3.0 - 1.0 * math.sin(phi))]
        ang['calf_' + side] = [(X, 4.0)]
        ang['foot_' + side] = [(X, -2.0), (Y, sg * -3.0)]
    ang['spine_01'] = [(X, -1.0 - 0.8 * br)]
    ang['spine_02'] = [(X, -0.6 * br), (Zx, 1.5 * math.sin(phi))]
    ang['spine_03'] = [(X, -0.5 * br)]
    ang['neck_01'] = [(Zx, -2.0 * math.sin(phi + 0.6))]
    ang['head'] = [(Zx, 3.0 * math.sin(phi * 0.5 + 0.3)), (X, 1.0 * math.sin(phi))]
    base_arms(ang, 2.0 * math.sin(phi), -2.0 * math.sin(phi), 7.0 + 1.5 * br, 7.0 + 1.5 * br)
    return ang

scene.render.fps = 30
arm.animation_data_create()
ACTIONS = {}
for name, frames, fn in (('Walk', 33, walk), ('Idle', 96, idle)):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data.action = act
    for f in range(frames + 1):
        key_pose(f, fn(2 * math.pi * f / frames))
    if name == 'Walk':
        dz = ground(frames)
        print('WALK hips rise %.1f mm; standing foot %.2f m/s (min %.2f, max %.2f)' % ((max(dz) - min(dz)) * 1000, *stance_speed(frames)))
    ACTIONS[name] = (act, frames)
    track = arm.animation_data.nla_tracks.new(); track.name = name
    track.strips.new(name, 0, act)
arm.animation_data.action = None

# ---------------------------------------------------------------- 7. previews (Cycles, CPU)
def render(path, frame, action, cam_pos, target=(0, 0, 0.95), size=(420, 640)):
    arm.animation_data.action = ACTIONS[action][0] if action else None
    for t in arm.animation_data.nla_tracks: t.mute = True
    scene.frame_set(frame)
    cam.location = cam_pos
    d = Vector(target) - Vector(cam_pos)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)

if a.previews:
    os.makedirs(a.previews, exist_ok=True)
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = a.samples
    scene.cycles.device = 'CPU'
    try: scene.cycles.use_denoising = False
    except Exception: pass
    scene.view_settings.view_transform = 'AgX' if 'AgX' in [x.identifier for x in scene.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
    world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.6, 0.68, 1); world.node_tree.nodes['Background'].inputs[1].default_value = 0.6
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(-35)); scene.collection.objects.link(sun)
    floor = bpy.data.meshes.new('floor'); floor.from_pydata([(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)], [], [(0, 1, 2, 3)])
    scene.collection.objects.link(bpy.data.objects.new('floor', floor))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.lens = 50; scene.collection.objects.link(cam); scene.camera = cam
    render(os.path.join(a.previews, 'front.png'), 0, 'Idle', (0.4, -3.6, 1.25))
    render(os.path.join(a.previews, 'back.png'), 0, 'Idle', (-0.9, 3.4, 1.55))
    render(os.path.join(a.previews, 'side.png'), 0, 'Idle', (3.6, -0.3, 1.2))
    render(os.path.join(a.previews, 'face.png'), 0, 'Idle', (0.15, -1.0, 1.62), target=(0, 0, 1.58), size=(420, 420))
    render(os.path.join(a.previews, 'thirdperson.png'), 8, 'Walk', (0.55, 3.1, 1.95), target=(0, -0.8, 1.2), size=(640, 420))
    for k, f in enumerate((0, 4, 8, 12, 16, 20, 24, 28)):
        render(os.path.join(a.previews, f'walk{k}.png'), f, 'Walk', (3.4, -1.2, 1.1), size=(320, 520))
    for o in (sun, cam): bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.objects.remove(bpy.data.objects['floor'], do_unlink=True)

# ---------------------------------------------------------------- 8. export
arm.animation_data.action = None
for t in arm.animation_data.nla_tracks: t.mute = False
scene.frame_set(0)
os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
opts = dict(filepath=a.out, export_format='GLB', export_yup=True, export_skins=True, export_animations=True,
            export_apply=False, export_force_sampling=True, export_materials='EXPORT')
for extra in (dict(export_animation_mode='ACTIONS', export_vertex_color='ACTIVE'), dict(export_animation_mode='ACTIONS'), {}):
    try:
        bpy.ops.export_scene.gltf(**opts, **extra); break
    except TypeError as e:
        print('export retry without', list(extra), e)
tris = sum(len(p.vertices) - 2 for p in me.polygons)
print(json.dumps({'out': a.out, 'vertices': len(me.vertices), 'triangles': tris, 'height_m': round(max(v.co.z for v in me.vertices), 3),
                  'bones': len(RIG), 'zones': {z: sum(1 for i in used if ZONES[i] == z) for z in COL}}))
