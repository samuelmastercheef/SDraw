import { describe, expect, it } from 'vitest'
import { dominantColors, imageGuessPrompt, matchMaterials, materialForColor, parseImageGuess, photoAxes, productFromPhoto, sampleColor, sizeFromPhoto } from './imageProduct'
import { applyPaints, paintRoles } from './productTypes'
import { buildProduct } from './products'
import { emptyModel } from './model3d'
import { recordSwatch, type Swatch } from './swatches'

/** Ảnh giả: nửa trên một màu, nửa dưới màu khác, viền trong suốt. */
function img(w: number, h: number, top: [number, number, number], bottom: [number, number, number], border = 0): Uint8ClampedArray {
  const a = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    const c = y < h / 2 ? top : bottom
    a[i] = c[0]; a[i + 1] = c[1]; a[i + 2] = c[2]
    a[i + 3] = x < border || y < border || x >= w - border || y >= h - border ? 0 : 255
  }
  return a
}

describe('lấy màu từ ảnh', () => {
  it('ra hai màu chủ đạo với tỉ lệ đúng, bỏ nền trong suốt', () => {
    const a = img(80, 60, [200, 162, 115], [238, 234, 226], 5)
    const cs = dominantColors(a, 80, 60, { k: 4 })
    expect(cs).toHaveLength(2)
    expect(cs.map((c) => c.hex).sort()).toEqual(['#c8a273', '#eeeae2'])
    expect(cs[0]!.share + cs[1]!.share).toBeCloseTo(1, 2)
  })
  it('chỉ xét trong khung', () => {
    const a = img(40, 40, [255, 0, 0], [0, 0, 255])
    const cs = dominantColors(a, 40, 40, { box: { x: 0, y: 25, w: 40, h: 15 } })
    expect(cs).toHaveLength(1)
    expect(cs[0]!.hex).toBe('#0000ff')
  })
  it('chấm màu lấy trung vị, bỏ điểm nhiễu', () => {
    const a = img(20, 20, [100, 100, 100], [100, 100, 100])
    const i = (10 * 20 + 10) * 4; a[i] = 255; a[i + 1] = 255; a[i + 2] = 255
    expect(sampleColor(a, 20, 20, 10, 10, 2)).toBe('#646464')
    expect(sampleColor(img(10, 10, [1, 1, 1], [1, 1, 1], 10), 10, 10, 5, 5)).toBeUndefined()
  })
})

describe('khớp mã vật liệu theo ΔE', () => {
  it('màu gần gỗ sồi thì ra gỗ sồi, dùng luôn mã có sẵn', () => {
    const p = materialForColor('#c9a375', { role: 'than' })
    expect(p.exact).toBe(true)
    expect(['m-go-soi', 'm-laminate-soi']).toContain(p.material.id)
    expect(p.match!.dE).toBeLessThan(10)
  })
  it('màu xa mọi mã thì tạo màu riêng, giữ vân vật liệu gần nhất', () => {
    const p = materialForColor('#2e6f9e', { role: 'canh' })
    expect(p.exact).toBe(false)
    expect(p.material.id).toBe('m-anh-2e6f9e')
    expect(p.material.color).toBe('#2e6f9e')
    expect(p.material.name.toLowerCase()).toContain('xanh dương')
    // Cánh tủ giữ bề mặt tấm phủ hợp cánh, không lấy vân vải dù vải gần màu hơn
    expect(p.material.pattern).not.toBe('fabric')
  })
  it('không khớp màu với kính, gương', () => {
    expect(matchMaterials('#dfe6ea', { limit: 10 }).some((m) => ['m-kinh', 'm-guong', 'm-kinh-trong'].includes(m.material.id))).toBe(false)
  })
  it('ưu tiên mẫu màu có mã hãng trong kho của người dùng', () => {
    const { store } = recordSwatch([], { id: 'jotun-xanh', name: 'Sơn xanh rêu', color: '#2f6e9f', size: 1000, pattern: 'plain', code: 'Jotun 4477' }, { role: 'canh', now: '2026-11-29T00:00:00Z' })
    const [best] = matchMaterials('#2e6f9e', { role: 'canh', swatches: store as Swatch[] })
    expect(best!.source).toBe('swatch')
    expect(best!.code).toBe('Jotun 4477')
    expect(materialForColor('#2e6f9e', { role: 'canh', swatches: store }).exact).toBe(true)
  })
})

