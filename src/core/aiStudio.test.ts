import { describe, expect, it } from 'vitest'
import { aiToolList, runAiTool, type AiContext } from './aiTools'
import { runSkill } from './skills'
import { bounds, emptyModel, faceList, isModel3, type Model3 } from './model3d'
import { FURNITURE_KINDS, outlinePoints } from './aiStudio'

const ctx = (model: Model3 = emptyModel()): AiContext => ({ model, name: 'Thử' })

describe('cổng AI: lệnh hoàn thiện sản phẩm', () => {
  it('add_furniture dựng đủ mọi loại, đúng kích thước yêu cầu', async () => {
    for (const kind of Object.keys(FURNITURE_KINDS)) {
      const r = await runAiTool(ctx(), 'add_furniture', { kind })
      expect(isModel3(r.model), kind).toBe(true)
      expect((r.data!['group_ids'] as string[]).length, kind).toBeGreaterThan(0)
    }
    const t = await runAiTool(ctx(), 'add_furniture', { kind: 'table', params: { width: 1400, depth: 700, height: 740 }, at: [1000, 0, 0], name: 'Bàn ăn' })
    const b = bounds(t.model!)!
    expect(Math.round(b.max[0] - b.min[0])).toBe(1400)
    expect(Math.round(b.max[2] - b.min[2])).toBe(740)
    expect(Math.round(b.min[0])).toBe(1000)
    expect(Object.values(t.model!.groups).every((g) => g.name.startsWith('Bàn ăn'))).toBe(true)
  })

  it('add_furniture xoay 90° thì đổi rộng và sâu, tham số lạ bị bỏ', async () => {
    const r = await runAiTool(ctx(), 'add_furniture', { kind: 'wardrobe', params: { width: 1800, depth: 600, bogus: 5 }, rotation: 90 })
    const b = bounds(r.model!)!
    // Sâu 600 gồm cả cánh, tay nắm nhô thêm 25 mm
    expect(Math.round(b.max[0] - b.min[0])).toBe(625)
    expect(Math.round(b.max[1] - b.min[1])).toBe(1800)
    expect(Object.keys(r.model!.products ?? {})).toHaveLength(1)
    await expect(runAiTool(ctx(), 'add_furniture', { kind: 'tau-vu-tru' })).rejects.toThrow(/kind/)
  })

  it('sketch_to_3d: đa giác, tròn, đường cong mượt, mỗi hình một nhóm', async () => {
    const r = await runAiTool(ctx(), 'sketch_to_3d', {
      name: 'Kệ',
      outlines: [
        { points: [[0, 0], [1200, 0], [1200, 400], [0, 400]], height: 18, z: 700, name: 'Mặt' },
        { center: [600, 200], radius: 150, height: 700, name: 'Chân tròn' },
        { points: [[0, 600], [400, 500], [800, 650], [400, 900]], smooth: true, height: 50 }
      ]
    })
    const m = r.model!
    expect((r.data!['group_ids'] as string[])).toHaveLength(3)
    expect(Object.values(m.groups).map((g) => g.name)).toContain('Kệ: Chân tròn')
    expect(bounds(m)!.max[2]).toBe(718)
    expect(faceList(m).length).toBeGreaterThan(40)
  })

  it('sketch_to_3d báo rõ đường bao hỏng và nhận tệp .sdsketch', async () => {
    await expect(runAiTool(ctx(), 'sketch_to_3d', { outlines: [{ points: [[0, 0], [10, 0]] }] })).rejects.toThrow(/3 tới 400/)
    await expect(runAiTool(ctx(), 'sketch_to_3d', {})).rejects.toThrow(/outlines/)
    const sketch = { version: 1, name: 'Bàn', shapes: [{ id: 's1', kind: 'path', closed: true, visible: true, role: 'outline', name: 'Mặt', nodes: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 500 }, { x: 0, y: 500 }] }] }
    const r = await runAiTool(ctx(), 'sketch_to_3d', { sketch, height: 450 })
    expect(bounds(r.model!)!.max[2]).toBe(450)
  })

  it('outlinePoints elip có đủ 32 điểm', () => {
    expect(outlinePoints({ center: [0, 0], radius: 100, radius_y: 50 })).toHaveLength(32)
  })

  it('compose_prompt3d soạn tiếng Anh theo loại sản phẩm, chỉ đọc', async () => {
    const r = await runAiTool(ctx(), 'compose_prompt3d', { text: 'tủ áo gỗ sồi', skill: 'wardrobe' })
    expect(r.model).toBeUndefined()
    expect(String(r.data!['prompt'])).toMatch(/wardrobe/)
    expect(aiToolList().find((t) => t.name === 'compose_prompt3d')!.access).toBe('read')
    expect(aiToolList().find((t) => t.name === 'add_furniture')!.access).toBe('edit')
    expect(aiToolList().find((t) => t.name === 'export')!.access).toBe('files')
  })

  it('chuỗi lệnh dùng kết quả add_furniture ở bước sau', async () => {
    const r = await runSkill(ctx(), { id: 'chuoi-lenh', name: 'x', description: '', params: [], steps: [
      { tool: 'add_furniture', args: { kind: 'bookshelf' } },
      { tool: 'set_material', args: { ids: '$1.group_ids', color: '#aa5500' } }
    ] })
    expect(faceList(r.model).every((f) => f.color === '#aa5500')).toBe(true)
  })
})
