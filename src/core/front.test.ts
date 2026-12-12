import { describe, expect, it } from 'vitest'
import { emptyModel, faceList } from './model3d'
import { addColumn, asFront, defaultFront, doorSpans, dragColumnDivider, frontCells, frontFrame, frontIssues, frontText, removeColumn, removeZone, setColumnWidth, setZoneCount, setZoneKind, splitZone, type FrontLayout } from './front'
import { buildProduct, productIssues, productSummary, updateProduct } from './products'
import { applyPaints, paintRoles, presetParams, PRODUCT_TYPES, startFront } from './productTypes'
import { blockDef } from './blocks'
import { asPriceBook, customerSheetSvg, DEFAULT_PRICES, quoteModel, setLinePrice } from './quote'

const P = { width: 1800, depth: 580, height: 2400, doors: 4 }
const roles = (m: ReturnType<typeof emptyModel>, gs: string[]) => gs.map((g) => m.groups[g]!.role)

describe('Chia mặt trước', () => {
  it('khoang và ô khớp lọt lòng, vách 18 mm', () => {
    const frame = frontFrame('tu-ao', P)!
    const f: FrontLayout = { columns: [{ w: 2, zones: [{ kind: 'ngan-keo', h: 500, n: 2 }, { kind: 'treo', h: 1300 }] }, { w: 1, zones: [{ kind: 'dot', h: 1, n: 4 }] }] }
    const cells = frontCells(frame, f)
    expect(cells).toHaveLength(2)
    expect(cells[0]!.x).toBe(18)
    expect(cells[1]!.x + cells[1]!.w).toBeCloseTo(1800 - 18)
    expect(cells[0]!.w / cells[1]!.w).toBeCloseTo(2)
    const col = cells[0]!
    expect(col.zones[0]!.z).toBe(frame.z0)
    expect(col.zones[1]!.z + col.zones[1]!.h).toBeCloseTo(frame.z1)
    // Ngăn kéo không có cánh; khoang treo có một mảng cánh
    expect(doorSpans(col)).toHaveLength(1)
    expect(doorSpans(cells[1]!)[0]!.z1 - doorSpans(cells[1]!)[0]!.z0).toBeCloseTo(frame.outer1 - frame.outer0)
  })

  it('ô liền nhau cùng loại cánh gộp thành một cánh cao', () => {
    const frame = frontFrame('tu-ao', P)!
    const cells = frontCells(frame, { columns: [{ w: 1, zones: [{ kind: 'treo', h: 1700 }, { kind: 'dot', h: 500, n: 0 }] }] })
    expect(doorSpans(cells[0]!)).toHaveLength(1)
    const glass = frontCells(frame, { columns: [{ w: 1, zones: [{ kind: 'dot', h: 1, n: 1 }, { kind: 'kinh', h: 2, n: 2 }] }] })
    expect(doorSpans(glass[0]!).map((s) => s.type)).toEqual(['go', 'kinh'])
  })

  it('dựng tủ theo cách chia: hộc kéo, thanh treo, cánh kính, giữ màu khi sửa', () => {
    const front: FrontLayout = { columns: [{ w: 2, zones: [{ kind: 'ngan-keo', h: 500, n: 2 }, { kind: 'treo', h: 1300 }, { kind: 'dot', h: 400, n: 0 }] }, { w: 1, zones: [{ kind: 'kinh', h: 1, n: 3 }] }] }
    const r = buildProduct(emptyModel(), 'tu-ao', { ...P, front }, [0, 0, 0])
    const rs = roles(r.model, r.groupIds)
    expect(rs.filter((x) => x === 'ngan-keo')).toHaveLength(2)
    expect(rs.filter((x) => x === 'thanh-treo')).toHaveLength(1)
    expect(rs.filter((x) => x === 'kinh')).toHaveLength(1)
    expect(rs.filter((x) => x === 'canh')).toHaveLength(2)
    expect(r.model.products![r.productId]!.front).toEqual(front)
    expect(r.size).toMatchObject({ w: 1800, h: 2400 })
    // Đổi rộng: giữ cách chia, giữ màu cánh đã đổ
    const painted = applyPaints(r.model, r.groupIds, { canh: 'm-go-oc-cho' })
    const u = updateProduct(painted, r.productId, { width: 2100 })
    expect(u.front).toEqual(front)
    const door = u.groupIds.find((g) => u.model.groups[g]!.role === 'canh')!
    const f = faceList(u.model).find((x) => x.group === door)!
    expect(u.model.materials![f.material!]!.name).toBe('Gỗ óc chó')
    // Bỏ cách chia: về dựng theo số cánh
    const back = updateProduct(u.model, r.productId, { front: null })
    expect(back.front).toBeUndefined()
    expect(back.model.products![r.productId]!.front).toBeUndefined()
  })

  it('cách chia mặc định khớp số cánh, số ngăn', () => {
    const f = defaultFront('tu-ao', P)!
    const r = buildProduct(emptyModel(), 'tu-ao', { ...P, front: f })
    expect(roles(r.model, r.groupIds).filter((x) => x === 'canh')).toHaveLength(4)
    const k = buildProduct(emptyModel(), 'tu-ngan-keo', { width: 500, depth: 420, height: 550, drawers: 3, front: defaultFront('tu-ngan-keo', { width: 500, drawers: 3 }) })
    expect(roles(k.model, k.groupIds).filter((x) => x === 'ngan-keo')).toHaveLength(3)
    // Tủ bếp trên vẫn treo ở cao độ
    const t = buildProduct(emptyModel(), 'tu-bep-tren', { width: 800, elevation: 1450, front: defaultFront('tu-bep-tren', { width: 800, doors: 2 }) })
    expect(productSummary(t.model, t.productId)!.size.h).toBe(700)
  })

  it('sửa cách chia: thêm, bớt khoang, chia ô, đổi loại, kéo vách', () => {
    const frame = frontFrame('tu-ao', P)!
    let f = defaultFront('tu-ao', P)!
    expect(f.columns).toHaveLength(2)
    f = addColumn(f, 0)
    expect(f.columns).toHaveLength(3)
    f = removeColumn(f, 2)
    expect(f.columns).toHaveLength(2)
    const nz = f.columns[1]!.zones.length
    f = splitZone(f, 1, 0)
    expect(f.columns[1]!.zones).toHaveLength(nz + 1)
    f = setZoneKind(f, 1, 0, 'ngan-keo')
    expect(f.columns[1]!.zones[0]).toMatchObject({ kind: 'ngan-keo' })
    f = setZoneCount(f, 1, 0, 4)
    expect(f.columns[1]!.zones[0]!.n).toBe(4)
    f = setZoneCount(f, 1, 0, 20)
    expect(f.columns[1]!.zones[0]!.n).toBe(8)
    f = removeZone(f, 1, 1)
    expect(f.columns[1]!.zones).toHaveLength(nz)
    f = setColumnWidth(frame, f, 0, 600)
    expect(Math.round(frontCells(frame, f)[0]!.w)).toBe(600)
    f = dragColumnDivider(frame, f, 0, 900)
    expect(Math.round(frontCells(frame, f)[0]!.w)).toBe(900)
    expect(frontText(f)).toMatch(/Khoang 1/)
  })

  it('cảnh báo: đợt võng, khoang treo thấp, ngăn kéo quá cao', () => {
    const frame = frontFrame('tu-ao', P)!
    const issues = frontIssues(frame, { columns: [{ w: 1, zones: [{ kind: 'treo', h: 700 }, { kind: 'ngan-keo', h: 1000, n: 2 }, { kind: 'dot', h: 400, n: 1 }] }] })
    const text = issues.map((i) => i.message).join('\n')
    expect(text).toMatch(/khoang treo cao/)
    expect(text).toMatch(/quá tầm/)
    expect(text).toMatch(/đợt dài/)
    // Đã chia thì bỏ cảnh báo số cánh cũ
    const pi = productIssues('tu-ao', { ...P, doors: 1 }, defaultFront('tu-ao', P))
    expect(pi.some((i) => i.key === 'doors')).toBe(false)
  })

  it('đọc cách chia từ dữ liệu ngoài', () => {
    expect(asFront(null)).toBeUndefined()
    expect(asFront({ columns: [] })).toBeUndefined()
    expect(asFront({ columns: [{ w: 1, zones: [{ kind: 'xx', h: 1 }] }] })).toBeUndefined()
    expect(asFront({ columns: [{ w: -1, zones: [{ kind: 'dot', h: 0, n: 99 }] }] })).toEqual({ columns: [{ w: 1, zones: [{ kind: 'dot', h: 1, n: 10 }] }] })
  })
})

