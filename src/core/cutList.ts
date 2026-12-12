/**
 * Bảng cắt ván cho xưởng: từ mô hình (sản phẩm dựng bằng block có vai trò từng tấm) ra
 * - danh sách tấm cần cắt theo vật liệu và độ dày: kích thước tinh, số lượng, cạnh dán chỉ, chiều vân;
 * - sơ đồ xếp tấm trên ván khổ chuẩn (1220 × 2440) có trừ mạch cưa và lề xén, tỉ lệ hao hụt;
 * - tổng mét chỉ dán cạnh theo vật liệu.
 * Kính, gương, đá cắt ở xưởng riêng nên tách thành danh sách đặt cắt, không xếp chung lên ván gỗ.
 */
import { faceList, faceLoops, type Model3 } from './model3d'
import { partSkill } from './partSkills'

export interface CutOptions {
  /** Khổ ván, mm (mặc định 2440 × 1220) */
  sheetL?: number
  sheetW?: number
  /** Mạch cưa, mm (mặc định 4) */
  kerf?: number
  /** Lề xén mép ván mỗi cạnh, mm (mặc định 10) */
  trim?: number
  /** Chỉ cắt các nhóm này (một sản phẩm); bỏ trống là cả mô hình */
  groupIds?: string[]
}

/** Cạnh dán chỉ: L1, L2 là hai cạnh dài; W1, W2 là hai cạnh ngắn. */
export interface Edges { L1: boolean; L2: boolean; W1: boolean; W2: boolean }

export interface CutPiece {
  /** Số hiệu chi tiết, ghi lên tấm khi cắt: A1, A2... (chữ theo vật liệu) */
  id: string
  name: string
  role?: string
  material: string
  code?: string
  /** Dài (theo vân) × Rộng × Dày, mm */
  L: number
  W: number
  T: number
  qty: number
  edges: Edges
  /** Có vân thì không xoay khi xếp (vân chạy theo chiều dài) */
  grain: boolean
  /** Lớn hơn khổ ván: cần ván khổ lớn hoặc ghép */
  oversize?: boolean
}

export interface Placement { pieceId: string; x: number; y: number; w: number; h: number; rotated: boolean }
export interface CutSheet { placements: Placement[]; usedArea: number }

export interface CutGroup {
  /** Chữ đầu số hiệu chi tiết */
  letter: string
  material: string
  code?: string
  color?: string
  T: number
  pieces: CutPiece[]
  sheets: CutSheet[]
  /** Hao hụt so với diện tích ván dùng, % */
  waste: number
  /** Tổng chỉ dán cạnh, m (đã cộng 10% hao hụt) */
  edgeM: number
}

export interface CutPlan {
  groups: CutGroup[]
  /** Kính, gương, đá: đặt cắt riêng */
  outsource: CutPiece[]
  sheetL: number
  sheetW: number
  kerf: number
  trim: number
  totalSheets: number
}

/** Vai trò cắt ở xưởng khác (không xếp lên ván gỗ). */
const OUTSOURCE = new Set(['kinh', 'guong', 'mat-da'])
/** Chi tiết dày tới mức này coi là tấm ván. */
const PANEL_MAX_T = 40

/** Dán cạnh theo vai trò: cánh, mặt ngăn kéo, mặt bàn dán 4 cạnh; hông, đợt, nóc, đáy dán cạnh trước; hậu không dán. */
export function edgesFor(role: string | undefined): Edges {
  switch (role) {
    case 'canh': case 'ngan-keo': case 'mat-ban': case 'mat-ngoi': case 'dau-giuong': return { L1: true, L2: true, W1: true, W2: true }
    case 'vach-hau': case 'thiet-bi': return { L1: false, L2: false, W1: false, W2: false }
    case 'chan-de': return { L1: true, L2: false, W1: false, W2: false }
    default: return { L1: true, L2: false, W1: false, W2: false }
  }
}
export const edgeText = (e: Edges): string => {
  const n = [e.L1, e.L2, e.W1, e.W2].filter(Boolean).length
  if (!n) return 'Không dán'
  if (n === 4) return '4 cạnh'
  return [e.L1 || e.L2 ? `${(e.L1 ? 1 : 0) + (e.L2 ? 1 : 0)} dài` : '', e.W1 || e.W2 ? `${(e.W1 ? 1 : 0) + (e.W2 ? 1 : 0)} ngắn` : ''].filter(Boolean).join(' + ')
}

