/**
 * Danh mục mẫu nội thất nhà Việt, đợt 1 (S Draw 3.18): những món gần như nhà nào cũng có mà thư viện còn thiếu.
 * Cỡ chuẩn theo thói quen phổ biến của xưởng và người dùng Việt Nam; mỗi tấm có vai trò và vật liệu để ra bảng vật liệu.
 */
import { O, P, S, T, carcass, doors, drawers, shelves, type BlockDef, type BlockPart } from './blockKit'

const shift = (ps: BlockPart[], dx = 0, df = 0, dz = 0): BlockPart[] => ps.map((p) => ({ ...p, x: p.x + dx, f: p.f + df, z: p.z + dz }))
const withMat = (ps: BlockPart[], from: string, to: string): BlockPart[] => ps.map((p) => (p.mat === from ? { ...p, mat: to } : p))

export const VN_BLOCKS: BlockDef[] = [
  {
    id: 'tu-giay', label: 'Tủ giày', category: 'Tủ', room: 'Lối vào và khác', productSkill: 'wardrobe',
    hint: 'Tủ giày cánh mở, nhiều đợt, có thể chừa khoang mở dưới để dép đi hằng ngày',
    params: [P('width', 'Rộng', 600, 1600, 1000), P('depth', 'Sâu', 280, 450, 350), P('height', 'Cao', 800, 2400, 1100), P('doors', 'Số cánh', 1, 4, 2, 1), P('shelves', 'Số đợt', 1, 8, 3, 1), O('openBottom', 'Khoang dưới', ['Kín', 'Chừa khoang mở để dép'])],
    presets: [
      S('Tủ thấp 1m', { width: 1000, height: 1100, doors: 2, shelves: 3 }), S('Tủ thấp 0m8', { width: 800, height: 1100, doors: 2, shelves: 3 }),
      S('Tủ thấp 1m2', { width: 1200, height: 1100, doors: 2, shelves: 3 }), S('Tủ có khoang dép 1m', { width: 1000, height: 1200, doors: 2, shelves: 3, openBottom: 1 }),
      S('Tủ cao kịch trần 1m', { width: 1000, height: 2200, doors: 2, shelves: 7 })
    ],
    parts: ({ width: W, depth: D, height: H, doors: n, shelves: k, openBottom }) => {
      const pl = 80, zd = openBottom === 1 ? pl + 300 : pl
      const out: BlockPart[] = [...carcass('Tủ giày', W, D, H, pl)]
      if (openBottom === 1) out.push({ name: 'Tủ giày: Đợt khoang mở', role: 'ke', mat: 'm-go-trang', x: T, f: 0, z: zd - T, w: W - 2 * T, d: D - 8, h: T })
      out.push(...shelves('Tủ giày', W, D, zd, H - T, k!), ...doors('Tủ giày', W, zd, H - zd, n!))
      return out
    }
  },
  {
    id: 'ban-tra', label: 'Bàn trà', category: 'Bàn ghế', room: 'Phòng khách', productSkill: 'coffee-table',
    hint: 'Bàn trà, bàn góc sofa: mặt chữ nhật hoặc tròn, chân sắt, có thể thêm đợt dưới',
    params: [P('width', 'Rộng', 500, 1400, 1100), P('depth', 'Sâu', 400, 800, 550), P('height', 'Cao', 300, 600, 420), O('shape', 'Kiểu mặt', ['Chữ nhật', 'Tròn']), O('tiers', 'Đợt dưới', ['Không', 'Có đợt dưới']), P('leg', 'Cỡ chân', 30, 80, 40, 5)],
    presets: [
      S('Bàn 1m1 × 0m55', { width: 1100, depth: 550 }), S('Bàn 1m2 × 0m6', { width: 1200, depth: 600 }), S('Bàn 1m × 0m5', { width: 1000, depth: 500 }),
      S('Bàn tròn Ø0m8', { width: 800, shape: 1 }), S('Bàn góc tròn Ø0m5', { width: 500, shape: 1, height: 550 }), S('Bàn 1m2 có đợt dưới', { width: 1200, depth: 600, tiers: 1 })
    ],
    parts: ({ width: W, depth: Dp, height: H, shape, tiers, leg: L }) => {
      const top = 30, round = shape === 1, D = round ? W : Dp
      const ins = round ? Math.max(60, Math.round(W * 0.15)) : 40
      const spots: [number, number][] = round
        ? [0, 1, 2, 3].map((i) => { const a = Math.PI / 4 + (i * Math.PI) / 2; return [W / 2 + (W / 2 - ins) * Math.cos(a) - L! / 2, D / 2 + (D / 2 - ins) * Math.sin(a) - L! / 2] })
        : [[ins, ins], [W - ins - L!, ins], [ins, D - ins - L!], [W - ins - L!, D - ins - L!]]
      const out: BlockPart[] = [
        { name: 'Bàn trà: Mặt bàn', role: 'mat-ban', mat: 'm-go-soi', x: 0, f: 0, z: H - top, w: W, d: D, h: top, ...(round ? { shape: 'ellipse' as const } : {}) },
        ...spots.map(([x, f], i): BlockPart => ({ name: `Bàn trà: Chân ${i + 1}`, role: 'chan', mat: 'm-son-den', x, f, z: 0, w: L!, d: L!, h: H - top }))
      ]
      if (tiers === 1) {
        const s = round ? Math.round(W - 2 * ins + L!) : 0
        out.push(round
          ? { name: 'Bàn trà: Đợt dưới', role: 'ke', mat: 'm-go-soi', x: (W - s) / 2, f: (D - s) / 2, z: 120, w: s, d: s, h: T, shape: 'ellipse' }
          : { name: 'Bàn trà: Đợt dưới', role: 'ke', mat: 'm-go-soi', x: ins + L!, f: ins, z: 120, w: W - 2 * (ins + L!), d: D - 2 * ins, h: T })
      }
      return out
    }
  },
  {
    id: 'tu-dau-giuong', label: 'Tủ đầu giường', category: 'Tủ', room: 'Phòng ngủ', productSkill: 'nightstand',
    hint: 'Tủ đầu giường có chân hoặc treo tường, 0 đến 3 ngăn kéo (0 là khoang mở)',
    params: [P('width', 'Rộng', 350, 700, 450), P('depth', 'Sâu', 300, 500, 400), P('height', 'Cao', 300, 700, 500), P('drawers', 'Số ngăn kéo (0 là khoang mở)', 0, 3, 2, 1), O('mount', 'Kiểu đặt', ['Có chân', 'Treo tường']), P('elevation', 'Cách sàn (khi treo)', 150, 600, 250)],
    presets: [
      S('Tủ 2 ngăn 0m45', { width: 450, depth: 400, height: 500, drawers: 2 }), S('Tủ 1 ngăn có khoang 0m5', { width: 500, depth: 400, height: 500, drawers: 1 }),
      S('Tủ 3 ngăn 0m5', { width: 500, depth: 450, height: 600, drawers: 3 }), S('Tủ treo 0m45', { width: 450, depth: 350, height: 300, drawers: 1, mount: 1, elevation: 250 })
    ],
    parts: ({ width: W, depth: D, height: H, drawers: n, mount, elevation: E }) => {
      const legH = mount === 1 ? 0 : 120, bh = H - legH
      const body: BlockPart[] = [...carcass('Tủ đầu giường', W, D, bh, 0)]
      if (n === 0) body.push(...shelves('Tủ đầu giường', W, D, T, bh - T, 1))
      else if (n === 1) body.push(...drawers('Tủ đầu giường', W, bh / 2, bh, 1), ...shelves('Tủ đầu giường', W, D, 0, bh, 1))
      else body.push(...drawers('Tủ đầu giường', W, 0, bh, n!))
      if (mount === 1) return shift(body, 0, 0, E!)
      const legs: BlockPart[] = ([[20, 20], [W - 50, 20], [20, D - 50], [W - 50, D - 50]] as [number, number][])
        .map(([x, f], i) => ({ name: `Tủ đầu giường: Chân ${i + 1}`, role: 'chan', mat: 'm-go-soi', x, f, z: 0, w: 30, d: 30, h: legH }))
      return [...shift(body, 0, 0, legH), ...legs]
    }
  },
  {
    id: 'ban-trang-diem', label: 'Bàn trang điểm', category: 'Bàn ghế', room: 'Phòng ngủ', productSkill: 'dresser',
    hint: 'Bàn trang điểm có hàng ngăn kéo dưới mặt, gương liền bàn hoặc gương treo tường',
    params: [P('width', 'Rộng', 600, 1400, 1000), P('depth', 'Sâu', 350, 550, 450), P('height', 'Cao', 700, 780, 750), P('drawers', 'Số ngăn kéo', 1, 4, 2, 1), O('mirror', 'Gương', ['Không gương', 'Gương treo tường', 'Gương liền bàn'], 2), P('mirrorHeight', 'Cao gương', 400, 1000, 800)],
    presets: [
      S('Bàn 1m gương liền', { width: 1000, drawers: 2, mirror: 2 }), S('Bàn 0m8 gương liền', { width: 800, drawers: 2, mirror: 2 }),
      S('Bàn 1m2 ba ngăn', { width: 1200, drawers: 3, mirror: 2 }), S('Bàn nhỏ 0m6 gương treo', { width: 600, depth: 400, drawers: 1, mirror: 1 })
    ],
    parts: ({ width: W, depth: D, height: H, drawers: n, mirror, mirrorHeight: MH }) => {
      const top = 25, apron = 150, lg = 35, zr = H - top - apron
      const out: BlockPart[] = [
        { name: 'Bàn trang điểm: Mặt bàn', role: 'mat-ban', mat: 'm-son-bong', x: 0, f: 0, z: H - top, w: W, d: D, h: top },
        { name: 'Bàn trang điểm: Hộc', role: 'than', mat: 'm-go-trang', x: lg + 20, f: 20 + T, z: zr, w: W - 2 * (lg + 20), d: D - 40 - T, h: apron }
      ]
      ;([[20, 20], [W - 20 - lg, 20], [20, D - 20 - lg], [W - 20 - lg, D - 20 - lg]] as [number, number][])
        .forEach(([x, f], i) => out.push({ name: `Bàn trang điểm: Chân ${i + 1}`, role: 'chan', mat: 'm-go-soi', x, f, z: 0, w: lg, d: lg, h: H - top }))
      const span = W - 2 * (lg + 20), dw = (span - 3 * (n! - 1)) / n!
      for (let i = 0; i < n!; i++) {
        const x = lg + 20 + i * (dw + 3)
        out.push({ name: `Bàn trang điểm: Mặt ngăn kéo ${i + 1}`, role: 'ngan-keo', mat: 'm-son-bong', x, f: 20, z: zr + 3, w: dw, d: T, h: apron - 6 })
        out.push({ name: `Bàn trang điểm: Tay nắm ${i + 1}`, role: 'tay-nam', mat: 'm-dong', x: x + dw / 2 - 15, f: 20 - 20, z: zr + apron / 2 - 10, w: 30, d: 20, h: 20 })
      }
      if (mirror) {
        const mw = Math.min(W - 160, 700), mx = (W - mw) / 2, z0 = mirror === 2 ? H : H + 200
        out.push(
          { name: 'Bàn trang điểm: Khung gương', role: 'khung', mat: 'm-go-trang', x: mx - 20, f: D - T, z: z0, w: mw + 40, d: T, h: MH! + 40 },
          { name: 'Bàn trang điểm: Gương', role: 'guong', mat: 'm-guong', x: mx, f: D - T - 5, z: z0 + 20, w: mw, d: 5, h: MH! }
        )
      }
      return out
    }
  },
  {
    id: 'tu-lavabo', label: 'Tủ lavabo', category: 'Tủ', room: 'Phòng tắm', productSkill: 'kitchen',
    hint: 'Tủ treo dưới lavabo, thân nhựa chống nước, mặt đá, một hoặc hai chậu đặt bàn',
    params: [P('width', 'Rộng', 500, 1500, 800), P('depth', 'Sâu', 400, 600, 480), P('height', 'Cao thân tủ', 350, 700, 500), P('elevation', 'Cao mặt lavabo', 750, 900, 830), O('basins', 'Số chậu', ['Một chậu', 'Hai chậu']), O('fronts', 'Mặt trước', ['Cánh', 'Ngăn kéo'])],
    presets: [
      S('Tủ 0m8', { width: 800 }), S('Tủ 0m6', { width: 600 }), S('Tủ 1m', { width: 1000 }),
      S('Tủ 1m2 hai chậu', { width: 1200, basins: 1 }), S('Tủ 0m8 ngăn kéo', { width: 800, fronts: 1 })
    ],
    parts: ({ width: W, depth: D, height: Hb, elevation: E, basins, fronts }) => {
      const top = 20, ztop = E - top, H = Math.min(Hb, ztop), z0 = ztop - H
      const body = withMat(carcass('Tủ lavabo', W, D, H, 0), 'm-go-trang', 'm-picomat')
      const front = fronts === 1 ? drawers('Tủ lavabo', W, 0, H, 2, 'm-laminate-soi') : doors('Tủ lavabo', W, 0, H, W >= 700 ? 2 : 1, 'm-laminate-soi', H - 200)
      const out: BlockPart[] = [
        ...shift([...body, ...front], 0, 0, z0),
        { name: 'Tủ lavabo: Mặt đá', role: 'mat-da', mat: 'm-da-thach-anh', x: 0, f: -T - 10, z: ztop, w: W, d: D + T + 10, h: top }
      ]
      const two = basins === 1 && W >= 1000, bw = Math.min(two ? (W - 200) / 2 : W - 160, 460), bd = Math.min(D - 100, 360)
      const cx = two ? [W / 4, (3 * W) / 4] : [W / 2]
      cx.forEach((c, i) => out.push({ name: `Tủ lavabo: Chậu ${i + 1}`, role: 'chau', mat: 'm-su-trang', x: c - bw / 2, f: (D - bd) / 2, z: E, w: bw, d: bd, h: 140, shape: 'ellipse' }))
      return out
    }
  },
  {
    id: 'ban-tho', label: 'Bàn thờ đứng', category: 'Thờ', room: 'Phòng thờ',
    hint: 'Tủ thờ có cánh hoặc bàn thờ chân cao, một hoặc hai cấp; kích thước kiểm theo thước Lỗ Ban 38,8 cm',
    params: [P('width', 'Rộng', 810, 2170, 1270), P('depth', 'Sâu', 480, 1070, 610), P('height', 'Cao', 810, 1530, 1270), O('tiers', 'Số cấp', ['Một cấp', 'Hai cấp']), O('style', 'Kiểu', ['Tủ thờ có cánh', 'Bàn thờ chân cao'])],
    presets: [
      S('Rộng 1m27', { width: 1270, depth: 610, height: 1270 }), S('Rộng 1m53', { width: 1530, depth: 690, height: 1270 }),
      S('Rộng 1m75', { width: 1750, depth: 810, height: 1270 }), S('Rộng 1m97', { width: 1970, depth: 810, height: 1270 }),
      S('Rộng 2m17 hai cấp', { width: 2170, depth: 1070, height: 1270, tiers: 1 })
    ],
    parts: ({ width: W, depth: D, height: H, tiers, style }) => {
      const tt = 30, oh = 30, mat = 'm-go-gu'
      // Mặt thờ dày, nhô 30 mm ra trước và hai bên; kích thước ghi là kích thước mặt
      const out: BlockPart[] = [{ name: 'Bàn thờ: Mặt thờ', role: 'mat-ban', mat, x: 0, f: 0, z: H - tt, w: W, d: D, h: tt }]
      const bw = W - 2 * oh, bd = D - oh, bh = H - tt
      if (style === 1) {
        const lg = 80
        ;([[oh, oh], [W - oh - lg, oh], [oh, D - lg], [W - oh - lg, D - lg]] as [number, number][])
          .forEach(([x, f], i) => out.push({ name: `Bàn thờ: Chân ${i + 1}`, role: 'chan', mat, x, f, z: 0, w: lg, d: lg, h: bh }))
        out.push(
          { name: 'Bàn thờ: Yếm trước', role: 'khung', mat, x: oh + lg, f: oh, z: bh - 120, w: bw - 2 * lg, d: 25, h: 120 },
          { name: 'Bàn thờ: Đợt dưới', role: 'ke', mat, x: oh + lg, f: oh, z: 150, w: bw - 2 * lg, d: bd - lg, h: 25 }
        )
      } else {
        const pl = 100, dr = 160, half = bw / 2
        out.push(
          ...shift(withMat(carcass('Bàn thờ', bw, bd, bh, pl), 'm-go-trang', mat), oh, oh),
          ...shift(withMat(drawers('Bàn thờ trái', half, bh - dr, bh, 1, mat), 'm-inox', 'm-dong'), oh, oh),
          ...shift(withMat(drawers('Bàn thờ phải', half, bh - dr, bh, 1, mat), 'm-inox', 'm-dong'), oh + half, oh),
          ...shift(withMat(doors('Bàn thờ', bw, pl, bh - dr - pl - 3, 2, mat), 'm-inox', 'm-dong'), oh, oh)
        )
      }
      if (tiers === 1) {
        const tw = Math.round(W * 0.8), td = Math.round(D * 0.45)
        out.push({ name: 'Bàn thờ: Cấp trên', role: 'mat-ban', mat, x: (W - tw) / 2, f: D - td, z: H, w: tw, d: td, h: 160 })
      }
      return out
    }
  },
  {
    id: 'ban-tho-treo', label: 'Bàn thờ treo', category: 'Thờ', room: 'Phòng thờ',
    hint: 'Bàn thờ treo tường cho nhà phố, chung cư; có thể thêm vách hậu',
    params: [P('width', 'Rộng', 610, 1270, 810), P('depth', 'Sâu', 410, 610, 480), P('elevation', 'Cao mặt thờ', 1200, 2400, 1800), O('backPanel', 'Vách hậu', ['Không', 'Có vách hậu'])],
    presets: [S('0m81 × 0m48', { width: 810, depth: 480 }), S('0m61 × 0m41', { width: 610, depth: 410 }), S('1m07 × 0m61', { width: 1070, depth: 610 }), S('0m81 có vách hậu', { width: 810, depth: 480, backPanel: 1 })],
    parts: ({ width: W, depth: D, elevation: E, backPanel }) => {
      const tt = 30, mat = 'm-go-gu', zt = E - tt
      const out: BlockPart[] = [
        { name: 'Bàn thờ treo: Mặt thờ', role: 'mat-ban', mat, x: 0, f: 0, z: zt, w: W, d: D, h: tt },
        { name: 'Bàn thờ treo: Diềm trước', role: 'khung', mat, x: 0, f: 0, z: zt - 100, w: W, d: 20, h: 100 },
        { name: 'Bàn thờ treo: Con sơn trái', role: 'khung', mat, x: 60, f: 20, z: zt - 220, w: 30, d: D - 20, h: 220 },
        { name: 'Bàn thờ treo: Con sơn phải', role: 'khung', mat, x: W - 90, f: 20, z: zt - 220, w: 30, d: D - 20, h: 220 }
      ]
      if (backPanel === 1) out.push({ name: 'Bàn thờ treo: Vách hậu', role: 'vach-hau', mat, x: 0, f: D, z: zt - 220, w: W, d: T, h: 820 })
      return out
    }
  },
  {
    id: 'tu-chau', label: 'Tủ chậu rửa', category: 'Bếp', room: 'Bếp và phòng ăn', productSkill: 'kitchen',
    hint: 'Module tủ bếp dưới đặt chậu rửa: không hậu để đi ống, đáy chống ẩm, chậu inox một hoặc hai hố',
    params: [P('width', 'Rộng', 600, 1200, 800), P('depth', 'Sâu', 500, 650, 580), P('height', 'Cao (cả mặt đá)', 750, 950, 850), P('doors', 'Số cánh', 1, 2, 2, 1), O('sinks', 'Chậu', ['Một hố', 'Hai hố'])],
    presets: [S('Tủ chậu 0m8', { width: 800 }), S('Tủ chậu 0m9', { width: 900 }), S('Tủ chậu 1m hai hố', { width: 1000, sinks: 1 }), S('Tủ chậu 1m2 hai hố', { width: 1200, sinks: 1 })],
    parts: ({ width: W, depth: D, height: H, doors: n, sinks }) => {
      const pl = 100, top = 20, body = H - top
      const out: BlockPart[] = [
        ...withMat(carcass('Tủ chậu', W, D, body, pl, { top: false }).filter((p) => p.role !== 'vach-hau'), 'm-go-trang', 'm-mdf-chong-am'),
        { name: 'Tủ chậu: Giằng trước', role: 'khung', mat: 'm-mdf-chong-am', x: T, f: 0, z: body - T, w: W - 2 * T, d: 100, h: T },
        { name: 'Tủ chậu: Giằng sau', role: 'khung', mat: 'm-mdf-chong-am', x: T, f: D - 100, z: body - T, w: W - 2 * T, d: 100, h: T },
        { name: 'Tủ chậu: Mặt đá', role: 'mat-da', mat: 'm-da-thach-anh', x: 0, f: -T - 20, z: body, w: W, d: D + T + 20, h: top },
        ...doors('Tủ chậu', W, pl, body - pl - 3, n!, 'm-go-soi', body - 240)
      ]
      const two = sinks === 1 && W >= 900, sw = two ? (W - 220) / 2 : Math.min(W - 160, 760), sd = 430
      const xs = two ? [100, 120 + sw] : [(W - sw) / 2]
      xs.forEach((x, i) => out.push({ name: `Tủ chậu: Hố chậu ${i + 1}`, role: 'chau', mat: 'm-inox', x, f: (D - sd) / 2, z: body - 200, w: sw, d: sd, h: 200 + top }))
      return out
    }
  },
  {
    id: 'tu-goc-bep', label: 'Tủ góc bếp', category: 'Bếp', room: 'Bếp và phòng ăn', productSkill: 'kitchen',
    hint: 'Tủ góc chữ L cho bếp chữ L/U: cánh gập chữ L, đợt thường hoặc mâm xoay',
    params: [P('width', 'Cạnh dọc tường sau', 800, 1200, 900), P('length', 'Cạnh dọc tường bên', 800, 1200, 900), P('depth', 'Sâu', 500, 650, 580), P('height', 'Cao (cả mặt đá)', 750, 950, 850), O('rack', 'Bên trong', ['Đợt thường', 'Mâm xoay'])],
    presets: [S('Góc 900 × 900', { width: 900, length: 900 }), S('Góc 1000 × 1000', { width: 1000, length: 1000 }), S('Góc 900 mâm xoay', { width: 900, length: 900, rack: 1 })],
    parts: ({ width: W, length: L, depth: D, height: H, rack }) => {
      // Tường sau ở f = L, tường bên ở x = 0; người đứng ở góc trong (x > D, f < L - D)
      const pl = 100, top = 20, body = H - top, fb = L! - D, mat = 'm-go-trang', mid = pl + (body - pl) / 2
      const out: BlockPart[] = [
        { name: 'Tủ góc: Hông phải', role: 'hong', mat, x: W - T, f: fb, z: 0, w: T, d: D, h: body },
        { name: 'Tủ góc: Hông trước', role: 'hong', mat, x: 8, f: 0, z: 0, w: D - 8, d: T, h: body },
        { name: 'Tủ góc: Hậu sau', role: 'vach-hau', mat: 'm-mdf-xam', x: 0, f: L! - 8, z: pl, w: W - T, d: 8, h: body - pl },
        { name: 'Tủ góc: Hậu bên', role: 'vach-hau', mat: 'm-mdf-xam', x: 0, f: 0, z: pl, w: 8, d: L! - 8, h: body - pl },
        { name: 'Tủ góc: Đáy sau', role: 'ke', mat, x: 8, f: fb, z: pl, w: W - T - 8, d: D - 8, h: T },
        { name: 'Tủ góc: Đáy bên', role: 'ke', mat, x: 8, f: T, z: pl, w: D - 8, d: fb - T, h: T },
        { name: 'Tủ góc: Len chân sau', role: 'chan-de', mat: 'm-son-den', x: D - 40, f: fb + 40, z: 0, w: W - D + 40 - T, d: T, h: pl },
        { name: 'Tủ góc: Len chân bên', role: 'chan-de', mat: 'm-son-den', x: D - 40, f: T, z: 0, w: T, d: fb + 40 - T, h: pl },
        { name: 'Tủ góc: Mặt đá sau', role: 'mat-da', mat: 'm-da-thach-anh', x: 0, f: fb - T - 20, z: body, w: W, d: D + T + 20, h: top },
        { name: 'Tủ góc: Mặt đá bên', role: 'mat-da', mat: 'm-da-thach-anh', x: 0, f: 0, z: body, w: D + T + 20, d: fb - T - 20, h: top },
        // Cánh gập chữ L: một cánh ở mặt trước dãy sau, một cánh ở mặt bên dãy bên
        { name: 'Tủ góc: Cánh sau', role: 'canh', mat: 'm-go-soi', x: D + T + 3, f: fb - T, z: pl, w: W - D - 2 * T - 6, d: T, h: body - pl - 3 },
        { name: 'Tủ góc: Cánh bên', role: 'canh', mat: 'm-go-soi', x: D, f: T + 3, z: pl, w: T, d: fb - T - 6, h: body - pl - 3 },
        { name: 'Tủ góc: Tay nắm', role: 'tay-nam', mat: 'm-inox', x: W - T - 60, f: fb - T - 25, z: body - 240, w: 15, d: 25, h: 160 }
      ]
      if (rack === 1) {
        const r = Math.round(0.55 * D - 20), cx = 0.6 * D, cf = L! - 0.6 * D
        for (const [i, z] of [[1, pl + T + 60], [2, mid]] as const) out.push({ name: `Tủ góc: Mâm xoay ${i}`, role: 'ke', mat: 'm-inox', x: cx - r, f: cf - r, z, w: 2 * r, d: 2 * r, h: 20, shape: 'ellipse' })
      } else {
        out.push(
          { name: 'Tủ góc: Đợt sau', role: 'ke', mat, x: 8, f: fb + 20, z: mid, w: W - T - 8, d: D - 28, h: T },
          { name: 'Tủ góc: Đợt bên', role: 'ke', mat, x: 8, f: T, z: mid, w: D - 28, d: fb - T, h: T }
        )
      }
      return out
    }
  },
  {
    id: 'tu-kich-tran', label: 'Tủ bếp kịch trần', category: 'Bếp', room: 'Bếp và phòng ăn', productSkill: 'kitchen',
    hint: 'Tủ cao kịch trần: hốc lò nướng và lò vi sóng, tủ lạnh âm, hoặc tủ đồ khô',
    params: [P('width', 'Rộng', 450, 900, 600), P('depth', 'Sâu', 550, 650, 600), P('height', 'Cao', 2000, 2800, 2300), O('func', 'Công năng', ['Lò nướng + lò vi sóng', 'Tủ lạnh âm', 'Tủ đồ khô'])],
    presets: [S('Tủ lò 0m6 cao 2m3', { width: 600, height: 2300 }), S('Tủ lạnh âm 0m6', { width: 600, height: 2300, func: 1 }), S('Tủ đồ khô 0m45', { width: 450, height: 2300, func: 2 }), S('Tủ lò kịch trần 2m6', { width: 600, height: 2600 })],
    parts: ({ width: W, depth: D, height: H, func }) => {
      const pl = 100, out: BlockPart[] = [...carcass('Tủ kịch trần', W, D, H, pl)]
      const iw = W - 2 * T - 4
      if (func === 1) {
        const zf = pl + 1790
        out.push(
          { name: 'Tủ kịch trần: Tủ lạnh âm', role: 'thiet-bi', mat: 'm-inox', x: T + 2, f: 30, z: pl + T, w: iw, d: D - 70, h: 1770 },
          { name: 'Tủ kịch trần: Đợt trên tủ lạnh', role: 'ke', mat: 'm-go-trang', x: T, f: 20, z: zf, w: W - 2 * T, d: D - 28, h: T },
          ...doors('Tủ kịch trần', W, pl, zf - pl - 3, 1).map((p) => ({ ...p, name: p.name.replace('Cánh 1', 'Cánh tủ lạnh').replace('Tay nắm 1', 'Tay nắm tủ lạnh') })),
          ...doors('Tủ kịch trần', W, zf, H - zf, 1, 'm-go-soi', zf + 40)
        )
      } else if (func === 2) {
        const zs = H - 700
        out.push(...shelves('Tủ kịch trần', W, D, pl + T, H - T, 6), ...doors('Tủ kịch trần', W, pl, zs - pl - 3, W > 600 ? 2 : 1).map((p) => ({ ...p, name: p.name.replace(/Cánh (\d)/, 'Cánh dưới $1').replace(/Tay nắm (\d)/, 'Tay nắm dưới $1') })), ...doors('Tủ kịch trần', W, zs, H - zs, W > 600 ? 2 : 1, 'm-go-soi', zs + 40))
      } else {
        const zo = pl + 620, zm = zo + 620, zd = zm + 400
        out.push(
          ...drawers('Tủ kịch trần', W, pl, zo - 20, 2),
          { name: 'Tủ kịch trần: Đợt đỡ lò', role: 'ke', mat: 'm-go-trang', x: T, f: 0, z: zo - T, w: W - 2 * T, d: D - 8, h: T },
          { name: 'Tủ kịch trần: Lò nướng', role: 'thiet-bi', mat: 'm-son-den', x: T + 2, f: -T, z: zo, w: iw, d: D - 40, h: 595 },
          { name: 'Tủ kịch trần: Đợt đỡ lò vi sóng', role: 'ke', mat: 'm-go-trang', x: T, f: 0, z: zm - T, w: W - 2 * T, d: D - 8, h: T },
          { name: 'Tủ kịch trần: Lò vi sóng', role: 'thiet-bi', mat: 'm-son-den', x: T + 2, f: -T, z: zm, w: iw, d: D - 120, h: 380 }
        )
        if (H - zd >= 200) out.push(...doors('Tủ kịch trần', W, zd, H - zd, 1, 'm-go-soi', zd + 40))
      }
      return out
    }
  },
  {
    id: 'dao-bep', label: 'Đảo bếp', category: 'Bếp', room: 'Bếp và phòng ăn', productSkill: 'kitchen',
    hint: 'Đảo bếp đứng giữa phòng: tủ cánh phía trước, mặt đá nhô phía sau để kê ghế bar',
    params: [P('width', 'Rộng', 1200, 3000, 1800), P('depth', 'Sâu (cả mặt đá)', 800, 1300, 900), P('height', 'Cao', 850, 950, 900), P('overhang', 'Mặt nhô phía sau để ngồi', 0, 400, 300), P('doors', 'Số cánh', 2, 6, 3, 1)],
    presets: [S('Đảo 1m8', { width: 1800, doors: 3 }), S('Đảo 1m2', { width: 1200, doors: 2 }), S('Đảo 2m4', { width: 2400, doors: 4 }), S('Đảo 1m8 không chỗ ngồi', { width: 1800, depth: 800, overhang: 0, doors: 3 })],
    parts: ({ width: W, depth: D, height: H, overhang: OH, doors: n }) => {
      const pl = 100, top = 30, body = H - top, Db = Math.max(300, D - OH! - T - 20)
      return [
        ...carcass('Đảo bếp', W, Db, body, pl, { top: false }),
        { name: 'Đảo bếp: Ốp lưng', role: 'hong', mat: 'm-go-soi', x: 0, f: Db, z: 0, w: W, d: T, h: body },
        { name: 'Đảo bếp: Giằng trên', role: 'khung', mat: 'm-go-trang', x: T, f: 0, z: body - T, w: W - 2 * T, d: 100, h: T },
        ...shelves('Đảo bếp', W, Db, pl + T, body - T, 1),
        { name: 'Đảo bếp: Mặt đá', role: 'mat-da', mat: 'm-da-thach-anh', x: 0, f: -T - 20, z: body, w: W, d: D, h: top },
        ...doors('Đảo bếp', W, pl, body - pl - 3, n!, 'm-go-soi', body - 240)
      ]
    }
  }
]
