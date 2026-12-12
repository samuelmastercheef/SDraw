/**
 * Render chuẩn bằng Blender Cycles chạy ngầm (`blender -b`): S Draw xuất GLB (SDraw Asset) và tệp cảnh JSON
 * (camera, ánh sáng, cỡ ảnh, số mẫu), Blender dựng cảnh, render bằng GPU (Metal trên Mac M, OptiX/CUDA/HIP trên Windows),
 * khử nhiễu OpenImageDenoise, ghi PNG. Blender được gọi như chương trình riêng, không ghép mã GPL vào S Draw.
 */
import type { RenderLight } from './renderPresets'

export interface BlenderScene {
  glb: string
  out: string
  width: number
  height: number
  samples: number
  /** Toạ độ mét, Z lên, đúng như khung 3D S Draw (Blender cũng Z lên nên dùng thẳng) */
  camera: { position: [number, number, number]; target: [number, number, number]; fovDeg: number }
  light: Pick<RenderLight, 'background' | 'floor' | 'env' | 'sun' | 'sunColor' | 'sunDir' | 'exposure'>
  /** 'auto' thử GPU trước, không có thì CPU */
  device: 'auto' | 'cpu'
}

export function blenderScene(input: {
  glb: string; out: string; width: number; height: number; samples: number
  camera: BlenderScene['camera']; light: RenderLight; device?: 'auto' | 'cpu'
}): BlenderScene {
  const { background, floor, env, sun, sunColor, sunDir, exposure } = input.light
  const finite = (v: number[]) => v.every((x) => Number.isFinite(x))
  if (!finite([...input.camera.position, ...input.camera.target, input.camera.fovDeg])) throw new Error('Camera không hợp lệ')
  return {
    glb: input.glb, out: input.out,
    width: Math.max(64, Math.min(7680, Math.round(input.width))), height: Math.max(64, Math.min(7680, Math.round(input.height))),
    samples: Math.max(1, Math.min(8192, Math.round(input.samples))),
    camera: { ...input.camera, fovDeg: Math.max(5, Math.min(120, input.camera.fovDeg)) },
    light: { background, floor, env, sun, sunColor, sunDir, exposure },
    device: input.device ?? 'auto'
  }
}

/** Đọc tiến độ từ dòng in của Blender: "| Sample 12/128" (Cycles) và dòng SDRAW riêng của script. */
export function parseBlenderLine(line: string): { samples?: [number, number]; stage?: string; error?: string } | null {
  const sm = /Sample (\d+)\/(\d+)/.exec(line)
  if (sm) return { samples: [Number(sm[1]), Number(sm[2])] }
  const st = /^SDRAW_STAGE (.+)$/.exec(line.trim())
  if (st) return { stage: st[1]! }
  const er = /^SDRAW_ERROR (.+)$/.exec(line.trim())
  if (er) return { error: er[1]! }
  if (/^Error:|Traceback|Exception:/.test(line.trim())) return { error: line.trim().slice(0, 300) }
  return null
}

