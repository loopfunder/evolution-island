import os
import json
import math
import subprocess
import bpy
import bmesh
from mathutils import Vector, noise

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
SHOTS_DIR = os.path.join(REPO_ROOT, "shots")
os.makedirs(SHOTS_DIR, exist_ok=True)

# Load real accepted beach walkers:
# e014 ("Three-Legged Sand Strider", ~wren-refill-a) and e024 ("Beach Scribe", ~sol-seed-b)
e014 = json.load(open(os.path.join(REPO_ROOT, "creatures", "e014.json")))
e024 = json.load(open(os.path.join(REPO_ROOT, "creatures", "e024.json")))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# Cycles Metal GPU
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    has_gpu = False
    for d in prefs.devices:
        if d.type == "METAL":
            d.use = True
            has_gpu = True
        else:
            d.use = False
    scene.cycles.device = "GPU" if has_gpu else "CPU"
except Exception:
    scene.cycles.device = "CPU"

scene.cycles.samples = 144
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 8

scene.view_settings.view_transform = "AgX"
try:
    scene.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    scene.view_settings.look = "None"
scene.view_settings.exposure = -0.35

scene.render.resolution_x = 1600
scene.render.resolution_y = 1200
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 94


def srgb_to_linear(hex_str):
    h = hex_str.lstrip("#")
    r, g, b = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    def conv(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (conv(r), conv(g), conv(b), 1.0)


def make_mat(name, hex_color, rough=0.45, metal=0.0, coat=0.0, bump_s=0.0, bump_str=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = srgb_to_linear(hex_color)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.14
    if bump_s > 0 and bump_str > 0:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = bump_s
        n.inputs["Detail"].default_value = 7.0
        nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
        b = nt.nodes.new("ShaderNodeBump")
        b.inputs["Strength"].default_value = bump_str
        b.inputs["Distance"].default_value = 0.004
        nt.links.new(n.outputs["Fac"], b.inputs["Height"])
        nt.links.new(b.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


# Coastal sand dune shader with fine wind ripples & sparkling quartz micro-grain
mat_sand = bpy.data.materials.new("BeachSand")
mat_sand.use_nodes = True
snt = mat_sand.node_tree
sbsdf = snt.nodes["Principled BSDF"]
sbsdf.inputs["Base Color"].default_value = srgb_to_linear("#D6B586")
sbsdf.inputs["Roughness"].default_value = 0.78
stc = snt.nodes.new("ShaderNodeTexCoord")
swave = snt.nodes.new("ShaderNodeTexWave")
swave.wave_type = "BANDS"
swave.bands_direction = "X"
swave.inputs["Scale"].default_value = 4.2
swave.inputs["Distortion"].default_value = 2.8
swave.inputs["Detail"].default_value = 3.0
snt.links.new(stc.outputs["Object"], swave.inputs["Vector"])
sgrain = snt.nodes.new("ShaderNodeTexNoise")
sgrain.inputs["Scale"].default_value = 320.0
sgrain.inputs["Detail"].default_value = 6.0
snt.links.new(stc.outputs["Object"], sgrain.inputs["Vector"])
smix = snt.nodes.new("ShaderNodeMix")
smix.data_type = "FLOAT"
smix.inputs["Factor"].default_value = 0.35
snt.links.new(swave.outputs["Fac"], smix.inputs["A"])
snt.links.new(sgrain.outputs["Fac"], smix.inputs["B"])
sbump = snt.nodes.new("ShaderNodeBump")
sbump.inputs["Strength"].default_value = 0.20
sbump.inputs["Distance"].default_value = 0.008
snt.links.new(smix.outputs["Result"], sbump.inputs["Height"])
snt.links.new(sbump.outputs["Normal"], sbsdf.inputs["Normal"])

mat_sea = make_mat("CoastalSea", "#165068", rough=0.08, coat=0.75, bump_s=3.5, bump_str=0.14)
mat_body_terra = make_mat("WalkerTerracotta", "#C45335", rough=0.38, coat=0.22, bump_s=120.0, bump_str=0.03)
mat_body_teal = make_mat("WalkerTeal", "#2B6C72", rough=0.38, coat=0.22, bump_s=120.0, bump_str=0.03)
mat_limb_oak = make_mat("LimbBamboo", "#D9B882", rough=0.40, coat=0.20, bump_s=80.0, bump_str=0.04)
mat_limb_slate = make_mat("LimbSlate", "#3C4C5C", rough=0.38, coat=0.20, bump_s=100.0, bump_str=0.03)
mat_brass = make_mat("ServoBrass", "#D6A844", rough=0.18, metal=1.0)
mat_steel = make_mat("AxleSteel", "#C4CBD2", rough=0.16, metal=1.0)
mat_rubber = make_mat("FootRubber", "#1D2024", rough=0.72, bump_s=240.0, bump_str=0.05)

# 1. Sculpted Coastal Sand Beach & Distant Turquoise Ocean
bpy.ops.mesh.primitive_grid_add(x_subdivisions=96, y_subdivisions=96, size=18.0, location=(0, 3.0, 0.0))
beach = bpy.context.active_object
beach.name = "Beach"
for v in beach.data.vertices:
    wx, wy = v.co.x, v.co.y + 3.0
    # Gentle flat walking beach around y=0, sloping gently down toward ocean at y > 2.8
    h = 0.0
    if wy > 2.2:
        h -= (wy - 2.2) * 0.08
    # Soft natural dune undulations away from walker feet
    dist_center = math.hypot(wx, wy)
    mask = min(1.0, max(0.0, (dist_center - 0.55) / 1.4))
    h += 0.10 * noise.noise(Vector((wx * 0.55, wy * 0.55, 0.4))) * mask
    v.co.z = h
bpy.ops.object.shade_smooth()
beach.data.materials.append(mat_sand)

# Distant coastal ocean plane meeting the beach slope cleanly
bpy.ops.mesh.primitive_plane_add(size=120.0, location=(0, 32.0, -0.04))
sea = bpy.context.active_object
sea.name = "Sea"
sea.data.materials.append(mat_sea)


def add_capsule(name, p1, p2, radius, mat):
    v1 = Vector(p1)
    v2 = Vector(p2)
    diff = v2 - v1
    L = diff.length
    if L < 1e-6:
        return
    mid = (v1 + v2) / 2.0
    quat = diff.to_track_quat("Z", "Y")
    bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=radius, depth=L, location=mid)
    cyl = bpy.context.active_object
    cyl.name = name
    cyl.rotation_euler = quat.to_euler()
    bpy.ops.object.shade_smooth()
    cyl.data.materials.append(mat)
    # Rounded end caps
    for k, pt in enumerate([v1, v2]):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=radius, location=pt)
        sp = bpy.context.active_object
        sp.name = f"{name}_cap{k}"
        bpy.ops.object.shade_smooth()
        sp.data.materials.append(mat)


def add_servo_joint(name, pos, r_hub, depth_y):
    # Machined brass servo hinge cylinder + steel axle cap oriented along Y (walker depth axis)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=r_hub, depth=depth_y, location=pos, rotation=(math.pi / 2, 0, 0))
    hub = bpy.context.active_object
    hub.name = f"{name}_brass"
    bpy.ops.object.shade_smooth()
    hub.data.materials.append(mat_brass)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=r_hub * 0.52, depth=depth_y + 0.010, location=pos, rotation=(math.pi / 2, 0, 0))
    ax = bpy.context.active_object
    ax.name = f"{name}_axle"
    bpy.ops.object.shade_smooth()
    ax.data.materials.append(mat_steel)


