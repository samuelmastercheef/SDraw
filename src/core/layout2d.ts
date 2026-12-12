/**
 * Dàn trang bản vẽ tự động: chiếu mô hình thành mặt đứng, mặt bên, mặt bằng, mặt cắt và phối cảnh trục đo,
 * tự ghi kích thước (chuỗi kích thước theo các nét chính + kích thước tổng), chọn tỉ lệ chuẩn vừa khổ giấy,
 * xếp các hình lên tờ cùng khung tên, chú thích vật liệu (MAT-01...) và bảng thống kê vật liệu.
 * Xuất SVG theo từng tờ (in PDF, chuyển ảnh PNG ở giao diện) và DXF (mm, 1:1, mỗi tờ đặt cạnh nhau).
 * Thuần, không cần giao diện: dùng chung cho màn Dựng 3D, cổng MCP và chat.
 */
import { bounds, cross, distance, dot, edgeFaces, faceList, faceNormal, faceTriangles, normalize, scale, sub, add, type Model3, type Vec3 } from './model3d'
import { dimGeometry, dimOffset, type Dim2, type P2 } from './drawing2d'
import { materialBom, type MaterialBom } from './materialBom'

// ---------- Hình chiếu ----------

export type SheetView = 'front' | 'left' | 'right' | 'back' | 'top' | 'section_a' | 'section_b' | 'iso'

export const SHEET_VIEW_LABEL: Record<SheetView, string> = {
  front: 'Mặt đứng',
  left: 'Mặt bên trái',
  right: 'Mặt bên phải',
  back: 'Mặt sau',
  top: 'Mặt bằng',
  section_a: 'Mặt cắt A-A',
  section_b: 'Mặt cắt B-B',
  iso: 'Phối cảnh'
}

export const SHEET_VIEWS = Object.keys(SHEET_VIEW_LABEL) as SheetView[]
/** Bộ hình mặc định giống bản vẽ gửi xưởng: mặt đứng, mặt bên, mặt cắt, mặt bằng, phối cảnh. */
export const DEFAULT_VIEWS: SheetView[] = ['front', 'left', 'section_a', 'top', 'section_b', 'iso']

interface Cam { dir: Vec3; u: Vec3; v: Vec3; clip?: { p: Vec3; n: Vec3 } }

function camOf(view: SheetView, b: { min: Vec3; max: Vec3 }, cut: { a?: number; b?: number }): Cam {
  const mid = (i: number) => (b.min[i]! + b.max[i]!) / 2
  switch (view) {
    case 'front': return { dir: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1] }
    case 'back': return { dir: [0, -1, 0], u: [-1, 0, 0], v: [0, 0, 1] }
    case 'right': return { dir: [-1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] }
    case 'left': return { dir: [1, 0, 0], u: [0, -1, 0], v: [0, 0, 1] }
    case 'top': return { dir: [0, 0, -1], u: [1, 0, 0], v: [0, 1, 0] }
    // A-A: mặt phẳng cắt đứng vuông góc trục X, nhìn từ trái sang (giữ phần phía sau mặt cắt)
    case 'section_a': return { dir: [1, 0, 0], u: [0, -1, 0], v: [0, 0, 1], clip: { p: [cut.a ?? mid(0), 0, 0], n: [1, 0, 0] } }
    // B-B: mặt phẳng cắt đứng vuông góc trục Y, nhìn từ trước vào (thấy đợt, vách bên trong)
    case 'section_b': return { dir: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1], clip: { p: [0, cut.b ?? mid(1), 0], n: [0, 1, 0] } }
    case 'iso': {
      // Phối cảnh trục đo nhìn từ phía trước bên trái, từ trên xuống
      const dir = normalize([1, 1, -0.85])
      const u = normalize(cross(dir, [0, 0, 1]))
      return { dir, u, v: cross(u, dir) }
    }
  }
}

export interface LSeg { a: P2; b: P2; hidden: boolean; cut?: boolean }

export interface LDrawing {
  view: SheetView
  label: string
  segments: LSeg[]
  /** Kích thước người dùng ghi trong mô hình (đã chiếu) */
  userDims: Dim2[]
  min: P2
  max: P2
}

interface Tri { a: Vec3; b: Vec3; c: Vec3; min: Vec3; max: Vec3 }

const mkTri = (a: Vec3, b: Vec3, c: Vec3): Tri => ({
  a, b, c,
  min: [Math.min(a[0], b[0], c[0]), Math.min(a[1], b[1], c[1]), Math.min(a[2], b[2], c[2])],
  max: [Math.max(a[0], b[0], c[0]), Math.max(a[1], b[1], c[1]), Math.max(a[2], b[2], c[2])]
})

/** Cắt đa giác theo mặt phẳng, giữ phần dot(x - p, n) ≥ 0 (Sutherland–Hodgman). */
function clipPoly(pts: Vec3[], p: Vec3, n: Vec3): Vec3[] {
  const out: Vec3[] = []
  for (let i = 0; i < pts.length; i++) {
    const A = pts[i]!, B = pts[(i + 1) % pts.length]!
    const da = dot(sub(A, p), n), db = dot(sub(B, p), n)
    if (da >= 0) out.push(A)
    if ((da >= 0) !== (db >= 0)) out.push(add(A, scale(sub(B, A), da / (da - db))))
  }
  return out
}

