/**
 * Báo giá tham khảo cho một sản phẩm (bước 5 "Gửi khách"): vật tư theo diện tích tấm, số cái, mét dài,
 * phụ kiện (bản lề, ray ngăn kéo) và công làm, lắp. Đơn giá mặc định là mức phổ biến, người dùng sửa
 * theo xưởng của mình; bảng giá lưu riêng trên máy.
 */
import { faceBounds } from './components'
import { hingeCount } from './front'
import { MATERIAL_LIBRARY } from './materials'
import { faceList, type Model3 } from './model3d'
import { partSkill } from './partSkills'

export interface PriceBook {
  /** Đồng / m² tấm đã gia công (cắt, dán cạnh), theo id vật liệu */
  m2: Record<string, number>
  /** Đồng / cái theo vai trò (tay nắm, chân...) */
  each: Record<string, number>
  /** Đồng / mét dài theo vai trò (thanh treo, len chân, khung) */
  m: Record<string, number>
  hinge: number
  slide: number
  /** Công làm và lắp đặt, phần trăm trên vật tư */
  labor: number
}

export const DEFAULT_PRICES: PriceBook = {
  m2: {
    'm-go-trang': 420000, 'm-mdf-xam': 220000, 'm-go-soi': 680000, 'm-go-oc-cho': 900000, 'm-son-bong': 950000,
    'm-da-marble': 3500000, 'm-da-den': 2600000, 'm-be-tong': 1500000, 'm-kinh': 900000, 'm-kinh-trong': 750000,
    'm-vai-be': 450000, 'm-vai-ni': 400000, 'm-da-bo': 1400000, 'm-son-den': 350000, 'm-inox': 800000, 'm-dong': 1200000,
    'm-gach-60': 350000, 'm-gach-the': 400000
  },
  each: { 'tay-nam': 60000, chan: 120000, 'tay-vin': 450000, 'chao-den': 300000 },
  m: { 'thanh-treo': 150000, 'chan-de': 90000, khung: 350000 },
  hinge: 35000,
  slide: 180000,
  labor: 35
}
const FALLBACK = { m2: 450000, each: 100000, m: 150000 }

export interface QuoteLine { key: string; label: string; qty: number; unit: string; price: number; amount: number }
export interface Quote { lines: QuoteLine[]; materials: number; labor: number; laborPct: number; total: number }

const r2 = (v: number) => Math.round(v * 100) / 100
const matName = (m: Model3, id: string) => m.materials?.[id]?.name ?? MATERIAL_LIBRARY.find((x) => x.id === id)?.name ?? id

/** Báo giá cho các nhóm (mặc định cả mô hình). Khoá dòng dạng m2:<vật liệu>, each:<vai trò>... để sửa đơn giá. */
export function quoteModel(m: Model3, prices: PriceBook = DEFAULT_PRICES, groupIds?: string[]): Quote {
  const gs = groupIds ?? Object.keys(m.groups)
  const faces = new Map<string, string[]>()
  for (const f of faceList(m)) if (f.group) faces.set(f.group, [...(faces.get(f.group) ?? []), f.id])
  const acc = new Map<string, QuoteLine>()
  const addLine = (key: string, label: string, unit: string, qty: number, price: number) => {
    const l = acc.get(key) ?? { key, label, qty: 0, unit, price, amount: 0 }
    l.qty += qty
    acc.set(key, l)
  }
  for (const g of gs) {
    const fs = faces.get(g)
    const grp = m.groups[g]
    if (!fs?.length || !grp) continue
    const b = faceBounds(m, fs)
    if (!b) continue
    const [L, W] = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]].sort((x, y) => y - x) as [number, number, number]
    const role = grp.role
    const sk = partSkill(role)
    const mat = m.faces[fs[0]!]?.material
    if (sk?.bom === 'count') addLine(`each:${role}`, sk.label, 'cái', 1, prices.each[role!] ?? FALLBACK.each)
    else if (sk?.bom === 'length') addLine(`m:${role}`, sk.label, 'm', L / 1000, prices.m[role!] ?? FALLBACK.m)
    else {
      const id = mat ?? 'none'
      addLine(`m2:${id}`, mat ? matName(m, id) : 'Chưa gán vật liệu', 'm²', (L * W) / 1e6, prices.m2[id] ?? FALLBACK.m2)
    }
    if (role === 'canh' || (role === 'kinh' && /Cánh/.test(grp.name))) addLine('hinge', 'Bản lề giảm chấn', 'cái', hingeCount(L), prices.hinge)
    if (role === 'ngan-keo') addLine('slide', 'Ray ngăn kéo giảm chấn', 'bộ', 1, prices.slide)
  }
  const lines = [...acc.values()].map((l) => ({ ...l, qty: r2(l.qty), amount: Math.round((l.unit === 'm²' || l.unit === 'm' ? r2(l.qty) : l.qty) * l.price) }))
  const order = (k: string) => (k.startsWith('m2:') ? 0 : k.startsWith('m:') ? 1 : k.startsWith('each:') ? 2 : 3)
  lines.sort((a, b) => order(a.key) - order(b.key) || b.amount - a.amount)
  const materials = lines.reduce((s, l) => s + l.amount, 0)
  const labor = Math.round((materials * prices.labor) / 100)
  return { lines, materials, labor, laborPct: prices.labor, total: Math.round((materials + labor) / 1000) * 1000 }
}

/** Đổi đơn giá của một dòng báo giá trong bảng giá. */
export function setLinePrice(p: PriceBook, key: string, price: number): PriceBook {
  const v = Math.max(0, Math.round(price))
  if (key === 'hinge') return { ...p, hinge: v }
  if (key === 'slide') return { ...p, slide: v }
  const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
  if (kind === 'm2' || kind === 'each' || kind === 'm') return { ...p, [kind]: { ...p[kind], [id]: v } }
  return p
}

