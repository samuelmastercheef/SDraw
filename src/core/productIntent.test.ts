import { describe, expect, it } from 'vitest'
import { findProductType, looksLikeProductRequest, parseProductRequest } from './productIntent'

const id = (v: unknown) => (typeof v === 'string' ? v : (v as { id: string } | undefined)?.id)

describe('hiểu câu yêu cầu sản phẩm (ngoại tuyến)', () => {
  it('tủ áo 3 cánh rộng 1m6 màu óc chó', () => {
    const r = parseProductRequest('Tủ áo 3 cánh rộng 1m6 màu óc chó')!
    expect(r.block).toBe('tu-ao')
    expect(r.params['doors']).toBe(3)
    expect(r.params['width']).toBe(1600)
    expect(r.preset).toBe('Tủ 3 cánh 1m6')
    expect(id(r.paints['canh'])).toBe('m-go-oc-cho')
    expect(id(r.paints['hong'])).toBe('m-go-oc-cho')
    expect(r.paints['tay-nam']).toBeUndefined()
    expect(r.understood.join(', ')).toMatch(/3 cánh.*rộng 1600/)
  })
  it('màu theo bộ phận: cánh trắng bóng, thân óc chó', () => {
    const r = parseProductRequest('làm tủ quần áo 4 cánh cao 2m4, cánh trắng bóng thân gỗ óc chó')!
    expect(r.params['doors']).toBe(4)
    expect(r.params['height']).toBe(2400)
    expect(id(r.paints['canh'])).toBe('m-son-bong')
    expect(id(r.paints['hong'])).toBe('m-go-oc-cho')
  })
  it('giường 1m6x2m, sofa 3 chỗ, bàn ăn 6 chỗ', () => {
    const g = parseProductRequest('giường 1m6x2m gỗ sồi')!
    expect(g.block).toBe('giuong')
    expect(g.params['width']).toBe(1600)
    expect(g.params['length']).toBe(2000)
    expect(parseProductRequest('sofa 3 chỗ dài 2m2 vải nỉ')!.params['width']).toBe(2200)
    expect(parseProductRequest('ghế sofa 3 chỗ')!.params['seats']).toBe(3)
    expect(parseProductRequest('bàn ăn 1m6 đá trắng')!.block).toBe('ban-an')
  })
  it('chọn cụm dài nhất: tủ bếp trên, giường tầng, kệ tivi', () => {
    expect(findProductType('tủ bếp trên 2m4')!.block).toBe('tu-bep-tren')
    expect(findProductType('giường tầng cho bé')!.block).toBe('giuong-tang')
    expect(findProductType('kệ tv 1m8')!.block).toBe('ke-tivi')
    expect(findProductType('cái tủ')).toBeNull()
  })
  it('màu không có sẵn thì tạo màu riêng gần đúng', () => {
    const r = parseProductRequest('tủ giày màu xanh navy')!
    const canh = r.paints['canh'] as { id: string; color: string }
    expect(canh.id).toMatch(/^m-anh-/)
  })
  it('kích thước ngoài khoảng thì đưa về và báo', () => {
    const r = parseProductRequest('tủ bếp dưới cao 2m')!
    expect(r.params['height']).toBe(950)
    expect(r.understood.join(' ')).toMatch(/đã đưa về/)
  })
  it('nhận ra câu là yêu cầu làm món, không nhầm với lệnh mô hình 3D', () => {
    expect(looksLikeProductRequest('tủ áo 3 cánh rộng 1m6 màu óc chó')).toBe(true)
    expect(looksLikeProductRequest('tạo kệ sách')).toBe(true)
    expect(looksLikeProductRequest('thêm sofa vào mô hình')).toBe(false)
    expect(looksLikeProductRequest('thêm sofa chữ L 2m4')).toBe(false)
    expect(looksLikeProductRequest('danh sách dự án')).toBe(false)
  })
})
