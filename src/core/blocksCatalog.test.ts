import { describe, expect, it } from 'vitest'
import { ROOMS, blockDef, blockList, blockParams, blocksByRoom, blockSize, matchPreset, placeBlock, presetParams, type BlockValues } from './blocks'
import { lobanCung, lobanGood, lobanNearest } from './loban'
import { MATERIAL_LIBRARY } from './materials'
import { materialBom } from './materialBom'
import { emptyModel, faceList, isModel3 } from './model3d'
import { PART_SKILLS } from './partSkills'
import { productIssues } from './products'
import { runAiTool } from './aiTools'
import { stairSteps } from './blocksVn2'

const mats = new Set(MATERIAL_LIBRARY.map((m) => m.id))
const roles = new Set(PART_SKILLS.map((p) => p.id))

/** Mọi tổ hợp đáng thử của block: mặc định, từng cỡ có sẵn, từng lựa chọn của thông số dạng chọn. */
function variantsOf(id: string): Record<string, number>[] {
  const def = blockDef(id)!
  const out: Record<string, number>[] = [blockParams(def)]
  for (const p of def.presets ?? []) out.push(blockParams(def, p.params))
  for (const p of def.params.filter((x) => x.options)) for (let i = 0; i < p.options!.length; i++) out.push(blockParams(def, { [p.key]: i }))
  for (const p of def.params.filter((x) => !x.options)) { out.push(blockParams(def, { [p.key]: p.min })); out.push(blockParams(def, { [p.key]: p.max })) }
  return out
}

describe('danh mục mẫu thư viện', () => {
  it('đủ món theo danh mục đã duyệt, mỗi món có nhóm phòng và cỡ có sẵn', () => {
    const ids = blockList().map((b) => b.id)
    for (const id of ['tu-giay', 'ban-tra', 'tu-dau-giuong', 'ban-trang-diem', 'tu-lavabo', 'ban-tho', 'ban-tho-treo', 'tu-chau', 'tu-goc-bep', 'tu-kich-tran', 'dao-bep',
      'tu-lanh', 'may-giat', 'tivi', 'dieu-hoa', 'bon-cau', 'lavabo-su',
      'ghe-don', 'don', 'tu-trung-bay', 'vach-tivi', 'ke-treo', 'vach-lam', 'giuong-tang', 'ban-chu-l', 'hoc-di-dong', 'tu-ho-so', 'tu-guong', 'quay-bar', 'ghe-bar',
      'tu-ao-goc', 'bep-tron-bo', 'cau-thang']) expect(ids, id).toContain(id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const b of blockList()) {
      expect(ROOMS as readonly string[], b.id).toContain(b.room)
      if (b.room !== 'Kiến trúc' || b.category === 'Cửa') expect(b.presets?.length ?? 0, b.id).toBeGreaterThanOrEqual(2)
    }
    for (const r of ['Phòng khách', 'Phòng thờ', 'Phòng ngủ', 'Bếp và phòng ăn', 'Làm việc', 'Phòng tắm', 'Lối vào và khác', 'Thiết bị']) expect(blocksByRoom(r).length, r).toBeGreaterThan(0)
  })

  it('cỡ có sẵn nằm trong khoảng cho phép, thông số dạng chọn khai báo đúng', () => {
    for (const b of blockList()) {
      const keys = new Set(b.params.map((p) => p.key))
      for (const ps of b.presets ?? []) for (const [k, v] of Object.entries(ps.params)) {
        expect(keys.has(k), `${b.id} ${ps.name} ${k}`).toBe(true)
        expect(blockParams(b, ps.params)[k], `${b.id} ${ps.name} ${k} ngoài khoảng`).toBe(v)
      }
      for (const p of b.params.filter((x) => x.options)) { expect(p.min).toBe(0); expect(p.max).toBe(p.options!.length - 1) }
    }
  })

  it('cỡ có sẵn và mặc định là cỡ chuẩn: không có cảnh báo kích thước', () => {
    for (const b of blockList()) {
      expect(productIssues(b.id, blockParams(b)).map((i) => i.message), `${b.id} mặc định`).toEqual([])
      for (const ps of b.presets ?? []) expect(productIssues(b.id, blockParams(b, ps.params)).map((i) => i.message), `${b.id} ${ps.name}`).toEqual([])
    }
  })

  it('mọi biến thể dựng được: tấm có kích thước dương, vai trò và vật liệu có thật', () => {
    for (const b of blockList()) for (const v of variantsOf(b.id)) {
      const parts = b.parts(v as BlockValues)
      expect(parts.length, b.id).toBeGreaterThan(0)
      for (const p of parts) {
        for (const n of [p.x, p.f, p.z, p.w, p.d, p.h]) expect(Number.isFinite(n), `${b.id} ${p.name} ${JSON.stringify(v)}`).toBe(true)
        expect(p.w > 0 && p.d > 0 && p.h > 0, `${b.id} ${p.name} ${p.w}×${p.d}×${p.h} ${JSON.stringify(v)}`).toBe(true)
        if (p.mat) expect(mats.has(p.mat), `${b.id} ${p.mat}`).toBe(true)
        if (p.role) expect(roles.has(p.role), `${b.id} ${p.role}`).toBe(true)
      }
      const names = parts.map((p) => p.name)
      expect(new Set(names).size, `${b.id} tên tấm trùng ${JSON.stringify(v)}`).toBe(names.length)
    }
  })

  it('đặt từng món mặc định vào mô hình: hợp lệ, khung bao khớp kích thước khai báo', () => {
    for (const b of blockList()) {
      const r = placeBlock(emptyModel(), b.id)
      expect(isModel3(r.model), b.id).toBe(true)
      expect(r.groupIds.length, b.id).toBeGreaterThan(0)
      expect(r.size).toEqual(blockSize(b, r.params))
    }
  })

  it('cỡ có sẵn: tra theo tên và nhận lại từ thông số', () => {
    const def = blockDef('tu-ao')!
    const p = presetParams(def, 'Tủ 4 cánh 2m')!
    expect(p['width']).toBe(2000)
    expect(p['doors']).toBe(4)
    expect(matchPreset(def, p)).toBe('Tủ 4 cánh 2m')
    expect(presetParams(def, 'không có')).toBeNull()
  })
})

