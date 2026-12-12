/**
 * Luồng B "Từ ảnh": người dùng thả ảnh một món nội thất, phần mềm tự đọc ra
 * loại, kích thước và màu từng bộ phận, rồi đưa vào luồng Tạo sản phẩm (sửa tiếp ở bước 2).
 *
 * Phần thuần, chạy ngoại tuyến:
 * - Lấy màu: màu chủ đạo trong khung (k-means trên không gian Lab) hoặc màu tại điểm chấm.
 * - Khớp mã: so màu với thư viện vật liệu và kho mẫu màu của người dùng theo ΔE (CIE76).
 *   Gần (ΔE ≤ 10) thì dùng luôn vật liệu có sẵn; xa thì tạo vật liệu riêng đúng màu ảnh, giữ vân của vật liệu gần nhất.
 * - Kích thước: khung bao món trong ảnh + một số đo người dùng biết (thường là chiều rộng) → suy ra chiều kia theo tỉ lệ.
 * - Đọc gợi ý AI: câu hỏi gửi model nhìn ảnh (AI Socin hoặc Ollama trên máy) và bóc JSON trả về.
 */
import { blockDef, blockParams } from './blocks'
import { MATERIAL_LIBRARY } from './materials'
import type { Material3 } from './model3d'
import { partSkill } from './partSkills'
import { productTypes } from './productTypes'
import { deltaE, hexToLab, hueName, type Swatch } from './swatches'
import { builtinCodes, codeLabel, nearestColorCodes } from './colorCodes'

type Lab = [number, number, number]

/** Khung chữ nhật trên ảnh, đơn vị điểm ảnh. */
export interface PixelBox { x: number; y: number; w: number; h: number }

export interface ImageColor { hex: string; lab: Lab; /** Tỉ lệ điểm ảnh thuộc màu này, 0..1 */ share: number }

const hex2 = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
export const rgbHex = (r: number, g: number, b: number): string => `#${hex2(r)}${hex2(g)}${hex2(b)}`

function clampBox(w: number, h: number, box?: PixelBox): PixelBox {
  if (!box) return { x: 0, y: 0, w, h }
  const x = Math.max(0, Math.min(w - 1, Math.floor(box.x))), y = Math.max(0, Math.min(h - 1, Math.floor(box.y)))
  return { x, y, w: Math.max(1, Math.min(w - x, Math.round(box.w))), h: Math.max(1, Math.min(h - y, Math.round(box.h))) }
}

/** sRGB 0..255 → Lab, dùng lại công thức của kho mẫu màu. */
const labOf = (r: number, g: number, b: number): Lab => hexToLab(rgbHex(r, g, b))

/**
 * Các màu chủ đạo trong khung (bỏ điểm trong suốt, tức nền đã tách).
 * k-means trên Lab, khởi tạo tất định (điểm xa nhất) để cùng ảnh luôn ra cùng kết quả; các cụm gần nhau (ΔE < 6) gộp lại.
 */
