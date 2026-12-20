# Second half of make_navi.py (run from it, sharing its names): rig, Walk and Idle, previews, export.
scene = bpy.context.scene
arm_data = bpy.data.armatures.new('navi_rig'); arm = bpy.data.objects.new('navi_rig', arm_data); scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for n, (h, t) in BONE.items():
    eb = arm_data.edit_bones.new(n)
    if (t - h).length < 1e-4: t = h + Vector((0, 0, 0.02))
    eb.head, eb.tail, eb.roll = h, t, RIG.get(n, {}).get('roll', 0)
for n in BONE:
    par = CAPE.get(n) or RIG.get(n, {}).get('parent')
    if par: arm_data.edit_bones[n].parent = arm_data.edit_bones[par]
bpy.ops.object.mode_set(mode='OBJECT')
groups = {n: obj.vertex_groups.new(name=n) for n in BONE}
for i, w in enumerate(VW):
    top4 = sorted(w.items(), key=lambda q: -q[1])[:4]; s = sum(q[1] for q in top4) or 1
    for b, x in top4:
        if x / s > 0.004: groups[b].add([i], x / s, 'REPLACE')
obj.parent = arm; mod = obj.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
pose = arm.pose
def rest3(n): return arm_data.bones[n].matrix_local.to_3x3()
def qworld(n, rots):
    q = Quaternion()
    for axis, deg in rots: q = Quaternion(Vector(axis), math.radians(deg)) @ q
    R = rest3(n); return (R.inverted() @ q.to_matrix() @ R).to_quaternion()
def loc_local(n, vec): return rest3(n).inverted() @ Vector(vec)
def key_pose(frame, ang):
    for pb in pose.bones:
        pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = qworld(pb.name, ang.get(pb.name, []))
        pb.location = loc_local(pb.name, ang['_pelvis_loc']) if pb.name == 'pelvis' else Vector((0, 0, 0))
        pb.keyframe_insert('rotation_quaternion', frame=frame)
        if pb.name == 'pelvis': pb.keyframe_insert('location', frame=frame)
FINGERS = [f + s for f in ('index_0', 'middle_0', 'ring_0', 'pinky_0') for s in ('1', '2', '3')]
ARM_DOWN, FOREARM_OUT, ELBOW_REST = 34.0, 9.0, 44.0
def base_arms(ang, l_swing=0.0, r_swing=0.0, l_elbow=12.0, r_elbow=12.0):
    """swing: + = forward; elbow: degrees of bend"""
    ang['upperarm_l'] = [(Y, ARM_DOWN), (X, -l_swing)]; ang['upperarm_r'] = [(Y, -ARM_DOWN), (X, -r_swing)]
    ang['lowerarm_l'] = [(X, ELBOW_REST - l_elbow), (Y, -FOREARM_OUT)]; ang['lowerarm_r'] = [(X, ELBOW_REST - r_elbow), (Y, FOREARM_OUT)]
    for side in 'lr':
        for f in FINGERS: ang[f'{f}_{side}'] = [(X, 20.0 if f.endswith('1') else 26.0 if f.endswith('2') else 18.0)]
        ang[f'thumb_02_{side}'] = [(X, 12.0)]; ang[f'thumb_03_{side}'] = [(X, 10.0)]
# Relaxed walk, from measured level-walking joint curves (knots over one stride, 0 = that heel touches down):
# the knee gives a little as the weight comes on, the trailing leg peels off the toes, the swing leg hangs loose.
GAIT_T = (0.0, 0.08, 0.18, 0.30, 0.42, 0.52, 0.62, 0.73, 0.84, 0.93)
HIP    = (26., 25.,  17.,  5.,  -7., -13.,  -8.,  13.,  26.,  28.)      # + = thigh forward
KNEE   = ( 5., 13.,  17., 12.,   7.,  13.,  37.,  56.,  40.,  10.)      # + = bent
ANKLE  = ( 1., -5.,   2.,  7.,  10.,   5., -15.,  -6.,   1.,   3.)      # + = toes up
TOES   = ( 0.,  0.,   0.,  0.,   4.,  22.,  16.,   0.,   0.,   0.)      # + = toes bent back on the floor
def curve(Kn, t):
    """Periodic cubic through the knots (no corner anywhere in the stride)."""
    t %= 1.0; n = len(GAIT_T); i = max(k for k in range(n) if GAIT_T[k] <= t)
    T = lambda k: GAIT_T[k % n] + k // n
    Q = lambda k: Kn[k % n]
    h = T(i + 1) - T(i); u = (t - T(i)) / h
    m0 = (Q(i + 1) - Q(i - 1)) / (T(i + 1) - T(i - 1)) * h; m1 = (Q(i + 2) - Q(i)) / (T(i + 2) - T(i)) * h
    return (2*u**3 - 3*u**2 + 1) * Q(i) + (u**3 - 2*u**2 + u) * m0 + (-2*u**3 + 3*u**2) * Q(i + 1) + (u**3 - u**2) * m1