/** Lưới tam giác theo toạ độ giấy để tia nhìn (song song) chỉ thử các tam giác cùng ô. */
class TriGrid {
  private cells: Tri[][]
  private n: number
  private min: P2
  private size: P2
  constructor(private tris: Tri[], private pr: (p: Vec3) => P2) {
    const min: P2 = [Infinity, Infinity], max: P2 = [-Infinity, -Infinity]
    const boxes = tris.map((t) => {
      const ps = [pr(t.a), pr(t.b), pr(t.c)]
      const lo: P2 = [Math.min(...ps.map((q) => q[0])), Math.min(...ps.map((q) => q[1]))]
      const hi: P2 = [Math.max(...ps.map((q) => q[0])), Math.max(...ps.map((q) => q[1]))]
      for (let i = 0; i < 2; i++) { min[i] = Math.min(min[i]!, lo[i]!); max[i] = Math.max(max[i]!, hi[i]!) }
      return [lo, hi] as const
    })
    this.n = Math.max(1, Math.min(96, Math.round(Math.sqrt(tris.length / 2))))
    this.min = tris.length ? min : [0, 0]
    this.size = tris.length ? [Math.max(1e-6, (max[0] - min[0]) / this.n), Math.max(1e-6, (max[1] - min[1]) / this.n)] : [1, 1]
    this.cells = Array.from({ length: this.n * this.n }, () => [])
    boxes.forEach(([lo, hi], i) => {
      const [x0, y0] = this.cell(lo), [x1, y1] = this.cell(hi)
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) this.cells[y * this.n + x]!.push(this.tris[i]!)
    })
  }
  private cell(p: P2): [number, number] {
    const c = (i: number) => Math.max(0, Math.min(this.n - 1, Math.floor((p[i]! - this.min[i]!) / this.size[i]!)))
    return [c(0), c(1)]
  }
  /** Tia từ o theo d (về phía mắt) có chạm tam giác nào không. */
  blocked(o: Vec3, d: Vec3): boolean {
    const [x, y] = this.cell(this.pr(o))
    for (const t of this.cells[y * this.n + x]!) {
      if (!slab(o, d, t.min, t.max)) continue
      const e1 = sub(t.b, t.a), e2 = sub(t.c, t.a)
      const p = cross(d, e2)
      const det = dot(e1, p)
      if (Math.abs(det) < 1e-9) continue
      const inv = 1 / det
      const s = sub(o, t.a)
      const u = dot(s, p) * inv
      if (u < 1e-6 || u > 1 - 1e-6) continue
      const q = cross(s, e1)
      const v = dot(d, q) * inv
      if (v < 1e-6 || u + v > 1 - 1e-6) continue
      if (dot(e2, q) * inv > 0.01) return true
    }
    return false
  }
}

function slab(o: Vec3, d: Vec3, lo: Vec3, hi: Vec3): boolean {
  let t0 = 0, t1 = Infinity
  for (let i = 0; i < 3; i++) {
    const a = lo[i]! - 0.01, b = hi[i]! + 0.01
    if (Math.abs(d[i]!) < 1e-12) { if (o[i]! < a || o[i]! > b) return false; continue }
    const ta = (a - o[i]!) / d[i]!, tb = (b - o[i]!) / d[i]!
    t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb))
    if (t1 < t0) return false
  }
  return true
}

/** Bỏ đoạn nằm gọn trên đoạn khác cùng đường thẳng (nét cắt, nét thấy thắng nét khuất). */
function dropCovered(segs: LSeg[]): LSeg[] {
  const len = (s: LSeg) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])
  const rank = (s: LSeg) => (s.cut ? 0 : s.hidden ? 2 : 1)
  const order = [...segs].sort((x, y) => rank(x) - rank(y) || len(y) - len(x))
  const keep: LSeg[] = []
  const on = (s: LSeg, p: P2) => {
    const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], l = Math.hypot(dx, dy)
    if (l < 1e-9) return false
    const t = ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / (l * l)
    return Math.abs((p[0] - s.a[0]) * dy - (p[1] - s.a[1]) * dx) / l < 0.5 && t > -1e-6 && t < 1 + 1e-6
  }
  for (const s of order) if (!keep.some((k) => rank(k) <= rank(s) && !k.hidden && on(k, s.a) && on(k, s.b))) keep.push(s)
  return keep
}

const SOFT_COS = Math.cos((20 * Math.PI) / 180)

/** Chiếu một hình: nét thấy, nét khuất (tuỳ chọn), nét cắt (mặt cắt), kích thước người dùng ghi. */
export function projectSheetView(m: Model3, view: SheetView, opts: { hidden?: boolean; sectionA?: number; sectionB?: number } = {}): LDrawing {
  const b = bounds(m)
  if (!b) throw new Error('Mô hình chưa có gì để vẽ')
  const cam = camOf(view, b, { a: opts.sectionA, b: opts.sectionB })
  const pr = (p: Vec3): P2 => [dot(p, cam.u), dot(p, cam.v)]
  const toEye = scale(cam.dir, -1)
  const clip = cam.clip
  const side = (p: Vec3) => (clip ? dot(sub(p, clip.p), clip.n) : 1)
  const tris: Tri[] = []
  const cutSegs: LSeg[] = []
  for (const f of faceList(m)) for (const [A, B, C] of faceTriangles(m, f)) {
    if (!clip) { tris.push(mkTri(A, B, C)); continue }
    const ds = [side(A), side(B), side(C)]
    if (ds.every((d) => d < -1e-6)) continue
    if (ds.every((d) => d >= -1e-6)) tris.push(mkTri(A, B, C))
    else {
      const poly = clipPoly([A, B, C], clip.p, clip.n)
      for (let i = 1; i + 1 < poly.length; i++) tris.push(mkTri(poly[0]!, poly[i]!, poly[i + 1]!))
    }
    // Giao tuyến tam giác với mặt cắt thành nét cắt
    if (ds.every((d) => Math.abs(d) < 1e-6)) continue
    const pts: Vec3[] = []
    const P = [A, B, C]
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, di = ds[i]!, dj = ds[j]!
      if (Math.abs(di) < 1e-6) pts.push(P[i]!)
      else if ((di > 0 && dj < -1e-6) || (di < 0 && dj > 1e-6)) pts.push(add(P[i]!, scale(sub(P[j]!, P[i]!), di / (di - dj))))
    }
    const uniq = pts.filter((p, i) => pts.findIndex((q) => distance(p, q) < 0.01) === i)
    if (uniq.length === 2) {
      const a2 = pr(uniq[0]!), b2 = pr(uniq[1]!)
      if (Math.hypot(a2[0] - b2[0], a2[1] - b2[1]) >= 0.5) cutSegs.push({ a: a2, b: b2, hidden: false, cut: true })
    }
  }
  const grid = new TriGrid(tris, pr)
  const byKey = new Map<string, LSeg>()
  for (const [k, fs] of edgeFaces(m)) {
    const [ia, ib] = k.split('|') as [string, string]
    let A = m.vertices[ia]!, B = m.vertices[ib]!
    if (clip) {
      const da = side(A), db = side(B)
      if (da < -1e-6 && db < -1e-6) continue
      if (da < -1e-6) A = add(A, scale(sub(B, A), da / (da - db)))
      else if (db < -1e-6) B = add(A, scale(sub(B, A), da / (da - db)))
    }
    const a2 = pr(A), b2 = pr(B)
    if (Math.hypot(a2[0] - b2[0], a2[1] - b2[1]) < 0.5) continue
    if (fs.length === 2) {
      const n0 = faceNormal(m, m.faces[fs[0]!]!), n1 = faceNormal(m, m.faces[fs[1]!]!)
      // Cạnh mềm (thân trụ) chỉ vẽ khi là đường viền bóng: một mặt quay về mắt, một mặt quay đi
      const silhouette = (dot(n0, toEye) > 1e-6) !== (dot(n1, toEye) > 1e-6)
      if (dot(n0, n1) > SOFT_COS && !silhouette) continue
    }
    const key = [a2, b2].map((p) => p.map((c) => Math.round(c)).join(',')).sort().join('|')
    const prev = byKey.get(key)
    if (prev && !prev.hidden) continue
    const samples = [0.15, 0.5, 0.85]
    let blocked = 0
    for (const t of samples) if (grid.blocked(add(add(A, scale(sub(B, A), t)), scale(toEye, 0.5)), toEye)) blocked++
    const hidden = blocked * 2 > samples.length
    if (hidden && (!opts.hidden || prev)) continue
    byKey.set(key, { a: a2, b: b2, hidden })
  }
  const segments = dropCovered([...cutSegs, ...byKey.values()])
  const min: P2 = [Infinity, Infinity], max: P2 = [-Infinity, -Infinity]
  for (const s of segments) for (const p of [s.a, s.b]) for (let i = 0; i < 2; i++) { min[i] = Math.min(min[i]!, p[i]!); max[i] = Math.max(max[i]!, p[i]!) }
  if (!segments.length) { min[0] = min[1] = 0; max[0] = max[1] = 0 }

  const userDims: Dim2[] = []
  if (view !== 'iso') for (const d of Object.values(m.dims ?? {})) {
    if (clip && (side(d.a) < -1 || side(d.b) < -1)) continue
    const a2 = pr(d.a), b2 = pr(d.b), real = distance(d.a, d.b)
    if (Math.abs(Math.hypot(b2[0] - a2[0], b2[1] - a2[1]) - real) > Math.max(0.5, real * 0.005)) continue
    let off = pr(dimOffset(d))
    if (Math.hypot(off[0], off[1]) < 1) {
      const gap = Math.max(150, Math.max(max[0] - min[0], max[1] - min[1]) * 0.05)
      const dx = b2[0] - a2[0], dy = b2[1] - a2[1], l = Math.hypot(dx, dy)
      let n: P2 = [-dy / l, dx / l]
      const mid: P2 = [(a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2], c: P2 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2]
      if ((mid[0] - c[0]) * n[0] + (mid[1] - c[1]) * n[1] < 0) n = [-n[0], -n[1]]
      off = [n[0] * gap, n[1] * gap]
    }
    userDims.push({ a: a2, b: b2, off, value: real })
  }
  return { view, label: SHEET_VIEW_LABEL[view], segments, userDims, min, max }
}