export function dominantColors(rgba: ArrayLike<number>, w: number, h: number, opts: { box?: PixelBox; k?: number; maxSamples?: number } = {}): ImageColor[] {
  const b = clampBox(w, h, opts.box)
  const k = Math.max(1, Math.min(8, opts.k ?? 5))
  const total = b.w * b.h
  const stride = Math.max(1, Math.floor(Math.sqrt(total / (opts.maxSamples ?? 6000))))
  const px: { rgb: [number, number, number]; lab: Lab }[] = []
  const cache = new Map<number, Lab>()
  for (let y = b.y; y < b.y + b.h; y += stride) {
    for (let x = b.x; x < b.x + b.w; x += stride) {
      const i = (y * w + x) * 4
      if ((rgba[i + 3] ?? 255) < 128) continue
      const r = rgba[i]!, g = rgba[i + 1]!, bl = rgba[i + 2]!
      // Lượng tử 5 bit mỗi kênh để tính Lab một lần cho các màu gần như trùng
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (bl >> 3)
      let lab = cache.get(key)
      if (!lab) { lab = labOf(r, g, bl); cache.set(key, lab) }
      px.push({ rgb: [r, g, bl], lab })
    }
  }
  if (!px.length) return []
  // Khởi tạo: tâm đầu là điểm gần trung bình nhất, các tâm sau là điểm xa các tâm đã có nhất
  const mean: Lab = [0, 0, 0]
  for (const p of px) { mean[0] += p.lab[0]; mean[1] += p.lab[1]; mean[2] += p.lab[2] }
  mean[0] /= px.length; mean[1] /= px.length; mean[2] /= px.length
  let first = 0, best = Infinity
  px.forEach((p, i) => { const d = deltaE(p.lab, mean); if (d < best) { best = d; first = i } })
  const centers: Lab[] = [[...px[first]!.lab]]
  const dmin = px.map((p) => deltaE(p.lab, centers[0]!))
  while (centers.length < k) {
    let far = -1, fd = 0
    dmin.forEach((d, i) => { if (d > fd) { fd = d; far = i } })
    if (far < 0 || fd < 4) break
    centers.push([...px[far]!.lab])
    px.forEach((p, i) => { dmin[i] = Math.min(dmin[i]!, deltaE(p.lab, centers[centers.length - 1]!)) })
  }
  const assign = new Int32Array(px.length)
  for (let it = 0; it < 12; it++) {
    let moved = false
    px.forEach((p, i) => {
      let c = 0, cd = Infinity
      centers.forEach((ct, j) => { const d = deltaE(p.lab, ct); if (d < cd) { cd = d; c = j } })
      if (assign[i] !== c) { assign[i] = c; moved = true }
    })
    const sum = centers.map(() => [0, 0, 0, 0])
    px.forEach((p, i) => { const s = sum[assign[i]!]!; s[0]! += p.lab[0]; s[1]! += p.lab[1]; s[2]! += p.lab[2]; s[3]!++ })
    sum.forEach((s, j) => { if (s[3]) centers[j] = [s[0]! / s[3], s[1]! / s[3], s[2]! / s[3]] })
    if (!moved && it > 0) break
  }
  // Màu hiển thị lấy trung bình RGB của cụm (đúng màu ảnh hơn đổi ngược Lab)
  let groups = centers.map((_, j) => ({ rgb: [0, 0, 0], n: 0, j }))
  px.forEach((p, i) => { const g = groups[assign[i]!]!; g.rgb[0]! += p.rgb[0]; g.rgb[1]! += p.rgb[1]; g.rgb[2]! += p.rgb[2]; g.n++ })
  groups = groups.filter((g) => g.n > 0).sort((a, b) => b.n - a.n)
  const out: { rgb: number[]; n: number; lab: Lab }[] = []
  for (const g of groups) {
    const lab = labOf(g.rgb[0]! / g.n, g.rgb[1]! / g.n, g.rgb[2]! / g.n)
    const near = out.find((o) => deltaE(o.lab, lab) < 6)
    if (near) { for (let c = 0; c < 3; c++) near.rgb[c] = near.rgb[c]! + g.rgb[c]!; near.n += g.n; continue }
    out.push({ rgb: [...g.rgb], n: g.n, lab })
  }
  return out.map((o) => {
    const hex = rgbHex(o.rgb[0]! / o.n, o.rgb[1]! / o.n, o.rgb[2]! / o.n)
    return { hex, lab: hexToLab(hex), share: Math.round((o.n / px.length) * 1000) / 1000 }
  }).sort((a, b) => b.share - a.share)
}

/** Màu tại một điểm chấm: trung vị từng kênh trong ô vuông bán kính r (bỏ điểm trong suốt, bớt nhiễu và vệt sáng). */
export function sampleColor(rgba: ArrayLike<number>, w: number, h: number, x: number, y: number, r = 4): string | undefined {
  const ch: number[][] = [[], [], []]
  for (let yy = Math.max(0, Math.round(y) - r); yy <= Math.min(h - 1, Math.round(y) + r); yy++) {
    for (let xx = Math.max(0, Math.round(x) - r); xx <= Math.min(w - 1, Math.round(x) + r); xx++) {
      const i = (yy * w + xx) * 4
      if ((rgba[i + 3] ?? 255) < 128) continue
      ch[0]!.push(rgba[i]!); ch[1]!.push(rgba[i + 1]!); ch[2]!.push(rgba[i + 2]!)
    }
  }
  if (!ch[0]!.length) return undefined
  const med = (v: number[]) => { v.sort((a, b) => a - b); return v[v.length >> 1]! }
  return rgbHex(med(ch[0]!), med(ch[1]!), med(ch[2]!))
}

// ---------- Khớp mã vật liệu ----------

export interface MaterialMatch {
  material: Material3
  /** Chênh lệch màu CIE76 so với màu ảnh */
  dE: number
  source: 'library' | 'swatch'
  /** Mã mẫu màu trong kho (SD-GO-0007) hoặc mã hãng ở material.code */
  code?: string
}

