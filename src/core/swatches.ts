/**
 * Kho mẫu màu và vật liệu của người dùng: mỗi lần đổ màu cho thành phần, S Draw ghi lại mẫu đó,
 * tự đánh mã (SD-GO-0007...), tự viết mô tả tiếng Việt (tông, độ đậm, ấm/lạnh, độ bóng, loại vân),
 * đếm số lần dùng theo vai trò thành phần và loại sản phẩm để gợi ý dần theo thói quen.
 *
 * Phần thuần (không đọc ghi file) nằm ở đây. Lưu trữ ở main/swatches.ts: swatches.json (kho) và
 * swatch-events.jsonl (nhật ký từng lần dùng, một dòng JSON một sự kiện) để sau này mô hình học
 * hoặc đồng bộ Socin đọc lại mà không phải đổi định dạng.
 */
import { isMaterial3, type Material3, type MaterialPattern } from './model3d'

export interface Swatch {
  /** Mã S Draw tự đánh, duy nhất trong kho: SD-<họ>-<số 4 chữ số> */
  code: string
  name: string
  /** Mô tả tự sinh, người dùng sửa được */
  description: string
  /** Người dùng đã tự sửa mô tả thì không ghi đè khi vật liệu đổi */
  descriptionEdited?: boolean
  /** Thông số vật liệu đầy đủ (mã màu hãng nếu có nằm ở material.code) */
  material: Material3
  /** Màu CIE Lab của màu nền, để so gần giống và mô tả */
  lab: [number, number, number]
  tags: string[]
  /** Tổng số lần dùng */
  uses: number
  /** Số lần dùng theo vai trò thành phần (chan, canh...) */
  roles: Record<string, number>
  /** Số lần dùng theo loại sản phẩm (id skill loại model) */
  modelSkills: Record<string, number>
  source: 'user' | 'library' | 'ai' | 'import'
  createdAt: string
  updatedAt: string
}

export interface SwatchEvent {
  /** Thời điểm ISO */
  t: string
  action: 'create' | 'use' | 'edit' | 'delete'
  code: string
  role?: string
  modelSkill?: string
  /** Id cục bộ của dự án (không phải tên), để học màu hay đi cùng nhau trong một dự án */
  projectId?: string
  /** Id thành phần (nhóm) hoặc món được tô */
  partId?: string
  /** Loại món, vd "Sofa", "Tủ bếp" */
  category?: string
  /** Màu nền và vài thông số, đủ để học mà không cần tra kho */
  hex?: string
  pattern?: MaterialPattern
  roughness?: number
}

export interface SwatchContext {
  role?: string
  modelSkill?: string
  projectId?: string
  partId?: string
  category?: string
  source?: Swatch['source']
  /** Thời điểm (ISO), mặc định bây giờ; truyền vào để test ổn định */
  now?: string
}

// ---------- Màu ----------

function srgbToLinear(v: number): number { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }

export function hexToLab(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => srgbToLinear(parseInt(hex.slice(i, i + 2), 16))) as [number, number, number]
  // sRGB D65 → XYZ
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116)
  const fx = f(x), fy = f(y), fz = f(z)
  const r1 = (n: number) => Math.round(n * 10) / 10
  return [r1(116 * fy - 16), r1(500 * (fx - fy)), r1(200 * (fy - fz))]
}