// ---------- Tự ghi kích thước ----------

/**
 * Chuỗi kích thước theo các nét chính và kích thước tổng, ở cạnh dưới (ngang) và cạnh trái (đứng).
 * s là tỉ lệ (1 mm giấy = s mm thật): khoảng cách giữa các đường kích thước tính theo mm giấy.
 */
export function autoDims(d: LDrawing, s: number): Dim2[] {
  if (d.view === 'iso' || !d.segments.length) return []
  const w = d.max[0] - d.min[0], h = d.max[1] - d.min[1]
  const out: Dim2[] = []
  const g1 = 7 * s, g2 = 14 * s
  // Khoảng nhỏ nhất giữa hai mốc để chữ số không đè nhau (6 mm giấy)
  const thr = 6 * s
  const stops = (axis: 0 | 1): number[] => {
    const other = (1 - axis) as 0 | 1, span = axis === 0 ? h : w
    const minLen = Math.max(span * 0.06, 3 * s)
    const vals: number[] = []
    for (const g of d.segments) {
      if (g.hidden) continue
      if (Math.abs(g.a[axis] - g.b[axis]) > 1) continue
      if (Math.abs(g.a[other]! - g.b[other]!) < minLen) continue
      vals.push((g.a[axis] + g.b[axis]) / 2)
    }
    const lo = d.min[axis]!, hi = d.max[axis]!
    const res = [lo]
    for (const x of vals.sort((a, b) => a - b)) if (x - res[res.length - 1]! >= thr && hi - x >= thr) res.push(x)
    res.push(hi)
    return res
  }
  if (w >= 1) {
    const xs = stops(0)
    const y = d.min[1]
    if (xs.length > 2) for (let i = 0; i + 1 < xs.length; i++) out.push({ a: [xs[i]!, y], b: [xs[i + 1]!, y], off: [0, -g1], value: xs[i + 1]! - xs[i]! })
    out.push({ a: [d.min[0], y], b: [d.max[0], y], off: [0, xs.length > 2 ? -g2 : -g1], value: w })
  }
  if (h >= 1) {
    const ys = stops(1)
    const x = d.min[0]
    if (ys.length > 2) for (let i = 0; i + 1 < ys.length; i++) out.push({ a: [x, ys[i]!], b: [x, ys[i + 1]!], off: [-g1, 0], value: ys[i + 1]! - ys[i]! })
    out.push({ a: [x, d.min[1]], b: [x, d.max[1]], off: [ys.length > 2 ? -g2 : -g1, 0], value: h })
  }
  return out
}

/** Khung bao của hình kể cả đường kích thước và chữ số (mm thật). */
function extentOf(d: LDrawing, dims: Dim2[], s: number): { min: P2; max: P2 } {
  const min: P2 = [...d.min], max: P2 = [...d.max]
  for (const k of dims) {
    const ol = Math.hypot(k.off[0], k.off[1]) || 1
    const on: P2 = [k.off[0] / ol, k.off[1] / ol]
    for (const p of [k.a, k.b]) for (let i = 0; i < 2; i++) {
      const q = p[i]! + k.off[i]! + on[i]! * 5 * s
      min[i] = Math.min(min[i]!, q); max[i] = Math.max(max[i]!, q)
    }
  }
  return { min, max }
}

// ---------- Dàn trang ----------

export type Paper = 'A4' | 'A3' | 'A2' | 'A1'
export const PAPERS: Record<Paper, P2> = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594] }
export const SCALES = [1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 500, 1000]

export interface SheetInfo {
  /** Tên bản vẽ */
  title: string
  project?: string
  client?: string
  designer?: string
  company?: string
  date?: string
  note?: string
}