def walk(phi):
    """phi 0..2pi; the left heel touches down at phi = 0, the right one half a stride later."""
    ang = {}
    for side, t in (('l', phi / (2 * math.pi)), ('r', phi / (2 * math.pi) + 0.5)):
        in_ = 4.0 if side == 'l' else -4.0                         # the rest pose stands with the feet wide apart
        ang['thigh_' + side] = [(X, -curve(HIP, t)), (Y, in_)]; ang['calf_' + side] = [(X, curve(KNEE, t))]
        ang['foot_' + side] = [(X, -curve(ANKLE, t)), (Y, -in_)]; ang['ball_' + side] = [(X, -curve(TOES, t))]
    c = math.cos(phi)                                              # +1 when the left foot is in front
    ang['_pelvis_loc'] = (0.017 * math.sin(phi - 0.25), 0.0, 0.0)  # the height is solved below (ground)
    ang['pelvis'] = [(X, 1.5), (Zx, -4.5 * c), (Y, 3.0 * math.sin(phi + 0.1))]
    ang['spine_01'] = [(X, 0.5), (Zx, 3.0 * c), (Y, -1.6 * math.sin(phi))]
    ang['spine_02'] = [(X, 0.8 + 0.6 * math.cos(2 * phi)), (Zx, 4.0 * c), (Y, -1.4 * math.sin(phi))]
    ang['spine_03'] = [(Zx, 2.5 * c), (Y, -0.8 * math.sin(phi))]
    ang['neck_01'] = [(X, -1.0), (Zx, -3.0 * c), (Y, 0.5 * math.sin(phi))]
    ang['head'] = [(X, -1.0 - 0.8 * math.cos(2 * phi)), (Zx, -2.0 * c)]
    cl, ce = math.cos(phi - 0.18), math.cos(phi - 0.55)
    base_arms(ang, 1.0 - 17.0 * cl, 1.0 + 17.0 * cl, 18.0 - 9.0 * ce, 18.0 + 9.0 * ce)
    ang['clavicle_l'] = [(Zx, 2.0 * cl)]; ang['clavicle_r'] = [(Zx, 2.0 * cl)]
    return ang
def idle(phi):
    ang = {}; br = math.sin(phi * 2)
    ang['_pelvis_loc'] = (0.006 * math.sin(phi), 0.0, -0.003); ang['pelvis'] = [(Y, 1.2 * math.sin(phi))]
    for side, sg in (('l', 1), ('r', -1)):
        ang['thigh_' + side] = [(X, -2.0), (Y, sg * 2.0 - 1.0 * math.sin(phi))]; ang['calf_' + side] = [(X, 4.0)]; ang['foot_' + side] = [(X, -2.0), (Y, sg * -2.0)]
    ang['spine_01'] = [(X, -1.0 - 0.8 * br)]; ang['spine_02'] = [(X, -0.8 - 0.6 * br), (Zx, 1.5 * math.sin(phi))]; ang['spine_03'] = [(X, -0.5 * br)]
    ang['neck_01'] = [(Zx, -2.0 * math.sin(phi + 0.6))]; ang['head'] = [(Zx, 3.0 * math.sin(phi * 0.5 + 0.3) * 0 + 3.0 * math.sin(phi + 0.3)), (X, 1.0 * math.sin(phi))]
    base_arms(ang, 2.0 * math.sin(phi), -2.0 * math.sin(phi), 16.0 + 1.5 * br, 16.0 + 1.5 * br)
    return ang
