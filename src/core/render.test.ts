import { describe, expect, it } from 'vitest'
import { BLENDER_SCRIPT, blenderScene, parseBlenderLine } from './blenderRender'
import { RENDER_LIGHTS, RENDER_QUALITY, renderSize } from './renderPresets'

describe('render', () => {
  it('cỡ ảnh theo khung nhìn giữ tỉ lệ, cạnh dài tối đa 1600', () => {
    expect(renderSize('fhd', 10, 10)).toEqual([1920, 1080])
    expect(renderSize('view', 2000, 1000)).toEqual([1600, 800])
    expect(renderSize('view', 800, 600)).toEqual([800, 600])
  })

  it('cảnh Blender: giới hạn cỡ ảnh và số mẫu, bỏ camera hỏng', () => {
    const cam = { position: [2, -3, 1.5] as [number, number, number], target: [0, 0, 0.4] as [number, number, number], fovDeg: 45 }
    const s = blenderScene({ glb: 'a.glb', out: 'b.png', width: 99999, height: 10, samples: 0, camera: cam, light: RENDER_LIGHTS[1]! })
    expect([s.width, s.height, s.samples, s.device]).toEqual([7680, 64, 1, 'auto'])
    expect(s.light.sun).toBe(RENDER_LIGHTS[1]!.sun)
    expect(() => blenderScene({ glb: 'a', out: 'b', width: 100, height: 100, samples: 8, camera: { ...cam, fovDeg: NaN }, light: RENDER_LIGHTS[0]! })).toThrow()
    expect(RENDER_QUALITY.every((q) => q.cycles < q.samples)).toBe(true)
  })

  it('đọc tiến độ và lỗi từ dòng in của Blender', () => {
    expect(parseBlenderLine('Fra:1 Mem:85.60M (Peak 120.5M) | Time:00:01.23 | Remaining:00:10.12 | Scene, ViewLayer | Sample 12/128')).toEqual({ samples: [12, 128] })
    expect(parseBlenderLine('SDRAW_STAGE Thiết bị METAL')).toEqual({ stage: 'Thiết bị METAL' })
    expect(parseBlenderLine('SDRAW_ERROR Mô hình trống')).toEqual({ error: 'Mô hình trống' })
    expect(parseBlenderLine('Blender 4.2.3 (hash abc)')).toBeNull()
  })

  it('script Blender đọc cảnh từ đối số sau "--", có GPU, khử nhiễu, báo lỗi rõ', () => {
    for (const s of ['sys.argv.index("--")', 'import_scene.gltf', 'OPENIMAGEDENOISE', '"METAL", "OPTIX", "CUDA"', 'SDRAW_ERROR', 'write_still=True']) expect(BLENDER_SCRIPT).toContain(s)
  })
})
