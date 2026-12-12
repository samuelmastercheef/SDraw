/**
 * Thư viện block dựng hình: cấu kiện nội thất có sẵn (tủ áo, tủ bếp, kệ, bàn, giường, cửa...) dựng theo thông số,
 * mỗi tấm là một nhóm có vai trò (Group3.role) và vật liệu thật, nên kéo vào là có ngay bảng thống kê vật liệu,
 * đổ màu theo thành phần và bản vẽ. Thêm block của người dùng: lưu phần đang chọn thành mô hình riêng rồi chèn lại.
 * Thuần, không cần giao diện: dùng chung cho bảng Thư viện block, cổng MCP và chat.
 */
import { addPolygon, bounds, faceList, faceLoops, pushPull, rotateFaces, addBox, type Model3, type Vec3 } from './model3d'
import { MATERIAL_LIBRARY, setFaceMaterial } from './materials'
import { asFront, frontFrame, frontParts, type FrontLayout } from './front'
import { VN_BLOCKS } from './blocksVn'
import { APPLIANCE_BLOCKS } from './blocksAppliance'
import { VN_BLOCKS_2 } from './blocksVn2'

import { O, P, S, T, carcass, doors, drawers, shelves, type BlockDef, type BlockPart, type BlockValues } from './blockKit'
export type { BlockDef, BlockParam, BlockPart, BlockPreset, BlockValues, Room } from './blockKit'
export { ROOMS } from './blockKit'

export const BLOCK_CATEGORIES = ['Tủ', 'Bếp', 'Kệ', 'Sofa', 'Bàn ghế', 'Giường', 'Thờ', 'Cửa', 'Kiến trúc', 'Thiết bị'] as const


/** Phần mặt trước theo cách chia (vách, đợt, hộc kéo, cánh, tay nắm) của block có id này. */
function frontOf(id: string, name: string, p: BlockValues, front: FrontLayout, body: string, door: string): BlockPart[] {
  return frontParts(name, frontFrame(id, p as unknown as Record<string, number>)!, front, { body, door })
}

