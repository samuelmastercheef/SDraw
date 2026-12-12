import { describe, expect, it } from 'vitest'
import { addBox, addRectangle, drawRectangle, emptyModel, faceList, isModel3, pushPull, ungroup, type Model3 } from './model3d'
import { creaseRegion, creaseRegions, islands, partGroups, splitParts } from './partSplit'
import { applyScheme, applyVariant, byKeyword, deleteVariant, guessRoles, MODEL_SKILLS, PART_SKILLS, paintParts, partRows, saveVariant, setPartRole } from './partSkills'
import { PROMPT3D_SKILLS } from './prompt3d'
import { MATERIAL_LIBRARY } from './materials'
import { runAiTool } from './aiTools'

/** Bàn: mặt 1600×900×40 ở cao 710, bốn chân 50×50×710, mỗi món một nhóm. */
function table(): Model3 {
  let m = emptyModel()
  m = addBox(m, [0, 0, 710], 1600, 900, 40).model
  for (const [x, y] of [[-740, -390], [740, -390], [-740, 390], [740, 390]]) m = addBox(m, [x!, y!, 0], 50, 50, 710).model
  return m
}

/** Mặt bàn và một chân ở giữa liền một khối (vẽ trên mặt dưới rồi đẩy xuống): nối nhau bằng nếp gấp lõm. */
function pedestal(): Model3 {
  const r = addRectangle(emptyModel(), [0, 0, 500], [1000, 1000, 500])
  let m = pushPull(r.model, r.faceId, 100)
  const bottom = faceList(m).find((f) => f.loop.every((v) => m.vertices[v]![2] === 500))!
  const r2 = drawRectangle(m, [450, 450, 500], [550, 550, 500], [0, 0, 1], { host: bottom.id })
  m = r2.model
  // Pháp tuyến mặt dưới hướng xuống: đẩy dương là đẩy xuống sàn
  return pushPull(m, r2.faceId, 500)
}

describe('tách thành phần', () => {
  it('theo khối rời: bàn bỏ nhóm thành 5 phần', () => {
    let m = table()
    for (const g of Object.keys(m.groups)) m = ungroup(m, g)
    expect(islands(m)).toHaveLength(5)
    const r = splitParts(m, 'islands')
    expect(r.groupIds).toHaveLength(5)
    expect(isModel3(r.model)).toBe(true)
    expect(partGroups(r.model)).toHaveLength(5)
  })

  it('theo nếp gấp lõm: khối liền chữ L tách được, hộp đơn thì một vùng', () => {
    const r = addRectangle(emptyModel(), [0, 0, 0], [500, 500, 0])
    const cube = pushPull(r.model, r.faceId, 300)
    expect(creaseRegions(cube)).toHaveLength(1)
    const p = pedestal()
    expect(islands(p)).toHaveLength(1)
    const regions = creaseRegions(p)
    expect(regions).toHaveLength(2)
    expect(regions.map((x) => x.length).sort()).toEqual([5, 6].sort())
    const seed = faceList(p).find((f) => f.loop.every((v) => p.vertices[v]![2] === 600))!.id
    expect(creaseRegion(p, seed)).toHaveLength(6)
    const split = splitParts(p, 'crease')
    expect(split.groupIds).toHaveLength(2)
    expect(isModel3(split.model)).toBe(true)
  })
})