interface RawPiece { name: string; role?: string; matKey: string; material: string; code?: string; color?: string; pattern?: string; L: number; W: number; T: number }

function rawPieces(m: Model3, only?: Set<string>): RawPiece[] {
  const by = new Map<string, string[]>()
  for (const f of faceList(m)) if (f.group && m.groups[f.group] && (!only || only.has(f.group))) by.set(f.group, [...(by.get(f.group) ?? []), f.id])
  const out: RawPiece[] = []
  for (const [gid, faces] of by) {
    const g = m.groups[gid]!
    const sk = partSkill(g.role)
    if (!sk || sk.bom !== 'area') continue
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
    const area = new Map<string, number>()
    for (const id of faces) {
      const f = m.faces[id]!
      for (const v of faceLoops(f).flat()) { const p = m.vertices[v]!; for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, p[k]!); max[k] = Math.max(max[k]!, p[k]!) } }
      const key = f.material ?? (f.color ? `#${f.color}` : 'none')
      area.set(key, (area.get(key) ?? 0) + 1)
    }
    const [L, W, T] = [0, 1, 2].map((k) => Math.round(max[k]! - min[k]!)).sort((a, b) => b - a) as [number, number, number]
    if (T > PANEL_MAX_T && !OUTSOURCE.has(g.role ?? '')) continue // nệm, khối đặc: không phải tấm cắt
    const matKey = [...area.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'none'
    const mat = m.materials?.[matKey]
    out.push({
      name: g.name.replace(/\s+\d+$/, '').replace(/^.*?:\s*/, '') || g.name, ...(g.role ? { role: g.role } : {}), matKey,
      material: mat?.name ?? (matKey.startsWith('#') ? `Màu ${matKey.slice(1)}` : 'Chưa gán vật liệu'),
      ...(mat?.code ? { code: mat.code } : {}), ...(mat?.color ? { color: mat.color } : {}), ...(mat?.pattern ? { pattern: mat.pattern } : {}), L, W, T
    })
  }
  return out
}

// ---------- Xếp tấm (MaxRects, chọn chỗ có cạnh ngắn dư ít nhất) ----------

interface Rect { x: number; y: number; w: number; h: number }

class Bin {
  free: Rect[]
  placed: Placement[] = []
  constructor(readonly W: number, readonly H: number) { this.free = [{ x: 0, y: 0, w: W, h: H }] }
  find(w: number, h: number, canRotate: boolean): { x: number; y: number; rot: boolean; score: number } | null {
    let best: { x: number; y: number; rot: boolean; score: number } | null = null
    for (const r of this.free) {
      for (const [ww, hh, rot] of canRotate ? [[w, h, false], [h, w, true]] as const : [[w, h, false]] as const) {
        if (ww <= r.w && hh <= r.h) {
          const score = Math.min(r.w - ww, r.h - hh) * 1e6 + Math.max(r.w - ww, r.h - hh)
          if (!best || score < best.score) best = { x: r.x, y: r.y, rot, score }
        }
      }
    }
    return best
  }
  place(p: Rect): void {
    const next: Rect[] = []
    for (const r of this.free) {
      if (p.x >= r.x + r.w || p.x + p.w <= r.x || p.y >= r.y + r.h || p.y + p.h <= r.y) { next.push(r); continue }
      if (p.x > r.x) next.push({ x: r.x, y: r.y, w: p.x - r.x, h: r.h })
      if (p.x + p.w < r.x + r.w) next.push({ x: p.x + p.w, y: r.y, w: r.x + r.w - p.x - p.w, h: r.h })
      if (p.y > r.y) next.push({ x: r.x, y: r.y, w: r.w, h: p.y - r.y })
      if (p.y + p.h < r.y + r.h) next.push({ x: r.x, y: p.y + p.h, w: r.w, h: r.y + r.h - p.y - p.h })
    }
    // Bỏ ô trống nằm gọn trong ô khác
    this.free = next.filter((a, i) => a.w > 0 && a.h > 0 && !next.some((b, j) => j !== i && a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h && (j < i || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h)))
  }
}