def posed(bone, q): return pose.bones[bone].matrix @ arm_data.bones[bone].matrix_local.inverted() @ q
SOLE = {s: [('foot_' + s, o + f * h), ('foot_' + s, o + f * (f.dot(B('ball_' + s) - o))), ('ball_' + s, o + f * (f.dot(B('ball_' + s) - o))), ('ball_' + s, o + f * (t - 0.02))] for s, (o, f, h, t) in BOOT.items()}
sole_points = lambda s: [posed(b, q) for b, q in SOLE[s]]
def ease(v, n): return [(v[f - 1] + 2 * v[f] + v[(f + 1) % n]) / 4 for f in range(n)]
def ground(frames):
    dz = []
    for f in range(frames): scene.frame_set(f); dz.append(-min(q.z for s in 'lr' for q in sole_points(s)))
    dz = ease(dz, frames); pb = pose.bones['pelvis']
    for f in range(frames + 1):
        scene.frame_set(f); pb.location = pb.location + loc_local('pelvis', (0, 0, dz[f % frames])); pb.keyframe_insert('location', frame=f)
    return dz
def stance_speed(frames):
    ys = []
    for f in range(frames + 1): scene.frame_set(f); ys.append({s: pose.bones['foot_' + s].matrix.translation.y for s in 'lr'})
    v = [(ys[f + 1][s] - ys[f][s]) * scene.render.fps for f in range(frames) for s in 'lr' if 0.10 < (f / frames + (0 if s == 'l' else 0.5)) % 1 < 0.40]
    return sum(v) / len(v)
def swing_cape(frames, moving):
    """The cape flows back with the pace, sways with the step, and is pushed back wherever a leg would come through."""
    seglen = {k: [(BONE[f'cape_{k}_{j+1}'][1] - BONE[f'cape_{k}_{j+1}'][0]) for j in range(SEG)] for k in 'lcr'}
    A = {k: [[0.0] * SEG for _ in range(frames)] for k in 'lcr'}
    for f in range(frames):
        scene.frame_set(f); ph = 2 * math.pi * f / frames
        legs = []
        for s in 'lr':
            kn, an = pose.bones['calf_' + s].matrix.translation, pose.bones['foot_' + s].matrix.translation; hp = pose.bones['thigh_' + s].matrix.translation; he = sole_points(s)[0]
            legs += [hp.lerp(kn, t) + Y * 0.10 for t in (0.3, 0.6, 1.0)] + [kn.lerp(an, t) + Y * 0.085 for t in (0.25, 0.5, 0.75, 1.0)] + [he + Vector((0, 0.035, 0)), he + Vector((0, 0.035, 0.07))]
        for k, sg in (('l', 1), ('c', 0), ('r', -1)):
            a_ = [(3.0 + 2.2 * j if moving else 0.4 * j) + (2.0 + 1.2 * j if moving else 0.5 + 0.3 * j) * math.sin((2 if k == 'c' else 1) * ph * (1 if moving else 1) - 0.75 * j + sg * 1.2) for j in range(SEG)]
            root = posed('spine_03', BONE[f'cape_{k}_1'][0])
            for _ in range(60):
                q, line, tot = root.copy(), [root.copy()], 0.0
                for j in range(SEG): tot += a_[j]; q = q + Quaternion(X, math.radians(tot)) @ seglen[k][j]; line.append(q.copy())
                worst = None
                for L in legs:
                    if abs(L.x - line[-1].x * 0.6) > 0.20: continue
                    for j in range(SEG):
                        z0_, z1_ = line[j].z, line[j + 1].z
                        if z1_ <= L.z <= z0_:
                            yc = line[j].y + (line[j + 1].y - line[j].y) * (z0_ - L.z) / max(1e-6, z0_ - z1_); need = L.y + 0.035 - yc
                            if need > 0 and (worst is None or need > worst[0]): worst = (need, j)
                if not worst: break
                for j in range(worst[1] + 1): a_[j] += 0.8
            A[k][f] = a_
    for k in 'lcr':
        for j in range(SEG):
            v = [A[k][f][j] for f in range(frames)]
            for _ in range(3): v = ease(v, frames)
            pb = pose.bones[f'cape_{k}_{j+1}']
            for f in range(frames + 1):
                pb.rotation_quaternion = qworld(pb.name, [(X, v[f % frames])]); pb.keyframe_insert('rotation_quaternion', frame=f)
