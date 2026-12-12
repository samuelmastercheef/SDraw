import { describe, expect, it } from 'vitest'
import { addBox, bounds, emptyModel, faceList, setFaceColor } from './model3d'
import { fitImported, removeBackground, shapePrompt, standardSize } from './imageTo3d'

function img(w: number, h: number, bg: [number, number, number], box: [number, number, number, number], fg: [number, number, number]) {
  const a = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const inside = x >= box[0] && x < box[2] && y >= box[1] && y < box[3]
    const c = inside ? fg : bg
    a.set([...c, 255], (y * w + x) * 4)
  }
  return a
}

describe('ảnh thành model trắng', () => {
  it('tách nền trơn từ mép vào, giữ vật thể', () => {
    const a = img(20, 20, [250, 250, 248], [5, 5, 15, 15], [120, 80, 50])
    const r = removeBackground(a, 20, 20)
    expect(r.hadAlpha).toBe(false)
    expect(r.removed).toBe(400 - 100)
    expect(a[(10 * 20 + 10) * 4 + 3]).toBe(255)
    expect(a[3]).toBe(0)
    // Ảnh đã có nền trong suốt thì giữ nguyên
    const b = img(10, 10, [0, 0, 0], [0, 0, 0, 0], [0, 0, 0])
    for (let i = 0; i < 30; i++) b[i * 4 + 3] = 0
    expect(removeBackground(b, 10, 10)).toEqual({ removed: 0, hadAlpha: true })
  })

  it('co đúng kích thước thật, đặt lên sàn, bỏ màu AI', () => {
    const r = addBox(emptyModel(), [100, 200, -50], 2, 1, 1)
    const m0 = setFaceColor(r.model, faceList(r.model).map((f) => f.id), '#ff0000')
    const fit = fitImported(m0, r.groupId, { width: 1800, place: [500, 0, 0] })
    const b = bounds(fit.model)!
    expect(b.max[0] - b.min[0]).toBeCloseTo(1800)
    expect(b.max[2] - b.min[2]).toBeCloseTo(900)
    expect(b.min[2]).toBeCloseTo(0)
    expect((b.min[0] + b.max[0]) / 2).toBeCloseTo(500)
    expect(faceList(fit.model).every((f) => !f.color)).toBe(true)
    expect(fitImported(m0, r.groupId, { height: 450 }).factor).toBeCloseTo(450)
    expect(standardSize('sofa')).toEqual([2100, 900, 820])
    expect(shapePrompt('sofa')).toContain('sofa')
  })

  it('mô hình đã có món khác: chỉ đo model vừa nhập', () => {
    const host = addBox(emptyModel(), [0, 0, 0], 4000, 4000, 3000).model
    const r = addBox(host, [9000, 0, 0], 2, 1, 1)
    const fit = fitImported(r.model, r.groupId, { width: 1800 })
    expect(fit.factor).toBeCloseTo(900)
    expect(fit.size[2]).toBeCloseTo(900)
  })
})
