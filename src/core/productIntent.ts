/**
 * Luồng C "từ lời nói": hiểu câu kiểu "tủ áo 3 cánh rộng 1m6 màu óc chó" mà không cần model ngôn ngữ
 * (chạy được khi ngoại tuyến), ra loại, cỡ, số cánh/ngăn/đợt và màu từng bộ phận để mở luồng Tạo sản phẩm điền sẵn.
 * Không chắc loại thì trả null (không đoán bừa).
 */
import { blockDef, blockParams } from './blocks'
import { materialForColor } from './imageProduct'
import { colorCodeMaterial, findColorCode } from './colorCodes'
import { MATERIAL_LIBRARY } from './materials'
import type { Material3 } from './model3d'
import { emptyModel } from './model3d'
import { buildProduct } from './products'
import { paintRoles, productTypes, type PaintMap } from './productTypes'

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim()

/** Cách gọi khác của từng loại (bỏ dấu). Tên trong thư viện cũng được tự thêm. */
const SYNONYMS: Record<string, string[]> = {
  'tu-ao': ['tu ao', 'tu quan ao', 'tu do', 'tu treo do', 'tu canh mo', 'tu ao canh lua', 'tu lua'],
  'tu-ao-goc': ['tu ao goc', 'tu goc chu l', 'tu ao chu l'],
  'ke-sach': ['ke sach', 'gia sach', 'ke trang tri', 'ke mo'],
  'tu-ngan-keo': ['tu ngan keo', 'tu hoc keo', 'tu nhieu ngan'],
  'tu-dau-giuong': ['tu dau giuong', 'tab dau giuong', 'tap dau giuong', 'ke dau giuong'],
  'ke-tivi': ['ke tivi', 'ke tv', 'tu tivi', 'tu tv', 'ke ti vi'],
  'vach-tivi': ['vach tivi', 'vach tv', 'vach trang tri tivi', 'op tuong tivi'],
  sofa: ['sofa', 'ghe sofa', 'sopha', 'sofa vang', 'sofa goc', 'sofa chu l', 'sofa chu u'],
  'ban-tra': ['ban tra', 'ban sofa', 'ban nuoc', 'ban khach'],
  'ghe-don': ['ghe don', 'ghe thu gian', 'armchair', 'ghe banh'],
  don: ['don', 'ottoman', 'don sofa', 'gheo don'],
  'tu-trung-bay': ['tu trung bay', 'tu ruou', 'tu kinh trung bay'],
  'ban-tho': ['ban tho', 'tu tho', 'ban tho dung'],
  'ban-tho-treo': ['ban tho treo', 'trang tho', 'ban tho treo tuong'],
  giuong: ['giuong', 'giuong ngu', 'giuong doi', 'giuong don'],
  'giuong-tang': ['giuong tang', 'giuong 2 tang', 'giuong hai tang'],
  'ban-trang-diem': ['ban trang diem', 'ban phan', 'ban make up'],
  'tu-bep-duoi': ['tu bep duoi', 'tu bep', 'bep duoi', 'tu duoi'],
  'tu-bep-tren': ['tu bep tren', 'bep tren', 'tu treo bep', 'tu tren'],
  'tu-chau': ['tu chau', 'tu chau rua', 'tu bon rua'],
  'tu-goc-bep': ['tu goc bep', 'tu bep goc'],
  'tu-kich-tran': ['tu kich tran', 'tu bep kich tran', 'tu lo', 'tu tu lanh'],
  'dao-bep': ['dao bep', 'ban dao'],
  'quay-bar': ['quay bar', 'ban bar'],
  'ghe-bar': ['ghe bar', 'ghe quay bar', 'ghe quay'],
  'bep-tron-bo': ['bo bep', 'bep chu l', 'bep chu u', 'bep chu i', 'tron bo bep', 'bep tron bo'],
  'ban-an': ['ban an', 'ban com', 'ban an tron'],
  'ghe-an': ['ghe an', 'ghe ban an', 'ghe com'],
  'ban-lam-viec': ['ban lam viec', 'ban hoc', 'ban may tinh', 'ban van phong'],
  'ban-chu-l': ['ban chu l', 'ban lam viec chu l', 'ban goc'],
  'hoc-di-dong': ['hoc di dong', 'hoc tu di dong', 'hoc ban'],
  'tu-ho-so': ['tu ho so', 'tu tai lieu'],
  'tu-lavabo': ['tu lavabo', 'tu chau lavabo', 'tu phong tam'],
  'tu-guong': ['tu guong', 'tu guong phong tam', 'guong tu'],
  'tu-giay': ['tu giay', 'tu de giay', 'ke giay', 'ke de giay'],
  'ke-treo': ['ke treo', 'ke treo tuong', 'ke tuong'],
  'vach-lam': ['vach lam', 'vach ngan', 'lam go', 'vach ngan lam'],
  'cau-thang': ['cau thang']
}