def build_creature(spec, world_x, world_y, yaw_deg, body_mat, limb_mat, phase_shift=0.0):
    # Scale mm -> meters cleanly (1000mm = 1.0m -> walkers ~0.35m tall, heroic tabletop/beach scale)
    S = 0.001
    root = spec["body"]["root"]
    limbs = spec["body"]["limbs"]
    joints = spec["controller"]["joints"]

    # Compute 2D pose (x, z) of root + all limbs at a lively mid-stride phase!
    # Root spans from (-L/2) to (+L/2) along root.angle_mrad
    r_len = root["length"] * S
    r_rad = max(0.016, root["radius"] * S * 1.15)
    r_ang = root["angle_mrad"] * 0.001 * 0.15  # gentle level stride posture

    # Compute limb endpoints in local walker (X, Z) plane
    # Segment 0 is root: start=(-r_len/2, 0), end=(+r_len/2, 0) rotated by r_ang
    ca, sa = math.cos(r_ang), math.sin(r_ang)
    segs = [((-r_len / 2 * ca, -r_len / 2 * sa), (r_len / 2 * ca, r_len / 2 * sa), r_rad, r_ang)]

    for i, lb in enumerate(limbs):
        p_idx = lb["parent"]
        p_s, p_e, _, p_ang = segs[p_idx]
        t = lb["attach"] / 1000.0
        ax = p_s[0] + (p_e[0] - p_s[0]) * t
        az = p_s[1] + (p_e[1] - p_s[1]) * t
        # Evaluate animated stride angle from controller harmonics!
        jt = joints[i]
        rel = (jt["offset_mrad"] + jt["amp_mrad"] * math.sin(phase_shift + jt["phase_mrad"] * 0.001)) * 0.001
        rel = max(lb["min_angle_mrad"] * 0.001, min(lb["max_angle_mrad"] * 0.001, rel))
        ang = p_ang + rel
        L = lb["length"] * S
        rad = max(0.011, lb["radius"] * S * 1.10)
        ex = ax + L * math.cos(ang)
        ez = az + L * math.sin(ang)
        segs.append(((ax, az), (ex, ez), rad, ang))

    # Lift walker so lowest foot sits firmly on sand (z = 0.002)
    min_z = min(min(s[0][1] - s[2], s[1][1] - s[2]) for s in segs)
    z_lift = -min_z + 0.003

    cy, sy = math.cos(math.radians(yaw_deg)), math.sin(math.radians(yaw_deg))

    def to_w(lx, ly_off, lz):
        wx = world_x + lx * cy - ly_off * sy
        wy = world_y + lx * sy + ly_off * cy
        return (wx, wy, lz + z_lift)

    # Give the 2D planar walker realistic 3D bilateral stance thickness (twin parallel chassis rails + staggered hip offsets!)
    # Root chassis: twin sleek sculpted side beams + brass spine crossbars
    s0, e0, rad0, _ = segs[0]
    add_capsule(f"{spec['id']}_RootL", to_w(s0[0], -0.026, s0[1]), to_w(e0[0], -0.026, e0[1]), rad0 * 0.92, body_mat)
    add_capsule(f"{spec['id']}_RootR", to_w(s0[0], 0.026, s0[1]), to_w(e0[0], 0.026, e0[1]), rad0 * 0.92, body_mat)
    # Central sculptural dorsal spine fairing on top of root body
    mid_x = (s0[0] + e0[0]) / 2
    mid_z = (s0[1] + e0[1]) / 2
    add_capsule(f"{spec['id']}_Spine", to_w(s0[0] * 0.72, 0.0, s0[1] + rad0 * 0.65), to_w(e0[0] * 0.72, 0.0, e0[1] + rad0 * 0.65), rad0 * 0.72, body_mat)

    # Limbs with alternating lateral hip stance so each leg clears cleanly in 3D + brass servo joints & rubber feet!
    for i in range(1, len(segs)):
        s_pt, e_pt, rad, _ = segs[i]
        # Pair of splayed outer legs for stability or alternating tripod stance
        offsets = [-0.044, 0.044] if i == 2 else ([-0.048] if i % 2 == 1 else [0.048])
        # Actually make every limb a crisp bilateral pair OR authentic tripod for e014 (Three-Legged Sand Strider!)
        if spec["id"] == "e014":
            lat = [-0.044, 0.044, 0.0][i - 1]
            # Central joint hub spanning body width
            add_servo_joint(f"{spec['id']}_J{i}", to_w(s_pt[0], 0.0, s_pt[1]), rad0 * 1.15, 0.098 if lat != 0 else 0.068)
            add_capsule(f"{spec['id']}_L{i}", to_w(s_pt[0], lat, s_pt[1]), to_w(e_pt[0], lat * 1.18, e_pt[1]), rad, limb_mat)
            # Vulcanized rubber foot pad at distal tip
            foot_pos = to_w(e_pt[0], lat * 1.18, e_pt[1])
            bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=rad * 1.38, location=foot_pos)
            ft = bpy.context.active_object
            ft.scale = (1.15, 1.15, 0.78)
            bpy.ops.object.shade_smooth()
            ft.data.materials.append(mat_rubber)
        else:
            # Bilateral paired stride for e024 Beach Scribe
            add_servo_joint(f"{spec['id']}_J{i}", to_w(s_pt[0], 0.0, s_pt[1]), rad0 * 1.10, 0.090)
            for side in (-0.042, 0.042):
                add_capsule(f"{spec['id']}_L{i}_{side}", to_w(s_pt[0], side, s_pt[1]), to_w(e_pt[0], side * 1.12, e_pt[1]), rad * 1.15, limb_mat)
                foot_pos = to_w(e_pt[0], side * 1.12, e_pt[1])
                bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=rad * 1.45, location=foot_pos)
                ft = bpy.context.active_object
                ft.scale = (1.15, 1.15, 0.78)
                bpy.ops.object.shade_smooth()
                ft.data.materials.append(mat_rubber)