/** Script Python chạy trong Blender 3.6 trở lên: blender -b --factory-startup -P script.py -- scene.json */
export const BLENDER_SCRIPT = String.raw`
import bpy, sys, json, math
from mathutils import Vector, Color

def stage(s):
    print("SDRAW_STAGE " + s, flush=True)

argv = sys.argv[sys.argv.index("--") + 1:]
cfg = json.load(open(argv[0], encoding="utf-8"))
L = cfg["light"]

def hex_rgb(h):
    c = Color()
    c.r, c.g, c.b = (int(h[i:i + 2], 16) / 255.0 for i in (1, 3, 5))
    # Màu nhập dạng sRGB, Blender làm việc tuyến tính
    return tuple(((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in (c.r, c.g, c.b))

try:
    stage("Mở cảnh")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    stage("Nhập mô hình")
    bpy.ops.import_scene.gltf(filepath=cfg["glb"])
    meshes = [o for o in scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError("Mô hình trống")

    # Mặt tô màu trơn dùng màu đỉnh (COLOR_0): nối vào màu nền cho chắc ở mọi bản Blender
    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.name.startswith("Màu"):
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf and not bsdf.inputs["Base Color"].is_linked:
            vc = nt.nodes.new("ShaderNodeVertexColor")
            nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])

    lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
    for o in meshes:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector((min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)))
            hi = Vector((max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)))
    center = (lo + hi) / 2
    r = max(0.5, (hi - lo).length / 2)

    stage("Dựng ánh sáng")
    bpy.ops.mesh.primitive_plane_add(size=r * 40, location=(center.x, center.y, lo.z - 0.0005))
    floor = bpy.context.active_object
    floor.name = "San studio"
    fm = bpy.data.materials.new("San studio")
    fm.use_nodes = True
    fb = fm.node_tree.nodes.get("Principled BSDF")
    fb.inputs["Base Color"].default_value = (*hex_rgb(L["floor"]), 1)
    fb.inputs["Roughness"].default_value = 0.92
    floor.data.materials.append(fm)

    world = bpy.data.worlds.new("SDraw")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (*hex_rgb(L["background"]), 1)
    bg.inputs["Strength"].default_value = 1.0 * L["env"] + 0.25

    sd = Vector(L["sunDir"]).normalized()
    sun_data = bpy.data.lights.new("Mat troi", type="SUN")
    sun_data.energy = L["sun"] * 2.2
    sun_data.color = hex_rgb(L["sunColor"])
    sun_data.angle = math.radians(3.0)
    sun = bpy.data.objects.new("Mat troi", sun_data)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (-sd).to_track_quat("-Z", "Y").to_euler()

    # Hộp đèn lớn phía trước trên cao, giống phòng chụp sản phẩm
    key_data = bpy.data.lights.new("Den hop", type="AREA")
    key_data.shape = "RECTANGLE"; key_data.size = r * 3; key_data.size_y = r * 2
    key_data.energy = 60 * r * r * L["env"]
    key = bpy.data.objects.new("Den hop", key_data)
    scene.collection.objects.link(key)
    cp = Vector(cfg["camera"]["position"])
    key.location = center + ((cp - center).normalized() + Vector((0, 0, 1.2))).normalized() * r * 3
    key.rotation_euler = (center - key.location).to_track_quat("-Z", "Y").to_euler()

    stage("Đặt camera")
    cam_data = bpy.data.cameras.new("Camera")
    cam_data.sensor_fit = "VERTICAL"
    cam_data.angle = math.radians(cfg["camera"]["fovDeg"])
    cam_data.clip_start = 0.01; cam_data.clip_end = 1000
    cam = bpy.data.objects.new("Camera", cam_data)
    scene.collection.objects.link(cam)
    cam.location = cp
    cam.rotation_euler = (Vector(cfg["camera"]["target"]) - cp).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    stage("Cài Cycles")
    scene.render.engine = "CYCLES"
    cy = scene.cycles
    cy.samples = int(cfg["samples"])
    cy.use_adaptive_sampling = True
    cy.use_denoising = True
    try:
        cy.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    cy.max_bounces = 8; cy.transmission_bounces = 12; cy.glossy_bounces = 6
    gpu = "CPU"
    if cfg.get("device", "auto") != "cpu":
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for backend in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
            try:
                prefs.compute_device_type = backend
                prefs.get_devices()
                devs = [d for d in prefs.devices if d.type == backend]
                if devs:
                    for d in prefs.devices:
                        d.use = d.type == backend
                    cy.device = "GPU"
                    gpu = backend
                    break
            except Exception:
                continue
    stage("Thiết bị " + gpu)

    scene.render.resolution_x = int(cfg["width"]); scene.render.resolution_y = int(cfg["height"])
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    for vt in ("AgX", "Filmic", "Standard"):
        try:
            scene.view_settings.view_transform = vt
            break
        except Exception:
            continue
    scene.view_settings.exposure = math.log2(max(0.1, float(L["exposure"])))
    scene.render.filepath = cfg["out"]

    stage("Render")
    bpy.ops.render.render(write_still=True)
    stage("Xong")
except Exception as e:
    print("SDRAW_ERROR " + str(e).replace("\n", " "), flush=True)
    sys.exit(1)
`
