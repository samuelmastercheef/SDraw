import { describe, expect, it } from 'vitest'
import { runAiTool } from './aiTools'
import { emptyModel, addBox, type Model3 } from './model3d'
import { autoDims, buildDrawingSet, dxfText, pageToSvg, projectSheetView, setToDxf } from './layout2d'
import { bomToCsv, materialBom } from './materialBom'

async function wardrobe(): Promise<Model3> {
  const r = await runAiTool({ model: emptyModel(), name: 'Tủ áo' }, 'add_furniture', { kind: 'wardrobe', params: { width: 1750, depth: 556, height: 2400, doors: 3 } })
  return r.model!
}

describe('dàn trang bản vẽ', () => {
  it('dàn đủ hình lên A3, chọn tỉ lệ chuẩn và có tờ bảng kê', async () => {
    const m = await wardrobe()
    const set = buildDrawingSet(m, { title: 'Tủ áo', client: 'Anh Minh' })
    expect(set.paper).toBe('A3')
    expect([20, 25, 30, 40, 50]).toContain(set.scale)
    expect(set.pages[0]!.views.map((v) => v.d.view).sort()).toEqual(['front', 'iso', 'left', 'section_a', 'section_b', 'top'])
    expect(set.pages.some((p) => p.kind === 'bom')).toBe(true)
    expect(set.warnings).toEqual([])
    // Không hình nào tràn ra ngoài vùng vẽ hay đè lên nhau
    const [x0, y0, x1, y1] = set.pages[0]!.area
    const vs = set.pages[0]!.views
    for (const v of vs) { expect(v.x).toBeGreaterThanOrEqual(x0 - 0.01); expect(v.y).toBeGreaterThanOrEqual(y0 - 0.01); expect(v.x + v.w).toBeLessThanOrEqual(x1 + 0.01); expect(v.y + v.h).toBeLessThanOrEqual(y1 + 0.01) }
    for (const a of vs) for (const b of vs) if (a !== b) expect(a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01).toBe(true)
    const svg = pageToSvg(set, 0)
    expect(svg).toContain('MẶT CẮT A-A')
    expect(svg).toContain('Anh Minh')
    expect(pageToSvg(set, 1)).toContain('BẢNG THỐNG KÊ VẬT LIỆU')
  })

  it('tự ghi chuỗi kích thước theo các vách và kích thước tổng', async () => {
    const m = await wardrobe()
    const d = projectSheetView(m, 'front')
    const dims = autoDims(d, 20)
    const total = dims.filter((x) => Math.abs(x.value - 1750) < 1)
    expect(total.length).toBeGreaterThanOrEqual(1)
    const horiz = dims.filter((x) => Math.abs(x.a[1] - x.b[1]) < 1e-6 && Math.abs(x.value - 1750) > 1)
    // Chuỗi kích thước cộng lại bằng tổng
    if (horiz.length) expect(Math.round(horiz.reduce((s, x) => s + x.value, 0))).toBe(1750)
    const vert = dims.filter((x) => Math.abs(x.a[0] - x.b[0]) < 1e-6)
    expect(vert.some((x) => Math.abs(x.value - 2400) < 1)).toBe(true)
  })

  it('mặt cắt có nét cắt và bỏ phần trước mặt cắt', () => {
    let m = emptyModel()
    m = addBox(m, [0, 0, 0], 1000, 600, 800, { name: 'Thân' }).model
    m = addBox(m, [0, 0, 800], 1000, 600, 20, { name: 'Mặt' }).model
    const s = projectSheetView(m, 'section_b')
    expect(s.segments.some((x) => x.cut)).toBe(true)
    const iso = projectSheetView(m, 'iso')
    expect(iso.segments.length).toBeGreaterThan(6)
  })

  it('xuất DXF có lớp và chữ tiếng Việt dạng \\U+', async () => {
    const set = buildDrawingSet(await wardrobe(), { title: 'Tủ áo' }, { paper: 'A2' })
    const dxf = setToDxf(set)
    for (const l of ['KHUNG', 'NET', 'CAT', 'KICHTHUOC', 'BANG']) expect(dxf).toContain(`\n${l}\n`)
    expect(dxf).toContain('EOF')
    expect(dxfText('Mặt')).toBe('M\\U+1EB7t')
  })

  it('khổ nhỏ hoặc tỉ lệ ép quá lớn thì cảnh báo', async () => {
    const set = buildDrawingSet(await wardrobe(), { title: 'Tủ' }, { paper: 'A4', scale: 5 })
    expect(set.warnings.length).toBe(1)
  })
})