export const BLOCKS: BlockDef[] = [
  {
    id: 'tu-ao', label: 'Tủ áo', category: 'Tủ', room: 'Phòng ngủ', productSkill: 'wardrobe',
    hint: 'Tủ áo cánh mở hoặc cánh lùa, chọn bố trí trong và tủ nóc kịch trần',
    params: [
      P('width', 'Rộng', 600, 3000, 1600), P('depth', 'Sâu thân tủ', 450, 700, 580), P('height', 'Cao tổng', 1600, 2800, 2400), P('doors', 'Số cánh', 1, 6, 3, 1),
      O('doorType', 'Kiểu cánh', ['Cánh mở', 'Cánh lùa']),
      O('inside', 'Bố trí trong', ['Treo dài', 'Nửa treo nửa đợt', 'Treo + ngăn kéo dưới']),
      P('topBox', 'Cao tủ nóc, 0 là không có', 0, 700, 0)
    ],
    presets: [
      S('Tủ 3 cánh 1m6', { width: 1600, doors: 3, height: 2400 }), S('Tủ 2 cánh 1m2', { width: 1200, doors: 2, height: 2200 }),
      S('Tủ 3 cánh 1m8', { width: 1800, doors: 3, height: 2400 }), S('Tủ 4 cánh 2m', { width: 2000, doors: 4, height: 2400 }),
      S('Tủ 4 cánh 2m4', { width: 2400, doors: 4, height: 2400 }), S('Tủ lùa 2 cánh 1m8', { width: 1800, doors: 2, doorType: 1, depth: 600 }),
      S('Tủ kịch trần 2m7 có tủ nóc', { width: 1800, doors: 3, height: 2700, topBox: 500 })
    ],
    parts: (p, front) => {
      const { width: W, depth: D, height: Ht, doors: n, doorType, inside, topBox } = p
      const pl = 80, top = topBox! >= 250 ? topBox! : 0, H = Ht - top, mid = H - 520
      const split = inside === 1 && W >= 700
      const xm = Math.round(W / 2)
      const out: BlockPart[] = [...carcass('Tủ áo', W, D, H, pl)]
      if (front) out.push(...frontOf('tu-ao', 'Tủ áo', p, front, 'm-go-trang', 'm-go-soi'))
      else if (split) {
        out.push({ name: 'Tủ áo: Vách giữa', role: 'hong', mat: 'm-go-trang', x: xm - T / 2, f: 0, z: pl + T, w: T, d: D - 8, h: H - pl - 2 * T })
        out.push(...shelves('Tủ áo', W - xm + T / 2 + T, D, pl + T, H - T, 4).map((p) => ({ ...p, name: p.name.replace(': Đợt', ': Khoang phải đợt'), x: p.x + xm - T / 2 })))
      }
      const railW = split ? xm - T / 2 - T : W - 2 * T
      if (!front) out.push(
        { name: 'Tủ áo: Đợt trên', role: 'ke', mat: 'm-go-trang', x: T, f: 20, z: mid, w: railW, d: D - 28, h: T },
        { name: 'Tủ áo: Thanh treo', role: 'thanh-treo', mat: 'm-inox', x: T, f: D / 2 - 12, z: mid - 70, w: railW, d: 25, h: 25 }
      )
      if (front) { /* cánh, ngăn kéo theo cách chia */ } else if (inside === 2) {
        for (let i = 0; i < 2; i++) out.push({ name: `Tủ áo: Ngăn kéo trong ${i + 1}`, role: 'ngan-keo', mat: 'm-go-trang', x: T + 2, f: 20, z: pl + T + 3 + i * 223, w: W - 2 * T - 4, d: T, h: 220 })
      }
      if (front) { /* đã có cánh */ } else if (doorType === 1) {
        // Cánh lùa: hai ray so le, mỗi cánh chồng lên cánh bên cạnh 30 mm, tay nắm âm dạng thanh đứng
        const m = Math.max(2, n!), lap = 30, pw = (W + lap * (m - 1)) / m
        for (let i = 0; i < m; i++) {
          const x = i * (pw - lap), f = i % 2 === 0 ? -T - 4 : -2 * T - 10
          out.push({ name: `Tủ áo: Cánh lùa ${i + 1}`, role: 'canh', mat: 'm-go-soi', x, f, z: pl, w: pw, d: T, h: H - pl })
          out.push({ name: `Tủ áo: Tay nắm ${i + 1}`, role: 'tay-nam', mat: 'm-son-den', x: i === m - 1 ? x + pw - 45 : x + 25, f: f - 8, z: pl + (H - pl) / 2 - 200, w: 20, d: 8, h: 400 })
        }
      } else out.push(...doors('Tủ áo', W, pl, H - pl, n!))
      if (top) {
        const nTop = doorType === 1 ? Math.max(2, n!) : n!
        out.push(...[...carcass('Tủ áo', W, D, top, 0), ...doors('Tủ áo', W, 0, top, nTop, 'm-go-soi', 40)]
          .map((p) => ({ ...p, name: p.name.replace(/^([^:]+): /, '$1: Tủ nóc · '), z: p.z + H })))
      }
      return out
    }
  },
  {
    id: 'tu-bep-duoi', label: 'Tủ bếp dưới', category: 'Bếp', room: 'Bếp và phòng ăn', productSkill: 'kitchen',
    presets: [S('Dãy 1m2', { width: 1200, doors: 2 }), S('Module 300', { width: 300, doors: 1 }), S('Module 400', { width: 400, doors: 1 }), S('Module 600', { width: 600, doors: 1 }), S('Module 800', { width: 800, doors: 2 }), S('Module 900', { width: 900, doors: 2 })],
    hint: 'Tủ bếp dưới có mặt đá, cánh và một đợt',
    params: [P('width', 'Rộng', 300, 3600, 1200), P('depth', 'Sâu', 500, 650, 580), P('height', 'Cao (cả mặt đá)', 750, 950, 850), P('doors', 'Số cánh', 1, 6, 2, 1)],
    parts: (p, front) => {
      const { width: W, depth: D, height: H, doors: n } = p
      const pl = 100, top = 20, body = H - top
      return [
        ...carcass('Tủ bếp dưới', W, D, body, pl, { top: false }),
        { name: 'Tủ bếp dưới: Giằng trên', role: 'khung', mat: 'm-go-trang', x: T, f: 0, z: body - T, w: W - 2 * T, d: 100, h: T },
        { name: 'Tủ bếp dưới: Mặt đá', role: 'mat-da', mat: 'm-da-marble', x: 0, f: -T - 20, z: body, w: W, d: D + T + 20, h: top },
        ...(front
          ? frontOf('tu-bep-duoi', 'Tủ bếp dưới', p, front, 'm-go-trang', 'm-go-soi')
          : [...shelves('Tủ bếp dưới', W, D, pl + T, body - T, 1), ...doors('Tủ bếp dưới', W, pl, body - pl - 3, n!, 'm-go-soi', body - 240)])
      ]
    }
  },
  {
    id: 'tu-bep-tren', label: 'Tủ bếp trên', category: 'Bếp', room: 'Bếp và phòng ăn', productSkill: 'kitchen',
    presets: [S('Dãy 1m2', { width: 1200, doors: 2 }), S('Module 400', { width: 400, doors: 1 }), S('Module 600', { width: 600, doors: 1 }), S('Module 800', { width: 800, doors: 2 }), S('Module 900 cao 0m9', { width: 900, doors: 2, height: 900 })],
    hint: 'Tủ treo tường, hai đợt, cánh mở',
    params: [P('width', 'Rộng', 300, 3600, 1200), P('depth', 'Sâu', 280, 420, 350), P('height', 'Cao', 400, 1000, 700), P('elevation', 'Cách sàn', 1300, 1700, 1450), P('doors', 'Số cánh', 1, 6, 2, 1)],
    parts: (p, front) => {
      const { width: W, depth: D, height: H, elevation: E, doors: n } = p
      return [
        ...carcass('Tủ bếp trên', W, D, H, 0),
        ...(front ? frontOf('tu-bep-tren', 'Tủ bếp trên', p, front, 'm-go-trang', 'm-go-soi') : [
          ...shelves('Tủ bếp trên', W, D, T, H - T, 1), ...doors('Tủ bếp trên', W, 0, H, n!, 'm-go-soi', 40),
          // Dài quá 900 mm thì thêm vách giữa để đợt không võng khi chất bát đĩa
          ...(W - 2 * T > 900 ? [{ name: 'Tủ bếp trên: Vách giữa', role: 'hong', mat: 'm-go-trang', x: W / 2 - T / 2, f: 0, z: T, w: T, d: D - 8, h: H - 2 * T }] : [])
        ])
      ].map((q) => ({ ...q, z: q.z + E! }))
    }
  },
  {
    id: 'ke-sach', label: 'Kệ sách mở', category: 'Kệ', room: 'Phòng khách', productSkill: 'bookshelf',
    presets: [S('Kệ 0m9 cao 1m8', { width: 900, depth: 300, height: 1800, shelves: 4 }), S('Kệ 0m8 cao 1m8', { width: 800, depth: 300, height: 1800, shelves: 4 }), S('Kệ 0m9 cao 2m', { width: 900, depth: 300, height: 2000, shelves: 5 }), S('Kệ thấp 0m8', { width: 800, depth: 300, height: 900, shelves: 1 })],
    hint: 'Kệ mở nhiều đợt, có hậu',
    params: [P('width', 'Rộng', 400, 2400, 900), P('depth', 'Sâu', 200, 450, 300), P('height', 'Cao', 600, 2600, 1800), P('shelves', 'Số đợt', 1, 10, 4, 1)],
    parts: (p, front) => [...carcass('Kệ sách', p.width, p.depth, p.height, 0, { mat: 'm-go-soi' }), ...(front ? frontOf('ke-sach', 'Kệ sách', p, front, 'm-go-soi', 'm-go-soi') : shelves('Kệ sách', p.width, p.depth, T, p.height - T, p.shelves!, 'm-go-soi'))]
  },
  {
    id: 'tu-ngan-keo', label: 'Tủ ngăn kéo', category: 'Tủ', room: 'Phòng ngủ', productSkill: 'nightstand',
    hint: 'Tủ đựng đồ nhiều ngăn kéo một cột',
    presets: [S('Tủ 3 ngăn 0m8', { width: 800, depth: 450, height: 750, drawers: 3 }), S('Tủ 4 ngăn 1m', { width: 1000, depth: 450, height: 900, drawers: 4 }), S('Tủ 5 ngăn 0m8', { width: 800, depth: 450, height: 1200, drawers: 5 })],
    params: [P('width', 'Rộng', 350, 1800, 500), P('depth', 'Sâu', 300, 600, 420), P('height', 'Cao', 350, 1300, 550), P('drawers', 'Số ngăn', 1, 8, 2, 1)],
    parts: (p, front) => [...carcass('Tủ ngăn kéo', p.width, p.depth, p.height, 60), ...(front ? frontOf('tu-ngan-keo', 'Tủ ngăn kéo', p, front, 'm-go-trang', 'm-go-soi') : drawers('Tủ ngăn kéo', p.width, 60, p.height, p.drawers!))]
  },
  {
    id: 'ke-tivi', label: 'Kệ tivi', category: 'Kệ', room: 'Phòng khách', productSkill: 'tv-stand',
    hint: 'Kệ tivi đặt sàn hoặc treo tường: hai ngăn kéo hai bên, hộc mở ở giữa',
    params: [P('width', 'Rộng', 1200, 3000, 1800), P('depth', 'Sâu', 300, 500, 400), P('height', 'Cao', 300, 600, 450), O('mount', 'Kiểu đặt', ['Đặt sàn', 'Treo tường']), P('elevation', 'Cách sàn (khi treo)', 150, 800, 350)],
    presets: [S('Kệ 1m8', { width: 1800 }), S('Kệ 1m6', { width: 1600 }), S('Kệ 2m', { width: 2000 }), S('Kệ 2m4', { width: 2400 }), S('Kệ treo 1m8', { width: 1800, mount: 1, height: 350 })],
    parts: (p, front) => {
      const { width: W, depth: D, height: H, mount, elevation: E } = p
      const side = Math.round(W / 3), pl = mount === 1 ? 0 : 80
      const out: BlockPart[] = front ? [...carcass('Kệ tivi', W, D, H, pl, { mat: 'm-go-oc-cho' }), ...frontOf('ke-tivi', 'Kệ tivi', p, front, 'm-go-oc-cho', 'm-go-oc-cho')] : [
        ...carcass('Kệ tivi', W, D, H, pl, { mat: 'm-go-oc-cho' }),
        { name: 'Kệ tivi: Vách giữa trái', role: 'hong', mat: 'm-go-oc-cho', x: side - T / 2, f: 0, z: pl + T, w: T, d: D - 8, h: H - pl - 2 * T },
        { name: 'Kệ tivi: Vách giữa phải', role: 'hong', mat: 'm-go-oc-cho', x: W - side - T / 2, f: 0, z: pl + T, w: T, d: D - 8, h: H - pl - 2 * T },
        ...drawers('Kệ tivi trái', side, pl, H, 1, 'm-go-oc-cho'),
        ...drawers('Kệ tivi phải', side, pl, H, 1, 'm-go-oc-cho').map((p) => ({ ...p, x: p.x + W - side }))
      ]
      return mount === 1 ? out.map((p) => ({ ...p, z: p.z + E! })) : out
    }
  },
  {
    id: 'ban-lam-viec', label: 'Bàn làm việc', category: 'Bàn ghế', room: 'Làm việc', productSkill: 'desk',
    hint: 'Bàn làm việc, bàn học: hông gỗ có yếm hoặc chân sắt chữ U',
    params: [P('width', 'Rộng', 800, 2400, 1400), P('depth', 'Sâu', 450, 900, 650), P('height', 'Cao', 550, 780, 750), O('style', 'Kiểu chân', ['Hông gỗ', 'Chân sắt chữ U'])],
    presets: [
      S('Bàn 1m2', { width: 1200, depth: 600 }), S('Bàn 1m', { width: 1000, depth: 600 }), S('Bàn 1m4', { width: 1400, depth: 700 }), S('Bàn 1m6', { width: 1600, depth: 700 }),
      S('Bàn học trẻ em 1m', { width: 1000, depth: 550, height: 620 }), S('Bàn học cấp 2–3 1m2', { width: 1200, depth: 600, height: 700 })
    ],
    parts: ({ width: W, depth: D, height: H, style }) => {
      const top: BlockPart = { name: 'Bàn làm việc: Mặt bàn', role: 'mat-ban', mat: 'm-go-soi', x: 0, f: 0, z: H - 25, w: W, d: D, h: 25 }
      if (style === 1) {
        const t = 40, legs: [number, number][] = [[40, 40], [W - 40 - t, 40], [40, D - 40 - t], [W - 40 - t, D - 40 - t]]
        return [
          top,
          ...legs.map(([x, f], i): BlockPart => ({ name: `Bàn làm việc: Chân ${i + 1}`, role: 'chan', mat: 'm-son-den', x, f, z: 0, w: t, d: t, h: H - 25 })),
          { name: 'Bàn làm việc: Thanh đế trái', role: 'khung', mat: 'm-son-den', x: 40, f: 40, z: 0, w: t, d: D - 80, h: 30 },
          { name: 'Bàn làm việc: Thanh đế phải', role: 'khung', mat: 'm-son-den', x: W - 40 - t, f: 40, z: 0, w: t, d: D - 80, h: 30 },
          { name: 'Bàn làm việc: Thanh giằng', role: 'khung', mat: 'm-son-den', x: 40 + t, f: D - 40 - t, z: H - 25 - 60, w: W - 80 - 2 * t, d: t, h: 30 }
        ]
      }
      return [
        top,
        { name: 'Bàn làm việc: Hông trái', role: 'hong', mat: 'm-go-trang', x: 40, f: 20, z: 0, w: T, d: D - 40, h: H - 25 },
        { name: 'Bàn làm việc: Hông phải', role: 'hong', mat: 'm-go-trang', x: W - 40 - T, f: 20, z: 0, w: T, d: D - 40, h: H - 25 },
        { name: 'Bàn làm việc: Yếm', role: 'vach-hau', mat: 'm-go-trang', x: 40 + T, f: D - 60, z: H - 25 - 350, w: W - 80 - 2 * T, d: T, h: 350 }
      ]
    }
  },
  {
    id: 'ban-an', label: 'Bàn ăn', category: 'Bàn ghế', room: 'Bếp và phòng ăn', productSkill: 'dining-table',
    presets: [S('6 chỗ 1m6', { width: 1600, depth: 900 }), S('4 chỗ 1m2', { width: 1200, depth: 800 }), S('8 chỗ 2m', { width: 2000, depth: 1000 }), S('Tròn Ø0m9 (4 chỗ)', { width: 900, shape: 1 }), S('Tròn Ø1m2 (6 chỗ)', { width: 1200, shape: 1 }), S('Tròn Ø1m4 (8–10 chỗ)', { width: 1400, shape: 1 })],
    hint: 'Mặt bàn chữ nhật, tròn hoặc elip, 4 chân vuông',
    params: [P('width', 'Rộng', 600, 2600, 1600), P('depth', 'Sâu', 600, 1300, 850), P('height', 'Cao', 700, 780, 750), P('leg', 'Cỡ chân', 40, 120, 60, 5), P('inset', 'Chân thụt vào', 0, 400, 60), O('shape', 'Kiểu mặt', ['Chữ nhật', 'Tròn', 'Elip'])],
    parts: ({ width: W, depth: Dp, height: H, leg: L, inset: I, shape: S }) => {
      const top = 30, D = S === 1 ? W : Dp
      const ins = Math.min(I!, Math.floor((Math.min(W, D) - L!) / 2))
      const spots: [number, number][] = S === 1 || S === 2
        ? [0, 1, 2, 3].map((i) => {
            const a = Math.PI / 4 + (i * Math.PI) / 2
            return [W / 2 + (W / 2 - Math.max(ins, 150)) * Math.cos(a) - L! / 2, D / 2 + (D / 2 - Math.max(ins, 150)) * Math.sin(a) - L! / 2] as [number, number]
          })
        : [[ins, ins], [W - ins - L!, ins], [ins, D - ins - L!], [W - ins - L!, D - ins - L!]]
      const legs: BlockPart[] = spots.map(([x, f], i) => ({ name: `Bàn ăn: Chân ${i + 1}`, role: 'chan', mat: 'm-go-oc-cho', x, f, z: 0, w: L!, d: L!, h: H - top }))
      return [{ name: 'Bàn ăn: Mặt bàn', role: 'mat-ban', mat: 'm-go-oc-cho', x: 0, f: 0, z: H - top, w: W, d: D, h: top, ...(S === 1 || S === 2 ? { shape: 'ellipse' as const } : {}) }, ...legs]
    }
  },
  {
    id: 'ghe-an', label: 'Ghế ăn', category: 'Bàn ghế', room: 'Bếp và phòng ăn', productSkill: 'dining-chair',
    presets: [S('Ghế ăn chuẩn', { width: 450, depth: 480, height: 900, seatHeight: 450 }), S('Ghế lưng cao', { width: 460, depth: 500, height: 1000, seatHeight: 450 })],
    hint: 'Ghế ăn mặt ngồi gỗ, lưng tựa, 4 chân',
    params: [P('width', 'Rộng', 380, 700, 450), P('depth', 'Sâu', 380, 700, 480), P('height', 'Cao tổng', 700, 1200, 900), P('seatHeight', 'Cao mặt ngồi', 380, 520, 450), P('back', 'Dày lưng tựa', 20, 120, 40, 5), P('leg', 'Cỡ chân', 25, 80, 40, 5)],
    parts: ({ width: W, depth: D, height: H, seatHeight: SH, back: B, leg: L }) => {
      const seat = 30
      const legs: BlockPart[] = ([[0, 0], [W - L!, 0], [0, D - L!], [W - L!, D - L!]] as [number, number][])
        .map(([x, f], i) => ({ name: `Ghế: Chân ${i + 1}`, role: 'chan', mat: 'm-go-oc-cho', x, f, z: 0, w: L!, d: L!, h: SH! - seat }))
      return [
        { name: 'Ghế: Mặt ngồi', role: 'mat-ngoi', mat: 'm-go-oc-cho', x: 0, f: 0, z: SH! - seat, w: W, d: D, h: seat },
        { name: 'Ghế: Lưng tựa', role: 'tua-lung', mat: 'm-go-oc-cho', x: 0, f: D - B!, z: SH!, w: W, d: B!, h: H - SH! },
        ...legs
      ]
    }
  },
  {
    id: 'sofa', label: 'Sofa', category: 'Sofa', room: 'Phòng khách', productSkill: 'sofa',
    presets: [S('Văng 3 chỗ 2m1', { width: 2100, seats: 3 }), S('Văng 2 chỗ 1m6', { width: 1600, seats: 2 }), S('Văng 3 chỗ 2m4', { width: 2400, seats: 3 }), S('Góc chữ L 2m7', { width: 2700, seats: 2, shape: 1, chaise: 1600 }), S('Sofa đơn 0m9', { width: 900, seats: 1, arm: 150 }), S('Chữ U 3m6', { width: 3600, seats: 3, shape: 2, chaise: 1800 })],
    hint: 'Sofa văng, chữ L hoặc chữ U: đế bọc vải, đệm ngồi, lưng tựa, tay vịn, chân gỗ',
    params: [P('width', 'Rộng', 900, 4000, 2200), P('depth', 'Sâu', 600, 1200, 900), P('height', 'Cao', 600, 1100, 800), P('seats', 'Số chỗ', 1, 5, 3, 1), P('arm', 'Dày tay vịn', 80, 350, 180), P('back', 'Dày lưng tựa', 100, 350, 180), O('shape', 'Kiểu', ['Văng thẳng', 'Góc chữ L', 'Chữ U']), P('chaise', 'Sâu phần chữ L, U', 1200, 2400, 1600)],
    parts: ({ width: W, depth: D, height: H, seats: n, arm: A, back: B, shape: S, chaise: C }) => {
      const L = S! >= 1, U = S === 2
      const Dt = L ? Math.max(C!, D + 300) : D
      const body = Dt - D
      const seatTop = Math.min(450, Math.round(H * 0.55)), legH = 100
      const cushion = Math.min(150, seatTop - legH - 40), cushionZ = seatTop - cushion
      const armTop = Math.min(H - 100, seatTop + 200)
      const out: BlockPart[] = [
        { name: 'Sofa: Đế', role: 'khung', mat: 'm-vai-be', x: 0, f: body, z: legH, w: W, d: D, h: cushionZ - legH },
        { name: 'Sofa: Lưng tựa', role: 'tua-lung', mat: 'm-vai-be', x: 0, f: Dt - B!, z: cushionZ, w: W, d: B!, h: H - cushionZ },
        { name: 'Sofa: Tay vịn trái', role: 'tay-vin', mat: 'm-vai-be', x: 0, f: 0, z: cushionZ, w: A!, d: Dt - B!, h: armTop - cushionZ },
        U ? { name: 'Sofa: Tay vịn phải', role: 'tay-vin', mat: 'm-vai-be', x: W - A!, f: 0, z: cushionZ, w: A!, d: Dt - B!, h: armTop - cushionZ }
          : { name: 'Sofa: Tay vịn phải', role: 'tay-vin', mat: 'm-vai-be', x: W - A!, f: body, z: cushionZ, w: A!, d: D - B!, h: armTop - cushionZ }
      ]
      if (L) {
        out.push({ name: 'Sofa: Đế chữ L', role: 'khung', mat: 'm-vai-be', x: 0, f: 0, z: legH, w: D, d: body, h: cushionZ - legH })
        out.push({ name: 'Sofa: Đệm chữ L', role: 'nem', mat: 'm-vai-be', x: A! + 4, f: 4, z: cushionZ, w: D - A! - 8, d: body - 8, h: cushion })
      }
      if (U) {
        out.push({ name: 'Sofa: Đế chữ U phải', role: 'khung', mat: 'm-vai-be', x: W - D, f: 0, z: legH, w: D, d: body, h: cushionZ - legH })
        out.push({ name: 'Sofa: Đệm chữ U phải', role: 'nem', mat: 'm-vai-be', x: W - D + 4, f: 4, z: cushionZ, w: D - A! - 8, d: body - 8, h: cushion })
      }
      const x0 = L ? D : A!
      const sw = ((U ? W - D : W - A!) - x0) / n!
      for (let i = 0; i < n!; i++) out.push({ name: `Sofa: Đệm ngồi ${i + 1}`, role: 'nem', mat: 'm-vai-be', x: x0 + i * sw + 4, f: body + 4, z: cushionZ, w: sw - 8, d: D - B! - 8, h: cushion })
      const legs: [number, number][] = [[40, Dt - 100], [W - 100, Dt - 100], [40, 40], [W - 100, U ? 40 : body + 40]]
      legs.forEach(([x, f], i) => out.push({ name: `Sofa: Chân ${i + 1}`, role: 'chan', mat: 'm-go-oc-cho', x, f, z: 0, w: 60, d: 60, h: legH }))
      return out
    }
  },
  {
    id: 'giuong', label: 'Giường', category: 'Giường', room: 'Phòng ngủ', productSkill: 'bed',
    hint: 'Khung giường hộp ôm nệm theo cỡ chuẩn, đầu giường bọc nệm, có thể thêm ngăn kéo',
    params: [P('width', 'Rộng (nệm)', 900, 2200, 1600), P('length', 'Dài (nệm)', 1900, 2200, 2000), P('headboard', 'Cao đầu giường', 800, 1400, 1100), O('storage', 'Ngăn kéo', ['Không', 'Hai bên giường', 'Cuối giường'])],
    presets: [
      S('Giường 1m6', { width: 1600, length: 2000 }), S('Giường 1m2', { width: 1200, length: 2000 }), S('Giường 1m4', { width: 1400, length: 2000 }),
      S('Giường 1m8', { width: 1800, length: 2000 }), S('Giường 1m (trẻ em)', { width: 1000, length: 2000, headboard: 900 }), S('Giường 1m6 có ngăn kéo', { width: 1600, length: 2000, storage: 1 })
    ],
    parts: ({ width: W, length: L, headboard: HB, storage }) => {
      const m = 30, fw = W! + 2 * m, fl = L! + 2 * m, hb = 80
      const out: BlockPart[] = [
        { name: 'Giường: Khung', role: 'khung', mat: 'm-go-oc-cho', x: 0, f: 0, z: 80, w: fw, d: fl, h: 240 },
        { name: 'Giường: Đầu giường', role: 'dau-giuong', mat: 'm-vai-ni', x: 0, f: fl, z: 0, w: fw, d: hb, h: HB! },
        { name: 'Giường: Nệm', role: 'nem', mat: 'm-vai-be', x: m, f: m, z: 320, w: W!, d: L!, h: 220 },
        { name: 'Giường: Len chân', role: 'chan-de', mat: 'm-son-den', x: 60, f: 60, z: 0, w: fw - 120, d: fl - 120, h: 80 }
      ]
      if (storage === 1) {
        // Hai ngăn kéo mỗi bên, chừa 300 mm ở đầu và cuối giường
        const len = (fl - 600 - 3) / 2
        for (const [side, x] of [['trái', -T], ['phải', fw]] as const) for (let i = 0; i < 2; i++)
          out.push({ name: `Giường: Ngăn kéo ${side} ${i + 1}`, role: 'ngan-keo', mat: 'm-go-oc-cho', x, f: 300 + i * (len + 3), z: 100, w: T, d: len, h: 200 })
      } else if (storage === 2) {
        const dw = (fw - 2 * 60 - 3) / 2
        for (let i = 0; i < 2; i++) out.push({ name: `Giường: Ngăn kéo cuối ${i + 1}`, role: 'ngan-keo', mat: 'm-go-oc-cho', x: 60 + i * (dw + 3), f: -T, z: 100, w: dw, d: T, h: 200 })
      }
      return out
    }
  },
  {
    id: 'cua-di', label: 'Cửa đi một cánh', category: 'Cửa', room: 'Kiến trúc', productSkill: 'door',
    presets: [S('Cửa phòng 0m9', { width: 900, height: 2200 }), S('Cửa phòng 0m8', { width: 800, height: 2100 }), S('Cửa vệ sinh 0m7', { width: 700, height: 2100 })],
    hint: 'Khung bao và cánh cửa gỗ, có tay nắm',
    params: [P('width', 'Rộng thông thuỷ', 600, 1200, 900), P('height', 'Cao thông thuỷ', 1900, 2600, 2200), P('wall', 'Dày tường', 100, 300, 200)],
    parts: ({ width: W, height: H, wall: Wt }) => {
      const k = 40
      return [
        { name: 'Cửa đi: Khung bao trái', role: 'khung', mat: 'm-go-oc-cho', x: 0, f: 0, z: 0, w: k, d: Wt!, h: H! + k },
        { name: 'Cửa đi: Khung bao phải', role: 'khung', mat: 'm-go-oc-cho', x: W! + k, f: 0, z: 0, w: k, d: Wt!, h: H! + k },
        { name: 'Cửa đi: Khung bao trên', role: 'khung', mat: 'm-go-oc-cho', x: k, f: 0, z: H!, w: W!, d: Wt!, h: k },
        { name: 'Cửa đi: Cánh', role: 'canh', mat: 'm-go-oc-cho', x: k + 2, f: Wt! / 2 - 20, z: 5, w: W! - 4, d: 40, h: H! - 7 },
        { name: 'Cửa đi: Tay nắm', role: 'tay-nam', mat: 'm-inox', x: k + W! - 90, f: Wt! / 2 - 80, z: 1000, w: 130, d: 40, h: 20 }
      ]
    }
  },
  {
    id: 'cua-so', label: 'Cửa sổ kính', category: 'Cửa', room: 'Kiến trúc', productSkill: 'window',
    presets: [S('Cửa sổ 1m2 × 1m4', { width: 1200, height: 1400, sill: 900 }), S('Cửa sổ 1m6 × 1m4', { width: 1600, height: 1400, sill: 900 }), S('Ô thoáng 0m6 × 0m6', { width: 600, height: 600, sill: 1500 })],
    hint: 'Khung nhôm sơn đen, kính trong',
    params: [P('width', 'Rộng', 400, 3000, 1200), P('height', 'Cao', 400, 2400, 1400), P('sill', 'Cao bậu', 0, 1500, 900), P('wall', 'Dày tường', 100, 300, 200)],
    parts: ({ width: W, height: H, sill: S, wall: Wt }) => {
      const k = 50, f = Wt! / 2 - 30
      return [
        { name: 'Cửa sổ: Khung trái', role: 'khung', mat: 'm-son-den', x: 0, f, z: S!, w: k, d: 60, h: H! },
        { name: 'Cửa sổ: Khung phải', role: 'khung', mat: 'm-son-den', x: W! - k, f, z: S!, w: k, d: 60, h: H! },
        { name: 'Cửa sổ: Khung dưới', role: 'khung', mat: 'm-son-den', x: k, f, z: S!, w: W! - 2 * k, d: 60, h: k },
        { name: 'Cửa sổ: Khung trên', role: 'khung', mat: 'm-son-den', x: k, f, z: S! + H! - k, w: W! - 2 * k, d: 60, h: k },
        { name: 'Cửa sổ: Kính', role: 'kinh', mat: 'm-kinh-trong', x: k, f: f + 26, z: S! + k, w: W! - 2 * k, d: 8, h: H! - 2 * k }
      ]
    }
  },
  {
    id: 'tuong', label: 'Mảng tường', category: 'Kiến trúc', room: 'Kiến trúc',
    hint: 'Một mảng tường thẳng để làm nền cho đồ đặt sát tường',
    params: [P('width', 'Dài', 500, 10000, 3000), P('height', 'Cao', 2000, 4500, 2800), P('thickness', 'Dày', 100, 300, 200)],
    parts: ({ width: W, height: H, thickness: Tk }) => [{ name: 'Tường', mat: 'm-go-trang', x: 0, f: 0, z: 0, w: W!, d: Tk!, h: H! }]
  },
  {
    id: 'san', label: 'Mảng sàn', category: 'Kiến trúc', room: 'Kiến trúc',
    hint: 'Một mảng sàn lát gạch hoặc gỗ',
    params: [P('width', 'Rộng', 500, 12000, 4000), P('depth', 'Sâu', 500, 12000, 3000)],
    parts: ({ width: W, depth: D }) => [{ name: 'Sàn', mat: 'm-gach-60', x: 0, f: 0, z: -20, w: W!, d: D!, h: 20 }]
  }
]