describe('kho skill thành phần', () => {
  it('đủ skill, id hợp lệ, vật liệu có thật, mỗi skill sản phẩm có skill loại model', () => {
    expect(PART_SKILLS.length).toBeGreaterThanOrEqual(15)
    const lib = new Set(MATERIAL_LIBRARY.map((x) => x.id))
    for (const p of PART_SKILLS) { expect(p.id).toMatch(/^[a-z0-9-]+$/); p.materials.forEach((x) => expect(lib.has(x)).toBe(true)) }
    const roles = new Set(PART_SKILLS.map((p) => p.id))
    expect(MODEL_SKILLS.map((s) => s.id)).toEqual(PROMPT3D_SKILLS.map((s) => s.id))
    for (const s of MODEL_SKILLS) {
      s.parts.forEach((r) => expect(roles.has(r)).toBe(true))
      expect(s.schemes.length).toBeGreaterThanOrEqual(2)
      for (const sc of s.schemes) for (const [r, mat] of Object.entries(sc.paints)) { expect(roles.has(r)).toBe(true); expect(lib.has(mat)).toBe(true) }
    }
  })

  it('nhận vai trò bàn: mặt bàn và 4 chân', () => {
    const r = guessRoles(table(), 'dining-table')
    const roles = Object.values(r.roles).sort()
    expect(roles).toEqual(['chan', 'chan', 'chan', 'chan', 'mat-ban'])
    expect(isModel3(r.model)).toBe(true)
    // Nhóm của addBox tên "Nhóm" giữ nguyên; nhóm "Phần n" đổi theo vai trò
    let m = table()
    for (const g of Object.keys(m.groups)) m = ungroup(m, g)
    const named = guessRoles(splitParts(m, 'islands').model, 'dining-table').model
    expect(Object.values(named.groups).map((g) => g.name).sort()).toEqual(['Chân 1', 'Chân 2', 'Chân 3', 'Chân 4', 'Mặt bàn'])
    expect(byKeyword('Chân trước trái')).toBe('chan')
    expect(byKeyword('Mặt đá bếp')).toBe('mat-da')
  })

  it('đổ màu theo vai trò, phương án màu, bảng kê', () => {
    let m = guessRoles(table(), 'dining-table').model
    const sk = MODEL_SKILLS.find((s) => s.id === 'dining-table')!
    m = applyScheme(m, sk.schemes[1]!)
    const rows = partRows(m)
    const top = rows.find((x) => x.role === 'mat-ban')!
    expect(top.material).toBe('Đá granite đen')
    expect(top.unit).toBe('m²')
    expect(top.qty).toBeCloseTo(1.44, 2)
    expect(rows.filter((x) => x.role === 'chan').every((x) => x.unit === 'cái' && x.material === 'Đồng thau')).toBe(true)
    const v = saveVariant(m, 'Đá đen')
    m = applyScheme(v.model, sk.schemes[0]!)
    expect(partRows(m).find((x) => x.role === 'mat-ban')!.material).toBe('Gỗ sồi')
    m = applyVariant(m, v.id)
    expect(partRows(m).find((x) => x.role === 'mat-ban')!.material).toBe('Đá granite đen')
    expect(isModel3(m)).toBe(true)
    expect(deleteVariant(m, v.id).variants).toBeUndefined()
    const g = partGroups(m)[0]!.id
    expect(() => setPartRole(m, g, 'khong-co')).toThrow(/vai trò/)
    expect(setPartRole(m, g, undefined).groups[g]!.role).toBeUndefined()
    expect(() => paintParts(m, [g], {})).toThrow()
  })

  it('lệnh AI: tách, nhận vai trò, đổ màu, áp phương án', async () => {
    let m = table()
    for (const gid of Object.keys(m.groups)) m = ungroup(m, gid)
    const ctx = () => ({ model: m, name: 'Bàn' })
    m = (await runAiTool(ctx(), 'split_parts', { mode: 'islands' })).model!
    m = (await runAiTool(ctx(), 'auto_roles', { model_skill: 'dining-table', default_materials: true })).model!
    expect(partRows(m).every((r) => r.material)).toBe(true)
    m = (await runAiTool(ctx(), 'paint_parts', { role: 'chan', material: 'm-inox' })).model!
    expect(partRows(m).filter((r) => r.role === 'chan').every((r) => r.material === 'Inox xước')).toBe(true)
    m = (await runAiTool(ctx(), 'apply_scheme', { model_skill: 'dining-table', scheme: 0 })).model!
    expect((await runAiTool(ctx(), 'list_parts')).text).toContain('Mặt bàn')
  })
})