/** Tấm có nằm gọn trong vùng dùng được của ván không (tấm trơn được xoay). */
export function fitsSheet(p: { L: number; W: number; grain: boolean }, sheetL: number, sheetW: number, trim: number): boolean {
  const uL = sheetL - 2 * trim, uW = sheetW - 2 * trim
  return (p.L <= uL && p.W <= uW) || (!p.grain && p.W <= uL && p.L <= uW)
}

/**
 * Xếp các tấm lên ván: mỗi tấm cộng mạch cưa, vùng dùng được là ván trừ lề xén.
 * Tấm có vân giữ chiều dài theo chiều dài ván; tấm trơn được xoay. Tấm to quá khổ không xếp.
 */
export function nestPieces(pieces: { id: string; L: number; W: number; grain: boolean }[], sheetL: number, sheetW: number, kerf: number, trim: number): CutSheet[] {
  const UL = sheetL - 2 * trim + kerf, UW = sheetW - 2 * trim + kerf
  const items = pieces.filter((p) => fitsSheet(p, sheetL, sheetW, trim))
    .sort((a, b) => b.L * b.W - a.L * a.W || b.L - a.L)
  const bins: Bin[] = []
  for (const p of items) {
    const w = p.L + kerf, h = p.W + kerf
    let done = false
    for (const b of bins) {
      const at = b.find(w, h, !p.grain)
      if (at) { const rw = at.rot ? h : w, rh = at.rot ? w : h; b.place({ x: at.x, y: at.y, w: rw, h: rh }); b.placed.push({ pieceId: p.id, x: at.x + trim, y: at.y + trim, w: rw - kerf, h: rh - kerf, rotated: at.rot }); done = true; break }
    }
    if (!done) {
      const b = new Bin(UL, UW)
      const at = b.find(w, h, !p.grain)
      if (!at) continue
      const rw = at.rot ? h : w, rh = at.rot ? w : h
      b.place({ x: at.x, y: at.y, w: rw, h: rh })
      b.placed.push({ pieceId: p.id, x: at.x + trim, y: at.y + trim, w: rw - kerf, h: rh - kerf, rotated: at.rot })
      bins.push(b)
    }
  }
  return bins.map((b) => ({ placements: b.placed, usedArea: b.placed.reduce((s, p) => s + p.w * p.h, 0) }))
}