const reg = new Map([...BLOCKS, ...VN_BLOCKS, ...VN_BLOCKS_2, ...APPLIANCE_BLOCKS].map((b) => [b.id, b]))

export function blockDef(id: string): BlockDef | undefined { return reg.get(id) }
export function blockList(): BlockDef[] { return [...reg.values()] }
/** Gói mở rộng thêm block có thông số. */
export function registerBlock(b: BlockDef): void { reg.set(b.id, b) }

/** Block theo nhóm phòng, giữ thứ tự khai báo (món phổ biến trước). */
export function blocksByRoom(room: string): BlockDef[] { return blockList().filter((b) => (b.room ?? 'Lối vào và khác') === room) }

/** Thông số của một cỡ có sẵn (theo tên), các thông số khác lấy mặc định. Không thấy tên thì trả null. */
export function presetParams(def: BlockDef, name: string): Record<string, number> | null {
  const p = def.presets?.find((x) => x.name === name)
  return p ? blockParams(def, p.params) : null
}

/** Tên cỡ có sẵn khớp đúng thông số hiện tại (để tô sáng nút cỡ đang chọn). */
export function matchPreset(def: BlockDef, params: Record<string, number>): string | undefined {
  const cur = blockParams(def, params)
  return def.presets?.find((x) => { const v = blockParams(def, x.params); return def.params.every((p) => v[p.key] === cur[p.key]) })?.name
}