# Hero walker in foreground: e014 ("Three-Legged Sand Strider", ~wren-refill-a) in terracotta + warm bamboo + brass
build_creature(e014, world_x=-0.04, world_y=-0.05, yaw_deg=14, body_mat=mat_body_terra, limb_mat=mat_limb_oak, phase_shift=0.9)
# Companion walker striding further up the sunlit beach: e024 ("Beach Scribe", ~sol-seed-b) in teal + slate + brass
build_creature(e024, world_x=0.38, world_y=0.34, yaw_deg=-8, body_mat=mat_body_teal, limb_mat=mat_limb_slate, phase_shift=2.2)

# Golden hour coastal sunset sky
world = bpy.data.worlds.new("BeachWorld")
scene.world = world
world.use_nodes = True
wnt = world.node_tree
wnt.nodes.clear()
wout = wnt.nodes.new("ShaderNodeOutputWorld")
wbg = wnt.nodes.new("ShaderNodeBackground")
wbg.inputs["Strength"].default_value = 1.1
wtc = wnt.nodes.new("ShaderNodeTexCoord")
wsep = wnt.nodes.new("ShaderNodeSeparateXYZ")
wnt.links.new(wtc.outputs["Generated"], wsep.inputs["Vector"])
wmap = wnt.nodes.new("ShaderNodeMapRange")
wmap.inputs["From Min"].default_value = -0.02
wmap.inputs["From Max"].default_value = 0.55
wnt.links.new(wsep.outputs["Z"], wmap.inputs["Value"])
wramp = wnt.nodes.new("ShaderNodeValToRGB")
wramp.color_ramp.interpolation = "B_SPLINE"
wramp.color_ramp.elements[0].position = 0.0
wramp.color_ramp.elements[0].color = srgb_to_linear("#E8C496")
wramp.color_ramp.elements[1].position = 0.14
wramp.color_ramp.elements[1].color = srgb_to_linear("#F4C488")
e2 = wramp.color_ramp.elements.new(0.45)
e2.color = srgb_to_linear("#8EB7D6")
e3 = wramp.color_ramp.elements.new(0.88)
e3.color = srgb_to_linear("#3E6EA6")
wnt.links.new(wmap.outputs["Result"], wramp.inputs["Fac"])
wnt.links.new(wramp.outputs["Color"], wbg.inputs["Color"])
wnt.links.new(wbg.outputs["Background"], wout.inputs["Surface"])

