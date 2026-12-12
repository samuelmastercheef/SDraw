/**
 * Danh mục mẫu nội thất nhà Việt, đợt 2 và 3 (S Draw 3.18): ghế đơn, đôn, tủ trưng bày, vách tivi, kệ treo, vách lam,
 * giường tầng, bàn chữ L, hộc di động, tủ hồ sơ, tủ gương, quầy bar, ghế bar; tủ áo góc chữ L, bộ bếp tự ghép module, cầu thang.
 */
import { O, P, S, T, carcass, doors, drawers, shelves, type BlockDef, type BlockPart } from './blockKit'
import { VN_BLOCKS } from './blocksVn'

const shift = (ps: BlockPart[], dx = 0, df = 0, dz = 0): BlockPart[] => ps.map((p) => ({ ...p, x: p.x + dx, f: p.f + df, z: p.z + dz }))
const withMat = (ps: BlockPart[], from: string, to: string): BlockPart[] => ps.map((p) => (p.mat === from ? { ...p, mat: to } : p))
/** Lật trái phải trong khung rộng W (góc trái thành góc phải). */
const mirrorX = (ps: BlockPart[], W: number): BlockPart[] => ps.map((p) => ({ ...p, x: W - p.x - p.w }))
/** Đổi tên bộ phận thành "Tên: nhãn · bộ phận" để nhiều cụm trong một block không trùng tên. */
const tagged = (ps: BlockPart[], name: string, tag: string): BlockPart[] => ps.map((p) => ({ ...p, name: `${name}: ${tag} · ${p.name.slice(p.name.indexOf(':') + 1).trim()}` }))
/** Chia một đoạn dài thành các module chuẩn (mm), phần lẻ dưới 300 mm thành nẹp bù. */
function modules(len: number, sizes = [900, 600, 450, 400, 300]): { list: number[]; filler: number } {
  const list: number[] = []
  let rest = Math.round(len)
  for (const s of sizes) while (rest >= s) { list.push(s); rest -= s }
  return { list, filler: rest }
}
/** Vách giữa cho tủ rộng: đợt dài quá 900 mm sẽ võng. */
const midDivider = (name: string, W: number, D: number, z0: number, z1: number, mat = 'm-go-trang'): BlockPart[] =>
  W - 2 * T > 900 ? [{ name: `${name}: Vách giữa`, role: 'hong', mat, x: W / 2 - T / 2, f: 0, z: z0, w: T, d: D - 8, h: z1 - z0 }] : []

/** Module tủ bếp dưới: hộp không nóc, giằng, một đợt, cánh; mặt đá đặt riêng cho cả dãy. */
function baseModule(W: number, D: number, body: number, n: number): BlockPart[] {
  const pl = 100
  return [
    ...carcass('Tủ', W, D, body, pl, { top: false }),
    { name: 'Tủ: Giằng trên', role: 'khung', mat: 'm-go-trang', x: T, f: 0, z: body - T, w: W - 2 * T, d: 100, h: T },
    ...shelves('Tủ', W, D, pl + T, body - T, 1),
    ...doors('Tủ', W, pl, body - pl - 3, n, 'm-go-soi', body - 240)
  ]
}
/** Module tủ bếp trên treo ở cao độ E. */
const wallModule = (W: number, D: number, H: number, E: number): BlockPart[] =>
  shift([...carcass('Tủ trên', W, D, H, 0), ...shelves('Tủ trên', W, D, T, H - T, 1), ...doors('Tủ trên', W, 0, H, W > 600 ? 2 : 1, 'm-go-soi', 40)], 0, 0, E)
/** Xoay một cụm 90° cho dãy dọc tường trái: mặt trước hướng +x, dãy chạy theo f từ off. D: sâu cụm. */
const toLeftWall = (ps: BlockPart[], D: number, off: number): BlockPart[] => ps.map((p) => ({ ...p, x: D - p.f - p.d, f: off + p.x, w: p.d, d: p.w }))
/** Dãy dọc tường phải (x = W): mặt trước hướng -x. */
const toRightWall = (ps: BlockPart[], W: number, D: number, off: number): BlockPart[] => ps.map((p) => ({ ...p, x: W - D + p.f, f: off + p.x, w: p.d, d: p.w }))

const goc = () => VN_BLOCKS.find((b) => b.id === 'tu-goc-bep')!
const chau = () => VN_BLOCKS.find((b) => b.id === 'tu-chau')!