/** Dưới ngưỡng này coi là cùng màu, dùng luôn vật liệu có sẵn. */
export const MATCH_DE = 10
/** Vật liệu không hợp vai trò (vd vải cho cánh tủ) bị cộng thêm khi xếp hạng. */
const ROLE_PENALTY = 6
// Kính, gương: màu ảnh của kính là màu đồ vật phía sau, không khớp theo màu
const SKIP_COLOR_MATCH = new Set(['m-kinh', 'm-kinh-trong', 'm-guong'])

/**
 * Các vật liệu gần màu ảnh nhất, gần nhất trước. Xét thư viện có sẵn và kho mẫu màu của người dùng (mã hãng nằm ở đây).
 * role: vai trò bộ phận (canh, than, mat-ban...) để ưu tiên vật liệu hợp vai trò đó.
 */
export function matchMaterials(hex: string, opts: { role?: string; swatches?: Swatch[]; pool?: Material3[]; limit?: number } = {}): MaterialMatch[] {
  const lab = hexToLab(hex)
  const fit = new Set(partSkill(opts.role)?.materials ?? [])
  const rows: (MaterialMatch & { score: number })[] = []
  for (const m of opts.pool ?? MATERIAL_LIBRARY) {
    if (SKIP_COLOR_MATCH.has(m.id) || m.transmission) continue
    const dE = deltaE(lab, hexToLab(m.color))
    rows.push({ material: m, dE, source: 'library', ...(m.code ? { code: m.code } : {}), score: dE + (fit.size && !fit.has(m.id) ? ROLE_PENALTY : 0) })
  }
  for (const s of opts.swatches ?? []) {
    if (s.material.transmission) continue
    const dE = deltaE(lab, s.lab)
    // Mẫu người dùng đã dùng cho đúng vai trò này được ưu tiên như vật liệu hợp vai trò
    const roleOk = !opts.role || !fit.size || (s.roles[opts.role] ?? 0) > 0 || fit.has(s.material.id)
    rows.push({ material: s.material, dE, source: 'swatch', code: s.material.code ?? s.code, score: dE + (roleOk ? 0 : ROLE_PENALTY) })
  }
  return rows.sort((a, b) => a.score - b.score).slice(0, opts.limit ?? 3).map(({ score: _s, ...r }) => ({ ...r, dE: Math.round(r.dE * 10) / 10 }))
}

export interface ColorPick {
  /** Vật liệu dùng để đổ (có sẵn, hoặc vật liệu riêng đúng màu ảnh) */
  material: Material3
  /** Vật liệu gần nhất tìm được */
  match?: MaterialMatch
  /** true: dùng luôn vật liệu có sẵn (ΔE ≤ ngưỡng) */
  exact: boolean
  /** Màu riêng: tên vật liệu lấy bề mặt (vân, độ bóng) */
  surface?: string
  note: string
}