export interface LayoutOptions {
  paper?: Paper
  views?: SheetView[]
  /** Vẽ nét khuất */
  hidden?: boolean
  /** Tự ghi kích thước (mặc định có) */
  autoDims?: boolean
  /** Thêm tờ bảng thống kê vật liệu (mặc định có) */
  bom?: boolean
  /** Vị trí mặt cắt A-A (x, mm) và B-B (y, mm); trống là giữa mô hình */
  sectionA?: number
  sectionB?: number
  /** Ép tỉ lệ 1:scale; trống là tự chọn tỉ lệ chuẩn lớn nhất vừa khổ */
  scale?: number
  /** Ảnh phối cảnh (render hoặc chụp khung 3D) thay cho phối cảnh nét trong SVG/PDF/PNG */
  perspectiveImage?: { src: string; aspect: number }
}

export interface PlacedView {
  d: LDrawing
  dims: Dim2[]
  /** Góc trên trái khung hình trên giấy, mm */
  x: number
  y: number
  w: number
  h: number
  /** Mốc toạ độ: điểm (ext.min[0], ext.max[1]) của hình nằm ở (x, y) */
  ext: { min: P2; max: P2 }
  scale: number
}

export interface BomTable {
  kind: 'parts' | 'materials'
  rows: string[][]
  /** Dòng tiêu đề có trên tờ này */
  header: string[]
  /** Chỉ số dòng đầu (để đánh số trang) */
  from: number
}

export interface SheetPage {
  kind: 'drawing' | 'bom'
  views: PlacedView[]
  tables: BomTable[]
  /** Khung vùng vẽ trên giấy: x0, y0, x1, y1 */
  area: [number, number, number, number]
}

export interface DrawingSet {
  paper: Paper
  size: P2
  scale: number
  info: SheetInfo
  pages: SheetPage[]
  bom: MaterialBom
  perspectiveImage?: { src: string; aspect: number }
  /** Vị trí mặt cắt đã dùng (để vẽ ký hiệu trên mặt bằng) */
  sections: { a?: number; b?: number }
  /** Cảnh báo (tỉ lệ ép quá lớn, hình tràn khổ...) */
  warnings: string[]
}

const MARGIN = 10
const titleW = (paper: Paper) => (paper === 'A4' ? 46 : paper === 'A3' ? 56 : 64)

function drawArea(paper: Paper): [number, number, number, number] {
  const [W, H] = PAPERS[paper]
  return [MARGIN + 6, MARGIN + 6, W - MARGIN - titleW(paper) - 6, H - MARGIN - 6]
}

/** Thứ tự xếp: hàng mặt đứng (và mặt cắt A), hàng mặt bằng (và mặt cắt B), phối cảnh cuối. */
const ORDER: SheetView[] = ['front', 'left', 'right', 'back', 'section_a', 'top', 'section_b', 'iso']
const ROW1 = new Set<SheetView>(['front', 'left', 'right', 'back', 'section_a'])
const LABEL_H = 11
const GAP = 9

interface Box { i: number; w: number; h: number }

/** Xếp hộp theo hàng; trả về vị trí hoặc null nếu không vừa. */
function packRows(boxes: Box[][], aw: number, ah: number): { i: number; x: number; y: number }[] | null {
  const rows: Box[][] = []
  for (const group of boxes) {
    let cur: Box[] = []
    for (const b of group) {
      if (b.w > aw) return null
      const used = cur.reduce((s, c) => s + c.w + GAP, 0)
      if (cur.length && used + b.w > aw) { rows.push(cur); cur = [] }
      cur.push(b)
    }
    if (cur.length) rows.push(cur)
  }
  const heights = rows.map((r) => Math.max(...r.map((b) => b.h)))
  const total = heights.reduce((s, h) => s + h, 0) + GAP * (rows.length - 1)
  if (total > ah) return null
  // Chia đều khoảng trống: giữa các hàng và giữa các hình trong hàng
  const vgap = rows.length > 1 ? Math.min(GAP + (ah - total) / (rows.length - 1), GAP * 4) : 0
  const out: { i: number; x: number; y: number }[] = []
  let y = rows.length > 1 ? Math.max(0, (ah - (total + (vgap - GAP) * (rows.length - 1))) / 2) : (ah - total) / 2
  rows.forEach((r, ri) => {
    const used = r.reduce((s, b) => s + b.w, 0)
    const hg = r.length > 1 ? Math.min((aw - used) / (r.length - 1), GAP * 6) : 0
    let x = (aw - (used + hg * (r.length - 1))) / 2
    for (const b of r) {
      // Hình trong hàng canh đáy để mặt đứng và mặt bên chung đường chân
      out.push({ i: b.i, x, y: y + heights[ri]! - b.h })
      x += b.w + hg
    }
    y += heights[ri]! + vgap
  })
  return out
}