/** Lập bảng cắt và sơ đồ xếp tấm cho mô hình (hoặc một sản phẩm). */
export function cutPlan(m: Model3, opts: CutOptions = {}): CutPlan {
  const sheetL = opts.sheetL ?? 2440, sheetW = opts.sheetW ?? 1220, kerf = opts.kerf ?? 4, trim = opts.trim ?? 10
  const raws = rawPieces(m, opts.groupIds ? new Set(opts.groupIds) : undefined)
  const outsourceRaw = raws.filter((r) => OUTSOURCE.has(r.role ?? '') || r.matKey === 'm-kinh' || r.matKey === 'm-kinh-trong' || r.matKey === 'm-guong')
  // Hậu tủ lớn hơn khổ ván: chia đều thành nhiều tấm ghép (nẹp hoặc đố giữa), như xưởng vẫn làm
  const uL = sheetL - 2 * trim, uW = sheetW - 2 * trim
  const wood = raws.filter((r) => !outsourceRaw.includes(r)).flatMap((r) => {
    if (r.role !== 'vach-hau' || fitsSheet({ ...r, grain: false }, sheetL, sheetW, trim)) return [r]
    const n = Math.max(Math.ceil(r.W / uW), r.L > uL ? Math.ceil(r.L / uL) : 1)
    const splitW = r.L <= uL
    return Array.from({ length: n }, () => ({ ...r, name: `${r.name} (ghép ${n} tấm)`, ...(splitW ? { W: Math.ceil(r.W / n) } : { L: Math.ceil(r.L / n) }) })).map((x) => { const [L, W] = [x.L, x.W].sort((a, b) => b - a) as [number, number]; return { ...x, L, W } })
  })
  // Nhóm theo vật liệu + độ dày, nhóm diện tích lớn trước
  const groupsBy = new Map<string, RawPiece[]>()
  for (const r of wood) groupsBy.set(`${r.matKey}|${r.T}`, [...(groupsBy.get(`${r.matKey}|${r.T}`) ?? []), r])
  const ordered = [...groupsBy.values()].sort((a, b) => b.reduce((s, r) => s + r.L * r.W, 0) - a.reduce((s, r) => s + r.L * r.W, 0))
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const groups: CutGroup[] = ordered.map((rs, gi) => {
    const letter = letters[gi] ?? `Z${gi}`
    const first = rs[0]!
    // Gộp tấm giống nhau (cùng tên, vai trò, kích thước)
    const merged = new Map<string, CutPiece>()
    for (const r of rs) {
      // Gộp theo vai trò và kích thước (hông trái, hông phải cùng cỡ là một dòng "Vách hông" SL 2)
      const key = [r.role ?? r.name, r.L, r.W].join('|')
      const cur = merged.get(key)
      if (cur) { cur.qty++; if (!cur.name.split(', ').includes(r.name)) { const names = [...cur.name.split(', '), r.name]; cur.name = /trái|phải/i.test(r.name) ? partSkill(r.role)?.label ?? names.join(', ') : names.join(', ') } continue }
      merged.set(key, { id: '', name: r.name, ...(r.role ? { role: r.role } : {}), material: r.material, ...(r.code ? { code: r.code } : {}), L: r.L, W: r.W, T: r.T, qty: 1, edges: edgesFor(r.role), grain: r.pattern === 'wood' || r.pattern === 'marble' || r.pattern === 'fabric' })
    }
    const pieces = [...merged.values()].sort((a, b) => b.L * b.W - a.L * a.W)
    pieces.forEach((p, i) => { p.id = `${letter}${i + 1}`; if (!fitsSheet(p, sheetL, sheetW, trim)) p.oversize = true })
    const flat = pieces.flatMap((p) => Array.from({ length: p.qty }, () => ({ id: p.id, L: p.L, W: p.W, grain: p.grain })))
    const sheets = nestPieces(flat, sheetL, sheetW, kerf, trim)
    const used = sheets.reduce((s, x) => s + x.usedArea, 0)
    const total = sheets.length * sheetL * sheetW
    const edgeMm = pieces.reduce((s, p) => s + p.qty * ((p.edges.L1 ? p.L : 0) + (p.edges.L2 ? p.L : 0) + (p.edges.W1 ? p.W : 0) + (p.edges.W2 ? p.W : 0)), 0)
    return {
      letter, material: first.material, ...(first.code ? { code: first.code } : {}), ...(first.color ? { color: first.color } : {}), T: first.T, pieces, sheets,
      waste: total ? Math.round((1 - used / total) * 1000) / 10 : 0, edgeM: Math.round((edgeMm * 1.1) / 100) / 10
    }
  })
  const outsource: CutPiece[] = []
  for (const r of outsourceRaw) {
    const cur = outsource.find((p) => p.name === r.name && p.L === r.L && p.W === r.W && p.material === r.material)
    if (cur) { cur.qty++; continue }
    outsource.push({ id: `K${outsource.length + 1}`, name: r.name, ...(r.role ? { role: r.role } : {}), material: r.material, ...(r.code ? { code: r.code } : {}), L: r.L, W: r.W, T: r.T, qty: 1, edges: { L1: false, L2: false, W1: false, W2: false }, grain: false })
  }
  return { groups, outsource, sheetL, sheetW, kerf, trim, totalSheets: groups.reduce((s, g) => s + g.sheets.length, 0) }
}