/** Từ chỉ vật liệu có sẵn (bỏ dấu) → id vật liệu. Từ dài xét trước. */
const MATERIAL_WORDS: [RegExp, string][] = [
  [/go oc cho|oc cho|walnut/, 'm-go-oc-cho'], [/laminate( van)? soi/, 'm-laminate-soi'], [/go soi|van soi|\bsoi\b|\boak\b/, 'm-go-soi'],
  [/go gu|\bgu do\b|\bgu\b/, 'm-go-gu'], [/xoan dao/, 'm-go-xoan-dao'], [/acrylic/, 'm-acrylic-trang'], [/picomat|nhua/, 'm-picomat'],
  [/chong am|loi xanh/, 'm-mdf-chong-am'], [/son (pu )?bong|trang bong|bong guong/, 'm-son-bong'], [/thach anh|quartz/, 'm-da-thach-anh'],
  [/kim sa/, 'm-da-kim-sa'], [/granite|da den/, 'm-da-den'], [/marble|cam thach|da trang/, 'm-da-marble'], [/kinh mo/, 'm-kinh'], [/kinh( trong)?\b/, 'm-kinh-trong'],
  [/inox/, 'm-inox'], [/dong thau|ma dong|\bvang dong\b/, 'm-dong'], [/sat son|son tinh dien|\bsat\b/, 'm-son-den'], [/may tre|\bmay\b|\btre\b/, 'm-may-tre'],
  [/nhung/, 'm-vai-nhung'], [/da bo|da that/, 'm-da-bo'], [/da pu|simili|gia da/, 'm-da-pu'], [/vai ni|\bni\b/, 'm-vai-ni'], [/vai bo|vai be|vai linen/, 'm-vai-be'],
  [/guong/, 'm-guong'], [/\bsu\b/, 'm-su-trang'], [/be tong/, 'm-be-tong'], [/xam/, 'm-mdf-xam'], [/\bden\b/, 'm-son-den'], [/trang/, 'm-go-trang']
]

/** Tên màu không phải vật liệu có sẵn → mã màu, rồi khớp vật liệu gần nhất theo ΔE. */
const COLOR_WORDS: [RegExp, string][] = [
  [/xanh navy|xanh than|xanh dam/, '#24395c'], [/xanh duong|xanh da troi|xanh nuoc bien/, '#2e6f9e'], [/xanh reu|xanh oliu/, '#5b6447'],
  [/xanh la|xanh cay/, '#4f7d4a'], [/xanh ngoc|xanh mint/, '#7fbfae'], [/hong pastel|hong nhat/, '#e8c3c3'], [/\bhong\b/, '#d98c97'],
  [/do do|do ruou/, '#6e1f2a'], [/\bdo\b/, '#b23a3a'], [/vang mu|vang dat/, '#c8973a'], [/\bvang\b/, '#e3c25a'], [/\bcam\b/, '#d9773a'],
  [/\bkem\b|trang kem|\bivory\b/, '#ece3cf'], [/\bbe\b|\bbeige\b/, '#d8c7a8'], [/nau dam|nau socola/, '#4b3326'], [/\bnau\b/, '#7a5236'], [/\btim\b/, '#6d4c7d'],
  [/ghi|xam dam/, '#5f6368'], [/xam nhat|xam tro/, '#b9bcbf']
]