describe('Loại, cỡ có sẵn, màu', () => {
  it('mọi loại có block, cỡ có sẵn lấy từ thư viện', () => {
    expect(PRODUCT_TYPES.length).toBeGreaterThan(10)
    expect(PRODUCT_TYPES.some((t) => t.room === 'Kiến trúc' || t.room === 'Thiết bị')).toBe(false)
    for (const t of PRODUCT_TYPES) expect(blockDef(t.block)).toBeTruthy()
    expect(presetParams('tu-ao', 'Tủ 4 cánh 2m')).toMatchObject({ width: 2000, doors: 4 })
    expect(() => presetParams('tu-ao', 'xx')).toThrow()
    expect(startFront('giuong', {})).toBeUndefined()
    expect(startFront('tu-ao', presetParams('tu-ao'))!.columns).toHaveLength(2)
  })

  it('bộ phận để chọn màu và đổ theo vai trò', () => {
    const r = buildProduct(emptyModel(), 'tu-ao', { ...P, front: defaultFront('tu-ao', P) })
    const list = paintRoles(r.model, r.groupIds)
    expect(list[0]!.role).toBe('canh')
    expect(list.find((x) => x.role === 'canh')!.material).toBe('m-go-soi')
    const m = applyPaints(r.model, r.groupIds, { canh: 'm-son-bong', hong: 'm-go-oc-cho' })
    const after = paintRoles(m, r.groupIds)
    expect(after.find((x) => x.role === 'canh')!.material).toBe('m-son-bong')
    expect(after.find((x) => x.role === 'hong')!.material).toBe('m-go-oc-cho')
  })
})