// ---------- Xuất ----------

const csvCell = (v: string | number | undefined) => {
  const s = v === undefined ? '' : String(v)
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const yes = (b: boolean) => (b ? 'x' : '')

/** CSV bảng cắt (UTF-8 có BOM để Excel đọc đúng tiếng Việt), theo định dạng hay dùng ở xưởng: số hiệu, tên, dài, rộng, dày, SL, dán cạnh, vân. */
export function cutPlanCsv(p: CutPlan, title = ''): string {
  const L: string[][] = []
  if (title) L.push([`Bảng cắt ván: ${title}`])
  L.push([`Khổ ván ${p.sheetL}×${p.sheetW} mm, mạch cưa ${p.kerf} mm, lề xén ${p.trim} mm. Dài là chiều vân.`])
  for (const g of p.groups) {
    L.push([])
    L.push([`${g.letter}. ${g.material}${g.code ? ` (${g.code})` : ''}, dày ${g.T} mm: ${g.sheets.length} tấm ván, hao hụt ${g.waste}%, chỉ dán cạnh ${g.edgeM} m`])
    L.push(['Số hiệu', 'Tên chi tiết', 'Dài (mm)', 'Rộng (mm)', 'Dày (mm)', 'SL', 'Dán dài 1', 'Dán dài 2', 'Dán ngắn 1', 'Dán ngắn 2', 'Theo vân', 'Ghi chú'])
    for (const x of g.pieces) L.push([x.id, x.name, String(x.L), String(x.W), String(x.T), String(x.qty), yes(x.edges.L1), yes(x.edges.L2), yes(x.edges.W1), yes(x.edges.W2), x.grain ? 'Có' : 'Xoay được', x.oversize ? 'Quá khổ ván, cần ván lớn hoặc ghép' : ''])
  }
  if (p.outsource.length) {
    L.push([])
    L.push(['Đặt cắt riêng (kính, gương, đá)'])
    L.push(['Số hiệu', 'Tên chi tiết', 'Vật liệu', 'Dài (mm)', 'Rộng (mm)', 'Dày (mm)', 'SL'])
    for (const x of p.outsource) L.push([x.id, x.name, `${x.material}${x.code ? ` (${x.code})` : ''}`, String(x.L), String(x.W), String(x.T), String(x.qty)])
  }
  return '﻿' + L.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Sơ đồ xếp tấm: mỗi ván một trang SVG khổ A4 ngang (297 × 210 mm), ghi số hiệu và kích thước từng tấm. */
export function cutSheetsSvg(p: CutPlan, title = ''): string[] {
  const pages: string[] = []
  const PW = 297, PH = 210, M = 12
  const k = Math.min((PW - 2 * M) / p.sheetL, (PH - 2 * M - 22) / p.sheetW)
  const ox = (PW - p.sheetL * k) / 2, oy = M + 14
  let n = 0
  for (const g of p.groups) {
    const fill = g.color ?? '#e9e4da'
    g.sheets.forEach((sh, si) => {
      n++
      const usePct = Math.round((sh.usedArea / (p.sheetL * p.sheetW)) * 100)
      const parts = sh.placements.map((pl) => {
        const pc = g.pieces.find((x) => x.id === pl.pieceId)!
        const x = ox + pl.x * k, y = oy + pl.y * k, w = pl.w * k, h = pl.h * k
        const fs = Math.max(1.6, Math.min(3.4, w / 9, h / 3.2))
        const dims = pl.rotated ? `${pc.W}×${pc.L}` : `${pc.L}×${pc.W}`
        return `<g><rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${fill}" fill-opacity="0.55" stroke="#1f2a33" stroke-width="0.25"/>`
          + (w > 6 && h > 4 ? `<text x="${(x + w / 2).toFixed(2)}" y="${(y + h / 2).toFixed(2)}" font-size="${fs.toFixed(2)}" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" fill="#0d1b2a"><tspan font-weight="700">${esc(pc.id)}</tspan>${h > 7 ? `<tspan x="${(x + w / 2).toFixed(2)}" dy="${(fs * 1.15).toFixed(2)}">${dims}</tspan>` : ` ${dims}`}</text>` : '')
          + (pc.grain ? `<line x1="${(x + 1).toFixed(2)}" y1="${(y + h - 1).toFixed(2)}" x2="${(x + Math.min(w - 1, 10)).toFixed(2)}" y2="${(y + h - 1).toFixed(2)}" stroke="#7a5236" stroke-width="0.25" marker-end="url(#a)"/>` : '') + '</g>'
      }).join('')
      pages.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${PW}mm" height="${PH}mm" viewBox="0 0 ${PW} ${PH}">`
        + `<defs><marker id="a" markerWidth="4" markerHeight="4" refX="3" refY="2" orient="auto"><path d="M0,0 L4,2 L0,4 z" fill="#7a5236"/></marker></defs>`
        + `<rect width="${PW}" height="${PH}" fill="#fff"/>`
        + `<text x="${M}" y="${M + 2}" font-size="5" font-family="sans-serif" font-weight="700" fill="#0d1b2a">${esc(title ? `${title} · ` : '')}Ván ${n}/${p.totalSheets}: ${esc(g.letter)}. ${esc(g.material)}${g.code ? ` (${esc(g.code)})` : ''} dày ${g.T} mm</text>`
        + `<text x="${M}" y="${M + 8}" font-size="3.2" font-family="sans-serif" fill="#4b5d6b">Tấm ${si + 1}/${g.sheets.length} của vật liệu này · khổ ${p.sheetL}×${p.sheetW} · dùng ${usePct}% · mạch cưa ${p.kerf} mm, lề ${p.trim} mm · mũi tên là chiều vân</text>`
        + `<rect x="${ox.toFixed(2)}" y="${oy.toFixed(2)}" width="${(p.sheetL * k).toFixed(2)}" height="${(p.sheetW * k).toFixed(2)}" fill="#f6f4ef" stroke="#1f2a33" stroke-width="0.4"/>`
        + parts + '</svg>')
    })
  }
  return pages
}

/** Tóm tắt cho AI và thông báo. */
export function cutPlanSummary(p: CutPlan): string {
  if (!p.groups.length && !p.outsource.length) return 'Không có tấm ván nào để cắt (món chưa có chi tiết dạng tấm)'
  const lines = p.groups.map((g) => `${g.letter}. ${g.material}${g.code ? ` (${g.code})` : ''} ${g.T} mm: ${g.pieces.reduce((s, x) => s + x.qty, 0)} tấm cắt, ${g.sheets.length} ván ${p.sheetL}×${p.sheetW}, hao hụt ${g.waste}%, chỉ dán ${g.edgeM} m${g.pieces.some((x) => x.oversize) ? ', có tấm quá khổ' : ''}`)
  if (p.outsource.length) lines.push(`Đặt cắt riêng: ${p.outsource.map((x) => `${x.qty} ${x.name.toLowerCase()} ${x.L}×${x.W}×${x.T} (${x.material})`).join('; ')}`)
  return `Tổng ${p.totalSheets} tấm ván.\n${lines.join('\n')}`
}