scene.render.fps = 30; arm.animation_data_create(); ACTIONS = {}
for name, frames, fn in (('Walk', 33, walk), ('Idle', 96, idle)):
    act = bpy.data.actions.new(name); act.use_fake_user = True; arm.animation_data.action = act
    for f in range(frames + 1): key_pose(f, fn(2 * math.pi * f / frames))
    dz = ground(frames)
    if name == 'Walk': print('WALK hips rise %.1f mm; standing foot %.2f m/s' % ((max(dz) - min(dz)) * 1000, stance_speed(frames)))
    swing_cape(frames, name == 'Walk')
    ACTIONS[name] = (act, frames); track = arm.animation_data.nla_tracks.new(); track.name = name; track.strips.new(name, 0, act)
arm.animation_data.action = None
top_z = max(v.co.z for v in me.vertices); print('NAVI height %.3f m, %d vertices, %d triangles' % (top_z, len(me.vertices), sum(len(f.vertices) - 2 for f in me.polygons)))

def render(path, frame, action, cam_pos, target=(0, 0, 0.9), size=(420, 640)):
    arm.animation_data.action = ACTIONS[action][0]
    for t in arm.animation_data.nla_tracks: t.mute = True
    scene.frame_set(frame); cam.location = cam_pos
    cam.rotation_euler = (Vector(target) - Vector(cam_pos)).to_track_quat('-Z', 'Y').to_euler()
    scene.render.resolution_x, scene.render.resolution_y = size; scene.render.filepath = path; bpy.ops.render.render(write_still=True)
if a.previews:
    os.makedirs(a.previews, exist_ok=True)
    scene.render.engine = 'CYCLES'; scene.cycles.samples = a.samples; scene.cycles.device = 'CPU'; scene.cycles.use_denoising = True; scene.view_settings.view_transform = 'Standard'
    world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.86, 0.88, 0.92, 1); world.node_tree.nodes['Background'].inputs[1].default_value = 0.75
    for e, r in ((2.4, (50, 10, -35)), (1.0, (60, 0, 140))):
        sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = e; sun.data.angle = 0.2; sun.rotation_euler = [math.radians(x) for x in r]; scene.collection.objects.link(sun)
    fl = bpy.data.meshes.new('floor'); fl.from_pydata([(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)], [], [(0, 1, 2, 3)]); flo = bpy.data.objects.new('floor', fl); scene.collection.objects.link(flo)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.lens = 50; scene.collection.objects.link(cam); scene.camera = cam
    J = lambda f: os.path.join(a.previews, f)
    render(J('front.png'), 0, 'Idle', (0.9, -3.7, 1.15)); render(J('back.png'), 0, 'Idle', (-0.9, 3.7, 1.4)); render(J('side.png'), 0, 'Idle', (3.8, -0.4, 1.2))
    render(J('face.png'), 0, 'Idle', (0.42, -1.25, 1.50), (0, 0, 1.45), (640, 640)); render(J('headback.png'), 0, 'Idle', (-0.45, 1.3, 1.72), (0, 0, 1.45), (640, 640))
    if '--walk' in sys.argv or True:
        for k in range(6): render(J(f'walk{k}.png'), k * 33 // 6, 'Walk', (3.6, 0.9, 1.1), size=(360, 560))
        for k in range(3): render(J(f'wback{k}.png'), k * 11, 'Walk', (0.3, 3.6, 1.7), size=(360, 560))
    for o_ in [x for x in bpy.data.objects if x.type in ('LIGHT', 'CAMERA') or x.name == 'floor']: bpy.data.objects.remove(o_, do_unlink=True)
if a.out:
    arm.animation_data.action = None
    for t in arm.animation_data.nla_tracks: t.mute = False
    scene.frame_set(0); os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=a.out, export_format='GLB', export_yup=True, export_skins=True, export_animations=True, export_animation_mode='NLA_TRACKS',
                              export_apply=False, export_force_sampling=True, export_materials='EXPORT', export_image_format='WEBP', export_image_quality=88)
    print('OUT', a.out, os.path.getsize(a.out))
