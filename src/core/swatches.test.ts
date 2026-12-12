import { describe, expect, it } from 'vitest'
import { MATERIAL_LIBRARY } from './materials'
import { deltaE, describeMaterial, editSwatch, familyOf, hexToLab, hueName, isSwatch, nextCode, recordSwatch, sameSwatch, searchSwatches, suggestSwatches, type Swatch } from './swatches'

const L = (id: string) => MATERIAL_LIBRARY.find((m) => m.id === id)!
const T0 = '2026-11-28T00:00:00.000Z'

describe('kho mẫu màu', () => {
  it('Lab và tên tông màu', () => {
    expect(hexToLab('#ffffff')[0]).toBeCloseTo(100, 0)
    expect(hexToLab('#000000')[0]).toBeCloseTo(0, 0)
    expect(hueName(hexToLab('#ffffff'))).toBe('trắng')
    expect(hueName(hexToLab('#808080'))).toBe('xám')
    expect(hueName(hexToLab('#6b4a33'))).toMatch(/nâu/)
    expect(hueName(hexToLab('#2a5caa'))).toBe('xanh dương')
    expect(deltaE(hexToLab('#c8a273'), hexToLab('#c9a273'))).toBeLessThan(1)
  })

  it('mô tả và họ mẫu tự sinh', () => {
    expect(describeMaterial(L('m-go-oc-cho'))).toMatch(/^Gỗ tông nâu.*ấm.*phủ bóng nhẹ/)
    expect(describeMaterial(L('m-kinh-trong'))).toMatch(/^Kính.*trong suốt/)
    expect(describeMaterial({ ...L('m-son-bong'), code: 'RAL 9010' })).toMatch(/Mã hãng: RAL 9010/)
    expect(familyOf(L('m-go-soi'))).toBe('GO')
    expect(familyOf(L('m-inox'))).toBe('KL')
    expect(familyOf(L('m-kinh'))).toBe('KI')
    expect(familyOf(L('m-son-den'))).toBe('SO')
  })

  it('ghi lần dùng: tạo mẫu có mã, dùng lại thì tăng đếm', () => {
    let store: Swatch[] = []
    let r = recordSwatch(store, L('m-go-soi'), { role: 'canh', modelSkill: 'wardrobe', now: T0 })
    store = r.store
    expect(r.swatch.code).toBe('SD-GO-0001')
    expect(r.event.action).toBe('create')
    const ev = recordSwatch([], L('m-go-soi'), { role: 'canh', projectId: 'p1', partId: 'g3', category: 'Tủ quần áo', now: T0 }).event
    expect([ev.projectId, ev.partId, ev.category]).toEqual(['p1', 'g3', 'Tủ quần áo'])
    expect(isSwatch(r.swatch)).toBe(true)
    r = recordSwatch(store, { ...L('m-go-soi'), color: '#c9a274' }, { role: 'canh', now: T0 })
    store = r.store
    expect(store).toHaveLength(1)
    expect(r.swatch.uses).toBe(2)
    expect(r.swatch.roles['canh']).toBe(2)
    expect(r.event.action).toBe('use')
    r = recordSwatch(store, L('m-go-oc-cho'), { role: 'chan', now: T0 })
    store = r.store
    expect(r.swatch.code).toBe('SD-GO-0002')
    expect(nextCode(store, 'GO')).toBe('SD-GO-0003')
    expect(nextCode(store, 'DA')).toBe('SD-DA-0001')
    expect(sameSwatch(L('m-go-soi'), { ...L('m-go-soi'), roughness: 0.2 })).toBe(false)
  })

  it('gợi ý theo vai trò, tìm kiếm, sửa mô tả', () => {
    let store: Swatch[] = []
    for (let i = 0; i < 3; i++) store = recordSwatch(store, L('m-inox'), { role: 'chan', now: T0 }).store
    store = recordSwatch(store, L('m-go-soi'), { role: 'canh', now: T0 }).store
    store = recordSwatch(store, L('m-go-soi'), { role: 'canh', now: T0 }).store
    expect(suggestSwatches(store, { role: 'canh', now: T0 })[0]!.material.id).toBe('m-go-soi')
    expect(suggestSwatches(store, { role: 'chan', now: T0 })[0]!.material.id).toBe('m-inox')
    expect(searchSwatches(store, 'kim loai')).toHaveLength(1)
    expect(searchSwatches(store, 'SD-GO')).toHaveLength(1)
    const code = store.find((s) => s.material.id === 'm-go-soi')!.code
    const e = editSwatch(store, code, { description: 'Gỗ sồi tủ bếp nhà anh Nam', tags: ['bếp', 'bếp', 'sồi'] }, T0)
    expect(e.swatch.descriptionEdited).toBe(true)
    expect(e.swatch.tags).toEqual(['bếp', 'sồi'])
    // Đã tự sửa mô tả: đổi màu không ghi đè mô tả
    const e2 = editSwatch(e.store, code, { material: { ...L('m-go-soi'), color: '#a07850' } }, T0)
    expect(e2.swatch.description).toBe('Gỗ sồi tủ bếp nhà anh Nam')
    expect(() => editSwatch(store, 'SD-XX-0001', {})).toThrow()
  })
})