/** Tạo bộ bản vẽ: các tờ hình chiếu đã dàn trang và tờ bảng thống kê vật liệu. */
export function buildDrawingSet(m: Model3, info: SheetInfo, opts: LayoutOptions = {}): DrawingSet {
  const b = bounds(m)
  if (!b) throw new Error('Mô hình chưa có gì để vẽ')
  const paper = opts.paper ?? 'A3'
  if (!PAPERS[paper]) throw new Error('Khổ giấy là A4, A3, A2 hoặc A1')
  const views = (opts.views?.length ? opts.views : DEFAULT_VIEWS).filter((v, i, a) => SHEET_VIEW_LABEL[v] && a.indexOf(v) === i)
  if (!views.length) throw new Error('Chưa chọn hình chiếu nào')
  const sections = {
    ...(views.includes('section_a') ? { a: opts.sectionA ?? (b.min[0] + b.max[0]) / 2 } : {}),
    ...(views.includes('section_b') ? { b: opts.sectionB ?? (b.min[1] + b.max[1]) / 2 } : {})
  }
  const drawings = ORDER.filter((v) => views.includes(v)).map((v) => projectSheetView(m, v, { hidden: opts.hidden && v !== 'iso', sectionA: sections.a, sectionB: sections.b }))
  const area = drawArea(paper)
  const aw = area[2] - area[0], ah = area[3] - area[1]
  const warnings: string[] = []

  const attempt = (s: number) => {
    const dims = drawings.map((d) => (opts.autoDims === false ? d.userDims : [...autoDims(d, s), ...d.userDims]))
    const exts = drawings.map((d, i) => {
      const e = extentOf(d, dims[i]!, s)
      // Chừa chỗ ký hiệu mặt cắt trên mặt bằng
      if (d.view === 'top' && sections.a !== undefined) e.max[1] = Math.max(e.max[1], d.max[1] + 8 * s)
      if (d.view === 'top' && sections.b !== undefined) e.max[0] = Math.max(e.max[0], d.max[0] + 8 * s)
      return e
    })
    const boxes = exts.map((e, i) => ({ i, w: Math.max(30, (e.max[0] - e.min[0]) / s), h: (e.max[1] - e.min[1]) / s + LABEL_H }))
    const r1 = boxes.filter((x) => ROW1.has(drawings[x.i]!.view)), r2 = boxes.filter((x) => !ROW1.has(drawings[x.i]!.view))
    const pos = packRows([r1, r2].filter((g) => g.length), aw, ah) ?? packRows([boxes], aw, ah)
    return { dims, exts, boxes, pos }
  }
  let s = opts.scale && opts.scale > 0 ? opts.scale : 0
  let res = s ? attempt(s) : null
  if (!s) {
    for (const c of SCALES) { const r = attempt(c); if (r.pos) { s = c; res = r; break } }
    if (!s) { s = SCALES[SCALES.length - 1]!; res = attempt(s) }
  }
  if (!res!.pos) warnings.push(`Tỉ lệ 1:${s} quá lớn so với khổ ${paper}; các hình được xếp chồng, nên chọn khổ lớn hơn hoặc tỉ lệ nhỏ hơn`)
  const pos = res!.pos ?? res!.boxes.map((bx, k) => ({ i: bx.i, x: (k % 3) * (aw / 3), y: Math.floor(k / 3) * (ah / 2) }))
  const placed: PlacedView[] = pos.map((p) => {
    const bx = res!.boxes[p.i]!
    return { d: drawings[p.i]!, dims: res!.dims[p.i]!, x: area[0] + p.x, y: area[1] + p.y, w: bx.w, h: bx.h, ext: res!.exts[p.i]!, scale: s }
  })

  const pages: SheetPage[] = [{ kind: 'drawing', views: placed, tables: [], area }]
  const bom = materialBom(m)
  if (opts.bom !== false && bom.parts.length) pages.push(...bomPages(bom, area))
  return { paper, size: PAPERS[paper], scale: s, info, pages, bom, sections, warnings, ...(opts.perspectiveImage ? { perspectiveImage: opts.perspectiveImage } : {}) }
}

const PART_HEAD = ['STT', 'Tên chi tiết', 'Vật liệu', 'KH', 'Mã màu', 'Dài', 'Rộng', 'Dày', 'SL', 'Khối lượng']
const PART_W = [10, 46, 42, 16, 28, 16, 16, 13, 10, 24]
const MAT_HEAD = ['KH', 'Vật liệu', 'Mã màu', 'Số chi tiết', 'Diện tích (m²)', 'Mét dài (m)', 'Ước số tấm 1220×2440']
const MAT_W = [16, 52, 32, 22, 28, 26, 45]
export const ROW_H = 6.5

function bomPages(b: MaterialBom, area: [number, number, number, number]): SheetPage[] {
  const ah = area[3] - area[1]
  const perPage = Math.max(5, Math.floor((ah - 14) / ROW_H) - 1)
  const partRows = b.parts.map((p) => [String(p.index), p.name, p.material, p.tag, p.code ?? '', String(p.L), String(p.W), String(p.T), String(p.qty), `${p.amount} ${p.unit}`])
  const matRows = b.materials.map((s) => [s.tag, s.material, s.code ?? '', String(s.pieces), s.area ? String(s.area) : '', s.length ? String(s.length) : '', s.sheets ? `~${s.sheets} tấm` : ''])
  const pages: SheetPage[] = []
  let left = 0
  for (let i = 0; i < partRows.length; i += perPage) {
    const rows = partRows.slice(i, i + perPage)
    pages.push({ kind: 'bom', views: [], tables: [{ kind: 'parts', header: PART_HEAD, rows, from: i }], area })
    left = perPage - rows.length
  }
  // Bảng tổng theo vật liệu: đặt dưới bảng chi tiết nếu còn chỗ (cần thêm tiêu đề và khoảng cách)
  if (left >= matRows.length + 4) pages[pages.length - 1]!.tables.push({ kind: 'materials', header: MAT_HEAD, rows: matRows, from: 0 })
  else pages.push({ kind: 'bom', views: [], tables: [{ kind: 'materials', header: MAT_HEAD, rows: matRows, from: 0 }], area })
  return pages
}

// ---------- Xuất SVG ----------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const f2 = (v: number) => v.toFixed(2)
const FONT = `font-family="Be Vietnam Pro, Arial, sans-serif"`
/** Cắt chữ cho vừa bề rộng (ước lượng 0.55 × cỡ chữ mỗi ký tự). */
export function fit(s: string, width: number, size: number, k = 0.55): string {
  const n = Math.max(1, Math.floor(width / (size * k)))
  return s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s
}

/** Toạ độ giấy của một điểm hình. */
export function toPaper(pv: PlacedView, p: P2): P2 {
  return [pv.x + (p[0] - pv.ext.min[0]) / pv.scale, pv.y + (pv.ext.max[1] - p[1]) / pv.scale]
}