/** Chênh lệch màu CIE76 (dưới 2.3 là mắt thường khó phân biệt). */
export const deltaE = (a: [number, number, number], b: [number, number, number]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** Tên tông màu tiếng Việt từ Lab. */
export function hueName(lab: [number, number, number]): string {
  const [L, a, b] = lab
  const C = Math.hypot(a, b)
  if (C < 8) return L > 90 ? 'trắng' : L < 20 ? 'đen' : 'xám'
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360
  if (C < 22 && h >= 40 && h < 110) return L > 70 ? 'be' : 'nâu xám'
  if (h < 20 || h >= 345) return L < 40 ? 'đỏ đô' : 'đỏ'
  if (h < 45) return L < 55 ? 'nâu đỏ' : L > 75 ? 'hồng đất' : 'cam đất'
  if (h < 70) return L < 60 ? 'nâu' : L > 80 ? 'kem' : 'cam'
  if (h < 100) return L < 55 ? 'nâu vàng' : 'vàng'
  if (h < 160) return 'xanh lá'
  if (h < 210) return 'xanh ngọc'
  if (h < 290) return 'xanh dương'
  if (h < 320) return 'tím'
  return 'hồng'
}

const PATTERN_NOUN: Record<MaterialPattern, string> = { plain: 'Màu trơn', wood: 'Gỗ', marble: 'Đá vân', tile: 'Gạch lát', concrete: 'Bề mặt bê tông', fabric: 'Vải', brick: 'Gạch thẻ', metal: 'Kim loại' }

/** Mô tả tiếng Việt tự sinh cho một vật liệu. */
export function describeMaterial(m: Material3): string {
  const lab = hexToLab(m.color)
  const L = lab[0]
  const C = Math.hypot(lab[1], lab[2])
  const noun = m.transmission && m.transmission > 0.5 ? 'Kính' : (m.metalness ?? 0) > 0.6 ? 'Kim loại' : m.texture ? 'Vật liệu theo ảnh vân' : PATTERN_NOUN[m.pattern ?? 'plain']
  const depth = L > 85 ? 'rất nhạt' : L > 70 ? 'nhạt' : L > 45 ? 'đậm vừa' : L > 25 ? 'đậm' : 'rất đậm'
  const warm = C < 8 ? 'trung tính' : lab[2] > Math.abs(lab[1]) * 0.3 && lab[2] > 4 ? 'ấm' : lab[2] < -4 ? 'lạnh' : 'trung tính'
  const r = m.roughness ?? 0.8
  const finish = r < 0.15 ? 'bóng gương' : r < 0.35 ? 'bóng' : r < 0.65 ? 'bán mờ' : 'mờ'
  const extras: string[] = []
  if ((m.clearcoat ?? 0) >= 0.5) extras.push('phủ bóng')
  else if ((m.clearcoat ?? 0) > 0) extras.push('phủ bóng nhẹ')
  if ((m.sheen ?? 0) > 0.3) extras.push('có ánh lông')
  if (m.transmission && m.transmission > 0.5) extras.push(r > 0.2 ? 'mờ đục' : 'trong suốt')
  const tail = extras.length ? `, ${extras.join(', ')}` : ''
  return `${noun} tông ${hueName(lab)} ${warm}, ${depth}, bề mặt ${finish}${tail}${m.code ? `. Mã hãng: ${m.code}` : ''}.`
}

/** Họ mẫu để đánh mã: GO gỗ, DA đá, VA vải, KL kim loại, KI kính, GA gạch, BT bê tông, AN ảnh vân, SO sơn/màu trơn. */
export function familyOf(m: Material3): string {
  if (m.transmission && m.transmission > 0.5) return 'KI'
  if ((m.metalness ?? 0) > 0.6 || m.pattern === 'metal') return 'KL'
  if (m.texture) return 'AN'
  switch (m.pattern) {
    case 'wood': return 'GO'
    case 'marble': return 'DA'
    case 'fabric': return 'VA'
    case 'tile': case 'brick': return 'GA'
    case 'concrete': return 'BT'
    default: return 'SO'
  }
}

export function nextCode(store: Swatch[], family: string): string {
  const re = new RegExp(`^SD-${family}-(\\d{4,})$`)
  const max = store.reduce((n, s) => { const k = re.exec(s.code); return k ? Math.max(n, Number(k[1])) : n }, 0)
  return `SD-${family}-${String(max + 1).padStart(4, '0')}`
}

const near = (a: number | undefined, b: number | undefined, def: number, tol = 0.08) => Math.abs((a ?? def) - (b ?? def)) <= tol

/** Hai vật liệu coi là cùng một mẫu: cùng loại vân/ảnh, màu gần như trùng, thông số bề mặt gần nhau. */
export function sameSwatch(a: Material3, b: Material3): boolean {
  if ((a.texture ?? '') !== (b.texture ?? '')) return false
  if ((a.pattern ?? 'plain') !== (b.pattern ?? 'plain')) return false
  if ((a.code ?? '') && (b.code ?? '') && a.code !== b.code) return false
  return deltaE(hexToLab(a.color), hexToLab(b.color)) < 2 && near(a.roughness, b.roughness, 0.8) && near(a.metalness, b.metalness, 0) &&
    near(a.transmission, b.transmission, 0) && near(a.clearcoat, b.clearcoat, 0, 0.15) && near(a.sheen, b.sheen, 0, 0.15)
}

/**
 * Ghi một lần dùng vật liệu vào kho: có mẫu giống thì tăng đếm, chưa có thì tạo mẫu mới có mã và mô tả.
 * Trả về kho mới, mẫu, và sự kiện để ghi nhật ký.
 */
export function recordSwatch(store: Swatch[], mat: Material3, ctx: SwatchContext = {}): { store: Swatch[]; swatch: Swatch; event: SwatchEvent } {
  if (!isMaterial3(mat)) throw new Error('Vật liệu không hợp lệ')
  const now = ctx.now ?? new Date().toISOString()
  const bump = (rec: Record<string, number>, k?: string) => (k ? { ...rec, [k]: (rec[k] ?? 0) + 1 } : rec)
  const i = store.findIndex((s) => sameSwatch(s.material, mat))
  if (i >= 0) {
    const s = store[i]!
    const swatch: Swatch = { ...s, uses: s.uses + 1, roles: bump(s.roles, ctx.role), modelSkills: bump(s.modelSkills, ctx.modelSkill), updatedAt: now }
    const next = store.slice(); next[i] = swatch
    return { store: next, swatch, event: eventOf('use', swatch, ctx, now) }
  }
  const material: Material3 = { ...mat }
  const swatch: Swatch = {
    code: nextCode(store, familyOf(mat)), name: mat.name, description: describeMaterial(mat), material, lab: hexToLab(mat.color),
    tags: autoTags(mat), uses: 1, roles: bump({}, ctx.role), modelSkills: bump({}, ctx.modelSkill), source: ctx.source ?? 'user', createdAt: now, updatedAt: now
  }
  return { store: [...store, swatch], swatch, event: eventOf('create', swatch, ctx, now) }
}

function eventOf(action: SwatchEvent['action'], s: Swatch, ctx: SwatchContext, t: string): SwatchEvent {
  return {
    t, action, code: s.code, ...(ctx.role ? { role: ctx.role } : {}), ...(ctx.modelSkill ? { modelSkill: ctx.modelSkill } : {}),
    ...(ctx.projectId ? { projectId: ctx.projectId.slice(0, 80) } : {}), ...(ctx.partId ? { partId: ctx.partId.slice(0, 80) } : {}), ...(ctx.category ? { category: ctx.category.slice(0, 80) } : {}),
    hex: s.material.color, ...(s.material.pattern ? { pattern: s.material.pattern } : {}), ...(s.material.roughness !== undefined ? { roughness: s.material.roughness } : {})
  }
}

function autoTags(m: Material3): string[] {
  const lab = hexToLab(m.color)
  const tags = [hueName(lab), familyOf(m).toLowerCase()]
  if (m.code) tags.push(m.code)
  return [...new Set(tags)]
}

/** Sửa tên, mô tả, thẻ hoặc thông số của một mẫu. Đổi vật liệu mà chưa tự sửa mô tả thì viết lại mô tả. */
export function editSwatch(store: Swatch[], code: string, patch: { name?: string; description?: string; tags?: string[]; material?: Material3 }, now = new Date().toISOString()): { store: Swatch[]; swatch: Swatch; event: SwatchEvent } {
  const i = store.findIndex((s) => s.code === code)
  if (i < 0) throw new Error(`Không có mẫu "${code}"`)
  const s = store[i]!
  if (patch.material && !isMaterial3(patch.material)) throw new Error('Vật liệu không hợp lệ')
  const material = patch.material ?? s.material
  const edited = patch.description !== undefined ? true : !!s.descriptionEdited
  const swatch: Swatch = {
    ...s,
    ...(patch.name !== undefined ? { name: patch.name.trim().slice(0, 80) || s.name } : {}),
    ...(patch.tags ? { tags: [...new Set(patch.tags.map((t) => t.trim()).filter(Boolean))].slice(0, 20) } : {}),
    material, lab: hexToLab(material.color),
    description: patch.description !== undefined ? patch.description.slice(0, 500) : edited ? s.description : describeMaterial(material),
    ...(edited ? { descriptionEdited: true } : {}),
    updatedAt: now
  }
  const next = store.slice(); next[i] = swatch
  return { store: next, swatch, event: eventOf('edit', swatch, {}, now) }
}

/**
 * Gợi ý mẫu cho một vai trò thành phần / loại sản phẩm: dùng cho vai trò đó nhiều thì lên trước,
 * rồi tới loại sản phẩm, tổng số lần dùng và mới dùng gần đây.
 */
export function suggestSwatches(store: Swatch[], ctx: { role?: string; modelSkill?: string; now?: string } = {}, limit = 8): Swatch[] {
  const now = Date.parse(ctx.now ?? new Date().toISOString())
  const score = (s: Swatch) => {
    const days = Math.max(0, (now - Date.parse(s.updatedAt)) / 864e5)
    return (ctx.role ? (s.roles[ctx.role] ?? 0) * 5 : 0) + (ctx.modelSkill ? (s.modelSkills[ctx.modelSkill] ?? 0) * 2 : 0) + Math.log2(1 + s.uses) + 2 / (1 + days / 7)
  }
  return store.slice().sort((a, b) => score(b) - score(a) || a.code.localeCompare(b.code)).slice(0, limit)
}

/** Tìm theo mã S Draw, mã hãng, tên, mô tả, thẻ (không phân biệt dấu). */
export function searchSwatches(store: Swatch[], q: string): Swatch[] {
  const f = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase()
  const k = f(q.trim())
  if (!k) return store
  return store.filter((s) => f([s.code, s.material.code ?? '', s.name, s.description, ...s.tags].join(' ')).includes(k))
}

export function isSwatch(x: unknown): x is Swatch {
  if (!x || typeof x !== 'object') return false
  const s = x as Swatch
  return typeof s.code === 'string' && /^SD-[A-Z]{2}-\d{4,}$/.test(s.code) && typeof s.name === 'string' && typeof s.description === 'string' &&
    isMaterial3(s.material) && Array.isArray(s.lab) && s.lab.length === 3 && Array.isArray(s.tags) && typeof s.uses === 'number' &&
    !!s.roles && typeof s.roles === 'object' && !!s.modelSkills && typeof s.modelSkills === 'object' && typeof s.createdAt === 'string' && typeof s.updatedAt === 'string'
}
