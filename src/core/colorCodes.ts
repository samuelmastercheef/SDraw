/**
 * Kho mã màu: tra mã màu thật (RAL Classic, RAL Design có sẵn trong lõi; mã hãng như melamine An Cường,
 * sơn Jotun, Dulux nạp thêm từ bảng CSV của người dùng), tìm theo mã hoặc tên, tìm mã gần nhất theo ΔE,
 * và biến mã thành vật liệu (giữ vân, độ bóng của vật liệu nền) để đổ cho bộ phận.
 *
 * Mã hãng Việt Nam chưa đưa vào lõi: hãng không công bố mã màu số (chỉ ảnh tấm mẫu có bản quyền,
 * bảng màu cần tài khoản). Người dùng có catalogue thì nạp CSV: mã, tên, mã màu #rrggbb, (vân), (hãng).
 */
import { RAL_CLASSIC_RAW, RAL_DESIGN_RAW } from './data/ralColors'
import { MATERIAL_LIBRARY } from './materials'
import type { Material3, MaterialPattern } from './model3d'
import { deltaE, hexToLab, hueName } from './swatches'

type Lab = [number, number, number]

export interface ColorCode {
  /** Hệ mã hoặc hãng: "RAL", "RAL Design", "An Cường", "Jotun"... */
  system: string
  /** Mã như ghi trên tấm mẫu: "9010", "010 40 10", "MS 256 SH" */
  code: string
  name: string
  /** #rrggbb gần đúng trên màn hình */
  hex: string
  /** Nhóm màu (RAL Classic) hoặc dòng sản phẩm */
  group?: string
  /** Vân bề mặt nếu là tấm phủ (wood, marble...), mặc định trơn */
  pattern?: MaterialPattern
  lab: Lab
}