/** Vật liệu riêng mang đúng màu ảnh, giữ vân và độ bóng của vật liệu gần nhất (để vẫn ra gỗ, đá, vải). */
export function photoMaterial(hex: string, near?: Material3): Material3 {
  const h = hex.toLowerCase()
  const base = near ?? MATERIAL_LIBRARY.find((m) => m.id === 'm-go-trang')!
  const { code: _c, texture: _t, normalMap: _n, roughnessMap: _r, credit: _cr, ...rest } = base
  return { ...rest, id: `m-anh-${h.slice(1)}`, name: `${cap(hueName(hexToLab(h)))} lấy từ ảnh (${h})`, color: h }
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Chọn vật liệu cho một màu lấy từ ảnh: gần mã có sẵn thì dùng mã đó, xa thì tạo vật liệu riêng đúng màu. */
export function materialForColor(hex: string, opts: { role?: string; swatches?: Swatch[]; threshold?: number } = {}): ColorPick {
  const [match] = matchMaterials(hex, { ...opts, limit: 1 })
  const th = opts.threshold ?? MATCH_DE
  if (match && match.dE <= th) {
    return { material: match.material, match, exact: true, note: `${match.material.name}${match.code ? ` (${match.code})` : ''}, lệch ΔE ${match.dE}` }
  }
  // Vân và độ bóng lấy từ vật liệu hợp bộ phận gần màu nhất (cánh tủ xanh thì vẫn là tấm phủ, không thành vải)
  const fit = partSkill(opts.role)?.materials ?? []
  const pool = MATERIAL_LIBRARY.filter((m) => fit.includes(m.id))
  const base = (pool.length ? matchMaterials(hex, { pool, limit: 1 })[0]?.material : undefined) ?? match?.material
  // Ghi kèm mã sơn RAL gần nhất nếu đủ gần (ΔE ≤ 5) để thợ sơn pha theo mã
  const ral = nearestColorCodes(hex, builtinCodes().filter((c) => c.system === 'RAL'), 1)[0]
  const material = { ...photoMaterial(hex, base), ...(ral && ral.dE <= 5 ? { code: codeLabel(ral) } : {}) }
  return { material, ...(match ? { match } : {}), exact: false, ...(base ? { surface: base.name } : {}), note: match ? `Không có mã sẵn đủ gần (gần nhất ${match.material.name}, ΔE ${match.dE}); tạo màu riêng ${hex.toLowerCase()} giữ bề mặt ${(base ?? match.material).name.toLowerCase()}${material.code ? `, gần mã ${material.code} (ΔE ${ral!.dE})` : ''}` : `Tạo màu riêng ${hex.toLowerCase()}` }
}

// ---------- Kích thước từ ảnh ----------

/** Thông số ứng với chiều ngang và chiều đứng của ảnh chụp chính diện. */
export function photoAxes(block: string): { across: string; up?: string } {
  const def = blockDef(block)
  if (!def) throw new Error(`Không có loại sản phẩm "${block}"`)
  const keys = new Set(def.params.map((p) => p.key))
  const up = ['height', 'headboard', 'seatHeight'].find((k) => keys.has(k))
  return { across: 'width', ...(up ? { up } : {}) }
}

export interface SizeGuess {
  params: Record<string, number>
  /** Thông số suy ra từ tỉ lệ ảnh (không phải người dùng gõ) */
  derived: string[]
  notes: string[]
}

/**
 * Kích thước từ khung bao món trong ảnh và một số đo biết trước.
 * known.width: rộng thật (mm) thì cao = rộng × (cao khung / rộng khung), và ngược lại.
 * Chiều sâu ảnh chính diện không đo được, lấy theo cỡ phổ biến của loại. Số cánh, số ngăn đếm trên ảnh nếu có.
 * Kết quả kẹp trong khoảng hợp lệ của loại; ảnh chụp chéo hoặc ống kính rộng làm tỉ lệ lệch, nên coi là gợi ý để sửa ở bước 2.
 */
export function sizeFromPhoto(block: string, box: { w: number; h: number }, known: { width?: number; height?: number; depth?: number; doors?: number; drawers?: number; shelves?: number } = {}, base?: Record<string, number>): SizeGuess {
  const def = blockDef(block)
  if (!def) throw new Error(`Không có loại sản phẩm "${block}"`)
  const { across, up } = photoAxes(block)
  const start = base ?? blockParams(def, def.presets?.[0]?.params ?? {})
  const raw: Record<string, number> = { ...start }
  const derived: string[] = []
  const notes: string[] = []
  const ratio = box.w > 0 && box.h > 0 ? box.h / box.w : 0
  if (known.width && known.width > 0) {
    raw[across] = known.width
    if (up && ratio && !known.height) { raw[up] = Math.round((known.width * ratio) / 10) * 10; derived.push(up) }
  }
  if (known.height && known.height > 0 && up) {
    raw[up] = known.height
    if (ratio && !known.width) { raw[across] = Math.round(known.height / ratio / 10) * 10; derived.push(across) }
  }
  if (known.depth && known.depth > 0) raw['depth'] = known.depth
  for (const k of ['doors', 'drawers', 'shelves'] as const) if (known[k] && def.params.some((p) => p.key === k)) raw[k] = known[k]!
  const params = blockParams(def, raw)
  for (const k of [across, ...(up ? [up] : [])]) {
    const want = raw[k]
    const p = def.params.find((x) => x.key === k)
    if (p && want !== undefined && params[k] !== want) notes.push(`${p.label} ${want} mm ngoài khoảng ${p.min}–${p.max} mm của loại này, đã đưa về ${params[k]} mm`)
  }
  if (!known.depth && def.params.some((p) => p.key === 'depth')) notes.push(`Chiều sâu lấy theo cỡ phổ biến (${params['depth']} mm) vì ảnh chính diện không đo được`)
  if (ratio && !known.width && !known.height) notes.push('Chưa nhập số đo nào nên giữ cỡ phổ biến; nhập chiều rộng thật để phần mềm suy ra chiều cao')
  return { params, derived, notes }
}

// ---------- Gợi ý của AI nhìn ảnh ----------

export interface ImageGuess {
  block?: string
  width?: number
  height?: number
  depth?: number
  doors?: number
  drawers?: number
  shelves?: number
  /** Màu theo vai trò bộ phận, #rrggbb */
  colors: Record<string, string>
  /** Tên gọi model đặt cho món */
  name?: string
  note?: string
}

/** Câu hỏi gửi model nhìn ảnh: liệt kê loại có sẵn và vai trò bộ phận, đòi trả JSON. */
export function imageGuessPrompt(): string {
  const types = productTypes().map((t) => `${t.block} (${t.label})`).join(', ')
  return [
    'Ảnh là một món nội thất. Hãy nhận ra món đó và trả lời CHỈ bằng một khối JSON, không giải thích.',
    `"block": một mã trong danh sách: ${types}. Không chắc thì chọn mã gần nhất.`,
    '"name": tên ngắn tiếng Việt của món.',
    '"width", "height", "depth": ước kích thước thật, đơn vị mm (theo cỡ thường gặp ở Việt Nam nếu ảnh không có vật so sánh).',
    '"doors", "drawers", "shelves": số cánh, số ngăn kéo, số đợt nhìn thấy (bỏ trống nếu không có).',
    '"colors": màu thấy được theo bộ phận, dạng {"vai-tro": "#rrggbb"}; vai trò dùng: canh (cánh), ngan-keo (mặt ngăn kéo), than (thân, nóc), hong (hông), mat-ban (mặt bàn), mat-da (mặt đá), chan (chân), khung, nem (nệm), tay-nam (tay nắm).',
    'Ví dụ: {"block":"tu-ao","name":"Tủ áo 3 cánh","width":1600,"height":2200,"depth":600,"doors":3,"colors":{"canh":"#e9e4da","than":"#c8a273"}}'
  ].join('\n')
}

const num = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = typeof v === 'string' ? Number(v.replace(/[^\d.]/g, '')) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n) : undefined
}