/** Thông số đã kẹp vào khoảng cho phép (bỏ trống thì dùng mặc định). */
export function blockParams(def: BlockDef, raw: Record<string, unknown> = {}): Record<string, number> {
  const out: Record<string, number> = {}
  for (const p of def.params) {
    const v = raw[p.key]
    const n = typeof v === 'number' && Number.isFinite(v) ? v : p.def
    out[p.key] = Math.min(p.max, Math.max(p.min, Math.round(n)))
  }
  return out
}

/** Khung bao của block theo thông số (mm), để xem trước và đặt cạnh nhau. */
export function blockSize(def: BlockDef, params: Record<string, number>, front?: FrontLayout): { w: number; d: number; h: number } {
  const ps = def.parts(params as BlockValues, front)
  const span = (lo: (p: BlockPart) => number, hi: (p: BlockPart) => number) => Math.max(...ps.map(hi)) - Math.min(...ps.map(lo))
  return { w: Math.round(span((p) => p.x, (p) => p.x + p.w)), d: Math.round(span((p) => p.f, (p) => p.f + p.d)), h: Math.round(span((p) => p.z, (p) => p.z + p.h)) }
}

/** Khối đùn từ elip nội tiếp w × d, đáy tại tâm c (mặt bàn tròn, elip), gom thành một nhóm. */
function addEllipse(m: Model3, c: Vec3, w: number, d: number, h: number, name: string): { model: Model3; groupId: string } {
  const n = 32
  const pts: Vec3[] = Array.from({ length: n }, (_, i) => [c[0] + (w / 2) * Math.cos((2 * Math.PI * i) / n), c[1] + (d / 2) * Math.sin((2 * Math.PI * i) / n), c[2]])
  const tmp = `__el${m.seq}`
  const r = addPolygon(m, pts, { group: tmp, normal: [0, 0, -1] })
  const model = pushPull(r.model, r.faceId, -h)
  const groupId = `g${model.seq}`
  const out: Model3 = { ...model, faces: { ...model.faces }, groups: { ...model.groups, [groupId]: { id: groupId, name } }, seq: model.seq + 1 }
  for (const f of faceList(model)) if (f.group === tmp) out.faces[f.id] = { ...f, group: groupId }
  delete out.groups[tmp]
  return { model: out, groupId }
}