function viewSvg(set: DrawingSet, pv: PlacedView, out: string[]) {
  const P = (p: P2) => toPaper(pv, p)
  const L = (a: P2, b: P2) => { const p = P(a), q = P(b); return `M${f2(p[0])} ${f2(p[1])}L${f2(q[0])} ${f2(q[1])}` }
  const img = pv.d.view === 'iso' ? set.perspectiveImage : undefined
  if (img) {
    // Ảnh phối cảnh giữ tỉ lệ, đặt giữa khung hình
    const bw = pv.w, bh = pv.h - LABEL_H
    const w = Math.min(bw, bh * img.aspect), h = w / img.aspect
    out.push(`<image x="${f2(pv.x + (bw - w) / 2)}" y="${f2(pv.y + (bh - h) / 2)}" width="${f2(w)}" height="${f2(h)}" href="${esc(img.src)}" preserveAspectRatio="xMidYMid meet"/>`)
  } else {
    const vis: string[] = [], hid: string[] = [], cut: string[] = []
    for (const s of pv.d.segments) (s.cut ? cut : s.hidden ? hid : vis).push(L(s.a, s.b))
    if (hid.length) out.push(`<path d="${hid.join('')}" stroke="#666" stroke-width="0.15" stroke-dasharray="1 0.7" fill="none"/>`)
    if (vis.length) out.push(`<path d="${vis.join('')}" stroke="#000" stroke-width="0.3" fill="none" stroke-linecap="round"/>`)
    if (cut.length) out.push(`<path d="${cut.join('')}" stroke="#000" stroke-width="0.6" fill="none" stroke-linecap="round"/>`)
  }
  // Kích thước: gạch chéo hai đầu kiểu kiến trúc, chữ 2.2 mm
  for (const dm of pv.dims) {
    const g = dimGeometry(dm, 1.2 * pv.scale)
    const pa = P(g.pa), pb = P(g.pb)
    const tick = (p: P2) => `M${f2(p[0] - 0.9)} ${f2(p[1] + 0.9)}L${f2(p[0] + 0.9)} ${f2(p[1] - 0.9)}`
    out.push(`<path d="${L(g.extA[0], g.extA[1])}${L(g.extB[0], g.extB[1])}${L(g.pa, g.pb)}${tick(pa)}${tick(pb)}" stroke="#222" stroke-width="0.13" fill="none"/>`)
    const mid = P(g.mid)
    out.push(`<text x="${f2(mid[0])}" y="${f2(mid[1])}" font-size="2.2" fill="#111" text-anchor="middle" ${FONT} transform="rotate(${(-g.ang).toFixed(1)} ${f2(mid[0])} ${f2(mid[1])})" dy="-0.4">${Math.round(dm.value)}</text>`)
  }
  // Ký hiệu mặt cắt trên mặt bằng
  if (pv.d.view === 'top') {
    const { min, max } = pv.d
    const pad = 3 * pv.scale
    // Đường cắt chừa phía có kích thước (dưới, trái); chữ ký hiệu đặt ở đầu phía trên và bên phải
    const mark = (a: P2, b: P2, at: P2, label: string) => {
      const p = P(a), q = P(b), t = P(at)
      out.push(`<path d="M${f2(p[0])} ${f2(p[1])}L${f2(q[0])} ${f2(q[1])}" stroke="#c0392b" stroke-width="0.25" stroke-dasharray="4 1 0.6 1" fill="none"/>`)
      out.push(`<circle cx="${f2(t[0])}" cy="${f2(t[1])}" r="2.2" fill="#fff" stroke="#c0392b" stroke-width="0.25"/>`)
      out.push(`<text x="${f2(t[0])}" y="${f2(t[1])}" font-size="2.6" font-weight="bold" fill="#c0392b" text-anchor="middle" dy="0.95" ${FONT}>${label}</text>`)
    }
    const r = 2.2 * pv.scale
    if (set.sections.a !== undefined) mark([set.sections.a, max[1] + pad], [set.sections.a, min[1] + 0.001], [set.sections.a, max[1] + pad + r], 'A')
    if (set.sections.b !== undefined) mark([min[0], set.sections.b], [max[0] + pad, set.sections.b], [max[0] + pad + r, set.sections.b], 'B')
  }
  // Tên hình và tỉ lệ dưới hình
  const cx = pv.x + pv.w / 2, by = pv.y + pv.h - LABEL_H + 6
  const name = pv.d.label.toUpperCase()
  out.push(`<text x="${f2(cx)}" y="${f2(by)}" font-size="3.2" font-weight="bold" text-anchor="middle" ${FONT}>${esc(name)}</text>`)
  const tw = name.length * 3.2 * 0.6
  out.push(`<line x1="${f2(cx - tw / 2)}" y1="${f2(by + 1)}" x2="${f2(cx + tw / 2)}" y2="${f2(by + 1)}" stroke="#000" stroke-width="0.25"/>`)
  if (pv.d.view !== 'iso') out.push(`<text x="${f2(cx)}" y="${f2(by + 4.2)}" font-size="2.2" text-anchor="middle" ${FONT}>TL 1:${pv.scale}</text>`)
}

function tableSvg(t: BomTable, x: number, y: number, width: number, out: string[]): number {
  const base = t.kind === 'parts' ? PART_W : MAT_W
  const k = width / base.reduce((s, w) => s + w, 0)
  const ws = base.map((w) => w * k)
  const title = t.kind === 'parts' ? 'BẢNG THỐNG KÊ VẬT LIỆU' : 'TỔNG HỢP THEO VẬT LIỆU'
  out.push(`<text x="${f2(x)}" y="${f2(y + 4)}" font-size="4" font-weight="bold" ${FONT}>${title}</text>`)
  let cy = y + 7
  const row = (cells: string[], head: boolean) => {
    out.push(`<rect x="${f2(x)}" y="${f2(cy)}" width="${f2(width)}" height="${ROW_H}" fill="${head ? '#eef1f4' : 'none'}" stroke="#000" stroke-width="${head ? 0.3 : 0.15}"/>`)
    let cx = x
    cells.forEach((c, i) => {
      if (i) out.push(`<line x1="${f2(cx)}" y1="${f2(cy)}" x2="${f2(cx)}" y2="${f2(cy + ROW_H)}" stroke="#000" stroke-width="0.15"/>`)
      const num = !head && i !== 1 && i !== 2 && /^[~\d.]/.test(c)
      const tx = num ? cx + ws[i]! - 1.2 : cx + 1.2
      out.push(`<text x="${f2(tx)}" y="${f2(cy + ROW_H / 2 + 0.9)}" font-size="2.5" ${head ? 'font-weight="bold"' : ''} text-anchor="${num ? 'end' : 'start'}" ${FONT}>${esc(fit(c, ws[i]! - 2, 2.5))}</text>`)
      cx += ws[i]!
    })
    cy += ROW_H
  }
  row(t.header, true)
  for (const r of t.rows) row(r, false)
  return cy
}

