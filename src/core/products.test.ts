import { describe, expect, it } from 'vitest'
import { newSimpleSketch, newChairSketch, rebuildFromParams } from './furniture'
import { materialBom } from './materialBom'
import { MATERIAL_LIBRARY, setFaceMaterial } from './materials'
import { bounds, emptyModel, faceList, isModel3, translateFaces } from './model3d'
import { faceBounds } from './components'
import { buildProduct, issuesFix, productGroups, productIssues, productList, productOfGroup, pruneProducts, updateProduct } from './products'
import { addSketchTo3d } from './sketch3d'

const facesOf = (m: ReturnType<typeof emptyModel>, gids: string[]) => faceList(m).filter((f) => f.group && gids.includes(f.group)).map((f) => f.id)

describe('sản phẩm dựng theo thông số', () => {
  it('phác thảo tủ áo → 3D: đúng vai trò, vật liệu, loại sản phẩm, không còn đáy marble', () => {
    const r = addSketchTo3d(emptyModel(), newSimpleSketch('Tủ quần áo'))
    expect(r.mode).toBe('parts')
    expect(r.model.productSkill).toBe('wardrobe')
    const roles = new Set(Object.values(r.model.groups).map((g) => g.role))
    for (const role of ['hong', 'canh', 'vach-hau', 'thanh-treo', 'chan-de', 'tay-nam', 'ke']) expect(roles.has(role), role).toBe(true)
    expect(roles.has('mat-da')).toBe(false)
    const bom = materialBom(r.model)
    expect(bom.materials.map((x) => x.material)).not.toContain('Đá marble trắng')
    expect(bom.materials.length).toBeGreaterThanOrEqual(3)
    expect(isModel3(r.model)).toBe(true)
  })
  it('sửa thông số dựng lại tại chỗ, giữ màu đã đổ, cánh mới lấy màu cánh cũ', () => {
    const b = buildProduct(emptyModel(), 'tu-ao', { width: 1600, doors: 2 }, [1000, 0, 0])
    const canh = Object.values(b.model.groups).filter((g) => g.role === 'canh').map((g) => g.id)
    const walnut = MATERIAL_LIBRARY.find((x) => x.id === 'm-go-oc-cho')!
    const painted = setFaceMaterial(b.model, facesOf(b.model, canh), walnut)
    const u = updateProduct(painted, b.productId, { width: 2000, doors: 3 })
    const box = bounds(u.model)!
    expect(Math.round(box.min[0])).toBe(1000)
    expect(Math.round(box.max[0] - box.min[0])).toBe(2000)
    const doors = Object.values(u.model.groups).filter((g) => g.role === 'canh')
    expect(doors).toHaveLength(3)
    for (const g of doors) {
      const f = faceList(u.model).find((x) => x.group === g.id)!
      expect(u.model.materials?.[f.material!]?.name).toBe('Gỗ óc chó')
    }
    expect(productList(u.model)).toHaveLength(1)
    expect(u.model.products![b.productId]!.params['doors']).toBe(3)
    expect(isModel3(u.model)).toBe(true)
  })
  it('món đã bị dời bằng Di chuyển thì dựng lại ở chỗ mới', () => {
    const b = buildProduct(emptyModel(), 'ke-sach')
    const moved = translateFaces(b.model, Object.keys(b.model.faces), [500, 300, 0])
    const u = updateProduct(moved, b.productId, { height: 1200 })
    const box = bounds(u.model)!
    expect(Math.round(box.min[0])).toBe(500)
    expect(Math.round(box.max[2])).toBe(1200)
  })
  it('gửi lại cùng phác thảo thì sửa món cũ, không thêm bản sao', () => {
    const sk = newSimpleSketch('Kệ sách')
    const a = addSketchTo3d(emptyModel(), sk, [0, 0, 0], { replace: true })
    const b = addSketchTo3d(a.model, rebuildFromParams(sk, { width: 1000 }), [5000, 0, 0], { replace: true })
    expect(b.updated).toBe(true)
    expect(productList(b.model)).toHaveLength(1)
    const box = bounds(b.model)!
    expect(Math.round(box.max[0] - box.min[0])).toBe(1000)
    expect(Math.round(box.min[0])).toBe(0)
  })
  it('nhóm của sản phẩm tra ngược được; xoá hết thì bỏ sản phẩm', () => {
    const b = buildProduct(emptyModel(), 'ghe-an')
    expect(productOfGroup(b.model, b.groupIds[0]!)?.id).toBe(b.productId)
    expect(productGroups(b.model, b.productId)).toHaveLength(b.groupIds.length)
    const empty = pruneProducts({ ...b.model, faces: {}, groups: {} })
    expect(empty.products).toBeUndefined()
  })
  it('kiểm tra kích thước: cảnh báo và gợi ý sửa theo chuẩn', () => {
    expect(productIssues('tu-ao', { width: 1800, depth: 450, height: 2400, doors: 2 }).map((i) => i.key).sort()).toEqual(['depth', 'doors'])
    expect(issuesFix(productIssues('tu-ao', { width: 1800, depth: 450, height: 2400, doors: 2 }))).toEqual({ depth: 580, doors: 3 })
    expect(issuesFix(productIssues('giuong', { width: 1540, length: 2050, headboard: 1100 }))).toEqual({ width: 1500, length: 2000 })
    expect(productIssues('ghe-an', { seatHeight: 520 })[0]?.fix).toEqual({ seatHeight: 450 })
    expect(productIssues('tu-ao', { width: 1800, depth: 580, height: 2400, doors: 3 })).toEqual([])
    expect(productIssues('ghe-an', { ...newChairSketch().params })).toEqual([])
  })
})

