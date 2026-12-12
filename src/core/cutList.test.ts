import { describe, expect, it } from 'vitest'
import { cutPlan, cutPlanCsv, cutPlanSummary, cutSheetsSvg, edgesFor, fitsSheet, nestPieces } from './cutList'
import { buildProduct } from './products'
import { emptyModel } from './model3d'
import { applyPaints, presetParams } from './productTypes'

describe('xếp tấm lên ván', () => {
  it('không chồng nhau, nằm trong vùng dùng được, trừ mạch cưa', () => {
    const pcs = Array.from({ length: 14 }, (_, i) => ({ id: `A${i}`, L: 700, W: 400, grain: false }))
    const sheets = nestPieces(pcs, 2440, 1220, 4, 10)
    const all = sheets.flatMap((s) => s.placements)
    expect(all).toHaveLength(14)
    for (const s of sheets) {
      for (const a of s.placements) {
        expect(a.x).toBeGreaterThanOrEqual(10); expect(a.y).toBeGreaterThanOrEqual(10)
        expect(a.x + a.w).toBeLessThanOrEqual(2430); expect(a.y + a.h).toBeLessThanOrEqual(1210)
        for (const b of s.placements) if (a !== b) expect(a.x + a.w + 4 <= b.x || b.x + b.w + 4 <= a.x || a.y + a.h + 4 <= b.y || b.y + b.h + 4 <= a.y).toBe(true)
      }
    }
    // 3 hàng × 3 cột 700×400 vừa một ván (2420/704 = 3, 1200/404 = 2 → xoay thêm) => tối đa 2 ván
    expect(sheets.length).toBeLessThanOrEqual(2)
  })
  it('tấm có vân không xoay; tấm quá khổ không xếp', () => {
    const s = nestPieces([{ id: 'A1', L: 2000, W: 300, grain: true }], 2440, 1220, 4, 10)
    expect(s[0]!.placements[0]!.rotated).toBe(false)
    expect(nestPieces([{ id: 'X', L: 2600, W: 600, grain: true }], 2440, 1220, 4, 10)).toHaveLength(0)
    expect(fitsSheet({ L: 1210, W: 1100, grain: false }, 2440, 1220, 10)).toBe(true)
    expect(fitsSheet({ L: 2430, W: 600, grain: true }, 2440, 1220, 10)).toBe(false)
  })
})

describe('bảng cắt từ sản phẩm', () => {
  const b = buildProduct(emptyModel(), 'tu-ao', presetParams('tu-ao', 'Tủ 3 cánh 1m8'))
  const m = applyPaints(b.model, b.groupIds, { canh: 'm-go-oc-cho' })
  const plan = cutPlan(m, { groupIds: b.groupIds })
  it('tách theo vật liệu và độ dày, gộp tấm giống nhau, dán cạnh theo vai trò', () => {
    expect(plan.groups.length).toBeGreaterThanOrEqual(2)
    const doors = plan.groups.flatMap((g) => g.pieces).find((p) => p.role === 'canh')!
    expect(doors.material).toBe('Gỗ óc chó')
    expect(doors.qty).toBeGreaterThanOrEqual(3)
    expect(doors.edges).toEqual({ L1: true, L2: true, W1: true, W2: true })
    expect(doors.grain).toBe(true)
    const back = plan.groups.flatMap((g) => g.pieces).find((p) => p.role === 'vach-hau')
    if (back) { expect(back.edges.L1).toBe(false); expect(back.T).toBeLessThan(18) }
    const side = plan.groups.flatMap((g) => g.pieces).find((p) => p.role === 'hong')!
    expect(side.edges).toEqual(edgesFor('hong'))
    // Số hiệu theo chữ vật liệu
    expect(plan.groups[0]!.pieces[0]!.id).toBe('A1')
  })
  it('mọi tấm (trừ quá khổ) đều được xếp, hao hụt hợp lý, có mét chỉ dán', () => {
    for (const g of plan.groups) {
      const need = g.pieces.filter((p) => !p.oversize).reduce((s, p) => s + p.qty, 0)
      expect(g.sheets.reduce((s, x) => s + x.placements.length, 0)).toBe(need)
      expect(g.waste).toBeGreaterThanOrEqual(0); expect(g.waste).toBeLessThan(100)
    }
    expect(plan.groups.some((g) => g.edgeM > 0)).toBe(true)
    expect(plan.totalSheets).toBe(plan.groups.reduce((s, g) => s + g.sheets.length, 0))
  })
  it('xuất CSV, SVG từng ván, tóm tắt', () => {
    const csv = cutPlanCsv(plan, 'Tủ áo')
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv).toContain('Số hiệu,Tên chi tiết,Dài (mm)')
    expect(csv).toContain('Gỗ óc chó')
    const pages = cutSheetsSvg(plan, 'Tủ áo')
    expect(pages).toHaveLength(plan.totalSheets)
    expect(pages[0]).toContain('<svg')
    expect(pages[0]).toContain('A1')
    expect(cutPlanSummary(plan)).toMatch(/Tổng \d+ tấm ván/)
  })
  it('kính tách ra danh sách đặt cắt riêng', () => {
    const k = buildProduct(emptyModel(), 'tu-trung-bay', presetParams('tu-trung-bay'))
    const p = cutPlan(k.model, { groupIds: k.groupIds })
    if (p.outsource.length) expect(p.outsource[0]!.id).toBe('K1')
    expect(p.groups.flatMap((g) => g.pieces).some((x) => x.role === 'kinh')).toBe(false)
  })
})