/** Từ chỉ bộ phận (bỏ dấu) → vai trò. */
const PART_WORDS: [RegExp, string[]][] = [
  [/canh|cua tu|mat canh/, ['canh']], [/mat ngan keo|ngan keo/, ['ngan-keo']], [/than|khung tu|hop tu|vo tu/, ['hong', 'than', 'ke']],
  [/mat ban/, ['mat-ban']], [/mat da/, ['mat-da']], [/tay nam/, ['tay-nam']], [/\bchan\b/, ['chan', 'chan-de']],
  [/nem|dem|boc/, ['nem', 'tua-lung', 'mat-ngoi']], [/khung/, ['khung']], [/dau giuong/, ['dau-giuong']]
]

/** Vai trò không nhận màu chung ("tủ màu óc chó" không đổi tay nắm, thanh treo, kính). */
const NO_GLOBAL = new Set(['tay-nam', 'thanh-treo', 'kinh', 'chan-de', 'vach-hau', 'guong', 'chau', 'thiet-bi'])

export interface ProductRequest {
  block: string
  label: string
  /** Tên cỡ có sẵn khớp nhất (nếu có) */
  preset?: string
  params: Record<string, number>
  /** Vật liệu theo vai trò: id có sẵn hoặc vật liệu riêng (màu không có sẵn) */
  paints: PaintMap
  /** Những gì đã hiểu, để nhắc lại cho người dùng */
  understood: string[]
}

/** Đọc số kiểu "1m6", "1,6m", "160cm", "1600", "1600mm" trong đoạn đã bỏ dấu. Trả về mm. */
function mmOf(s: string): number | undefined {
  const m = /^(\d+(?:[.,]\d+)?)\s*(m(?!m)|mm|cm|met)?(\d{1,2})?/.exec(s.trim())
  if (!m) return undefined
  const n = Number(m[1]!.replace(',', '.'))
  if (!Number.isFinite(n)) return undefined
  let mm: number
  if (m[2] === 'm' || m[2] === 'met') mm = n * 1000 + (m[3] ? Number(m[3].padEnd(2, '0')) * 10 : 0)
  else if (m[2] === 'cm') mm = n * 10
  else if (m[2] === 'mm' || n >= 100) mm = n
  else if (n > 0 && n <= 5) mm = n * 1000 // "rộng 2" hiểu là 2 m
  else return undefined
  return mm >= 100 && mm <= 20000 ? Math.round(mm) : undefined
}

const NUM = String.raw`(\d+(?:[.,]\d+)?\s*(?:m(?!m)\d{0,2}|mm|cm|met)?)`
const LABEL_KEYS: [RegExp, string][] = [
  [new RegExp(String.raw`(?:rong|ngang|be ngang|chieu rong|kho)\s*:?\s*${NUM}`), 'width'],
  [new RegExp(String.raw`(?:sau|chieu sau)\s*:?\s*${NUM}`), 'depth'],
  [new RegExp(String.raw`(?:cao|chieu cao)\s*:?\s*${NUM}`), 'height'],
  [new RegExp(String.raw`(?:dai|chieu dai)\s*:?\s*${NUM}`), 'length']
]
const WORD_NUM: Record<string, number> = { mot: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, sau: 6, bay: 7, tam: 8 }
const COUNT_RE: [RegExp, string][] = [
  [/(\d+|mot|hai|ba|bon|nam|sau) (?:canh|cua)\b/, 'doors'], [/(\d+|mot|hai|ba|bon|nam|sau) (?:ngan keo|ngan|hoc keo)\b/, 'drawers'],
  [/(\d+|mot|hai|ba|bon|nam|sau) (?:dot|tang|kem)\b/, 'shelves'], [/(\d+|mot|hai|ba|bon|nam) (?:cho( ngoi)?|nguoi ngoi)\b/, 'seats']
]
const countOf = (v: string) => (/^\d+$/.test(v) ? Number(v) : WORD_NUM[v])