/** Bóc JSON trong câu trả lời của model (chịu được ```json, chữ thừa, mã loại sai). */
export function parseImageGuess(text: string): ImageGuess | null {
  const s = text.indexOf('{'), e = text.lastIndexOf('}')
  if (s < 0 || e <= s) return null
  let o: Record<string, unknown>
  try { o = JSON.parse(text.slice(s, e + 1)) as Record<string, unknown> } catch { return null }
  if (!o || typeof o !== 'object') return null
  const ids = new Set(productTypes().map((t) => t.block))
  const block = typeof o['block'] === 'string' && ids.has(o['block']) ? o['block'] : undefined
  const colors: Record<string, string> = {}
  if (o['colors'] && typeof o['colors'] === 'object') {
    for (const [role, v] of Object.entries(o['colors'] as Record<string, unknown>)) {
      if (typeof v === 'string' && /^#?[0-9a-fA-F]{6}$/.test(v.trim())) colors[role] = `#${v.trim().replace('#', '').toLowerCase()}`
    }
  }
  const g: ImageGuess = { colors }
  if (block) g.block = block
  const w = num(o['width'], 100, 12000); if (w) g.width = w
  const h = num(o['height'], 100, 4000); if (h) g.height = h
  const d = num(o['depth'], 100, 3000); if (d) g.depth = d
  for (const k of ['doors', 'drawers', 'shelves'] as const) { const n = num(o[k], 1, 12); if (n) g[k] = n }
  if (typeof o['name'] === 'string' && o['name'].trim()) g.name = o['name'].trim().slice(0, 60)
  if (typeof o['note'] === 'string' && o['note'].trim()) g.note = o['note'].trim().slice(0, 200)
  return g
}

// ---------- Ghép lại ----------

export interface PhotoInput {
  block: string
  /** Khung bao món trong ảnh (điểm ảnh); bỏ trống là cả ảnh */
  box?: { w: number; h: number }
  known?: { width?: number; height?: number; depth?: number; doors?: number; drawers?: number; shelves?: number }
  /** Màu theo vai trò bộ phận, #rrggbb (chấm trên ảnh hoặc AI đọc) */
  colors?: Record<string, string>
  swatches?: Swatch[]
}

export interface PhotoProduct {
  block: string
  params: Record<string, number>
  /** Vật liệu theo vai trò, sẵn để đổ (applyPaints) */
  paints: Record<string, Material3>
  picks: Record<string, ColorPick>
  notes: string[]
}

/** Từ thông tin đọc được trên ảnh ra thông số và màu cho luồng Tạo sản phẩm. */
export function productFromPhoto(input: PhotoInput): PhotoProduct {
  const size = sizeFromPhoto(input.block, input.box ?? { w: 0, h: 0 }, input.known ?? {})
  const picks: Record<string, ColorPick> = {}
  const paints: Record<string, Material3> = {}
  for (const [role, hex] of Object.entries(input.colors ?? {})) {
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) continue
    const pick = materialForColor(hex, { role, ...(input.swatches ? { swatches: input.swatches } : {}) })
    picks[role] = pick
    paints[role] = pick.material
  }
  return { block: input.block, params: size.params, paints, picks, notes: size.notes }
}