export const VN_BLOCKS_2: BlockDef[] = [
  // ---------- Phòng khách ----------
  {
    id: 'ghe-don', label: 'Ghế đơn', category: 'Sofa', room: 'Phòng khách', productSkill: 'armchair',
    hint: 'Ghế bành bọc nệm hoặc ghế khung gỗ lộ, mặt đệm cao khoảng 430 mm',
    params: [P('width', 'Rộng', 650, 950, 780), P('depth', 'Sâu', 700, 950, 820), P('height', 'Cao', 700, 1050, 850), O('style', 'Kiểu', ['Bọc nệm', 'Khung gỗ lộ']), P('arm', 'Dày tay vịn', 50, 200, 150)],
    presets: [S('Ghế bành 0m78', { width: 780, depth: 820, height: 850 }), S('Ghế khung gỗ 0m7', { width: 700, depth: 780, height: 800, style: 1, arm: 60 }), S('Ghế lưng cao 0m8', { width: 800, depth: 850, height: 1000 })],
    parts: ({ width: W, depth: D, height: H, style, arm: A }) => {
      const wood = style === 1, legH = wood ? 220 : 100, seatTop = 430, cushion = Math.min(150, seatTop - legH - 30), cz = seatTop - cushion, B = 160
      const armTop = Math.min(H - 80, seatTop + 210), fab = 'm-vai-be', armMat = wood ? 'm-go-soi' : fab
      const out: BlockPart[] = [
        { name: 'Ghế đơn: Đế', role: 'khung', mat: wood ? 'm-go-soi' : fab, x: 0, f: 0, z: legH, w: W, d: D, h: cz - legH },
        { name: 'Ghế đơn: Lưng tựa', role: 'tua-lung', mat: fab, x: A!, f: D - B, z: cz, w: W - 2 * A!, d: B, h: H - cz },
        { name: 'Ghế đơn: Tay vịn trái', role: 'tay-vin', mat: armMat, x: 0, f: 0, z: cz, w: A!, d: D, h: armTop - cz },
        { name: 'Ghế đơn: Tay vịn phải', role: 'tay-vin', mat: armMat, x: W - A!, f: 0, z: cz, w: A!, d: D, h: armTop - cz },
        { name: 'Ghế đơn: Đệm ngồi', role: 'nem', mat: fab, x: A! + 4, f: 4, z: cz, w: W - 2 * A! - 8, d: D - B - 8, h: cushion }
      ]
      ;([[30, 30], [W - 80, 30], [30, D - 80], [W - 80, D - 80]] as [number, number][])
        .forEach(([x, f], i) => out.push({ name: `Ghế đơn: Chân ${i + 1}`, role: 'chan', mat: wood ? 'm-go-soi' : 'm-go-oc-cho', x, f, z: 0, w: 50, d: 50, h: legH }))
      return out
    }
  },
  {
    id: 'don', label: 'Đôn, ottoman', category: 'Sofa', room: 'Phòng khách', productSkill: 'armchair',
    hint: 'Đôn bọc nệm vuông hoặc tròn, đôn dài có hộc chứa đồ',
    params: [P('width', 'Rộng', 400, 1400, 500), P('depth', 'Sâu', 400, 800, 500), P('height', 'Cao', 350, 480, 420), O('shape', 'Kiểu', ['Vuông', 'Tròn']), O('storage', 'Hộc chứa đồ', ['Không', 'Có hộc'])],
    presets: [S('Đôn vuông 0m5', { width: 500, depth: 500 }), S('Đôn tròn Ø0m45', { width: 450, shape: 1 }), S('Đôn dài 1m2 có hộc', { width: 1200, depth: 450, storage: 1 })],
    parts: ({ width: W, depth: Dp, height: H, shape, storage }) => {
      const round = shape === 1, D = round ? W : Dp, top = 100, pl = 40, el = round ? { shape: 'ellipse' as const } : {}
      return [
        { name: 'Đôn: Chân đế', role: 'chan-de', mat: 'm-son-den', x: 30, f: 30, z: 0, w: W - 60, d: D - 60, h: pl, ...el },
        { name: 'Đôn: Thân', role: 'khung', mat: 'm-vai-nhung', x: 0, f: 0, z: pl, w: W, d: D, h: H - top - pl, ...el },
        { name: storage === 1 ? 'Đôn: Nắp hộc' : 'Đôn: Đệm', role: 'nem', mat: 'm-vai-nhung', x: 0, f: 0, z: H - top, w: W, d: D, h: top, ...el }
      ]
    }
  },
  {
    id: 'tu-trung-bay', label: 'Tủ trưng bày, tủ rượu', category: 'Tủ', room: 'Phòng khách', productSkill: 'bookshelf',
    hint: 'Tủ cánh kính trưng bày đồ, có thể làm kính trên gỗ dưới hoặc giá rượu ở dưới',
    params: [P('width', 'Rộng', 600, 1600, 900), P('depth', 'Sâu', 300, 500, 400), P('height', 'Cao', 1200, 2400, 2000), P('shelves', 'Số đợt', 2, 8, 4, 1), O('style', 'Kiểu', ['Cánh kính toàn bộ', 'Kính trên, gỗ dưới', 'Giá rượu dưới'])],
    presets: [S('Tủ 0m9 cao 2m', { width: 900, height: 2000 }), S('Tủ 1m2 kính trên gỗ dưới', { width: 1200, height: 2000, style: 1 }), S('Tủ rượu 0m9', { width: 900, height: 2000, style: 2 }), S('Tủ thấp 1m2 cao 1m2', { width: 1200, height: 1200, shelves: 2 })],
    parts: ({ width: W, depth: D, height: H, shelves: k, style }) => {
      const pl = 80, low = style === 0 ? pl : pl + 800, mat = 'm-go-oc-cho', n = Math.max(1, Math.ceil(W / 600))
      const glass = (ps: BlockPart[]) => ps.map((p) => (p.role === 'canh' ? { ...p, role: 'kinh', mat: 'm-kinh' } : p.role === 'tay-nam' ? { ...p, mat: 'm-dong' } : p))
      const out: BlockPart[] = [
        ...withMat(carcass('Tủ trưng bày', W, D, H, pl), 'm-go-trang', mat),
        ...midDivider('Tủ trưng bày', W, D, low + T, H - T, mat),
        ...shelves('Tủ trưng bày', W, D, low, H - T, k!, 'm-kinh-trong').map((p) => (W - 2 * T > 900 ? [{ ...p, name: p.name + ' trái', w: (W - 3 * T) / 2 }, { ...p, name: p.name + ' phải', x: W / 2 + T / 2, w: (W - 3 * T) / 2 }] : [p])).flat(),
        ...glass(doors('Tủ trưng bày', W, low, H - low, n, mat))
      ]
      if (style !== 0) out.push({ name: 'Tủ trưng bày: Đợt ngăn', role: 'ke', mat, x: T, f: 0, z: low - T, w: W - 2 * T, d: D - 8, h: T })
      if (style === 1) out.push(...doors('Tủ trưng bày', W, pl, low - pl - 3, n, mat).map((p) => ({ ...p, name: p.name.replace('Cánh', 'Cánh dưới').replace('Tay nắm', 'Tay nắm dưới') })))
      if (style === 2) {
        const cols = Math.max(2, Math.floor((W - 2 * T) / 150)), cw = (W - 2 * T) / cols
        for (let i = 1; i < cols; i++) out.push({ name: `Tủ trưng bày: Vách giá rượu ${i}`, role: 'hong', mat, x: T + i * cw - 6, f: 0, z: pl + T, w: 12, d: D - 8, h: low - pl - 2 * T })
        for (let j = 1; j <= 3; j++) out.push({ name: `Tủ trưng bày: Đợt giá rượu ${j}`, role: 'ke', mat, x: T, f: 0, z: pl + T + j * (low - pl - T) / 4 - 6, w: W - 2 * T, d: D - 8, h: 12 })
      }
      return out
    }
  },
  {
    id: 'vach-tivi', label: 'Vách trang trí sau tivi', category: 'Kệ', room: 'Phòng khách',
    hint: 'Vách ốp sau tivi: lam gỗ hoặc tấm phẳng có hai cột hốc trang trí, có thể thêm kệ treo dưới',
    params: [P('width', 'Dài', 1800, 4500, 3000), P('height', 'Cao', 2000, 3200, 2700), P('depth', 'Sâu kệ treo', 250, 450, 350), O('style', 'Kiểu', ['Lam gỗ', 'Tấm phẳng + hốc trang trí']), O('tiers', 'Kệ treo dưới', ['Không', 'Có kệ treo'])],
    presets: [S('Vách lam 3m', { width: 3000 }), S('Vách lam 2m4', { width: 2400 }), S('Vách phẳng có hốc 3m', { width: 3000, style: 1 }), S('Vách lam 3m có kệ treo', { width: 3000, tiers: 1 })],
    parts: ({ width: W, height: H, depth: D, style, tiers }) => {
      const back = D + 60, out: BlockPart[] = [{ name: 'Vách tivi: Tấm nền', role: 'vach-hau', mat: style === 0 ? 'm-go-oc-cho' : 'm-go-trang', x: 0, f: back, z: 0, w: W, d: T, h: H }]
      if (style === 0) {
        const slat = 40, gap = 20, n = Math.floor((W + gap) / (slat + gap)), x0 = (W - (n * slat + (n - 1) * gap)) / 2
        for (let i = 0; i < n; i++) out.push({ name: `Vách tivi: Lam ${i + 1}`, role: 'lam', mat: 'm-go-soi', x: x0 + i * (slat + gap), f: back - 20, z: 0, w: slat, d: 20, h: H })
      } else {
        const cw = 400
        for (const [side, x] of [['trái', 0], ['phải', W - cw]] as const) {
          out.push({ name: `Vách tivi: Hông hốc ${side}`, role: 'hong', mat: 'm-go-oc-cho', x: side === 'trái' ? cw - T : W - cw, f: back - 250, z: 0, w: T, d: 250, h: H })
          for (let j = 1; j <= 4; j++) out.push({ name: `Vách tivi: Đợt hốc ${side} ${j}`, role: 'ke', mat: 'm-go-oc-cho', x: side === 'trái' ? 0 : x + T, f: back - 250, z: (j * H) / 5, w: cw - T, d: 250, h: T })
        }
      }
      if (tiers === 1) {
        const kw = Math.round(W * 0.6), kx = (W - kw) / 2
        out.push(...shift(withMat(carcass('Vách tivi kệ', kw, D, 300, 0), 'm-go-trang', 'm-go-oc-cho'), kx, back - (style === 0 ? 20 : 0) - D, 350).map((p) => ({ ...p, name: p.name.replace('Vách tivi kệ:', 'Vách tivi: Kệ treo ·') })))
      }
      return out
    }
  },
  // ---------- Lối vào và khác ----------
  {
    id: 'ke-treo', label: 'Kệ treo tường', category: 'Kệ', room: 'Lối vào và khác', productSkill: 'bookshelf',
    hint: 'Kệ gỗ treo tường: thanh thẳng, so le hoặc hộp chữ nhật',
    params: [P('width', 'Rộng', 400, 1600, 800), P('depth', 'Sâu', 150, 350, 220), P('elevation', 'Tầng dưới cách sàn', 900, 2000, 1400), P('shelves', 'Số tầng', 1, 4, 1, 1), O('style', 'Kiểu', ['Thanh thẳng', 'So le', 'Hộp chữ nhật'])],
    presets: [S('Kệ 0m8', { width: 800 }), S('Kệ 0m6 hai tầng so le', { width: 600, shelves: 2, style: 1 }), S('Hộp 0m6', { width: 600, depth: 250, style: 2 }), S('Kệ 0m9 ba tầng', { width: 900, shelves: 3, elevation: 1100 })],
    parts: ({ width: W, depth: D, elevation: E, shelves: n, style }) => {
      if (style === 2) return shift(withMat(carcass('Kệ treo', W, D, n! * 300 + T, 0), 'm-go-trang', 'm-go-soi'), 0, 0, E!).concat(shelves('Kệ treo', W, D, E! + T, E! + n! * 300, n! - 1, 'm-go-soi'))
      const out: BlockPart[] = []
      for (let i = 0; i < n!; i++) {
        const w = style === 1 ? Math.round(W * 0.7) : W, x = style === 1 && i % 2 === 1 ? W - w : 0
        out.push({ name: `Kệ treo: Tầng ${i + 1}`, role: 'ke', mat: 'm-go-soi', x, f: 0, z: E! + i * 300, w, d: D, h: 25 })
      }
      return out
    }
  },
  {
    id: 'vach-lam', label: 'Vách ngăn lam gỗ', category: 'Kiến trúc', room: 'Lối vào và khác', productSkill: 'partition',
    hint: 'Vách ngăn lam đứng từ sàn tới trần, chỉnh bản lam và khe hở',
    params: [P('width', 'Rộng', 600, 4000, 1800), P('height', 'Cao', 2000, 3200, 2700), P('thickness', 'Dày lam', 30, 80, 40), P('slat', 'Bản lam', 30, 100, 40), P('gap', 'Khe hở', 20, 150, 60)],
    presets: [S('Vách 1m8 cao 2m7', { width: 1800, height: 2700 }), S('Vách 1m2 cao 2m7', { width: 1200, height: 2700 }), S('Vách 2m4 khe 80', { width: 2400, height: 2700, gap: 80 })],
    parts: ({ width: W, height: H, thickness: Tk, slat: s, gap: g }) => {
      const rail = 60, n = Math.max(1, Math.floor((W + g!) / (s! + g!))), x0 = (W - (n * s! + (n - 1) * g!)) / 2
      const out: BlockPart[] = [
        { name: 'Vách lam: Thanh trên', role: 'khung', mat: 'm-go-oc-cho', x: 0, f: 0, z: H - rail, w: W, d: Tk!, h: rail },
        { name: 'Vách lam: Thanh đế', role: 'chan-de', mat: 'm-go-oc-cho', x: 0, f: 0, z: 0, w: W, d: Tk!, h: rail }
      ]
      for (let i = 0; i < n; i++) out.push({ name: `Vách lam: Lam ${i + 1}`, role: 'lam', mat: 'm-go-oc-cho', x: x0 + i * (s! + g!), f: 0, z: rail, w: s!, d: Tk!, h: H - 2 * rail })
      return out
    }
  },
  // ---------- Phòng ngủ ----------
  {
    id: 'giuong-tang', label: 'Giường tầng', category: 'Giường', room: 'Phòng ngủ', productSkill: 'bed',
    hint: 'Giường tầng trẻ em: thang thẳng hoặc cầu thang hộc, có thể thêm giường kéo dưới',
    params: [P('width', 'Rộng (nệm)', 900, 1400, 1000), P('length', 'Dài (nệm)', 1900, 2000, 2000), P('height', 'Cao', 1500, 1900, 1750), O('style', 'Lên tầng', ['Thang thẳng', 'Cầu thang hộc']), O('storage', 'Dưới gầm', ['Không', 'Giường kéo'])],
    presets: [S('Tầng 1m × 2m', { width: 1000, length: 2000 }), S('Tầng 1m2 × 2m', { width: 1200, length: 2000 }), S('Tầng 1m có cầu thang hộc', { width: 1000, length: 2000, style: 1 }), S('Tầng 1m có giường kéo', { width: 1000, length: 2000, storage: 1 })],
    parts: ({ width: W, length: L, height: H, style, storage }) => {
      const m = 30, fw = W! + 2 * m, fl = L! + 2 * m, wood = 'm-go-soi', post = 60, upZ = H - 450
      const out: BlockPart[] = [
        { name: 'Giường tầng: Khung dưới', role: 'khung', mat: wood, x: 0, f: 0, z: 200, w: fw, d: fl, h: 150 },
        { name: 'Giường tầng: Nệm dưới', role: 'nem', mat: 'm-vai-be', x: m, f: m, z: 350, w: W!, d: L!, h: 150 },
        { name: 'Giường tầng: Khung trên', role: 'khung', mat: wood, x: 0, f: 0, z: upZ, w: fw, d: fl, h: 150 },
        { name: 'Giường tầng: Nệm trên', role: 'nem', mat: 'm-vai-be', x: m, f: m, z: upZ + 150, w: W!, d: L!, h: 120 },
        { name: 'Giường tầng: Thành chắn sau', role: 'khung', mat: wood, x: -T, f: post, z: upZ + 150, w: T, d: fl - 2 * post, h: 300 },
        { name: 'Giường tầng: Thành chắn trước', role: 'khung', mat: wood, x: fw, f: 600, z: upZ + 150, w: T, d: fl - 600 - post, h: 300 }
      ]
      ;([[-post / 2, -post / 2], [fw - post / 2, -post / 2], [-post / 2, fl - post / 2], [fw - post / 2, fl - post / 2]] as [number, number][])
        .forEach(([x, f], i) => out.push({ name: `Giường tầng: Cột ${i + 1}`, role: 'chan', mat: wood, x, f, z: 0, w: post, d: post, h: H }))
      if (style === 1) {
        const n = 4, rh = upZ / n
        for (let i = 0; i < n; i++) out.push({ name: `Giường tầng: Bậc hộc ${i + 1}`, role: 'bac-thang', mat: 'm-go-trang', x: 0, f: -500 + i * 125 - post / 2, z: 0, w: 500, d: 500 - i * 125, h: rh * (i + 1) })
      } else {
        out.push(
          { name: 'Giường tầng: Tay thang trước', role: 'khung', mat: wood, x: fw + T, f: 100, z: 0, w: 40, d: 40, h: H },
          { name: 'Giường tầng: Tay thang sau', role: 'khung', mat: wood, x: fw + T, f: 500, z: 0, w: 40, d: 40, h: H }
        )
        for (let z = 250, i = 1; z < upZ + 150; z += 250, i++) out.push({ name: `Giường tầng: Bậc thang ${i}`, role: 'bac-thang', mat: wood, x: fw + T, f: 140, z, w: 40, d: 360, h: 30 })
      }
      if (storage === 1) {
        out.push(
          { name: 'Giường tầng: Giường kéo', role: 'khung', mat: wood, x: 50, f: 50, z: 20, w: fw - 100 - T, d: fl - 100, h: 160 },
          { name: 'Giường tầng: Mặt giường kéo', role: 'ngan-keo', mat: wood, x: fw - 50 - T, f: 50, z: 20, w: T, d: fl - 100, h: 160 }
        )
      }
      return out
    }
  },
  // ---------- Làm việc ----------
  {
    id: 'ban-chu-l', label: 'Bàn làm việc chữ L', category: 'Bàn ghế', room: 'Làm việc', productSkill: 'desk',
    hint: 'Bàn chữ L đặt góc phòng: cạnh chính dọc tường sau, cạnh phụ dọc tường bên',
    params: [P('width', 'Cạnh chính', 1200, 2000, 1400), P('length', 'Cạnh phụ', 1000, 1800, 1200), P('depth', 'Sâu mặt bàn', 500, 700, 600), P('height', 'Cao', 700, 780, 750), O('corner', 'Góc', ['Góc trái', 'Góc phải'])],
    presets: [S('Bàn 1m4 × 1m2', { width: 1400, length: 1200 }), S('Bàn 1m6 × 1m4', { width: 1600, length: 1400 }), S('Bàn 1m2 × 1m góc phải', { width: 1200, length: 1000, corner: 1 })],
    parts: ({ width: W, length: L, depth: D, height: H, corner }) => {
      const tt = 25, fb = L! - D, zt = H - tt
      const ps: BlockPart[] = [
        { name: 'Bàn chữ L: Mặt chính', role: 'mat-ban', mat: 'm-go-soi', x: 0, f: fb, z: zt, w: W, d: D, h: tt },
        { name: 'Bàn chữ L: Mặt phụ', role: 'mat-ban', mat: 'm-go-soi', x: 0, f: 0, z: zt, w: D, d: fb, h: tt },
        { name: 'Bàn chữ L: Hông cạnh chính', role: 'hong', mat: 'm-go-trang', x: W - 40 - T, f: fb + 20, z: 0, w: T, d: D - 40, h: zt },
        { name: 'Bàn chữ L: Hông cạnh phụ', role: 'hong', mat: 'm-go-trang', x: 20, f: 40, z: 0, w: D - 40, d: T, h: zt },
        { name: 'Bàn chữ L: Chân góc', role: 'chan', mat: 'm-son-den', x: D - 60, f: fb, z: 0, w: 50, d: 50, h: zt },
        { name: 'Bàn chữ L: Yếm', role: 'vach-hau', mat: 'm-go-trang', x: 40, f: L! - 60, z: zt - 350, w: W - 80 - T, d: T, h: 350 }
      ]
      return corner === 1 ? mirrorX(ps, W) : ps
    }
  },
  {
    id: 'hoc-di-dong', label: 'Hộc tủ di động', category: 'Tủ', room: 'Làm việc', productSkill: 'nightstand',
    hint: 'Hộc ngăn kéo có bánh xe đặt dưới bàn làm việc',
    params: [P('width', 'Rộng', 350, 500, 400), P('depth', 'Sâu', 400, 600, 500), P('height', 'Cao', 500, 700, 600), P('drawers', 'Số ngăn kéo', 2, 4, 3, 1)],
    presets: [S('Hộc 3 ngăn', { drawers: 3 }), S('Hộc 2 ngăn (có ngăn hồ sơ)', { drawers: 2 }), S('Hộc 4 ngăn nhỏ', { drawers: 4, height: 650 })],
    parts: ({ width: W, depth: D, height: H, drawers: n }) => {
      const wh = 50, bh = H - wh
      const wheels: BlockPart[] = ([[30, 30], [W - 70, 30], [30, D - 70], [W - 70, D - 70]] as [number, number][])
        .map(([x, f], i) => ({ name: `Hộc di động: Bánh xe ${i + 1}`, role: 'chan', mat: 'm-son-den', x, f, z: 0, w: 40, d: 40, h: wh }))
      return [...shift([...carcass('Hộc di động', W, D, bh, 0), ...drawers('Hộc di động', W, 0, bh, n!, 'm-go-trang')], 0, 0, wh), ...wheels]
    }
  },
  {
    id: 'tu-ho-so', label: 'Tủ hồ sơ', category: 'Tủ', room: 'Làm việc', productSkill: 'bookshelf',
    hint: 'Tủ hồ sơ cánh gỗ dưới, phía trên cánh kính, cánh gỗ hoặc kệ mở',
    params: [P('width', 'Rộng', 800, 1200, 900), P('depth', 'Sâu', 350, 500, 400), P('height', 'Cao', 700, 2200, 1800), P('shelves', 'Số đợt', 1, 6, 4, 1), O('style', 'Phía trên', ['Cánh kính', 'Cánh gỗ', 'Kệ mở'])],
    presets: [S('Tủ cao 0m9', { width: 900, height: 1800 }), S('Tủ thấp 0m8', { width: 800, height: 750, shelves: 1 }), S('Tủ cao kệ mở 0m9', { width: 900, height: 1800, style: 2 }), S('Tủ 1m2 cánh gỗ', { width: 1200, height: 2000, style: 1, shelves: 5 })],
    parts: ({ width: W, depth: D, height: H, shelves: k, style }) => {
      const pl = 60, split = Math.min(H, 800), out: BlockPart[] = [...carcass('Tủ hồ sơ', W, D, H, pl), ...midDivider('Tủ hồ sơ', W, D, pl + T, H - T)]
      const sh = shelves('Tủ hồ sơ', W, D, pl, H - T, k!)
      out.push(...(W - 2 * T > 900 ? sh.flatMap((p) => [{ ...p, name: p.name + ' trái', w: (W - 3 * T) / 2 }, { ...p, name: p.name + ' phải', x: W / 2 + T / 2, w: (W - 3 * T) / 2 }]) : sh))
      out.push(...doors('Tủ hồ sơ', W, pl, split - pl - 3, 2, 'm-go-trang').map((p) => ({ ...p, name: p.name.replace('Cánh', 'Cánh dưới').replace('Tay nắm', 'Tay nắm dưới') })))
      if (H - split >= 300 && style !== 2) {
        const up = doors('Tủ hồ sơ', W, split, H - split, 2, 'm-go-trang', split + 40)
        out.push(...(style === 0 ? up.map((p) => (p.role === 'canh' ? { ...p, role: 'kinh', mat: 'm-kinh' } : p)) : up))
      }
      return out
    }
  },
  // ---------- Phòng tắm ----------
  {
    id: 'tu-guong', label: 'Tủ gương phòng tắm', category: 'Tủ', room: 'Phòng tắm', productSkill: 'kitchen',
    hint: 'Tủ treo trên lavabo, cánh là gương, mở bằng nhấn, có thể thêm đèn hắt',
    params: [P('width', 'Rộng', 400, 1000, 600), P('depth', 'Sâu', 100, 200, 140), P('height', 'Cao', 500, 900, 700), P('elevation', 'Đáy tủ cách sàn', 1000, 1400, 1150), P('doors', 'Số cánh', 1, 2, 1, 1), O('light', 'Đèn', ['Không đèn', 'Có đèn hắt dưới'])],
    presets: [S('Tủ gương 0m6', { width: 600 }), S('Tủ gương 0m8 hai cánh', { width: 800, doors: 2 }), S('Tủ gương 0m5 có đèn', { width: 500, light: 1 })],
    parts: ({ width: W, depth: D, height: H, elevation: E, doors: n, light }) => {
      const ps: BlockPart[] = [
        ...withMat(carcass('Tủ gương', W, D, H, 0), 'm-go-trang', 'm-picomat'),
        ...shelves('Tủ gương', W, D, T, H - T, 2, 'm-kinh-trong'),
        ...doors('Tủ gương', W, 0, H, n!).filter((p) => p.role !== 'tay-nam').map((p) => ({ ...p, role: 'guong', mat: 'm-guong' }))
      ]
      if (light === 1) ps.push({ name: 'Tủ gương: Đèn hắt', mat: 'm-kinh', x: 20, f: 10, z: -10, w: W - 40, d: D - 30, h: 10 })
      return shift(ps, 0, 0, E!)
    }
  },
  // ---------- Bếp ----------
  {
    id: 'quay-bar', label: 'Quầy bar', category: 'Bếp', room: 'Bếp và phòng ăn', productSkill: 'kitchen',
    hint: 'Quầy bar đứng riêng có tủ dưới, hoặc mặt quầy gắn tường chân sắt',
    params: [P('width', 'Dài', 1000, 2400, 1500), P('depth', 'Sâu mặt quầy', 400, 700, 500), P('height', 'Cao', 950, 1150, 1050), O('style', 'Kiểu', ['Đứng riêng có tủ dưới', 'Gắn tường, chân sắt'])],
    presets: [S('Quầy 1m5', { width: 1500 }), S('Quầy 1m2', { width: 1200 }), S('Quầy 2m', { width: 2000 }), S('Quầy gắn tường 1m5', { width: 1500, depth: 400, style: 1 })],
    parts: ({ width: W, depth: D, height: H, style }) => {
      const tt = 40, zt = H - tt
      const top: BlockPart = { name: 'Quầy bar: Mặt quầy', role: 'mat-ban', mat: 'm-go-oc-cho', x: 0, f: 0, z: zt, w: W, d: D, h: tt }
      if (style === 1) {
        return [
          top,
          { name: 'Quầy bar: Chân trái', role: 'chan', mat: 'm-son-den', x: 40, f: 30, z: 0, w: 50, d: 50, h: zt },
          { name: 'Quầy bar: Chân phải', role: 'chan', mat: 'm-son-den', x: W - 90, f: 30, z: 0, w: 50, d: 50, h: zt },
          { name: 'Quầy bar: Thanh gác chân', role: 'khung', mat: 'm-son-den', x: 90, f: 40, z: 280, w: W - 180, d: 30, h: 30 }
        ]
      }
      const Db = Math.max(250, D - 250), n = Math.max(1, Math.ceil(W / 600))
      return [
        top,
        ...withMat(carcass('Quầy bar', W, Db, zt, 100), 'm-go-trang', 'm-go-oc-cho'),
        ...shelves('Quầy bar', W, Db, 100 + T, zt - T, 2, 'm-go-oc-cho'),
        ...doors('Quầy bar', W, 100, zt - 103, n, 'm-go-soi', zt - 260),
        { name: 'Quầy bar: Thanh gác chân', role: 'khung', mat: 'm-dong', x: 60, f: D - 40, z: 280, w: W - 120, d: 30, h: 30 }
      ]
    }
  },
  {
    id: 'ghe-bar', label: 'Ghế quầy bar', category: 'Bàn ghế', room: 'Bếp và phòng ăn', productSkill: 'bar-stool',
    hint: 'Ghế cao cho quầy bar, đảo bếp: mặt ngồi 650 mm cho quầy 900, 750 mm cho quầy 1050',
    params: [P('width', 'Rộng', 350, 500, 420), P('depth', 'Sâu', 350, 500, 420), P('seatHeight', 'Cao mặt ngồi', 600, 800, 750), O('style', 'Lưng', ['Không lưng', 'Có lưng'])],
    presets: [S('Ghế quầy (ngồi 0m75)', { seatHeight: 750 }), S('Ghế đảo bếp (ngồi 0m65)', { seatHeight: 650 }), S('Ghế có lưng (ngồi 0m75)', { seatHeight: 750, style: 1 })],
    parts: ({ width: W, depth: D, seatHeight: SH, style }) => {
      const seat = 50, L = 30, ins = 20, fz = Math.round(SH! * 0.4)
      const out: BlockPart[] = [{ name: 'Ghế bar: Mặt ngồi', role: 'mat-ngoi', mat: 'm-da-pu', x: 0, f: 0, z: SH! - seat, w: W, d: D, h: seat }]
      ;([[ins, ins], [W - ins - L, ins], [ins, D - ins - L], [W - ins - L, D - ins - L]] as [number, number][])
        .forEach(([x, f], i) => out.push({ name: `Ghế bar: Chân ${i + 1}`, role: 'chan', mat: 'm-son-den', x, f, z: 0, w: L, d: L, h: SH! - seat }))
      out.push(
        { name: 'Ghế bar: Gác chân trước', role: 'khung', mat: 'm-son-den', x: ins + L, f: ins, z: fz, w: W - 2 * (ins + L), d: 20, h: 20 },
        { name: 'Ghế bar: Gác chân sau', role: 'khung', mat: 'm-son-den', x: ins + L, f: D - ins - 20, z: fz, w: W - 2 * (ins + L), d: 20, h: 20 }
      )
      if (style === 1) out.push({ name: 'Ghế bar: Lưng tựa', role: 'tua-lung', mat: 'm-da-pu', x: 0, f: D - 30, z: SH!, w: W, d: 30, h: 300 })
      return out
    }
  },
  // ---------- Đợt 3 ----------
  {
    id: 'tu-ao-goc', label: 'Tủ áo góc chữ L', category: 'Tủ', room: 'Phòng ngủ', productSkill: 'wardrobe',
    hint: 'Tủ áo ôm góc phòng: dãy dọc tường sau có thanh treo, dãy dọc tường bên có đợt',
    params: [P('width', 'Cạnh dọc tường sau', 1000, 2400, 1600), P('length', 'Cạnh dọc tường bên', 1000, 2400, 1400), P('depth', 'Sâu', 550, 650, 580), P('height', 'Cao', 2000, 2700, 2400), O('corner', 'Góc', ['Góc trái', 'Góc phải'])],
    presets: [S('Tủ góc 1m6 × 1m4', { width: 1600, length: 1400 }), S('Tủ góc 2m × 1m6', { width: 2000, length: 1600 }), S('Tủ góc 1m6 × 1m4 góc phải', { width: 1600, length: 1400, corner: 1 })],
    parts: ({ width: W, length: L, depth: D, height: H, corner }) => {
      const pl = 80, fb = L! - D, mat = 'm-go-trang', mid = H - 520
      const ps: BlockPart[] = [
        { name: 'Tủ áo góc: Hông phải', role: 'hong', mat, x: W - T, f: fb, z: 0, w: T, d: D, h: H },
        { name: 'Tủ áo góc: Hông trước', role: 'hong', mat, x: 8, f: 0, z: 0, w: D - 8, d: T, h: H },
        { name: 'Tủ áo góc: Hậu sau', role: 'vach-hau', mat: 'm-mdf-xam', x: 0, f: L! - 8, z: pl, w: W - T, d: 8, h: H - pl - T },
        { name: 'Tủ áo góc: Hậu bên', role: 'vach-hau', mat: 'm-mdf-xam', x: 0, f: 0, z: pl, w: 8, d: L! - 8, h: H - pl - T },
        { name: 'Tủ áo góc: Đáy sau', role: 'ke', mat, x: 8, f: fb, z: pl, w: W - T - 8, d: D - 8, h: T },
        { name: 'Tủ áo góc: Đáy bên', role: 'ke', mat, x: 8, f: T, z: pl, w: D - 8, d: fb - T, h: T },
        { name: 'Tủ áo góc: Nóc sau', role: 'ke', mat, x: 8, f: fb, z: H - T, w: W - T - 8, d: D - 8, h: T },
        { name: 'Tủ áo góc: Nóc bên', role: 'ke', mat, x: 8, f: T, z: H - T, w: D - 8, d: fb - T, h: T },
        { name: 'Tủ áo góc: Len chân sau', role: 'chan-de', mat: 'm-son-den', x: D - 40, f: fb + 40, z: 0, w: W - D + 40 - T, d: T, h: pl },
        { name: 'Tủ áo góc: Len chân bên', role: 'chan-de', mat: 'm-son-den', x: D - 40, f: T, z: 0, w: T, d: fb + 40 - T, h: pl },
        { name: 'Tủ áo góc: Trụ góc', role: 'hong', mat, x: D - T, f: fb - T, z: pl, w: T, d: T, h: H - pl - T },
        { name: 'Tủ áo góc: Đợt trên', role: 'ke', mat, x: D, f: fb + 20, z: mid, w: W - D - T, d: D - 28, h: T },
        { name: 'Tủ áo góc: Thanh treo', role: 'thanh-treo', mat: 'm-inox', x: D, f: fb + D / 2 - 12, z: mid - 70, w: W - D - T, d: 25, h: 25 }
      ]
      for (let j = 1; j <= 5; j++) ps.push({ name: `Tủ áo góc: Đợt bên ${j}`, role: 'ke', mat, x: 8, f: T, z: pl + (j * (H - pl)) / 6, w: D - 8, d: fb - T, h: T })
      // Cánh dãy sau (mặt trước hướng -f) và dãy bên (mặt trước hướng +x)
      const bw = W - D - T, nb = Math.max(1, Math.ceil(bw / 500))
      ps.push(...shift(doors('Tủ áo góc', bw, pl, H - pl, nb), D, fb).map((p) => ({ ...p, name: p.name.replace('Cánh', 'Cánh sau').replace('Tay nắm', 'Tay nắm sau') })))
      const sl = fb - T, ns = Math.max(1, Math.ceil(sl / 500)), dd = (sl - 3 * (ns + 1)) / ns
      for (let i = 0; i < ns; i++) {
        const f = T + 3 + i * (dd + 3)
        ps.push({ name: `Tủ áo góc: Cánh bên ${i + 1}`, role: 'canh', mat: 'm-go-soi', x: D, f, z: pl, w: T, d: dd, h: H - pl })
        ps.push({ name: `Tủ áo góc: Tay nắm bên ${i + 1}`, role: 'tay-nam', mat: 'm-inox', x: D + T, f: i % 2 === 0 ? f + dd - 40 : f + 25, z: pl + (H - pl) / 2 - 80, w: 25, d: 15, h: 160 })
      }
      return corner === 1 ? mirrorX(ps, W) : ps
    }
  },
  {
    id: 'bep-tron-bo', label: 'Bộ bếp chữ I, L, U', category: 'Bếp', room: 'Bếp và phòng ăn', productSkill: 'kitchen',
    hint: 'Tự ghép cả dãy bếp từ module chuẩn: tủ góc, tủ chậu, tủ bếp nấu, module 300–900, tủ trên và máy hút mùi',
    params: [
      P('width', 'Dài tường chính', 1800, 4500, 3000), O('layout', 'Kiểu bếp', ['Chữ I', 'Chữ L', 'Chữ U'], 1),
      P('length', 'Dài tường trái (chữ L, U)', 1200, 3600, 1800), P('runRight', 'Dài tường phải (chữ U)', 1200, 3600, 1800),
      P('depth', 'Sâu tủ dưới', 560, 650, 600), P('height', 'Cao mặt bếp', 820, 920, 860), O('upper', 'Tủ trên', ['Có tủ trên', 'Không tủ trên'])
    ],
    presets: [S('Chữ L 3m × 1m8', { width: 3000, layout: 1, length: 1800 }), S('Chữ I 2m4', { width: 2400, layout: 0 }), S('Chữ I 3m', { width: 3000, layout: 0 }), S('Chữ U 3m4 × 1m8 × 1m8', { width: 3400, layout: 2, length: 1800, runRight: 1800 })],
    parts: ({ width: W, layout, length: LL, runRight: LR, depth: D, height: H, upper }) => {
      const top = 20, body = H - top, cw = 900, left = layout! >= 1, right = layout === 2
      const back = Math.max(D, left ? LL! : 0, right ? LR! : 0)
      const out: BlockPart[] = []
      const name = 'Bếp'
      let mi = 0
      const tag = () => `M${++mi}`
      // Góc
      const gocDef = goc()
      const cornerParts = (label: string) => tagged(gocDef.parts({ width: cw, length: cw, depth: D, height: H, rack: 1 } as never), name, label)
      if (left) out.push(...shift(cornerParts('Góc trái'), 0, back - cw))
      if (right) out.push(...shift(mirrorX(cornerParts('Góc phải'), cw), W - cw, back - cw))
      // Dãy chính: chậu, khoảng làm việc, bếp nấu, phần còn lại chia module
      const xs = left ? cw : 0, xe = right ? W - cw : W, avail = xe - xs
      const seq: { w: number; kind: 'sink' | 'cook' | 'base' | 'fill' }[] = []
      const fillRun = (len: number) => { const r = modules(len); r.list.forEach((w) => seq.push({ w, kind: 'base' })); if (r.filler > 0) seq.push({ w: r.filler, kind: 'fill' }) }
      if (avail >= 1600) {
        seq.push({ w: 800, kind: 'sink' })
        const mid = avail - 1600
        const work = Math.min(mid, 900)
        fillRun(work)
        seq.push({ w: 800, kind: 'cook' })
        fillRun(mid - work)
      } else if (avail >= 800) { seq.push({ w: 800, kind: 'sink' }); fillRun(avail - 800) } else fillRun(avail)
      let x = xs
      let cookX = -1
      for (const s of seq) {
        const t = tag()
        let ps: BlockPart[]
        if (s.kind === 'sink') ps = tagged(chau().parts({ width: s.w, depth: D, height: H, doors: 2, sinks: 0 } as never).filter((p) => p.role !== 'mat-da'), name, `${t} chậu`)
        else if (s.kind === 'fill') ps = [{ name: `${name}: ${t} · Nẹp bù`, role: 'hong', mat: 'm-go-soi', x: 0, f: -T, z: 100, w: s.w, d: D + T, h: body - 100 }]
        else ps = tagged(baseModule(s.w, D, body, s.w > 500 ? 2 : 1), name, s.kind === 'cook' ? `${t} bếp nấu` : t)
        if (s.kind === 'cook') {
          cookX = x
          ps.push({ name: `${name}: ${t} bếp nấu · Bếp từ`, role: 'thiet-bi', mat: 'm-son-den', x: (s.w - 600) / 2, f: 40, z: H, w: 600, d: 520, h: 8 })
        }
        out.push(...shift(ps, x, back - D))
        x += s.w
      }
      // Dãy bên: chỉ module tủ dưới
      const sideRun = (len: number, start: number, place: (ps: BlockPart[], off: number) => BlockPart[], label: string) => {
        let off = start
        const r = modules(len)
        for (const w of r.list) { out.push(...place(tagged(baseModule(w, D, body, w > 500 ? 2 : 1), name, `${tag()} ${label}`), off)); off += w }
        if (r.filler > 0) out.push(...place([{ name: `${name}: ${tag()} ${label} · Nẹp bù`, role: 'hong', mat: 'm-go-soi', x: 0, f: -T, z: 100, w: r.filler, d: D + T, h: body - 100 }], off))
      }
      // Mỗi dãy bên dài đúng theo tường của nó, tính từ góc ra phía trước
      if (left) sideRun(LL! - cw, back - LL!, (ps, off) => toLeftWall(ps, D, off), 'trái')
      if (right) sideRun(LR! - cw, back - LR!, (ps, off) => toRightWall(ps, W, D, off), 'phải')
      // Mặt đá theo từng dãy
      out.push({ name: `${name}: Mặt đá dãy chính`, role: 'mat-da', mat: 'm-da-thach-anh', x: xs, f: back - D - T - 20, z: body, w: xe - xs, d: D + T + 20, h: top })
      if (left) out.push({ name: `${name}: Mặt đá dãy trái`, role: 'mat-da', mat: 'm-da-thach-anh', x: 0, f: back - LL!, z: body, w: D + T + 20, d: LL! - cw, h: top })
      if (right) out.push({ name: `${name}: Mặt đá dãy phải`, role: 'mat-da', mat: 'm-da-thach-anh', x: W - D - T - 20, f: back - LR!, z: body, w: D + T + 20, d: LR! - cw, h: top })
      // Tủ trên dọc tường chính, chừa chỗ máy hút mùi trên bếp nấu
      if (upper === 0) {
        const ud = 350, uh = 700, ue = H + 650
        const segs: [number, number][] = cookX >= 0 ? [[0, cookX], [cookX + 800, W]] : [[0, W]]
        for (const [a, b] of segs) {
          let ux = a
          const r = modules(b - a, [900, 800, 600, 450, 400, 300])
          for (const w of r.list) { out.push(...shift(tagged(wallModule(w, ud, uh, ue), name, `${tag()} trên`), ux, back - ud)); ux += w }
        }
        if (cookX >= 0) out.push({ name: `${name}: Máy hút mùi`, role: 'thiet-bi', mat: 'm-inox', x: cookX + 20, f: back - 500, z: ue, w: 760, d: 500, h: 250 })
      }
      return out
    }
  },
  {
    id: 'cau-thang', label: 'Cầu thang', category: 'Kiến trúc', room: 'Lối vào và khác', productSkill: 'stairs',
    hint: 'Cầu thang thẳng hoặc chữ L có chiếu nghỉ, bậc cao khoảng 170 mm, sâu 270 mm, lan can kính hoặc sắt',
    params: [P('width', 'Rộng vế thang', 700, 1200, 900), P('height', 'Cao tầng (sàn tới sàn)', 2600, 4000, 3300), O('style', 'Kiểu', ['Thẳng', 'Chữ L có chiếu nghỉ']), O('rail', 'Lan can', ['Kính', 'Sắt sơn đen'])],
    presets: [S('Thẳng cao 3m3', { width: 900, height: 3300 }), S('Chữ L cao 3m3', { width: 900, height: 3300, style: 1 }), S('Thẳng rộng 1m cao 3m6', { width: 1000, height: 3600 })],
    parts: ({ width: W, height: H, style, rail }) => {
      const n = Math.round(H / 170), r = H / n, g = 270
      const out: BlockPart[] = []
      const railAt = (i: number, x: number, f: number, w: number, d: number, z: number) => {
        if (rail === 0) out.push({ name: `Cầu thang: Kính lan can ${i}`, role: 'kinh', mat: 'm-kinh-trong', x, f, z, w, d, h: 900 })
        else out.push({ name: `Cầu thang: Song lan can ${i}`, role: 'thanh-treo', mat: 'm-son-den', x: x + w / 2 - 10, f: f + d / 2 - 10, z, w: 20, d: 20, h: 900 })
        out.push({ name: `Cầu thang: Tay vịn ${i}`, role: 'thanh-treo', mat: rail === 0 ? 'm-go-oc-cho' : 'm-son-den', x, f, z: z + 900, w, d, h: 40 })
      }
      if (style === 1) {
        const k = Math.floor((n - 1) / 2)
        for (let i = 1; i <= k; i++) { out.push({ name: `Cầu thang: Bậc ${i}`, role: 'bac-thang', mat: 'm-go-oc-cho', x: 0, f: (i - 1) * g, z: 0, w: W, d: g, h: i * r }); railAt(i, W - 12, (i - 1) * g, 12, g, i * r) }
        const fl = k * g
        out.push({ name: 'Cầu thang: Chiếu nghỉ', role: 'bac-thang', mat: 'm-go-oc-cho', x: 0, f: fl, z: 0, w: W, d: W, h: (k + 1) * r })
        for (let j = 1; j <= n - k - 2; j++) {
          const i = k + 1 + j
          out.push({ name: `Cầu thang: Bậc ${i}`, role: 'bac-thang', mat: 'm-go-oc-cho', x: W + (j - 1) * g, f: fl, z: 0, w: g, d: W, h: i * r })
          railAt(i, W + (j - 1) * g, fl, g, 12, i * r)
        }
      } else {
        for (let i = 1; i < n; i++) { out.push({ name: `Cầu thang: Bậc ${i}`, role: 'bac-thang', mat: 'm-go-oc-cho', x: 0, f: (i - 1) * g, z: 0, w: W, d: g, h: i * r }); railAt(i, W - 12, (i - 1) * g, 12, g, i * r) }
      }
      return out
    }
  }
]

/** Số bậc, chiều cao bậc của cầu thang theo cao tầng (cho cảnh báo và AI). */
export const stairSteps = (H: number): { n: number; riser: number; tread: number } => { const n = Math.round(H / 170); return { n, riser: Math.round(H / n), tread: 270 } }