/** Loại sản phẩm nhắc trong câu: cụm dài nhất khớp. */
export function findProductType(text: string): { block: string; label: string; at: number; len: number } | null {
  const f = ` ${fold(text)} `
  let best: { block: string; label: string; at: number; len: number } | null = null
  for (const t of productTypes()) {
    const names = new Set([...(SYNONYMS[t.block] ?? []), ...fold(t.label).split(/,\s*/).map((x) => x.trim()).filter((x) => x.length > 2)])
    for (const n of names) {
      const at = f.indexOf(` ${n} `) >= 0 ? f.indexOf(` ${n} `) : f.indexOf(` ${n}`)
      if (at < 0) continue
      // "tu" một mình quá chung: chỉ nhận cụm từ hai từ trở lên, trừ tên riêng như sofa, giuong, don
      if (!n.includes(' ') && !['sofa', 'sopha', 'giuong', 'don', 'ottoman', 'armchair'].includes(n)) continue
      if (!best || n.length > best.len) best = { block: t.block, label: t.label, at, len: n.length }
    }
  }
  return best
}

function materialFrom(seg: string, role?: string): string | Material3 | undefined {
  // Mã sơn RAL: "ral 9010", "ral9016"
  const ral = /\bral ?(\d{4})\b/.exec(seg)
  if (ral) { const c = findColorCode(`RAL ${ral[1]}`); if (c) return colorCodeMaterial(c, MATERIAL_LIBRARY.find((m) => m.id === 'm-son-bong' && /bong/.test(seg)) ?? MATERIAL_LIBRARY.find((m) => m.id === 'm-go-trang')) }
  for (const [re, id] of MATERIAL_WORDS) if (re.test(seg)) {
    // "trắng" cho cánh tủ hợp sơn PU hoặc acrylic hơn gỗ sơn trắng chỉ khi có "bóng"
    return id
  }
  for (const [re, hex] of COLOR_WORDS) if (re.test(seg)) return materialForColor(hex, role ? { role } : {}).material
  return undefined
}

/**
 * Hiểu câu yêu cầu sản phẩm. Không thấy loại nào thì trả null.
 * Kích thước có nhãn (rộng, sâu, cao, dài) lấy theo nhãn; số không nhãn lấy theo thứ tự rộng, sâu, cao
 * (giường: rộng, dài). Màu "màu óc chó" đổ cho các bộ phận chính; "cánh trắng thân óc chó" đổ theo bộ phận.
 */