const PATTERNS: MaterialPattern[] = ['plain', 'wood', 'marble', 'tile', 'brick', 'concrete', 'fabric', 'metal']
const GROUP_VN: Record<string, string> = {
  'yellow and beige': 'vàng, be', orange: 'cam', red: 'đỏ', violet: 'tím', blue: 'xanh dương', green: 'xanh lá', grey: 'xám', brown: 'nâu', 'white and black': 'trắng, đen'
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim()
const squash = (s: string) => fold(s).replace(/[^a-z0-9]/g, '')

function parseRaw(raw: string, system: string): ColorCode[] {
  return raw.split('\n').filter(Boolean).map((line) => {
    const [code, name, hex, group] = line.split('|') as [string, string, string, string?]
    return { system, code, name, hex: `#${hex}`, ...(group ? { group: GROUP_VN[group] ?? group } : {}), lab: hexToLab(`#${hex}`) }
  })
}

let ral: ColorCode[] | null = null
/** RAL Classic (215 màu) và RAL Design System+ (1822 màu), dựng một lần khi cần. */
export function builtinCodes(): ColorCode[] {
  if (!ral) ral = [...parseRaw(RAL_CLASSIC_RAW, 'RAL'), ...parseRaw(RAL_DESIGN_RAW, 'RAL Design')]
  return ral
}

/** Nhãn đầy đủ để ghi vào bảng vật liệu: "RAL 9010", "RAL 010 40 10", "An Cường MS 256 SH". */
export const codeLabel = (c: Pick<ColorCode, 'system' | 'code'>): string => `${c.system === 'RAL Design' ? 'RAL' : c.system} ${c.code}`

/**
 * Tìm theo mã hoặc tên: "9010", "ral 9010", "RAL9010", "pure white", "trắng", "xám", "MS 256".
 * Khớp mã trước, rồi tên (tiếng Anh, tên tông tiếng Việt, nhóm).
 */
export function searchColorCodes(q: string, list: ColorCode[] = builtinCodes(), limit = 24): ColorCode[] {
  const f = fold(q)
  if (!f) return []
  const s = squash(q)
  const scored: { c: ColorCode; score: number }[] = []
  for (const c of list) {
    const full = squash(`${c.system}${c.code}`), code = squash(c.code)
    let score = 0
    if (s === code || s === full) score = 100
    else if (code.startsWith(s) || full.startsWith(s)) score = 80 - (code.length - s.length)
    else if (s.length >= 3 && (code.includes(s) || full.includes(s))) score = 50
    else {
      const words = `${fold(c.name)} ${hueName(c.lab)} ${fold(c.group ?? '')} ${fold(c.system)}`
      const parts = f.split(' ')
      if (parts.every((p) => words.includes(p))) score = 30 + (c.system === 'RAL' ? 5 : 0)
    }
    if (score) scored.push({ c, score })
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.c)
}

/** Mã gần màu này nhất theo ΔE (CIE76), gần nhất trước. */
export function nearestColorCodes(hex: string, list: ColorCode[] = builtinCodes(), limit = 5): (ColorCode & { dE: number })[] {
  const lab = hexToLab(hex)
  return list.map((c) => ({ ...c, dE: Math.round(deltaE(lab, c.lab) * 10) / 10 })).sort((a, b) => a.dE - b.dE).slice(0, limit)
}

/** Tìm đúng một mã: "RAL 9010", "9010", "An Cường MS 256 SH". */
export function findColorCode(q: string, list: ColorCode[] = builtinCodes()): ColorCode | undefined {
  const s = squash(q)
  if (!s) return undefined
  return list.find((c) => squash(`${codeLabel(c)}`) === s || squash(`${c.system}${c.code}`) === s) ?? list.find((c) => squash(c.code) === s)
}

/**
 * Vật liệu mang đúng mã màu: màu nền theo mã, vân và độ bóng theo vật liệu nền (mặc định sơn trơn mờ,
 * mã có vân thì lấy vật liệu cùng vân trong thư viện). Mã ghi ở material.code để vào bảng vật liệu và báo giá.
 */
export function colorCodeMaterial(c: ColorCode, base?: Material3): Material3 {
  const pat = c.pattern ?? base?.pattern ?? 'plain'
  const near = base ?? MATERIAL_LIBRARY.find((m) => m.pattern === pat && m.id !== 'm-kinh' && m.id !== 'm-kinh-trong' && m.id !== 'm-guong') ?? MATERIAL_LIBRARY.find((m) => m.id === 'm-go-trang')!
  const { texture: _t, normalMap: _n, roughnessMap: _r, credit: _c, transmission: _tr, ior: _i, ...rest } = near
  const label = codeLabel(c)
  return { ...rest, pattern: pat, id: `m-ma-${squash(label)}`, name: `${label} ${c.name}`, color: c.hex.toLowerCase(), code: label }
}

// ---------- Bảng mã hãng nạp từ CSV ----------

/**
 * Đọc bảng mã hãng (CSV hoặc dán từ Excel, phân cách bằng dấu phẩy, chấm phẩy hoặc tab).
 * Cột: mã, tên, mã màu (#rrggbb hoặc r,g,b trong ngoặc kép), vân (tuỳ chọn: go, da, van, tron...), hãng (tuỳ chọn).
 * Dòng tiêu đề và dòng sai bị bỏ qua, trả về số dòng bỏ.
 */
export function parseColorTable(text: string, defaultSystem: string): { codes: ColorCode[]; skipped: number } {
  const codes: ColorCode[] = []
  let skipped = 0
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  for (const line of lines) {
    const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ','
    const cells = splitCsv(line, sep).map((x) => x.trim())
    const [code, name, color, pat, brand] = cells
    const hex = toHex(color ?? '')
    if (!code || !hex) { skipped++; continue }
    codes.push({ system: (brand || defaultSystem).slice(0, 40), code: code.slice(0, 40), name: (name || code).slice(0, 80), hex, ...(patternOf(pat) ? { pattern: patternOf(pat)! } : {}), lab: hexToLab(hex) })
  }
  return { codes, skipped }
}

function splitCsv(line: string, sep: string): string[] {
  const out: string[] = []
  let cur = '', q = false
  for (const ch of line) {
    if (ch === '"') { q = !q; continue }
    if (ch === sep && !q) { out.push(cur); cur = ''; continue }
    cur += ch
  }
  out.push(cur)
  return out
}

function toHex(v: string): string | undefined {
  const t = v.trim()
  if (/^#?[0-9a-fA-F]{6}$/.test(t)) return `#${t.replace('#', '').toLowerCase()}`
  const m = /^(?:rgb\()?\s*(\d{1,3})\s*[,\s-]\s*(\d{1,3})\s*[,\s-]\s*(\d{1,3})\s*\)?$/.exec(t)
  if (m && [m[1], m[2], m[3]].every((x) => Number(x) <= 255)) return `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`
  return undefined
}

function patternOf(v: string | undefined): MaterialPattern | undefined {
  const f = fold(v ?? '')
  if (!f) return undefined
  if ((PATTERNS as string[]).includes(f)) return f as MaterialPattern
  if (/go|wood|van go/.test(f)) return 'wood'
  if (/da|marble|stone|van da/.test(f)) return 'marble'
  if (/vai|fabric/.test(f)) return 'fabric'
  if (/kim loai|metal|inox/.test(f)) return 'metal'
  if (/be tong|concrete|xi mang/.test(f)) return 'concrete'
  if (/tron|plain|solid|don sac/.test(f)) return 'plain'
  return undefined
}

/** Kiểm tra dữ liệu bảng mã đã lưu (đọc lại từ máy). */
export function asColorCodes(v: unknown): ColorCode[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((x) => {
    if (!x || typeof x !== 'object') return []
    const o = x as Record<string, unknown>
    const hex = typeof o['hex'] === 'string' ? toHex(o['hex']) : undefined
    if (typeof o['code'] !== 'string' || typeof o['system'] !== 'string' || !hex) return []
    const pattern = typeof o['pattern'] === 'string' ? patternOf(o['pattern']) : undefined
    return [{ system: o['system'].slice(0, 40), code: o['code'].slice(0, 40), name: typeof o['name'] === 'string' ? o['name'].slice(0, 80) : o['code'], hex, ...(typeof o['group'] === 'string' ? { group: o['group'] } : {}), ...(pattern ? { pattern } : {}), lab: hexToLab(hex) }]
  })
}