/**
 * Đặt block vào mô hình. at là góc trái phía sau của block (như add_furniture): x sang phải, mặt trước hướng về -Y.
 * rotation: độ quanh trục đứng tại at. Trả về id các nhóm (mỗi tấm một nhóm, có vai trò và vật liệu).
 */
export function placeBlock(m: Model3, id: string, raw: Record<string, unknown> = {}, at: Vec3 = [0, 0, 0], rotation = 0, name?: string): { model: Model3; groupIds: string[]; params: Record<string, number>; size: { w: number; d: number; h: number }; front?: FrontLayout } {
  const def = reg.get(id)
  if (!def) throw new Error(`Không có block "${id}" (xem list_blocks)`)
  const params = blockParams(def, raw)
  // raw.front: cách chia mặt trước (front.ts); chỉ block có khung chia mới dùng
  const front = frontFrame(id, params) ? asFront(raw['front']) : undefined
  const parts = def.parts(params as BlockValues, front)
  const F0 = Math.min(...parts.map((p) => p.f)), D = Math.max(...parts.map((p) => p.f + p.d)) - F0
  let model = m
  const groupIds: string[] = []
  const prefix = name?.trim() ? name.trim().slice(0, 60) : undefined
  for (const p of parts) {
    if (p.w < 1 || p.d < 1 || p.h < 1) continue
    // Trục cục bộ f (từ trước vào trong) đổi sang Y: mặt sau ở y = at.y, mặt trước ở y = at.y - D
    const cx = at[0] + p.x + p.w / 2
    const cy = at[1] - D + (p.f - F0) + p.d / 2
    const partName = prefix ? p.name.replace(/^[^:]+:/, `${prefix}:`) : p.name
    const r = p.shape === 'ellipse' ? addEllipse(model, [cx, cy, at[2] + p.z], p.w, p.d, p.h, partName) : addBox(model, [cx, cy, at[2] + p.z], p.w, p.d, p.h, { name: partName })
    model = r.model
    const faces = faceList(model).filter((f) => f.group === r.groupId).map((f) => f.id)
    const mat = p.mat ? MATERIAL_LIBRARY.find((x) => x.id === p.mat) : undefined
    if (mat) model = setFaceMaterial(model, faces, mat)
    if (p.role) model = { ...model, groups: { ...model.groups, [r.groupId]: { ...model.groups[r.groupId]!, role: p.role } } }
    groupIds.push(r.groupId)
  }
  if (rotation) {
    const set = new Set(groupIds)
    model = rotateFaces(model, faceList(model).filter((f) => f.group && set.has(f.group)).map((f) => f.id), at, [0, 0, 1], rotation)
  }
  if (def.productSkill && !model.productSkill && !faceList(m).length) model = { ...model, productSkill: def.productSkill }
  return { model, groupIds, params, size: blockSize(def, params, front), ...(front ? { front } : {}) }
}