describe('bảng thống kê vật liệu', () => {
  it('gộp chi tiết giống nhau, cộng theo vật liệu, ước số tấm', async () => {
    const m = await wardrobe()
    const b = materialBom(m)
    expect(b.parts.length).toBeGreaterThan(0)
    expect(b.parts.reduce((s, p) => s + p.qty, 0)).toBe(b.pieces)
    for (const p of b.parts) expect(p.L >= p.W && p.W >= p.T).toBe(true)
    expect(b.materials[0]!.tag).toBe('MAT-01')
    const csv = bomToCsv(b, 'Tủ áo')
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv).toContain('Ước số tấm')
  })
})

describe('thư viện block', () => {
  it('mọi block dựng được với thông số mặc định, có vai trò và vật liệu', async () => {
    const { blockList, placeBlock } = await import('./blocks')
    for (const b of blockList()) {
      const r = placeBlock(emptyModel(), b.id)
      expect(r.groupIds.length).toBeGreaterThan(0)
      const f = Object.values(r.model.faces)[0]!
      expect(f.material).toBeTruthy()
      expect(r.size.w).toBeGreaterThan(0)
    }
  })
  it('đặt block đúng góc trái phía sau, kẹp thông số, xoay được', async () => {
    const { placeBlock } = await import('./blocks')
    const { bounds } = await import('./model3d')
    const r = placeBlock(emptyModel(), 'tu-ao', { width: 99999, depth: 600, height: 2400, doors: 2 }, [1000, 500, 0])
    expect(r.params['width']).toBe(3000)
    const b = bounds(r.model)!
    expect(Math.round(b.min[0])).toBe(1000)
    expect(Math.round(b.max[1])).toBe(500)
    expect(Math.round(b.min[2])).toBe(0)
    const roles = new Set(Object.values(r.model.groups).map((g) => g.role))
    for (const role of ['hong', 'canh', 'tay-nam', 'thanh-treo', 'vach-hau']) expect(roles.has(role)).toBe(true)
    const bom = materialBom(r.model)
    expect(bom.materials.length).toBeGreaterThanOrEqual(3)
    expect(bom.parts.find((p) => p.name === 'Tủ áo: Cánh')?.qty).toBe(2)
    const rot = placeBlock(emptyModel(), 'ke-sach', {}, [0, 0, 0], 90)
    const rb = bounds(rot.model)!
    expect(Math.round(rb.max[1] - rb.min[1])).toBe(900)
  })
  it('lưu phần đang chọn thành block rồi chèn lại giữ vai trò, vật liệu', async () => {
    const { extractBlock, insertBlockModel, placeBlock } = await import('./blocks')
    const { bounds, faceList } = await import('./model3d')
    const src = placeBlock(emptyModel(), 'ban-an').model
    const blk = extractBlock(src, Object.keys(src.faces))
    const bb = bounds(blk)!
    expect(Math.round(bb.min[0])).toBe(0)
    expect(Math.round(bb.max[1])).toBe(0)
    const host = placeBlock(emptyModel(), 'tuong').model
    const r = insertBlockModel(host, blk, [5000, 0, 0], 0, 'Bàn ăn A')
    expect(faceList(r.model).length).toBe(faceList(host).length + faceList(blk).length)
    expect(Object.values(r.model.groups).some((g) => g.name.startsWith('Bàn ăn A:') && g.role === 'chan')).toBe(true)
    const { isModel3 } = await import('./model3d')
    expect(isModel3(r.model)).toBe(true)
  })
  it('lệnh AI place_block, material_bom, drawing_set', async () => {
    let r = await runAiTool({ model: emptyModel(), name: 'Bếp' }, 'place_block', { block: 'tu-bep-duoi', params: { width: 1800 } })
    const m = r.model!
    r = await runAiTool({ model: m, name: 'Bếp' }, 'material_bom', {})
    expect(r.text).toContain('MAT-01')
    r = await runAiTool({ model: m, name: 'Bếp' }, 'drawing_set', { format: 'pdf', paper: 'A3', client: 'Chị Lan' })
    expect(r.file?.kind).toBe('pdf')
    expect(String(r.file?.data).match(/<svg/g)!.length).toBeGreaterThanOrEqual(2)
    r = await runAiTool({ model: m, name: 'Bếp' }, 'drawing_set', { format: 'csv' })
    expect(r.file?.kind).toBe('csv')
    await expect(runAiTool({ model: m, name: 'Bếp' }, 'drawing_set', { format: 'png' })).rejects.toThrow(/cửa sổ/)
  })
})