describe('lệnh AI cho sản phẩm', () => {
  it('place_block ghi sản phẩm; list_products báo lưu ý; set_product_params sửa theo chuẩn, giữ chỗ', async () => {
    const { runAiTool } = await import('./aiTools')
    let r = await runAiTool({ model: emptyModel(), name: 'Phòng ngủ' }, 'place_block', { block: 'tu-ao', params: { width: 2400, doors: 2 }, at: [1000, 0, 0] })
    const id = (r.data as { product_id: string }).product_id
    const m0 = r.model!
    expect(r.text).toContain('Lưu ý')
    r = await runAiTool({ model: m0, name: 'Phòng ngủ' }, 'list_products', {})
    expect((r.data as { products: { issues: unknown[] }[] }).products[0]!.issues.length).toBeGreaterThan(0)
    r = await runAiTool({ model: m0, name: 'Phòng ngủ' }, 'set_product_params', { product_id: id, fix_standard: true })
    expect(r.model!.products![id]!.params['doors']).toBe(4)
    expect(Math.round(bounds(r.model!)!.min[0])).toBe(1000)
  })
})

describe('bố cục phòng → 3D', () => {
  it('món có phác thảo dựng thành sản phẩm đúng khung bao, xoay quanh tâm; món khác vẫn là hộp', async () => {
    const { modelFromScene } = await import('./model3dIo')
    const sk = newSimpleSketch('Tủ quần áo')
    const samples = [{ id: 's1', name: 'Tủ áo', category: 'Tủ quần áo', w: 1800, d: 600, h: 2200, sketch: sk }] as never[]
    for (const rot of [0, 90]) {
      const box = { kind: 'furniture' as const, x: 2, y: 1.1, z: 1, w: 2, h: 2.2, d: 0.6, rotY: (rot * Math.PI) / 180, floor: 0, label: 'Tủ áo', sampleId: 's1' }
      const m = modelFromScene({ boxes: [box, { ...box, sampleId: 'khac', x: 6 }], floors: [0], bounds: { minX: 0, maxX: 8, minZ: 0, maxZ: 4, maxY: 2.4 } }, samples)
      expect(productList(m)).toHaveLength(1)
      const p = productList(m)[0]!
      const b = faceBounds(m, faceList(m).filter((f) => f.group && productGroups(m, p.id).includes(f.group) && m.groups[f.group]!.role !== 'tay-nam').map((f) => f.id))!
      const [sw, sd] = rot ? [600, 2000] : [2000, 600]
      expect(Math.round(b.max[0] - b.min[0])).toBe(sw)
      expect(Math.round(b.max[1] - b.min[1])).toBe(sd)
      expect(Math.round((b.min[0] + b.max[0]) / 2)).toBe(2000)
      expect(Math.round((b.min[1] + b.max[1]) / 2)).toBe(-1000)
    }
  })
})
