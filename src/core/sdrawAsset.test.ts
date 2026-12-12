import { describe, expect, it } from 'vitest'
import { addBox, bounds, emptyModel, faceList, isModel3, type Model3 } from './model3d'
import { guessRoles, paintParts, saveVariant } from './partSkills'
import { buildAsset, importAsset, writeAsset } from './assetIo'
import { packAsset, readAsset, readGlbJson, SDRAW_ASSET_EXT, unpackAsset, validateAsset } from './sdrawAsset'
import { glbNodeGroups, toGlb } from './model3dIo'
import { crc32, unzipStore, zipStore } from './zip'
import { readFileSync } from 'node:fs'

const META = { name: 'Bàn ăn thử', author: 'S Draw', license: 'CC-BY-4.0', generator: 'S Draw test', created: '2026-11-28T00:00:00.000Z', id: 'sd-test-1' }

/** Bàn: mặt 1600×900×40 ở cao 710, bốn chân, nhận vai trò, mặt bàn đá, chân đen. */
function table(): Model3 {
  let m = emptyModel()
  m = addBox(m, [0, 0, 710], 1600, 900, 40).model
  for (const [x, y] of [[-740, -390], [740, -390], [-740, 390], [740, 390]]) m = addBox(m, [x!, y!, 0], 50, 50, 710).model
  m = { ...guessRoles({ ...m, productSkill: 'dining-table' }, 'dining-table').model }
  const top = Object.values(m.groups).find((g) => g.role === 'mat-ban')!.id
  const legs = Object.values(m.groups).filter((g) => g.role === 'chan').map((g) => g.id)
  m = paintParts(m, [top], { material: { id: 'm-da', name: 'Đá trắng', color: '#eeeeee', pattern: 'marble', size: 800, roughness: 0.2, clearcoat: 0.6, code: 'SD-DA-0001' } })
  m = paintParts(m, legs, { color: '#222222' })
  return saveVariant(m, 'Đá trắng chân đen').model
}