export function parseProductRequest(text: string): ProductRequest | null {
  const type = findProductType(text)
  if (!type) return null
  const def = blockDef(type.block)!
  const f = fold(text)
  const keys = new Set(def.params.map((p) => p.key))
  const understood: string[] = [type.label]
  const raw: Record<string, number> = {}
  let rest = f
  for (const [re, key] of LABEL_KEYS) {
    const m = re.exec(rest)
    const v = m ? mmOf(m[1]!) : undefined
    if (m && v) {
      const k = key === 'length' && !keys.has('length') ? 'width' : key === 'height' && !keys.has('height') ? (keys.has('headboard') ? 'headboard' : keys.has('seatHeight') ? 'seatHeight' : '') : key
      if (k && keys.has(k)) raw[k] = v
      rest = rest.replace(m[0], ' ')
    }
  }
  for (const [re, key] of COUNT_RE) {
    const m = re.exec(rest)
    if (m && keys.has(key)) { const n = countOf(m[1]!); if (n) raw[key] = n }
    if (m) rest = rest.replace(m[0], ' ')
  }
  // Số không nhãn (bỏ phần đã đọc và mã màu): "giường 1m6x2m", "tủ áo 1m8"
  const loose: number[] = []
  for (const m of rest.matchAll(/(\d+(?:[.,]\d+)?\s*(?:m(?!m)\d{0,2}|mm|cm)?)/g)) { const v = mmOf(m[1]!); if (v) loose.push(v) }
  const order = type.block.startsWith('giuong') ? ['width', 'length', 'height'] : ['width', 'depth', 'height']
  for (const k of order) { if (!loose.length) break; if (keys.has(k) && raw[k] === undefined) raw[k] = loose.shift()! }

  // Cỡ có sẵn khớp: cùng số cánh/ngăn và gần rộng nhất; không có gì thì cỡ phổ biến
  const presets = def.presets ?? []
  const counts = ['doors', 'drawers', 'shelves', 'seats'].filter((k) => raw[k] !== undefined)
  const fits = presets.filter((p) => counts.every((k) => p.params[k] === undefined || p.params[k] === raw[k]))
  const pick = (fits.length ? fits : presets).slice().sort((a, b) => Math.abs((a.params['width'] ?? 0) - (raw['width'] ?? a.params['width'] ?? 0)) - Math.abs((b.params['width'] ?? 0) - (raw['width'] ?? b.params['width'] ?? 0)))[0]
  const params = blockParams(def, { ...(pick?.params ?? {}), ...raw })
  const preset = pick && Object.entries(pick.params).every(([k, v]) => params[k] === v) ? pick.name : undefined
  for (const [k, label] of [['doors', 'cánh'], ['drawers', 'ngăn kéo'], ['shelves', 'đợt'], ['seats', 'chỗ']] as const) if (raw[k] !== undefined) understood.push(`${raw[k]} ${label}`)
  for (const p of def.params) if (raw[p.key] !== undefined && p.step !== 1 && !p.options) understood.push(`${p.label.toLowerCase()} ${params[p.key]} mm${params[p.key] !== raw[p.key] ? ` (đã đưa về khoảng ${p.min}–${p.max})` : ''}`)
  if (preset && !Object.keys(raw).some((k) => ['width', 'height', 'depth', 'length'].includes(k))) understood.push(`cỡ ${preset}`)

  // Màu theo bộ phận
  const built = buildProduct(emptyModel(), type.block, params)
  const roles = paintRoles(built.model, built.groupIds).map((r) => r.role)
  const paints: PaintMap = {}
  const colorText = f.slice(type.at + type.len)
  const marks: { at: number; roles: string[] }[] = []
  for (const [re, rs] of PART_WORDS) {
    for (const m of colorText.matchAll(new RegExp(re.source, 'g'))) {
      // "3 cánh" là số cánh, không phải chỉ màu cánh
      if (/\d\s*$|(mot|hai|ba|bon|nam|sau)\s$/.test(colorText.slice(0, m.index))) continue
      if (!marks.some((x) => m.index! >= x.at && m.index! < x.at + 3)) marks.push({ at: m.index!, roles: rs.filter((r) => roles.includes(r)) })
    }
  }
  marks.sort((a, b) => a.at - b.at)
  for (let i = 0; i < marks.length; i++) {
    const seg = colorText.slice(marks[i]!.at, marks[i + 1]?.at ?? colorText.length)
    const head = seg.replace(/^\S+\s?/, '')
    for (const r of marks[i]!.roles) { const m = materialFrom(head, r); if (m) paints[r] = m }
  }
  // Màu chung: "màu óc chó", hoặc vật liệu nhắc mà không gắn bộ phận
  const globalSeg = marks.length ? colorText.slice(0, marks[0]!.at) : colorText
  const g = /mau\s+([a-z ]+)/.exec(globalSeg)?.[1] ?? globalSeg
  for (const r of roles) {
    if (paints[r] || NO_GLOBAL.has(r)) continue
    const m = materialFrom(g, r)
    if (m) paints[r] = m
  }
  const names = [...new Set(Object.values(paints).map((m) => (typeof m === 'string' ? MATERIAL_LIBRARY.find((x) => x.id === m)?.name ?? m : m.name)))]
  if (names.length) understood.push(`màu ${names.join(', ').toLowerCase()}`)
  return { block: type.block, label: type.label, ...(preset ? { preset } : {}), params, paints, understood }
}

/** Câu có vẻ là yêu cầu làm một món (để bộ hiểu lệnh cục bộ mở luồng Tạo sản phẩm). */
export function looksLikeProductRequest(text: string): boolean {
  const f = fold(text)
  if (!findProductType(text)) return false
  // "thêm ..." là thêm vào mô hình 3D đang mở (lệnh cũ add_furniture)
  if (/^them\b|mo hinh|\b3d\b|vao phong|ban ve phong/.test(f)) return false
  return /^(tao|lam|ve|dung|thiet ke|toi muon|minh muon|em muon|anh muon|can|cho (toi|minh|em)|dong|dat|bao gia)\b/.test(f) || /\d|mau |canh|ngan|go |trang|den|xam/.test(f)
}