function titleBlockSvg(set: DrawingSet, pageNo: number, page: SheetPage, out: string[]) {
  const [W, H] = set.size
  const tw = titleW(set.paper)
  const x = W - MARGIN - tw, y0 = MARGIN, y1 = H - MARGIN
  out.push(`<line x1="${x}" y1="${y0}" x2="${x}" y2="${y1}" stroke="#000" stroke-width="0.5"/>`)
  const info = set.info
  const fields: [string, string][] = [
    ['CÔNG TRÌNH', info.project ?? ''], ['KHÁCH HÀNG', info.client ?? ''], ['THIẾT KẾ', info.designer ?? ''],
    ['NGÀY', info.date ?? ''], ['TỈ LỆ', page.kind === 'drawing' ? `1:${set.scale}` : '—'], ['TỜ', `${pageNo} / ${set.pages.length}`]
  ]
  const cellH = set.paper === 'A4' ? 10 : 12
  // Từ đáy lên: tên bản vẽ, các ô thông tin, đơn vị thiết kế
  let y = y1 - 20
  out.push(`<line x1="${x}" y1="${y}" x2="${x + tw}" y2="${y}" stroke="#000" stroke-width="0.35"/>`)
  out.push(`<text x="${x + 2}" y="${y + 4}" font-size="1.9" fill="#555" ${FONT}>TÊN BẢN VẼ</text>`)
  const title = info.title
  out.push(`<text x="${x + 2}" y="${y + 11}" font-size="3.6" font-weight="bold" ${FONT}>${esc(fit(title.toUpperCase(), tw - 4, 3.6, 0.7))}</text>`)
  const sub = page.kind === 'drawing' ? (title.length * 3.6 * 0.7 > tw - 4 ? title : '') : 'Bảng thống kê vật liệu'
  if (sub) out.push(`<text x="${x + 2}" y="${y + 16}" font-size="2.4" ${FONT}>${esc(fit(sub, tw - 4, 2.4))}</text>`)
  for (const [label, value] of [...fields].reverse()) {
    y -= cellH
    out.push(`<line x1="${x}" y1="${y}" x2="${x + tw}" y2="${y}" stroke="#000" stroke-width="0.2"/>`)
    out.push(`<text x="${x + 2}" y="${y + 3.4}" font-size="1.9" fill="#555" ${FONT}>${label}</text>`)
    out.push(`<text x="${x + 2}" y="${y + cellH - 2.4}" font-size="3" ${FONT}>${esc(fit(value, tw - 4, 3))}</text>`)
  }
  y -= 14
  out.push(`<line x1="${x}" y1="${y}" x2="${x + tw}" y2="${y}" stroke="#000" stroke-width="0.35"/>`)
  out.push(`<text x="${x + tw / 2}" y="${y + 6.5}" font-size="3.6" font-weight="bold" text-anchor="middle" ${FONT}>${esc(fit((info.company || 'S DRAW').toUpperCase(), tw - 4, 3.6))}</text>`)
  out.push(`<text x="${x + tw / 2}" y="${y + 11}" font-size="1.9" fill="#555" text-anchor="middle" ${FONT}>Đơn vị: mm</text>`)
  const bottomOfLegend = y
  // Ghi chú và chú thích vật liệu ở phần trên
  let ly = y0 + 6
  if (info.note) {
    out.push(`<text x="${x + 2}" y="${ly}" font-size="1.9" fill="#555" ${FONT}>GHI CHÚ</text>`)
    ly += 4
    for (const line of wrap(info.note, tw - 4, 2.4).slice(0, 6)) { out.push(`<text x="${x + 2}" y="${ly}" font-size="2.4" ${FONT}>${esc(line)}</text>`); ly += 3.4 }
    ly += 3
  }
  if (set.bom.materials.length) {
    out.push(`<text x="${x + 2}" y="${ly}" font-size="1.9" fill="#555" ${FONT}>CHÚ THÍCH VẬT LIỆU</text>`)
    ly += 3
    for (const s of set.bom.materials) {
      if (ly + 7 > bottomOfLegend - 2) break
      out.push(`<rect x="${x + 2}" y="${ly}" width="4" height="4" fill="${esc(s.color ?? '#ffffff')}" stroke="#000" stroke-width="0.15"/>`)
      out.push(`<text x="${x + 7.5}" y="${ly + 2.1}" font-size="2.3" font-weight="bold" ${FONT}>${s.tag}</text>`)
      out.push(`<text x="${x + 7.5}" y="${ly + 5}" font-size="2.2" ${FONT}>${esc(fit(s.material + (s.code ? ` · ${s.code}` : ''), tw - 10, 2.2))}</text>`)
      ly += 7.2
    }
  }
}

function wrap(s: string, width: number, size: number): string[] {
  const n = Math.max(4, Math.floor(width / (size * 0.55)))
  const out: string[] = []
  let cur = ''
  for (const w of s.split(/\s+/)) {
    if ((cur + ' ' + w).trim().length > n && cur) { out.push(cur); cur = w } else cur = (cur + ' ' + w).trim()
  }
  if (cur) out.push(cur)
  return out
}

