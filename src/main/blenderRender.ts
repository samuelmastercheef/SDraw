import { app, ipcMain, type BrowserWindow } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { BLENDER_SCRIPT, blenderScene, parseBlenderLine } from '../core/blenderRender'
import { RENDER_LIGHTS } from '../core/renderPresets'
import { createTools } from './tools'

/**
 * Render bằng Blender chạy ngầm: kịch bản Python cố định (không nhận mã từ AI) và tham số đã kiểm tra.
 * Blender được gọi như một chương trình riêng (blender -b), không ghép mã GPL vào S Draw.
 */

export interface RenderOpts { view: 'iso' | 'front' | 'top' | 'left' | 'right'; engine: 'cycles' | 'eevee'; samples: number; width: number; height: number }

const clamp = (v: unknown, lo: number, hi: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v))) : def)

export function parseRenderArgs(a: Record<string, unknown>): RenderOpts {
  const views = ['iso', 'front', 'top', 'left', 'right'] as const
  return {
    view: views.includes(a['view'] as RenderOpts['view']) ? (a['view'] as RenderOpts['view']) : 'iso',
    engine: a['engine'] === 'eevee' ? 'eevee' : 'cycles',
    samples: clamp(a['samples'], 1, 512, 48),
    width: clamp(a['width'], 256, 2560, 1280),
    height: clamp(a['height'], 256, 2560, 960)
  }
}

export function blenderArgs(script: string, input: string, output: string, o: RenderOpts): string[] {
  return ['-b', '--factory-startup', '--python-exit-code', '1', '--python', script, '--', input, output, o.view, o.engine, String(o.samples), String(o.width), String(o.height)]
}

/** Nhập GLB, đặt sàn, ánh sáng trời + đèn vùng, camera nhìn theo hướng chọn, render ra PNG. */
export const BLENDER_RENDER_PY = String.raw`
import sys, math, bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
inp, out, view, engine, samples, width, height = argv[0], argv[1], argv[2], argv[3], int(argv[4]), int(argv[5]), int(argv[6])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=inp)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not meshes:
    raise SystemExit('no mesh')

lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
for o in meshes:
    for c in o.bound_box:
        p = o.matrix_world @ Vector(c)
        lo = Vector((min(lo.x, p.x), min(lo.y, p.y), min(lo.z, p.z)))
        hi = Vector((max(hi.x, p.x), max(hi.y, p.y), max(hi.z, p.z)))
center = (lo + hi) / 2
size = max((hi - lo).length, 0.3)

scn = bpy.context.scene
# San
bpy.ops.mesh.primitive_plane_add(size=size * 20, location=(center.x, center.y, lo.z - 0.0005))
floor = bpy.context.active_object
fm = bpy.data.materials.new('San'); fm.use_nodes = True
fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.82, 0.82, 0.8, 1)
fm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.8
floor.data.materials.append(fm)

# Troi va den
world = bpy.data.worlds.new('Troi'); scn.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (0.9, 0.93, 0.96, 1); bg.inputs['Strength'].default_value = 0.6
sun = bpy.data.objects.new('Mat troi', bpy.data.lights.new('Mat troi', 'SUN'))
sun.data.energy = 3.0; sun.data.angle = math.radians(8)
sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(35))
scn.collection.objects.link(sun)
area = bpy.data.objects.new('Den vung', bpy.data.lights.new('Den vung', 'AREA'))
area.data.energy = 250 * size * size; area.data.size = size
area.location = center + Vector((-size, -size, size * 1.5))
scn.collection.objects.link(area)
area.rotation_euler = (center - area.location).to_track_quat('-Z', 'Y').to_euler()

# Camera
dirs = {'iso': (0.55, -0.8, 0.6), 'front': (0, -1, 0.12), 'top': (0, -0.001, 1), 'left': (-1, 0, 0.12), 'right': (1, 0, 0.12)}
d = Vector(dirs.get(view, dirs['iso'])).normalized()
cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
cam.data.lens = 50
scn.collection.objects.link(cam); scn.camera = cam
cam.location = center + d * size * 1.9
cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()

scn.render.resolution_x = width; scn.render.resolution_y = height; scn.render.resolution_percentage = 100
scn.render.image_settings.file_format = 'PNG'
scn.render.filepath = out
try:
    scn.view_settings.view_transform = 'AgX'
except Exception:
    scn.view_settings.view_transform = 'Filmic'
if engine == 'eevee':
    for name in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try:
            scn.render.engine = name; break
        except Exception:
            pass
    try:
        scn.eevee.taa_render_samples = samples
    except Exception:
        pass
else:
    scn.render.engine = 'CYCLES'
    scn.cycles.samples = samples
    scn.cycles.use_denoising = True
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for t in ('METAL', 'OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
            try:
                prefs.compute_device_type = t; prefs.get_devices()
                if any(dv.type == t for dv in prefs.devices):
                    for dv in prefs.devices: dv.use = True
                    scn.cycles.device = 'GPU'; break
            except Exception:
                pass
    except Exception:
        pass
bpy.ops.render.render(write_still=True)
`