describe('SDraw Asset v1', () => {
  it('xuất theo nhóm: mỗi thành phần một nút, tên và vai trò trong extras', () => {
    const m = table()
    const json = readGlbJson(toGlb(m, {}, { byGroup: true })) as { nodes: { name: string; extras: { sdraw: { role?: string } } }[]; meshes: unknown[]; materials: unknown[] }
    expect(json.nodes).toHaveLength(5)
    expect(json.meshes).toHaveLength(5)
    expect(json.nodes.map((n) => n.extras.sdraw.role).filter((r) => r === 'chan')).toHaveLength(4)
    // Bốn chân dùng chung một vật liệu màu đỉnh: không ghi vật liệu trùng
    expect(json.materials).toHaveLength(2)
  })

  it('khối SDRAW_asset hợp lệ: kích thước mm, thành phần, khối lượng, phương án màu', () => {
    const a = buildAsset(table(), META)
    expect(validateAsset(a, 5)).toEqual({ ok: true, errors: [], warnings: [] })
    expect(a.dimensions).toEqual({ width: 1600, depth: 900, height: 750 })
    expect(a.category).toBe('dining-table')
    expect(a.parts).toHaveLength(5)
    const top = a.parts.find((p) => p.role === 'mat-ban')!
    expect(top.material?.code).toBe('SD-DA-0001')
    expect(top.bom).toEqual({ qty: 1.44, unit: 'm²' })
    expect(a.parts.filter((p) => p.color === '#222222')).toHaveLength(4)
    expect(a.variants?.[0]?.name).toBe('Đá trắng chân đen')
  })

  it('kiểm tra bắt lỗi và cảnh báo', () => {
    const bad = validateAsset({ version: '2.0', id: 'x y', name: '', units: 'cm', dimensions: { width: 0 }, parts: [{ node: 9, id: 'a', name: 'A', role: 'Sai Role' }, { node: 9, id: 'a', name: 'B' }], generator: 'g', created: 'hôm qua' }, 3)
    expect(bad.ok).toBe(false)
    for (const s of ['phiên bản 2.0', 'id thiếu', 'name thiếu', 'units', 'dimensions', 'created', 'không có trong glTF', 'bị dùng hai lần', 'bị trùng', 'role chỉ gồm']) expect(bad.errors.join('\n')).toContain(s)
    const warn = validateAsset({ ...buildAsset(table(), META), license: undefined, author: undefined })
    expect(warn.ok).toBe(true)
    expect(warn.warnings.join('\n')).toContain('giấy phép')
  })

  it('ghi rồi đọc lại: phần mở rộng không bắt buộc, nhập lại giữ thành phần, vai trò, vật liệu, phương án', () => {
    const src = table()
    const { glb } = writeAsset(src, {}, META)
    const json = readGlbJson(glb) as { extensionsUsed: string[]; extensionsRequired?: string[] }
    expect(json.extensionsUsed).toContain(SDRAW_ASSET_EXT)
    expect(json.extensionsRequired).toBeUndefined()
    const { asset, check } = readAsset(glb)
    expect(check.ok).toBe(true)
    expect(asset?.id).toBe('sd-test-1')

    const r = importAsset(emptyModel(), glb, 'x', { place: [3000, 0, 0] })
    expect(isModel3(r.model)).toBe(true)
    expect(r.groupIds).toHaveLength(5)
    const groups = Object.values(r.model.groups)
    expect(groups.filter((g) => g.role === 'chan')).toHaveLength(4)
    expect(groups.find((g) => g.role === 'mat-ban')?.name).toBe(Object.values(src.groups).find((g) => g.role === 'mat-ban')!.name)
    expect(r.model.productSkill).toBe('dining-table')
    const topFaces = faceList(r.model).filter((f) => f.group === groups.find((g) => g.role === 'mat-ban')!.id)
    expect(r.model.materials?.[topFaces[0]!.material!]?.code).toBe('SD-DA-0001')
    expect(Object.values(r.model.variants ?? {})).toHaveLength(1)
    const b = bounds(r.model)!
    expect(b.min[0]).toBeCloseTo(2200, 0)
    expect(b.max[2] - b.min[2]).toBeCloseTo(750, 0)
  })

  it('glTF thường (không SDraw) vẫn nhập được, mỗi lưới một thành phần', () => {
    const m = table()
    const glb = toGlb(m, {}, { byGroup: true })
    const r = importAsset(emptyModel(), glb, 'Bàn ngoài')
    expect(r.asset).toBeUndefined()
    expect(r.check.ok).toBe(false)
    expect(r.groupIds).toHaveLength(glbNodeGroups(m).length)
    // vai trò lấy từ extras của nút
    expect(Object.values(r.model.groups).filter((g) => g.role === 'chan')).toHaveLength(4)
  })

  it('gói .sdrawpack: zip lưu, mở lại được, kiểm tra mã CRC', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    const files = unzipStore(zipStore([{ name: 'a.txt', data: new TextEncoder().encode('xin chào') }, { name: 'thư mục/b.bin', data: new Uint8Array([1, 2, 3]) }]))
    expect(new TextDecoder().decode(files.get('a.txt'))).toBe('xin chào')
    expect([...files.get('thư mục/b.bin')!]).toEqual([1, 2, 3])
    const { glb, asset } = writeAsset(table(), {}, META)
    const pack = packAsset(glb, asset, new Uint8Array([137, 80, 78, 71]))
    const back = unpackAsset(pack)
    expect(back.asset?.name).toBe('Bàn ăn thử')
    expect(back.thumbnail?.length).toBe(4)
    expect(back.glb.length).toBe(glb.length)
    const broken = pack.slice(); broken[60] = broken[60]! ^ 0xff
    expect(() => unpackAsset(broken)).toThrow()
  })

  it('ví dụ trong đặc tả hợp lệ, lược đồ JSON đọc được', () => {
    const doc = readFileSync('docs/sdraw-asset-v1.md', 'utf8')
    const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(doc)![1]!)
    expect(validateAsset(example, 2).errors).toEqual([])
    const schema = JSON.parse(readFileSync('docs/sdraw-asset-v1.schema.json', 'utf8')) as { required: string[] }
    expect(schema.required).toContain('parts')
  })
})