// ---------- Block của người dùng ----------

/** Một block người dùng đã lưu (userData/blocks). */
export interface UserBlock { id: string; name: string; category: string; thumb?: string; size?: [number, number, number]; created: string }

/** Tách các mặt đã chọn thành một mô hình riêng (giữ nhóm, vai trò, vật liệu), dời về gốc: góc trái phía sau ở (0, 0, 0). */
export function extractBlock(m: Model3, faceIds: Iterable<string>): Model3 {
  const ids = [...new Set(faceIds)].filter((id) => m.faces[id])
  if (!ids.length) throw new Error('Chưa chọn gì để lưu thành block')
  const vs = new Set(ids.flatMap((id) => faceLoops(m.faces[id]!).flat()))
  const sub: Model3 = { version: 1, vertices: {}, faces: {}, groups: {}, seq: m.seq }
  const pts = [...vs].map((v) => m.vertices[v]!)
  const min: Vec3 = [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1])), Math.min(...pts.map((p) => p[2]))]
  for (const v of vs) { const p = m.vertices[v]!; sub.vertices[v] = [p[0] - min[0], p[1] - min[1], p[2] - min[2]] }
  const mats: NonNullable<Model3['materials']> = {}
  for (const id of ids) {
    const f = m.faces[id]!
    sub.faces[id] = f
    if (f.group && m.groups[f.group]) { const { component: _c, frame: _f, ...g } = m.groups[f.group]!; sub.groups[f.group] = g }
    if (f.material && m.materials?.[f.material]) mats[f.material] = m.materials[f.material]!
  }
  if (Object.keys(mats).length) sub.materials = mats
  if (m.productSkill) sub.productSkill = m.productSkill
  return sub
}