describe('biến thể đợt 0', () => {
  const parts = (id: string, raw: Record<string, number>) => blockDef(id)!.parts(blockParams(blockDef(id)!, raw) as BlockValues)
  it('tủ áo cánh lùa, tủ nóc, nửa treo nửa đợt, ngăn kéo trong', () => {
    const lua = parts('tu-ao', { width: 1800, doors: 2, doorType: 1 })
    expect(lua.filter((p) => p.name.includes('Cánh lùa'))).toHaveLength(2)
    const top = parts('tu-ao', { height: 2700, topBox: 500 })
    expect(Math.max(...top.map((p) => p.z + p.h))).toBe(2700)
    expect(top.filter((p) => p.name.includes('Tủ nóc') && p.role === 'canh')).toHaveLength(3)
    expect(parts('tu-ao', { inside: 1 }).filter((p) => p.name.includes('Khoang phải'))).toHaveLength(4)
    expect(parts('tu-ao', { inside: 2 }).filter((p) => p.name.includes('Ngăn kéo trong'))).toHaveLength(2)
    expect(productIssues('tu-ao', blockParams(blockDef('tu-ao')!, { width: 3000, doors: 2, doorType: 1 }))[0]?.fix).toEqual({ doors: 4 })
  })
  it('kệ tivi treo, giường có ngăn kéo, bàn học trẻ em', () => {
    expect(Math.min(...parts('ke-tivi', { mount: 1, elevation: 350 }).map((p) => p.z))).toBe(350)
    expect(parts('giuong', { storage: 1 }).filter((p) => p.role === 'ngan-keo')).toHaveLength(4)
    expect(parts('giuong', { storage: 2 }).filter((p) => p.role === 'ngan-keo')).toHaveLength(2)
    expect(presetParams(blockDef('ban-lam-viec')!, 'Bàn học trẻ em 1m')!['height']).toBe(620)
    expect(parts('ban-lam-viec', { style: 1 }).filter((p) => p.role === 'chan')).toHaveLength(4)
  })
})