/**
 * Render chuẩn: ghi GLB + cảnh JSON + script vào userData/render/<thời điểm>/, chạy Blender ngầm,
 * báo tiến độ về giao diện, trả ảnh PNG. Một lần render một lúc, huỷ được.
 */

export interface BlenderRenderRequest {
  glb: Uint8Array
  width: number
  height: number
  samples: number
  light: string
  camera: { position: [number, number, number]; target: [number, number, number]; fovDeg: number }
  device?: 'auto' | 'cpu'
}

export function registerBlenderRender(win: () => BrowserWindow | null): void {
  const tools = createTools({ root: join(app.getPath('userData'), 'tools') })
  let proc: ChildProcess | null = null
  const send = (p: { stage?: string; samples?: [number, number]; log?: string }) => win()?.webContents.send('render:progress', p)

  ipcMain.handle('render:blenderStatus', () => ({ path: tools.locate('blender') }))
  ipcMain.handle('render:cancel', () => { proc?.kill(); return true })
  ipcMain.handle('render:blender', async (_e, req: BlenderRenderRequest) => {
    if (proc) throw new Error('Đang render, chờ xong hoặc bấm Huỷ')
    if (!(req?.glb instanceof Uint8Array) || req.glb.length < 20) throw new Error('Thiếu mô hình')
    const bin = tools.locate('blender')
    if (!bin) throw new Error('Chưa cài Blender. Mở "Công cụ trên máy" để cài (miễn phí), rồi render lại.')
    const light = RENDER_LIGHTS.find((l) => l.id === req.light) ?? RENDER_LIGHTS[0]!
    const base = join(app.getPath('userData'), 'render')
    const dir = join(base, new Date().toISOString().replace(/[:.]/g, '-'))
    await mkdir(dir, { recursive: true })
    // Giữ 5 lần render gần nhất để xem lại hoặc gỡ lỗi
    try { for (const old of (await readdir(base)).sort().slice(0, -5)) await rm(join(base, old), { recursive: true, force: true }) } catch { /* bỏ qua */ }
    const scene = blenderScene({ glb: join(dir, 'model.glb'), out: join(dir, 'render.png'), width: req.width, height: req.height, samples: req.samples, camera: req.camera, light, ...(req.device ? { device: req.device } : {}) })
    await writeFile(scene.glb, req.glb)
    await writeFile(join(dir, 'scene.json'), JSON.stringify(scene, null, 1), 'utf8')
    await writeFile(join(dir, 'render.py'), BLENDER_SCRIPT, 'utf8')
    const tail: string[] = []
    let lastError = ''
    const code = await new Promise<number>((resolve, reject) => {
      const p = spawn(bin, ['-b', '--factory-startup', '--python-exit-code', '1', '-P', join(dir, 'render.py'), '--', join(dir, 'scene.json')], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      proc = p
      let buf = ''
      const onData = (d: Buffer) => {
        buf += d.toString('utf8')
        const lines = buf.split(/\r?\n|\r/)
        buf = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.trim()) continue
          tail.push(line); if (tail.length > 40) tail.shift()
          const r = parseBlenderLine(line)
          if (r?.error) lastError = r.error
          if (r?.stage || r?.samples) send({ ...(r.stage ? { stage: r.stage } : {}), ...(r.samples ? { samples: r.samples } : {}) })
        }
      }
      p.stdout?.on('data', onData); p.stderr?.on('data', onData)
      p.on('error', reject)
      p.on('close', (c, sig) => resolve(sig ? -1 : (c ?? -1)))
    }).finally(() => { proc = null })
    await writeFile(join(dir, 'blender.log'), tail.join('\n'), 'utf8').catch(() => undefined)
    if (code === -1) throw new Error('Đã huỷ render')
    if (code !== 0) throw new Error(lastError || `Blender dừng với mã ${code}. Nhật ký: ${join(dir, 'blender.log')}`)
    const png = new Uint8Array(await readFile(scene.out))
    return { png, path: scene.out }
  })
}