describe('kích thước từ ảnh', () => {
  it('rộng thật + tỉ lệ khung → cao, sâu theo cỡ phổ biến', () => {
    const g = sizeFromPhoto('tu-ao', { w: 400, h: 550 }, { width: 1600 })
    expect(g.params['width']).toBe(1600)
    expect(g.params['height']).toBe(2200)
    expect(g.derived).toEqual(['height'])
    expect(g.notes.join(' ')).toMatch(/sâu/)
  })
  it('cao thật → rộng; số cánh đếm trên ảnh', () => {
    const g = sizeFromPhoto('tu-ao', { w: 300, h: 400 }, { height: 2400, doors: 3 })
    expect(g.params['width']).toBe(1800)
    expect(g.params['doors']).toBe(3)
  })
  it('kẹp trong khoảng hợp lệ và báo lại', () => {
    const g = sizeFromPhoto('tu-bep-duoi', { w: 100, h: 300 }, { width: 600 })
    expect(g.params['height']).toBe(950)
    expect(g.notes.some((n) => n.includes('ngoài khoảng'))).toBe(true)
  })
  it('giường lấy chiều đứng là cao đầu giường, ghế quầy là cao mặt ngồi', () => {
    expect(photoAxes('giuong').up).toBe('headboard')
    expect(photoAxes('ghe-bar').up).toBe('seatHeight')
    expect(photoAxes('ke-treo').up).toBeUndefined()
  })
})

describe('gợi ý AI', () => {
  it('câu hỏi liệt kê mã loại', () => {
    expect(imageGuessPrompt()).toContain('tu-ao')
  })
  it('bóc JSON có chữ thừa, bỏ mã loại lạ và màu sai', () => {
    const g = parseImageGuess('Đây là kết quả:\n```json\n{"block":"tu-ao","name":"Tủ áo 3 cánh","width":"1600 mm","height":2200,"doors":3,"colors":{"canh":"E9E4DA","than":"#c8a273","chan":"đen"}}\n```')!
    expect(g.block).toBe('tu-ao')
    expect(g.width).toBe(1600)
    expect(g.doors).toBe(3)
    expect(g.colors).toEqual({ canh: '#e9e4da', than: '#c8a273' })
    expect(parseImageGuess('{"block":"tau-vu-tru","width":5}')).toEqual({ colors: {} })
    expect(parseImageGuess('không biết')).toBeNull()
  })
})

describe('ghép lại thành sản phẩm', () => {
  it('đổ màu ảnh lên đúng bộ phận, vật liệu riêng vào model', () => {
    const r = productFromPhoto({ block: 'tu-ao', box: { w: 400, h: 550 }, known: { width: 1600, doors: 3 }, colors: { canh: '#2e6f9e', than: '#c9a375' } })
    expect(r.params['height']).toBe(2200)
    expect(r.picks['canh']!.exact).toBe(false)
    const b = buildProduct(emptyModel(), r.block, r.params)
    const m = applyPaints(b.model, b.groupIds, r.paints)
    expect(m.materials?.['m-anh-2e6f9e']?.color).toBe('#2e6f9e')
    const rows = paintRoles(m, b.groupIds)
    expect(rows.find((x) => x.role === 'canh')!.material).toBe('m-anh-2e6f9e')
    expect(rows.find((x) => x.role === 'canh')!.choices).toContain('m-anh-2e6f9e')
  })
})

describe('lệnh AI', () => {
  it('create_product nhận màu từ ảnh, match_color trả mã gần nhất', async () => {
    const { runAiTool } = await import('./aiTools')
    const ctx = { model: emptyModel(), name: 'x' }
    let r = await runAiTool(ctx, 'create_product', { block: 'tu-ao', params: { width: 1600, height: 2200, doors: 3 }, colors: { canh: '#2e6f9e', than: '#c9a375' } })
    const d = r.data as { colors: Record<string, { material: string; exact: boolean }> }
    expect(d.colors['canh']).toMatchObject({ material: 'm-anh-2e6f9e', exact: false })
    expect(d.colors['than']!.exact).toBe(true)
    expect(r.model!.materials?.['m-anh-2e6f9e']).toBeTruthy()
    expect(r.text).toContain('Màu từ ảnh')
    await expect(runAiTool(ctx, 'create_product', { block: 'tu-ao', colors: { canh: 'xanh' } })).rejects.toThrow(/#rrggbb/)
    r = await runAiTool(ctx, 'match_color', { colors: ['#6b4a33'], role: 'canh' })
    expect((r.data as { colors: { matches: { id: string; delta_e: number }[] }[] }).colors[0]!.matches[0]).toMatchObject({ id: 'm-go-oc-cho', delta_e: 0 })
  })
})