describe('món mới đợt 1', () => {
  it('thước Lỗ Ban 38,8 cm: các cỡ bàn thờ phổ biến đều rơi cung tốt', () => {
    for (const mm of [1270, 1530, 1750, 1970, 2170, 610, 690, 810, 1070, 480, 410]) expect(lobanGood(mm), String(mm)).toBe(true)
    expect(lobanCung(1270).name).toBe('Vượng')
    expect(lobanGood(1300)).toBe(false)
    const n = lobanNearest(1300)
    expect(lobanGood(n)).toBe(true)
    expect(Math.abs(n - 1300)).toBeLessThan(40)
    const issues = productIssues('ban-tho', blockParams(blockDef('ban-tho')!, { width: 1300 }))
    expect(issues).toHaveLength(1)
    expect(issues[0]!.message).toContain('Lỗ Ban')
    expect(lobanGood(issues[0]!.fix!['width']!)).toBe(true)
  })
  it('tủ lavabo: chậu sứ trên mặt đá, bảng vật liệu đếm chậu theo cái', () => {
    const r = placeBlock(emptyModel(), 'tu-lavabo', { width: 1200, basins: 1 })
    const bom = materialBom(r.model)
    const chau = bom.parts.filter((p) => p.role === 'chau')
    expect(chau.reduce((s, p) => s + p.qty, 0)).toBe(2)
    expect(chau[0]!.unit).toBe('cái')
    expect(productIssues('tu-lavabo', blockParams(blockDef('tu-lavabo')!, { width: 800, basins: 1 }))[0]?.fix).toEqual({ width: 1200 })
  })
  it('tủ góc bếp chữ L nằm gọn trong W × L, mâm xoay không lòi ra góc trong', () => {
    const def = blockDef('tu-goc-bep')!
    const v = blockParams(def, { rack: 1 })
    const ps = def.parts(v as BlockValues)
    const s = blockSize(def, v)
    expect(s.w).toBe(900)
    expect(s.d).toBe(900)
    const D = v['depth']!, fb = v['length']! - D
    for (const m of ps.filter((p) => p.name.includes('Mâm xoay'))) {
      const cx = m.x + m.w / 2, cf = m.f + m.d / 2, r = m.w / 2
      expect(Math.hypot(D - cx, fb - cf)).toBeGreaterThan(r)
    }
  })
  it('đảo bếp: mặt nhô ngắn quá thì cảnh báo, thiết bị tivi treo cảnh báo tâm màn hình', () => {
    expect(productIssues('dao-bep', blockParams(blockDef('dao-bep')!, { overhang: 150 }))[0]?.fix).toEqual({ overhang: 300 })
    const tv = productIssues('tivi', blockParams(blockDef('tivi')!, { elevation: 1500 }))
    expect(tv[0]?.key).toBe('elevation')
  })
  it('lệnh AI list_blocks lọc theo phòng, place_block nhận tên cỡ có sẵn', async () => {
    const l = await runAiTool({ model: emptyModel(), name: 'T' }, 'list_blocks', { room: 'Phòng thờ' })
    const ids = ((l.data as { blocks: { id: string }[] }).blocks).map((b) => b.id)
    expect(ids.sort()).toEqual(['ban-tho', 'ban-tho-treo'])
    const r = await runAiTool({ model: emptyModel(), name: 'T' }, 'place_block', { block: 'tu-giay', preset: 'Tủ cao kịch trần 1m' })
    expect((r.data as { params: Record<string, number> }).params['height']).toBe(2200)
    expect(faceList(r.model!).length).toBeGreaterThan(0)
    await expect(runAiTool({ model: emptyModel(), name: 'T' }, 'place_block', { block: 'tu-giay', preset: 'sai' })).rejects.toThrow('không có cỡ')
  })
  it('bộ bếp tự ghép: đủ chậu, bếp nấu, hút mùi; dãy bên dài đúng theo tường', () => {
    const def = blockDef('bep-tron-bo')!
    for (const name of ['Chữ L 3m × 1m8', 'Chữ U 3m4 × 1m8 × 1m8', 'Chữ I 2m4']) {
      const v = presetParams(def, name)!
      const ps = def.parts(v as BlockValues)
      expect(ps.filter((p) => p.role === 'chau').length, name).toBe(1)
      expect(ps.filter((p) => p.name.includes('Bếp từ')).length, name).toBe(1)
      expect(ps.filter((p) => p.name.includes('Máy hút mùi')).length, name).toBe(1)
    }
    const v = blockParams(def, { layout: 2, width: 3600, length: 2400, runRight: 1500 })
    const ps = def.parts(v as BlockValues)
    const back = 2400
    const fMin = (tag: string) => Math.min(...ps.filter((p) => p.name.includes(` ${tag} ·`) || p.name.includes(`dãy ${tag}`)).map((p) => p.f))
    expect(fMin('trái')).toBeGreaterThanOrEqual(back - 2400 - 18)
    expect(fMin('phải')).toBeGreaterThanOrEqual(back - 1500 - 18)
    expect(productIssues('bep-tron-bo', blockParams(def, { layout: 2, width: 3000 }))[0]?.fix).toEqual({ width: 3400 })
  })
  it('sofa chữ U có hai phần chữ U, kiểm tra chỗ ngồi theo phần văng giữa', () => {
    const def = blockDef('sofa')!
    const v = presetParams(def, 'Chữ U 3m6')!
    const ps = def.parts(v as BlockValues)
    expect(ps.filter((p) => p.name.startsWith('Sofa: Đế chữ')).length).toBe(2)
    expect(productIssues('sofa', blockParams(def, { shape: 2, width: 2800, seats: 3 }))[0]?.fix).toEqual({ seats: 1 })
  })
  it('cảnh báo chuẩn cho món đợt 2, 3', () => {
    const iss = (id: string, p: Record<string, number>) => productIssues(id, blockParams(blockDef(id)!, p))
    expect(iss('giuong-tang', { height: 1600 })[0]?.fix).toEqual({ height: 1750 })
    expect(iss('ghe-bar', { seatHeight: 610 })[0]?.fix).toEqual({ seatHeight: 650 })
    expect(iss('ghe-bar', { seatHeight: 700 })[0]?.key).toBe('seatHeight')
    expect(iss('ghe-bar', { seatHeight: 650 })).toEqual([])
    expect(iss('tu-guong', { elevation: 1000, height: 500 })[0]?.fix).toEqual({ elevation: 1330 })
    expect(iss('quay-bar', { height: 1150 })[0]?.fix).toEqual({ height: 1050 })
    expect(iss('cau-thang', { width: 700 })[0]?.fix).toEqual({ width: 900 })
    expect(iss('ke-treo', { width: 1200 })[0]?.key).toBe('width')
  })
  it('cầu thang: số bậc theo cổ bậc khoảng 170 mm, bậc trên cùng chạm sàn tầng trên', () => {
    const { n, riser } = stairSteps(3300)
    expect(n).toBe(19)
    expect(riser).toBeGreaterThanOrEqual(150)
    expect(riser).toBeLessThanOrEqual(190)
    for (const style of [0, 1]) {
      const def = blockDef('cau-thang')!
      const v = blockParams(def, { style })
      const steps = def.parts(v as BlockValues).filter((p) => p.role === 'bac-thang')
      expect(Math.max(...steps.map((p) => p.z + p.h))).toBeLessThanOrEqual(3300)
      expect(Math.max(...steps.map((p) => p.z + p.h))).toBeGreaterThan(3300 - 200)
    }
  })
})