/** Đọc bảng giá đã lưu (bỏ khoá lạ), thiếu thì lấy mặc định. */
export function asPriceBook(x: unknown): PriceBook {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<PriceBook>
  const nums = (r: unknown, d: Record<string, number>) => ({ ...d, ...Object.fromEntries(Object.entries((r && typeof r === 'object' ? r : {}) as Record<string, unknown>).filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v >= 0) as [string, number][]) })
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d)
  return { m2: nums(o.m2, DEFAULT_PRICES.m2), each: nums(o.each, DEFAULT_PRICES.each), m: nums(o.m, DEFAULT_PRICES.m), hinge: num(o.hinge, DEFAULT_PRICES.hinge), slide: num(o.slide, DEFAULT_PRICES.slide), labor: Math.min(300, num(o.labor, DEFAULT_PRICES.labor)) }
}

export const vnd = (n: number): string => `${Math.round(n).toLocaleString('vi-VN')} đ`

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * Tờ gửi khách khổ A4 ngang (SVG, in ra PDF): ảnh sản phẩm, kích thước, vật liệu từng bộ phận, giá tham khảo.
 * image: data URL ảnh render hoặc ảnh chụp khung 3D; aspect = rộng / cao của ảnh.
 */
export function customerSheetSvg(o: {
  title: string; size: { w: number; d: number; h: number }; typeLabel: string
  parts: { label: string; material: string }[]; quote: Quote; image?: { src: string; aspect: number }
  customer?: string; company?: string; date?: string; note?: string
}): string {
  const W = 297, H = 210, M = 12
  const imgW = 168, imgH = H - 2 * M - 22
  const out: string[] = []
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" font-family="Helvetica, Arial, sans-serif">`)
  out.push(`<rect width="${W}" height="${H}" fill="#fff"/>`)
  out.push(`<text x="${M}" y="${M + 6}" font-size="8" font-weight="700" fill="#0d1b2a">${esc(o.title)}</text>`)
  out.push(`<text x="${M}" y="${M + 12}" font-size="3.6" fill="#55636f">${esc(o.typeLabel)} · ${o.size.w} × ${o.size.d} × ${o.size.h} mm (rộng × sâu × cao)</text>`)
  const iy = M + 18
  out.push(`<rect x="${M}" y="${iy}" width="${imgW}" height="${imgH}" rx="2" fill="#eef3f6"/>`)
  if (o.image) {
    const a = o.image.aspect || 1.5
    const w = Math.min(imgW, imgH * a), h = w / a
    out.push(`<image href="${esc(o.image.src)}" x="${M + (imgW - w) / 2}" y="${iy + (imgH - h) / 2}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>`)
  }
  const x = M + imgW + 10, cw = W - x - M
  let y = iy + 4
  out.push(`<text x="${x}" y="${y}" font-size="4.2" font-weight="700" fill="#0d1b2a">Vật liệu</text>`)
  y += 6
  for (const p of o.parts.slice(0, 12)) {
    out.push(`<text x="${x}" y="${y}" font-size="3.3" fill="#55636f">${esc(p.label)}</text><text x="${x + cw}" y="${y}" font-size="3.3" text-anchor="end" fill="#0d1b2a">${esc(p.material)}</text>`)
    y += 5
  }
  y += 4
  out.push(`<line x1="${x}" y1="${y - 3}" x2="${x + cw}" y2="${y - 3}" stroke="#d3dde3" stroke-width="0.3"/>`)
  out.push(`<text x="${x}" y="${y + 3}" font-size="4.2" font-weight="700" fill="#0d1b2a">Giá tham khảo</text>`)
  y += 10
  out.push(`<text x="${x}" y="${y}" font-size="3.3" fill="#55636f">Vật tư, phụ kiện</text><text x="${x + cw}" y="${y}" font-size="3.3" text-anchor="end">${esc(vnd(o.quote.materials))}</text>`)
  y += 5
  out.push(`<text x="${x}" y="${y}" font-size="3.3" fill="#55636f">Công làm, lắp đặt</text><text x="${x + cw}" y="${y}" font-size="3.3" text-anchor="end">${esc(vnd(o.quote.labor))}</text>`)
  y += 8
  out.push(`<text x="${x}" y="${y}" font-size="5.2" font-weight="700" fill="#0d1b2a">Tổng</text><text x="${x + cw}" y="${y}" font-size="5.2" font-weight="700" text-anchor="end" fill="#1f7a8c">${esc(vnd(o.quote.total))}</text>`)
  y += 8
  const foot = [o.note ?? 'Giá tham khảo theo kích thước và vật liệu trên, chưa gồm vận chuyển xa. Giá chốt sau khi khảo sát.', [o.customer ? `Khách: ${o.customer}` : '', o.company ?? '', o.date ?? ''].filter(Boolean).join(' · ')]
  for (const line of foot) {
    if (!line) continue
    // Ngắt dòng đơn giản theo số ký tự
    const words = line.split(' ')
    let cur = ''
    for (const w of words) {
      if ((cur + ' ' + w).trim().length > 52) { out.push(`<text x="${x}" y="${y}" font-size="2.8" fill="#55636f">${esc(cur.trim())}</text>`); y += 4; cur = w } else cur += ' ' + w
    }
    if (cur.trim()) { out.push(`<text x="${x}" y="${y}" font-size="2.8" fill="#55636f">${esc(cur.trim())}</text>`); y += 4 }
    y += 1
  }
  out.push('</svg>')
  return out.join('')
}