describe('Báo giá', () => {
  it('tính vật tư, bản lề, ray, công', () => {
    const front: FrontLayout = { columns: [{ w: 1, zones: [{ kind: 'ngan-keo', h: 1, n: 2 }, { kind: 'dot', h: 2, n: 1 }] }] }
    const r = buildProduct(emptyModel(), 'tu-ngan-keo', { width: 600, depth: 450, height: 1200, front })
    const q = quoteModel(r.model)
    expect(q.lines.find((l) => l.key === 'slide')!.qty).toBe(2)
    expect(q.lines.find((l) => l.key === 'hinge')!.qty).toBeGreaterThanOrEqual(2)
    expect(q.lines.find((l) => l.key === 'm2:m-go-trang')!.qty).toBeGreaterThan(0.5)
    expect(q.labor).toBe(Math.round((q.materials * 35) / 100))
    expect(q.total % 1000).toBe(0)
    const cheaper = quoteModel(r.model, setLinePrice(DEFAULT_PRICES, 'm2:m-go-trang', 100000))
    expect(cheaper.total).toBeLessThan(q.total)
    expect(asPriceBook({ hinge: -5, m2: { 'm-go-trang': 'x' } }).hinge).toBe(DEFAULT_PRICES.hinge)
    const svg = customerSheetSvg({ title: 'Tủ', size: r.size, typeLabel: 'Tủ ngăn kéo', parts: [{ label: 'Cánh', material: 'Gỗ sồi' }], quote: q, image: { src: 'data:image/png;base64,AA', aspect: 1.5 } })
    expect(svg).toMatch(/^<svg[^>]+width="297mm" height="210mm"/)
    expect(svg).toContain('<image')
  })
})

describe('Lệnh AI cho luồng Tạo sản phẩm', () => {
  it('list_product_types, create_product, set_product_front, quote_product', async () => {
    const { runAiTool } = await import('./aiTools')
    const ctx = { model: emptyModel(), name: 'Phòng ngủ' }
    let r = await runAiTool(ctx, 'list_product_types', {})
    expect((r.data as { types: { block: string }[] }).types.some((t) => t.block === 'tu-ao')).toBe(true)
    r = await runAiTool(ctx, 'create_product', { block: 'tu-ao', preset: 'Tủ 4 cánh 2m', front_preset: 'treo-ngan-keo', scheme: 'Óc chó + sơn bóng', paints: { 'tay-nam': 'm-dong' } })
    const d = r.data as { product_id: string; size: { w: number }; quote_total: number; parts: { role: string; material?: string }[] }
    expect(d.size.w).toBe(2000)
    expect(d.quote_total).toBeGreaterThan(1_000_000)
    expect(d.parts.find((p) => p.role === 'tay-nam')!.material).toBe('m-dong')
    expect(d.parts.find((p) => p.role === 'canh')!.material).toBe('m-son-bong')
    const m = r.model!
    r = await runAiTool({ model: m, name: 'x' }, 'set_product_front', { product_id: d.product_id, front: { columns: [{ w: 1, zones: [{ kind: 'treo', h: 1 }] }, { w: 1, zones: [{ kind: 'ngan-keo', h: 1, n: 3 }] }] } })
    expect(r.model!.products![d.product_id]!.front!.columns).toHaveLength(2)
    r = await runAiTool({ model: r.model!, name: 'x' }, 'quote_product', { product_id: d.product_id })
    expect(r.text).toMatch(/Tổng/)
    await expect(runAiTool(ctx, 'create_product', { block: 'giuong', preset: 'xx' })).rejects.toThrow(/Không có cỡ/)
  })
})