# Low golden afternoon coastal sun casting long sculptural shadows across the rippled sand
sun_d = bpy.data.lights.new("BeachSun", type="SUN")
sun_d.energy = 4.6
sun_d.color = (1.0, 0.85, 0.64)
sun_d.angle = math.radians(2.2)
sun_o = bpy.data.objects.new("BeachSun", sun_d)
bpy.context.collection.objects.link(sun_o)
sun_o.rotation_euler = (Vector((0, 0, 0.1)) - Vector((-3.5, -1.8, 1.35))).to_track_quat("-Z", "Y").to_euler()

# Low beach-level photographic lens framing both full striding walkers + beach & ocean horizon
cam_data = bpy.data.cameras.new("IslandCam")
cam_data.lens = 52.0
cam_data.dof.use_dof = True
cam_data.dof.aperture_fstop = 7.1
cam_obj = bpy.data.objects.new("IslandCam", cam_data)
bpy.context.collection.objects.link(cam_obj)
scene.camera = cam_obj

cam_pos = Vector((-0.34, -1.08, 0.28))
cam_target = Vector((0.08, 0.08, 0.14))
cam_obj.location = cam_pos
cam_obj.rotation_euler = (cam_target - cam_pos).to_track_quat("-Z", "Y").to_euler()
focus_pt = Vector((-0.02, -0.04, 0.15))
cam_data.dof.focus_distance = (focus_pt - cam_pos).length

blend_path = os.path.join(SCRIPT_DIR, "cover.blend")
bpy.ops.wm.save_as_mainfile(filepath=blend_path, compress=True)

cover_path = os.path.join(SHOTS_DIR, "cover.jpg")
scene.render.filepath = cover_path
bpy.ops.render.render(write_still=True)

small_path = os.path.join(SHOTS_DIR, "cover-small.jpg")
subprocess.run(["sips", "-z", "600", "800", "-s", "format", "jpeg", "-s", "formatOptions", "90", cover_path, "--out", small_path], check=True)
print(f"Rendered {cover_path} and {small_path}")
