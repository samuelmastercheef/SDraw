import { describe, expect, it } from 'vitest'
import { isWallItem, parseRoomGuess, roomFromPhoto, roomGuessPrompt, roomScale, type RoomItem } from './roomPhoto'
import { productList } from './products'

const IMG = { w: 1000, h: 600 }
// Phòng ngủ: tủ áo bên trái, giường giữa, tủ đầu giường bên phải; tủ áo đo được 1600 mm rộng = 320 px
const items: RoomItem[] = [
  { block: 'tu-ao', box: { x: 40, y: 80, w: 320, h: 440 }, width: 1600, doors: 3, colors: { canh: '#e9e4da' } },
  { block: 'giuong', box: { x: 400, y: 300, w: 360, h: 220 } },
  { block: 'tu-dau-giuong', box: { x: 780, y: 420, w: 100, h: 100 } },
  { block: 'ban-tra', box: { x: 450, y: 480, w: 200, h: 110 } }
]

describe('ảnh cả phòng', () => {
  it('tỉ lệ lấy từ món có số đo, chỉ món sát tường', () => {
    expect(roomScale(items, { image: IMG })).toBeCloseTo(5, 5)
    expect(roomScale(items.map((i) => ({ ...i, width: undefined })), { image: IMG, wallWidth: 5000 })).toBeCloseTo(5, 5)
    expect(roomScale(items.map((i) => ({ ...i, width: undefined })), { image: IMG })).toBeUndefined()
  })
  it('đoán món sát tường hay giữa phòng', () => {
    expect(isWallItem(items[0]!, 520, 600)).toBe(true)
    expect(isWallItem(items[3]!, 520, 600)).toBe(false)
    expect(isWallItem({ ...items[3]!, wall: true }, 520, 600)).toBe(true)
  })
  it('dựng đủ món, suy kích thước theo tỉ lệ, không chồng nhau, món giữa phòng ra phía trước', () => {
    const r = roomFromPhoto(items, { image: IMG })
    expect(r.placed).toHaveLength(4)
    expect(productList(r.model)).toHaveLength(4)
    const tu = r.placed.find((p) => p.block === 'tu-ao')!
    expect(tu.size.w).toBe(1600); expect(tu.source).toBe('đo')
    expect(tu.params['doors']).toBe(3)
    const bed = r.placed.find((p) => p.block === 'giuong')!
    expect(bed.source).toBe('tỉ lệ ảnh')
    expect(bed.size.w).toBeGreaterThan(1400)
    const wall = r.placed.filter((p) => p.wall).sort((a, b) => a.at[0] - b.at[0])
    expect(wall.map((p) => p.block)).toEqual(['tu-ao', 'giuong', 'tu-dau-giuong'])
    for (let i = 1; i < wall.length; i++) expect(wall[i]!.at[0]).toBeGreaterThanOrEqual(wall[i - 1]!.at[0] + wall[i - 1]!.size.w)
    const tra = r.placed.find((p) => p.block === 'ban-tra')!
    expect(tra.wall).toBe(false)
    expect(tra.at[1]).toBeLessThan(-bed.size.d)
    expect(r.room.w).toBeGreaterThan(tu.size.w + bed.size.w)
    // Có sàn và tường
    expect(Object.values(r.model.groups).some((g) => g.name === 'Phòng:Tường sau')).toBe(true)
  })
  it('món treo tường xếp hàng riêng trên cao, không đẩy tủ dưới', () => {
    const k: RoomItem[] = [
      { block: 'tu-bep-duoi', box: { x: 100, y: 380, w: 500, h: 160 }, width: 2000 },
      { block: 'tu-bep-tren', box: { x: 100, y: 60, w: 500, h: 140 } }
    ]
    const r = roomFromPhoto(k, { image: IMG, shell: false })
    const lo = r.placed.find((p) => p.block === 'tu-bep-duoi')!, hi = r.placed.find((p) => p.block === 'tu-bep-tren')!
    expect(hi.at[0]).toBe(lo.at[0])
    expect(hi.at[2]).toBeGreaterThan(1000)
  })
  it('không có thước vẫn dựng theo cỡ phổ biến và nhắc nhập số đo', () => {
    const r = roomFromPhoto(items.map((i) => ({ ...i, width: undefined })), { image: IMG })
    expect(r.placed).toHaveLength(4)
    expect(r.notes.join(' ')).toMatch(/Chưa có số đo/)
  })
  it('đọc câu trả lời AI: khung tỉ lệ hoặc điểm ảnh, bỏ loại lạ', () => {
    const txt = 'Đây:\n```json\n{"items":[{"block":"tu-ao","name":"Tủ áo","box":[0.04,0.13,0.32,0.73],"wall":true,"width":1600,"doors":3,"colors":{"canh":"E9E4DA"}},{"block":"den-chum","box":[0,0,0.1,0.1]},{"block":"sofa","box":[400,300,300,200],"width":"2200mm"}]}\n```'
    const g = parseRoomGuess(txt, IMG)
    expect(g).toHaveLength(2)
    expect(g[0]).toMatchObject({ block: 'tu-ao', name: 'Tủ áo', wall: true, guessWidth: 1600, doors: 3, colors: { canh: '#e9e4da' } })
    expect(g[0]!.box).toEqual({ x: 40, y: 78, w: 320, h: 438 })
    expect(g[1]).toMatchObject({ block: 'sofa', box: { x: 400, y: 300, w: 300, h: 200 }, guessWidth: 2200 })
    expect(parseRoomGuess('không biết', IMG)).toEqual([])
    expect(roomGuessPrompt()).toContain('tu-ao')
  })
})

describe('lệnh AI room_from_photo', () => {
  it('dựng vào mô hình, số đo thật làm thước, đặt sang phải phần đã có', async () => {
    const { SHEET_TOOLS } = await import('./sheetTools')
    const t = SHEET_TOOLS.find((x) => x.id === 'room_from_photo')!
    const { emptyModel } = await import('./model3d')
    const { buildProduct } = await import('./products')
    const items = [
      { block: 'tu-ao', box: [0.04, 0.13, 0.32, 0.73], wall: true, width: 1600, measured: true },
      { block: 'giuong', box: [0.4, 0.5, 0.36, 0.37], wall: true, width: 1800 },
      { block: 'den', box: [0, 0, 0.1, 0.1] }
    ]
    const r = t.run({ model: emptyModel() } as never, { items }) as unknown as { model: import('./model3d').Model3; data: { placed: { block: string; source: string; size: { w: number } }[] } }
    expect(r.data.placed.map((p) => p.block)).toEqual(['tu-ao', 'giuong'])
    expect(r.data.placed[0]!.source).toBe('đo')
    expect(r.data.placed[1]!.source).toBe('tỉ lệ ảnh')
    const base = buildProduct(emptyModel(), 'ke-tivi', {}).model
    const r2 = t.run({ model: base } as never, { items: items.slice(0, 1) }) as unknown as { data: { placed: { at: number[] }[] } }
    expect(r2.data.placed[0]!.at[0]).toBeGreaterThan(1000)
  })
})