/** Một tờ thành SVG (mm). */
export function pageToSvg(set: DrawingSet, index: number): string {
  const page = set.pages[index]
  if (!page) throw new Error('Không có tờ đó')
  const [W, H] = set.size
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">`,
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>`,
    `<rect x="${MARGIN}" y="${MARGIN}" width="${W - 2 * MARGIN}" height="${H - 2 * MARGIN}" fill="none" stroke="#000" stroke-width="0.5"/>`
  ]
  for (const pv of page.views) viewSvg(set, pv, out)
  let ty = page.area[1]
  for (const t of page.tables) ty = tableSvg(t, page.area[0], ty, Math.min(page.area[2] - page.area[0], 340), out) + 8
  titleBlockSvg(set, index + 1, page, out)
  out.push('</svg>')
  return out.join('\n')
}

export function setToSvgs(set: DrawingSet): string[] {
  return set.pages.map((_, i) => pageToSvg(set, i))
}

// ---------- Xuất DXF ----------

/** Chữ trong DXF R12: ký tự ngoài ASCII viết dạng \U+XXXX để AutoCAD hiện đúng tiếng Việt. */
export function dxfText(s: string): string {
  return [...s.replace(/[\r\n]+/g, ' ')].map((c) => { const k = c.codePointAt(0)!; return k < 128 ? c : `\\U+${k.toString(16).toUpperCase().padStart(4, '0')}` }).join('')
}

/**
 * DXF R12 (mm, 1:1 với vật thật): khung tờ và chữ phóng theo tỉ lệ, mỗi tờ đặt cạnh nhau theo trục X.
 * Lớp: KHUNG, NET, KHUAT, CAT, KICHTHUOC, CHU, BANG. Phối cảnh luôn là nét (DXF không nhúng ảnh).
 */
export function setToDxf(set: DrawingSet): string {
  const o: string[] = []
  const g = (c: number, v: string | number) => { o.push(String(c), String(v)) }
  const layers: [string, number, string][] = [['KHUNG', 7, 'CONTINUOUS'], ['NET', 7, 'CONTINUOUS'], ['KHUAT', 8, 'DASHED'], ['CAT', 1, 'CONTINUOUS'], ['KICHTHUOC', 5, 'CONTINUOUS'], ['CHU', 7, 'CONTINUOUS'], ['BANG', 3, 'CONTINUOUS']]
  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$INSUNITS'); g(70, 4); g(0, 'ENDSEC')
  g(0, 'SECTION'); g(2, 'TABLES')
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 2)
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, 0)
  g(0, 'LTYPE'); g(2, 'DASHED'); g(70, 0); g(3, '__ __ __'); g(72, 65); g(73, 2); g(40, 18); g(49, 12); g(49, -6)
  g(0, 'ENDTAB')
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, layers.length)
  for (const [n, c, lt] of layers) { g(0, 'LAYER'); g(2, n); g(70, 0); g(62, c); g(6, lt) }
  g(0, 'ENDTAB'); g(0, 'ENDSEC')
  g(0, 'SECTION'); g(2, 'ENTITIES')
  const s = set.scale
  const [W, H] = set.size
  set.pages.forEach((page, pi) => {
    // Giấy (mm, y xuống) → bản vẽ (mm thật, y lên); tờ sau đặt bên phải tờ trước
    const ox = pi * (W + 30) * s
    const T = (p: P2): P2 => [ox + p[0] * s, (H - p[1]) * s]
    const line = (layer: string, a: P2, b: P2) => {
      const p = T(a), q = T(b)
      g(0, 'LINE'); g(8, layer); g(10, f2(p[0])); g(20, f2(p[1])); g(30, 0); g(11, f2(q[0])); g(21, f2(q[1])); g(31, 0)
    }
    const text = (layer: string, at: P2, h: number, value: string, opts: { rot?: number; align?: 0 | 1 | 2 } = {}) => {
      const p = T(at)
      g(0, 'TEXT'); g(8, layer); g(10, f2(p[0])); g(20, f2(p[1])); g(30, 0); g(40, f2(h * s)); g(1, dxfText(value))
      if (opts.rot) g(50, opts.rot.toFixed(1))
      if (opts.align) { g(72, opts.align); g(11, f2(p[0])); g(21, f2(p[1])); g(31, 0) }
    }
    const rect = (layer: string, x: number, y: number, w: number, h: number) => {
      line(layer, [x, y], [x + w, y]); line(layer, [x + w, y], [x + w, y + h]); line(layer, [x + w, y + h], [x, y + h]); line(layer, [x, y + h], [x, y])
    }
    rect('KHUNG', MARGIN, MARGIN, W - 2 * MARGIN, H - 2 * MARGIN)
    const tw = titleW(set.paper), tx = W - MARGIN - tw
    line('KHUNG', [tx, MARGIN], [tx, H - MARGIN])
    text('CHU', [tx + 2, H - MARGIN - 9], 3.6, set.info.title.toUpperCase())
    text('CHU', [tx + 2, H - MARGIN - 4], 2.4, `TL 1:${page.kind === 'drawing' ? s : '-'} · TỜ ${pi + 1}/${set.pages.length} · mm`)
    const rows: [string, string | undefined][] = [['Công trình', set.info.project], ['Khách hàng', set.info.client], ['Thiết kế', set.info.designer], ['Ngày', set.info.date]]
    let ty = H - MARGIN - 18
    for (const [k, v] of rows) { if (v) { text('CHU', [tx + 2, ty], 2.4, `${k}: ${v}`); ty -= 5 } }
    let ly = MARGIN + 8
    for (const m of set.bom.materials) { text('CHU', [tx + 2, ly], 2.2, `${m.tag} ${m.material}${m.code ? ` (${m.code})` : ''}`); ly += 4.5 }
    for (const pv of page.views) {
      const P = (p: P2) => toPaper(pv, p)
      for (const sg of pv.d.segments) line(sg.cut ? 'CAT' : sg.hidden ? 'KHUAT' : 'NET', P(sg.a), P(sg.b))
      for (const dm of pv.dims) {
        const k = dimGeometry(dm, 1.2 * s)
        line('KICHTHUOC', P(k.extA[0]), P(k.extA[1])); line('KICHTHUOC', P(k.extB[0]), P(k.extB[1])); line('KICHTHUOC', P(k.pa), P(k.pb))
        text('KICHTHUOC', P(k.mid), 2.2, String(Math.round(dm.value)), { rot: k.ang, align: 1 })
      }
      text('CHU', [pv.x + pv.w / 2, pv.y + pv.h - LABEL_H + 6], 3.2, pv.d.label.toUpperCase(), { align: 1 })
      if (pv.d.view !== 'iso') text('CHU', [pv.x + pv.w / 2, pv.y + pv.h - LABEL_H + 10], 2.2, `TL 1:${s}`, { align: 1 })
    }
    let by = page.area[1]
    for (const t of page.tables) {
      const base = t.kind === 'parts' ? PART_W : MAT_W
      const width = Math.min(page.area[2] - page.area[0], 340)
      const k = width / base.reduce((a, w) => a + w, 0)
      const x0 = page.area[0]
      text('CHU', [x0, by + 4], 4, t.kind === 'parts' ? 'BẢNG THỐNG KÊ VẬT LIỆU' : 'TỔNG HỢP THEO VẬT LIỆU')
      let cy = by + 7
      for (const r of [t.header, ...t.rows]) {
        rect('BANG', x0, cy, width, ROW_H)
        let cx = x0
        r.forEach((c, i) => {
          if (i) line('BANG', [cx, cy], [cx, cy + ROW_H])
          text('BANG', [cx + 1.2, cy + ROW_H / 2 + 0.9], 2.5, fit(c, base[i]! * k - 2, 2.5))
          cx += base[i]! * k
        })
        cy += ROW_H
      }
      by = cy + 8
    }
  })
  g(0, 'ENDSEC'); g(0, 'EOF')
  return o.join('\n') + '\n'
}

/** Tóm tắt bộ bản vẽ cho AI và thông báo. */
export function setSummary(set: DrawingSet): string {
  const views = set.pages.flatMap((p) => p.views.map((v) => v.d.label))
  return `Bộ bản vẽ khổ ${set.paper}, tỉ lệ 1:${set.scale}, ${set.pages.length} tờ: ${views.join(', ')}` +
    (set.pages.some((p) => p.kind === 'bom') ? `; bảng thống kê ${set.bom.parts.length} dòng, ${set.bom.materials.length} vật liệu` : '') +
    (set.warnings.length ? `. Lưu ý: ${set.warnings.join('; ')}` : '')
}
