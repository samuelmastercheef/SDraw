import { describe, expect, it } from 'vitest'
import { asColorCodes, builtinCodes, codeLabel, colorCodeMaterial, findColorCode, nearestColorCodes, parseColorTable, searchColorCodes } from './colorCodes'
import { materialForColor } from './imageProduct'
import { parseProductRequest } from './productIntent'
import { emptyModel } from './model3d'

describe('kho mã màu RAL', () => {
  it('đủ RAL Classic và RAL Design, giá trị chuẩn', () => {
    const all = builtinCodes()
    expect(all.filter((c) => c.system === 'RAL')).toHaveLength(215)
    expect(all.filter((c) => c.system === 'RAL Design').length).toBeGreaterThan(1800)
    expect(findColorCode('RAL 9010')!.hex).toBe('#f1ece1')
    expect(findColorCode('ral7016')!.name).toBe('Anthracite grey')
    expect(codeLabel(findColorCode('RAL 010 40 10')!)).toBe('RAL 010 40 10')
  })
  it('tìm theo mã, theo tên tiếng Anh và tên tông tiếng Việt', () => {
    expect(searchColorCodes('9010')[0]!.code).toBe('9010')
    expect(searchColorCodes('901').map((c) => c.code)).toContain('9010')
    expect(searchColorCodes('pure white').some((c) => c.code === '9010')).toBe(true)
    expect(searchColorCodes('xám').length).toBeGreaterThan(5)
    expect(searchColorCodes('')).toEqual([])
  })
  it('mã gần nhất theo ΔE', () => {
    const [n] = nearestColorCodes('#383e42')
    expect(codeLabel(n!)).toBe('RAL 7016')
    expect(n!.dE).toBe(0)
  })
  it('mã thành vật liệu: giữ vân vật liệu nền, ghi mã vào material.code', () => {
    const m = colorCodeMaterial(findColorCode('RAL 9010')!)
    expect(m).toMatchObject({ id: 'm-ma-ral9010', color: '#f1ece1', code: 'RAL 9010', pattern: 'plain' })
    expect(m.transmission).toBeUndefined()
  })
})

describe('bảng mã hãng nạp từ CSV', () => {
  it('đọc CSV, tab, chấm phẩy; bỏ tiêu đề và dòng sai', () => {
    const t = 'Mã,Tên,Màu,Vân\nMS 256 SH,Stone Grey,#8a8d8f,trơn\n"388EV","Óc chó tối","92,64,44",gỗ\nlỗi,,không màu\n'
    const r = parseColorTable(t, 'An Cường')
    expect(r.codes).toHaveLength(2)
    expect(r.skipped).toBe(2)
    expect(r.codes[1]).toMatchObject({ system: 'An Cường', code: '388EV', hex: '#5c402c', pattern: 'wood' })
    const tab = parseColorTable('1024\tTrắng ngà\tf2ede1\t\tJotun', 'X')
    expect(tab.codes[0]).toMatchObject({ system: 'Jotun', code: '1024' })
    expect(findColorCode('An Cường 388EV', r.codes)!.name).toBe('Óc chó tối')
    expect(colorCodeMaterial(r.codes[1]!).pattern).toBe('wood')
    expect(asColorCodes(JSON.parse(JSON.stringify(r.codes)))).toHaveLength(2)
    expect(asColorCodes([{ code: 1 }, null])).toEqual([])
  })
})

describe('dùng mã màu ở các luồng khác', () => {
  it('màu ảnh không có vật liệu sẵn thì ghi kèm mã RAL gần nhất', () => {
    const p = materialForColor('#004e7c', { role: 'canh' })
    expect(p.exact).toBe(false)
    expect(p.material.code).toBe('RAL 5010')
    expect(p.note).toMatch(/RAL 5010/)
  })
  it('chat hiểu "cánh RAL 9010"', () => {
    const r = parseProductRequest('tủ áo 3 cánh, cánh sơn ral 9010 thân óc chó')!
    expect((r.paints['canh'] as { code: string }).code).toBe('RAL 9010')
  })
  it('lệnh AI find_color_code và colors nhận mã', async () => {
    const { runAiTool } = await import('./aiTools')
    const ctx = { model: emptyModel(), name: 'x' }
    let r = await runAiTool(ctx, 'find_color_code', { query: 'RAL 7016' })
    expect((r.data as { codes: { code: string }[] }).codes[0]!.code).toBe('RAL 7016')
    r = await runAiTool(ctx, 'find_color_code', { hex: '#f1ece1', limit: 1 })
    expect((r.data as { codes: { code: string; delta_e: number }[] }).codes[0]).toMatchObject({ code: 'RAL 9010', delta_e: 0 })
    r = await runAiTool(ctx, 'create_product', { block: 'tu-ao', colors: { canh: 'RAL 9010' } })
    expect(r.model!.materials?.['m-ma-ral9010']?.code).toBe('RAL 9010')
  })
})