/** Chèn một mô hình (block của người dùng, tệp .sdraw3d) vào mô hình hiện tại, đặt góc trái phía sau tại at. */
export function insertBlockModel(m: Model3, block: Model3, at: Vec3 = [0, 0, 0], rotation = 0, name?: string): { model: Model3; groupIds: string[]; faceIds: string[] } {
  const b = bounds(block)
  if (!b) throw new Error('Block trống')
  let seq = m.seq
  const id = (prefix: string) => `${prefix}${seq++}`
  const vmap = new Map<string, string>(), gmap = new Map<string, string>(), mmap = new Map<string, string>()
  const vertices = { ...m.vertices }, faces = { ...m.faces }, groups = { ...m.groups }, materials = { ...(m.materials ?? {}) }
  const off: Vec3 = [at[0] - b.min[0], at[1] - b.max[1], at[2] - b.min[2]]
  for (const [k, p] of Object.entries(block.vertices)) { const n = id('v'); vmap.set(k, n); vertices[n] = [p[0] + off[0], p[1] + off[1], p[2] + off[2]] }
  for (const [k, mat] of Object.entries(block.materials ?? {})) {
    // Vật liệu trùng nội dung thì dùng lại, khác thì cấp id mới
    const same = Object.values(materials).find((x) => JSON.stringify({ ...x, id: '' }) === JSON.stringify({ ...mat, id: '' }))
    if (same) { mmap.set(k, same.id); continue }
    const n = materials[k] ? id('m') : k
    mmap.set(k, n); materials[n] = { ...mat, id: n }
  }
  const prefix = name?.trim()
  for (const [k, g] of Object.entries(block.groups)) {
    const n = id('g'); gmap.set(k, n)
    const { component: _c, frame: _f, ...rest } = g
    groups[n] = { ...rest, id: n, ...(prefix ? { name: g.name.includes(':') ? g.name.replace(/^[^:]+:/, `${prefix}:`) : `${prefix}: ${g.name}` } : {}) }
  }
  // Mặt rời của block gom vào một nhóm để dời, xoay cùng nhau
  let looseGroup: string | undefined
  const faceIds: string[] = []
  for (const f of Object.values(block.faces)) {
    if (!f.group && !looseGroup) { looseGroup = id('g'); groups[looseGroup] = { id: looseGroup, name: prefix || 'Block' } }
    const n = id('f')
    faces[n] = {
      id: n, loop: f.loop.map((v) => vmap.get(v)!),
      ...(f.holes ? { holes: f.holes.map((h) => h.map((v) => vmap.get(v)!)) } : {}),
      ...(f.color ? { color: f.color } : {}), ...(f.material && mmap.get(f.material) ? { material: mmap.get(f.material)! } : {}),
      group: f.group ? gmap.get(f.group)! : looseGroup!
    }
    faceIds.push(n)
  }
  let model: Model3 = { ...m, vertices, faces, groups, ...(Object.keys(materials).length ? { materials } : {}), seq }
  if (rotation) model = rotateFaces(model, faceIds, at, [0, 0, 1], rotation)
  return { model, groupIds: [...new Set([...gmap.values(), ...(looseGroup ? [looseGroup] : [])])], faceIds }
}
