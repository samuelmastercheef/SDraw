import { describe, expect, it } from 'vitest'
import { newSimpleSketch, newTableSketch, newChairSketch, rebuildFromParams } from './furniture'
import { fitParts, partsFor } from './parts'
import { newSofaSketch } from './sofa'
import { sketchSize, type SketchDoc } from './shapes'

const all = (): SketchDoc[] => [
  newSofaSketch('straight'), newSofaSketch('L'), newSofaSketch('round'),
  newTableSketch('rect'), newTableSketch('round'), newTableSketch('oval'), newChairSketch(),
  newSimpleSketch('Giường'), newSimpleSketch('Kệ sách'), newSimpleSketch('Tủ quần áo')
]

describe('dựng 3D từ thông số (cùng block với Dựng 3D)', () => {
  it('mọi loại: khối dương, chạm sàn, có vai trò và vật liệu, khớp kích thước phác thảo', () => {
    for (const doc of all()) {
      const parts = partsFor(doc)!
      expect(parts.length, doc.name).toBeGreaterThan(1)
      const { w, d } = sketchSize(doc)
      for (const p of parts) {
        expect(p.w, `${doc.name}/${p.name}`).toBeGreaterThan(0)
        expect(p.d).toBeGreaterThan(0)
        expect(p.h).toBeGreaterThan(0)
        expect(p.x).toBeGreaterThanOrEqual(0)
        expect(p.y).toBeGreaterThanOrEqual(0)
        expect(p.z).toBeGreaterThanOrEqual(0)
        expect(p.role, `${doc.name}/${p.name} thiếu vai trò`).toBeTruthy()
        expect(p.mat, `${doc.name}/${p.name} thiếu vật liệu`).toBeTruthy()
        expect(p.z + p.h, `${doc.name}/${p.name} vượt cao`).toBeLessThanOrEqual(Math.max(doc.heightMm, 1400) + 1)
      }
      expect(Math.min(...parts.map((p) => p.z)), doc.name).toBe(0)
      // Khung bao bằng kích thước phác thảo, trừ tay nắm nhô ra và giường (phác thảo ghi cỡ nệm, khung ôm ngoài)
      const body = parts.filter((p) => p.role !== 'tay-nam')
      const bw = Math.max(...body.map((p) => p.x + p.w)), bd = Math.max(...body.map((p) => p.y + p.d)) - Math.min(...body.map((p) => p.y))
      if (doc.category === 'Giường') { expect(bw).toBe(w + 60); continue }
      expect(bw, `${doc.name} rộng`).toBe(w)
      if (doc.category !== 'Sofa') expect(bd, `${doc.name} sâu`).toBe(d)
    }
  })
  it('giá trị cực biên vẫn cho khối hợp lệ', () => {
    const tiny = rebuildFromParams(newSofaSketch('straight'), { width: 900, depth: 600, height: 300 })
    const tall = rebuildFromParams(newSimpleSketch('Tủ quần áo'), { width: 5000, depth: 900, height: 3000, doors: 8 })
    for (const doc of [tiny, tall]) for (const p of partsFor(doc)!) { expect(p.w).toBeGreaterThan(0); expect(p.h).toBeGreaterThan(0) }
  })
  it('bàn: mặt bàn ở trên cùng, bốn chân chạm sàn; bàn tròn có mặt elip', () => {
    const parts = partsFor(newTableSketch('rect'))!
    const top = parts.find((p) => p.name === 'Mặt bàn')!
    expect(top.z + top.h).toBe(750)
    expect(parts.filter((p) => p.role === 'chan' && p.z === 0)).toHaveLength(4)
    expect(partsFor(newTableSketch('round'))!.find((p) => p.name === 'Mặt bàn')!.kind).toBe('ellipse')
  })
  it('tủ áo đủ len chân, thanh treo, tay nắm, hậu mỏng; kệ có n + 1 tấm ngang', () => {
    const tu = partsFor(newSimpleSketch('Tủ quần áo', { doors: 4 }))!
    expect(tu.filter((p) => p.role === 'canh')).toHaveLength(4)
    for (const role of ['chan-de', 'thanh-treo', 'tay-nam']) expect(tu.some((p) => p.role === role), role).toBe(true)
    expect(tu.find((p) => p.role === 'vach-hau')!.d).toBeLessThanOrEqual(10)
    const shelf = partsFor(newSimpleSketch('Kệ sách', { shelves: 5 }))!
    expect(shelf.filter((p) => p.role === 'ke')).toHaveLength(6)
  })
  it('sofa: đệm ngồi dày 150 mm, mặt đệm cao khoảng 430 mm; chữ L có thêm đế và đệm', () => {
    const s = partsFor(newSofaSketch('straight'))!
    const seat = s.find((p) => p.name === 'Đệm ngồi 1')!
    expect(seat.h).toBe(150)
    expect(seat.z + seat.h).toBeGreaterThanOrEqual(420)
    expect(seat.z + seat.h).toBeLessThanOrEqual(450)
    const names = partsFor(newSofaSketch('L'))!.map((p) => p.name)
    expect(names).toContain('Đế chữ L')
    expect(names).toContain('Đệm chữ L')
    expect(s.map((p) => p.name)).not.toContain('Đế chữ L')
  })
  it('giường: phác thảo ghi cỡ nệm, nệm 3D đúng cỡ đó', () => {
    const nem = partsFor(newSimpleSketch('Giường'))!.find((p) => p.role === 'nem')!
    expect([nem.w, nem.d]).toEqual([1600, 2000])
  })
  it('co giãn theo kích thước trong bố cục', () => {
    const doc = newSimpleSketch('Kệ sách')
    const fit = fitParts(partsFor(doc)!, doc, 1600, 300, 1800)
    expect(Math.max(...fit.map((p) => p.x + p.w))).toBe(1600)
  })
  it('loại chưa hỗ trợ trả về null', () => {
    expect(partsFor({ ...newChairSketch(), category: 'Khác' })).toBeNull()
  })
})
