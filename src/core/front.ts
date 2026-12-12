/**
 * Chia mặt trước tủ (bước 3 của luồng "Tạo sản phẩm"): tủ chia thành các khoang đứng (cột), mỗi khoang chia các ô
 * từ dưới lên: khoang treo, đợt, ngăn kéo, hộc mở, cánh kính. Từ cách chia sinh ra vách, đợt, thanh treo,
 * hộc kéo, cánh (gộp các ô liền nhau cùng loại cánh) và tay nắm, mỗi tấm có vai trò và vật liệu như block.
 * Chiều rộng khoang và chiều cao ô lưu dạng tỉ lệ (thường là mm lúc chia), nên đổi Rộng/Cao tủ vẫn giữ cách chia.
 * Thuần, không phụ thuộc giao diện: dùng chung cho màn Tạo sản phẩm, bảng Sản phẩm, Chat và cổng MCP.
 */
import type { BlockPart } from './blockKit'

export type ZoneKind = 'treo' | 'dot' | 'ngan-keo' | 'mo' | 'kinh'

/** Một ô trong khoang. h: tỉ lệ chiều cao; n: số đợt (đợt, hộc mở, kính) hoặc số ngăn kéo. */
export interface FrontZone { kind: ZoneKind; h: number; n?: number }
/** Một khoang đứng. w: tỉ lệ chiều rộng; zones: các ô từ dưới lên. */
export interface FrontColumn { w: number; zones: FrontZone[] }
export interface FrontLayout { columns: FrontColumn[] }

export const ZONE_KINDS: { id: ZoneKind; label: string; hint: string; count?: { label: string; min: number; max: number; def: number } }[] = [
  { id: 'treo', label: 'Khoang treo', hint: 'Thanh treo áo, có cánh' },
  { id: 'dot', label: 'Đợt', hint: 'Các đợt để đồ gấp, có cánh', count: { label: 'Số đợt', min: 0, max: 10, def: 2 } },
  { id: 'ngan-keo', label: 'Ngăn kéo', hint: 'Hộc kéo có ray, mặt ngăn kéo', count: { label: 'Số ngăn', min: 1, max: 8, def: 2 } },
  { id: 'mo', label: 'Hộc mở', hint: 'Không cánh, để trưng bày', count: { label: 'Số đợt', min: 0, max: 10, def: 1 } },
  { id: 'kinh', label: 'Cánh kính', hint: 'Đợt sau cánh kính', count: { label: 'Số đợt', min: 0, max: 10, def: 2 } }
]
export const zoneKind = (id: ZoneKind) => ZONE_KINDS.find((k) => k.id === id)!

const T = 18
const GAP = 3
const MAX_COLUMNS = 8
const MAX_ZONES = 6
export const MIN_COLUMN = 150
export const MIN_ZONE = 100

// ---------- Khung lọt lòng theo loại tủ ----------

/** Vùng chia của tủ (mm, toạ độ cục bộ của block): lọt lòng z0..z1, cánh phủ từ outer0 đến outer1. */
export interface FrontFrame {
  W: number
  D: number
  z0: number
  z1: number
  outer0: number
  outer1: number
  /** Chỗ tay nắm cánh: thấp (tủ treo), cao (tủ bếp dưới) hay tự chọn theo chiều cao cánh */
  handle: 'low' | 'high' | 'auto'
}

/** Các block chia được mặt trước. */
export const FRONT_BLOCKS = ['tu-ao', 'ke-sach', 'tu-ngan-keo', 'tu-bep-duoi', 'tu-bep-tren', 'ke-tivi'] as const
export const hasFront = (block: string): boolean => (FRONT_BLOCKS as readonly string[]).includes(block)
/** Thông số do cách chia mặt trước thay thế (ẩn khi đã chia). */
export const FRONT_REPLACES = ['doors', 'drawers', 'shelves', 'doorType', 'inside']

export function frontFrame(block: string, p: Record<string, number>): FrontFrame | null {
  const W = p['width'] ?? 0, D = p['depth'] ?? 0, H = p['height'] ?? 0
  switch (block) {
    case 'tu-ao': { const top = (p['topBox'] ?? 0) >= 250 ? p['topBox']! : 0; return { W, D, z0: 80 + T, z1: H - top - T, outer0: 80, outer1: H - top, handle: 'auto' } }
    case 'ke-sach': return { W, D, z0: T, z1: H - T, outer0: 0, outer1: H, handle: 'auto' }
    case 'tu-ngan-keo': return { W, D, z0: 60 + T, z1: H - T, outer0: 60, outer1: H, handle: 'auto' }
    case 'tu-bep-duoi': { const body = H - 20; return { W, D, z0: 100 + T, z1: body - T, outer0: 100, outer1: body - GAP, handle: 'high' } }
    case 'tu-bep-tren': return { W, D, z0: T, z1: H - T, outer0: 0, outer1: H, handle: 'low' }
    case 'ke-tivi': { const pl = p['mount'] === 1 ? 0 : 80; return { W, D, z0: pl + T, z1: H - T, outer0: pl, outer1: H, handle: 'auto' } }
    default: return null
  }
}

// ---------- Kiểm tra, chuẩn hoá ----------

const KINDS = new Set<ZoneKind>(ZONE_KINDS.map((k) => k.id))
const pos = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : d)

/** Đọc cách chia từ dữ liệu ngoài (tệp, AI). Sai cấu trúc thì trả undefined. */
export function asFront(x: unknown): FrontLayout | undefined {
  if (!x || typeof x !== 'object' || !Array.isArray((x as FrontLayout).columns)) return undefined
  const cols = (x as FrontLayout).columns.slice(0, MAX_COLUMNS)
  if (!cols.length) return undefined
  const columns: FrontColumn[] = []
  for (const c of cols) {
    if (!c || typeof c !== 'object' || !Array.isArray(c.zones) || !c.zones.length) return undefined
    const zones: FrontZone[] = []
    for (const z of c.zones.slice(0, MAX_ZONES)) {
      if (!z || !KINDS.has(z.kind)) return undefined
      const k = zoneKind(z.kind)
      const zone: FrontZone = { kind: z.kind, h: pos(z.h, 1) }
      if (k.count) zone.n = Math.min(k.count.max, Math.max(k.count.min, Math.round(typeof z.n === 'number' && Number.isFinite(z.n) ? z.n : k.count.def)))
      zones.push(zone)
    }
    columns.push({ w: pos(c.w, 1), zones })
  }
  return { columns }
}

// ---------- Hình học các ô ----------

export interface ZoneCell { kind: ZoneKind; n: number; z: number; h: number; outer0: number; outer1: number }
export interface ColumnCell { x: number; w: number; outer0: number; outer1: number; zones: ZoneCell[] }

const split = (total: number, weights: number[]): number[] => {
  const sum = weights.reduce((a, b) => a + b, 0) || 1
  return weights.map((w) => (total * w) / sum)
}

/** Vị trí thật (mm) của từng khoang và từng ô; giao diện vẽ theo đây nên khớp với hình 3D. */
export function frontCells(frame: FrontFrame, front: FrontLayout): ColumnCell[] {
  const nc = front.columns.length
  const widths = split(frame.W - 2 * T - (nc - 1) * T, front.columns.map((c) => c.w))
  let x = T
  return front.columns.map((c, i) => {
    const w = widths[i]!
    const col: ColumnCell = { x, w, outer0: i === 0 ? 0 : x - T / 2, outer1: i === nc - 1 ? frame.W : x + w + T / 2, zones: [] }
    const nz = c.zones.length
    const heights = split(frame.z1 - frame.z0 - (nz - 1) * T, c.zones.map((z) => z.h))
    let z = frame.z0
    c.zones.forEach((zn, j) => {
      const h = heights[j]!
      col.zones.push({ kind: zn.kind, n: zn.n ?? zoneKind(zn.kind).count?.def ?? 0, z, h, outer0: j === 0 ? frame.outer0 : z - T / 2, outer1: j === nz - 1 ? frame.outer1 : z + h + T / 2 })
      z += h + T
    })
    x += w + T
    return col
  })
}

/** Số cánh của một khoang theo bề rộng: mỗi cánh khoảng tới 600 mm (dung sai 50 mm). */
export const doorCount = (outerWidth: number): number => Math.max(1, Math.ceil((outerWidth - 50) / 600))
/** Số bản lề một cánh theo chiều cao. */
export const hingeCount = (h: number): number => (h <= 900 ? 2 : h <= 1600 ? 3 : 4)

type DoorType = 'go' | 'kinh' | null
const doorType = (k: ZoneKind): DoorType => (k === 'treo' || k === 'dot' ? 'go' : k === 'kinh' ? 'kinh' : null)

/** Các mảng cánh của khoang: ô liền nhau cùng loại cánh gộp thành một cánh cao. */
export function doorSpans(col: ColumnCell): { type: 'go' | 'kinh'; z0: number; z1: number }[] {
  const out: { type: 'go' | 'kinh'; z0: number; z1: number }[] = []
  for (const z of col.zones) {
    const t = doorType(z.kind)
    const last = out[out.length - 1]
    if (!t) { out.push({ type: 'go', z0: NaN, z1: NaN }); continue }
    if (last && last.type === t && !Number.isNaN(last.z1) && Math.abs(last.z1 - z.outer0) < 1e-6) last.z1 = z.outer1
    else out.push({ type: t, z0: z.outer0, z1: z.outer1 })
  }
  return out.filter((s) => !Number.isNaN(s.z0))
}

export interface FrontMats { body: string; door: string; glass?: string }

/** Các tấm sinh ra từ cách chia (không gồm thân tủ: hông, nóc, đáy, hậu). */
export function frontParts(name: string, frame: FrontFrame, front: FrontLayout, mats: FrontMats): BlockPart[] {
  const out: BlockPart[] = []
  const cells = frontCells(frame, front)
  const { D } = frame
  const cnt: Record<string, number> = {}
  const next = (k: string) => (cnt[k] = (cnt[k] ?? 0) + 1)
  const handleZ = (z0: number, z1: number): number => {
    const h = z1 - z0
    if (frame.handle === 'low') return z0 + 40
    if (frame.handle === 'high') return z1 - 240
    return h > 1200 ? Math.min(z1 - 240, Math.max(z0 + 80, 1000)) : z0 + h / 2 - 80
  }
  cells.forEach((col, i) => {
    if (i > 0) out.push({ name: `${name}: Vách đứng ${next('vd')}`, role: 'hong', mat: mats.body, x: col.x - T, f: 0, z: frame.z0, w: T, d: D - 8, h: frame.z1 - frame.z0 })
    col.zones.forEach((zn, j) => {
      if (j > 0) out.push({ name: `${name}: Vách ngang ${next('vn')}`, role: 'ke', mat: mats.body, x: col.x, f: 0, z: zn.z - T, w: col.w, d: D - 8, h: T })
      if (zn.kind === 'treo') {
        if (zn.h >= 300) out.push({ name: `${name}: Thanh treo ${next('tt')}`, role: 'thanh-treo', mat: 'm-inox', x: col.x, f: D / 2 - 12, z: zn.z + zn.h - 70, w: col.w, d: 25, h: 25 })
      } else if (zn.kind === 'ngan-keo') {
        const n = Math.max(1, zn.n)
        const ow = col.outer1 - col.outer0
        const fh = (zn.outer1 - zn.outer0 - GAP * (n + 1)) / n
        const ih = (zn.h - GAP * (n + 1)) / n
        for (let k = 0; k < n; k++) {
          const c = next('nk')
          const fz = zn.outer0 + GAP + k * (fh + GAP)
          out.push({ name: `${name}: Mặt ngăn kéo ${c}`, role: 'ngan-keo', mat: mats.door, x: col.outer0 + GAP / 2, f: -T, z: fz, w: ow - GAP, d: T, h: fh })
          out.push({ name: `${name}: Tay nắm ngăn ${c}`, role: 'tay-nam', mat: 'm-inox', x: col.outer0 + ow / 2 - 80, f: -T - 25, z: fz + fh / 2 - 7, w: 160, d: 25, h: 15 })
          // Hộc kéo: hai thành, hậu hộc, đáy hộc; chừa 13 mm mỗi bên cho ray
          const bz = zn.z + GAP + k * (ih + GAP), bh = Math.max(60, ih - 40), bw = col.w - 26, bd = Math.max(200, D - 60)
          out.push({ name: `${name}: Thành hộc kéo ${c}`, role: 'than', mat: mats.body, x: col.x + 13, f: 10, z: bz, w: T, d: bd, h: bh })
          out.push({ name: `${name}: Thành hộc kéo ${c}`, role: 'than', mat: mats.body, x: col.x + 13 + bw - T, f: 10, z: bz, w: T, d: bd, h: bh })
          out.push({ name: `${name}: Hậu hộc kéo ${c}`, role: 'than', mat: mats.body, x: col.x + 13 + T, f: 10 + bd - T, z: bz, w: bw - 2 * T, d: T, h: bh })
          out.push({ name: `${name}: Đáy hộc kéo ${c}`, role: 'vach-hau', mat: 'm-mdf-xam', x: col.x + 13 + T, f: 10, z: bz, w: bw - 2 * T, d: bd - T, h: 8 })
        }
      } else {
        const n = zn.n
        const step = zn.h / (n + 1)
        for (let k = 1; k <= n; k++) out.push({ name: `${name}: Đợt ${next('dot')}`, role: 'ke', mat: mats.body, x: col.x, f: 20, z: zn.z + step * k - T / 2, w: col.w, d: D - 28, h: T })
      }
    })
    // Cánh: mỗi mảng chia đều theo bề rộng khoang, tay nắm phía mở
    const ow = col.outer1 - col.outer0
    const nd = doorCount(ow)
    const dw = (ow - GAP * (nd + 1)) / nd
    for (const s of doorSpans(col)) {
      const z = s.z0 + GAP / 2, h = s.z1 - s.z0 - GAP
      for (let k = 0; k < nd; k++) {
        const c = next(s.type === 'kinh' ? 'ck' : 'c')
        const x = col.outer0 + GAP + k * (dw + GAP)
        out.push(s.type === 'kinh'
          ? { name: `${name}: Cánh kính ${c}`, role: 'kinh', mat: mats.glass ?? 'm-kinh', x, f: -T, z, w: dw, d: T, h }
          : { name: `${name}: Cánh ${c}`, role: 'canh', mat: mats.door, x, f: -T, z, w: dw, d: T, h })
        // Một cánh: tay nắm phía gần giữa tủ; nhiều cánh: cặp cánh mở ra hai bên
        const right = nd === 1 ? col.outer0 + ow / 2 < frame.W / 2 : k % 2 === 0 && k < nd - 1
        out.push({ name: `${name}: Tay nắm ${next('tn')}`, role: 'tay-nam', mat: 'm-inox', x: right ? x + dw - 40 : x + 25, f: -T - 25, z: handleZ(z, z + h), w: 15, d: 25, h: 160 })
      }
    }
  })
  return out
}

// ---------- Cách chia mặc định, mẫu chia sẵn ----------

const Z = (kind: ZoneKind, h: number, n?: number): FrontZone => (n === undefined ? { kind, h } : { kind, h, n })

/** Khoang theo số cánh: ghép cặp hai cánh một khoang, lẻ thì một khoang một cánh. */
function columnsForDoors(W: number, doors: number, zones: (two: boolean) => FrontZone[]): FrontLayout {
  const n = Math.max(1, Math.round(doors))
  const pairs = Math.floor(n / 2), single = n % 2
  const cols: FrontColumn[] = []
  for (let i = 0; i < pairs; i++) cols.push({ w: 2, zones: zones(true) })
  if (single) cols.push({ w: 1, zones: zones(false) })
  // Khoang một cánh mà rộng quá 600 thì tách thành nhiều khoang
  if (cols.length === 1 && !pairs && W > 700) return { columns: [{ w: 1, zones: zones(false) }, { w: 1, zones: zones(false) }] }
  return { columns: cols }
}

/** Cách chia ứng với thông số cũ (số cánh, số đợt, số ngăn) để bước 3 bắt đầu giống bước 2. */
export function defaultFront(block: string, p: Record<string, number>): FrontLayout | undefined {
  const W = p['width'] ?? 1000, H = p['height'] ?? 2000
  switch (block) {
    case 'tu-ao': return columnsForDoors(W, p['doors'] ?? 2, (two) => two ? [Z('treo', H - 600), Z('dot', 520, 0)] : [Z('dot', 1, 4)])
    case 'ke-sach': { const nc = W - 36 > 900 ? Math.ceil((W - 36) / 900) : 1; return { columns: Array.from({ length: nc }, () => ({ w: 1, zones: [Z('mo', 1, p['shelves'] ?? 4)] })) } }
    case 'tu-ngan-keo': { const nc = W > 900 ? 2 : 1; return { columns: Array.from({ length: nc }, () => ({ w: 1, zones: [Z('ngan-keo', 1, p['drawers'] ?? 2)] })) } }
    case 'tu-bep-duoi': return columnsForDoors(W, p['doors'] ?? 2, () => [Z('dot', 1, 1)])
    case 'tu-bep-tren': return columnsForDoors(W, p['doors'] ?? 2, () => [Z('dot', 1, 1)])
    case 'ke-tivi': return { columns: [{ w: 1, zones: [Z('ngan-keo', 1, 1)] }, { w: 1, zones: [Z('mo', 1, 0)] }, { w: 1, zones: [Z('ngan-keo', 1, 1)] }] }
    default: return undefined
  }
}

/** Mẫu chia sẵn theo loại tủ, cho người không chuyên chọn nhanh. */
export const FRONT_PRESETS: Record<string, { id: string; label: string; make: (p: Record<string, number>) => FrontLayout }[]> = {
  'tu-ao': [
    { id: 'treo-dot', label: 'Treo + đợt', make: (p) => defaultFront('tu-ao', p)! },
    { id: 'treo-ngan-keo', label: 'Treo + ngăn kéo dưới', make: (p) => ({ columns: [{ w: 2, zones: [Z('ngan-keo', 500, 2), Z('treo', 1300), Z('dot', 500, 0)] }, { w: 1, zones: [Z('dot', 1, 5)] }, ...(p['width']! > 1500 ? [{ w: 2, zones: [Z('treo', 1700), Z('dot', 500, 0)] }] : [])] }) },
    { id: 'treo-2-tang', label: 'Treo hai tầng (áo ngắn)', make: () => ({ columns: [{ w: 2, zones: [Z('treo', 1), Z('treo', 1), Z('dot', 0.5, 0)] }, { w: 1, zones: [Z('dot', 1, 5)] }] }) },
    { id: 'kinh-giua', label: 'Có khoang kính trưng bày', make: () => ({ columns: [{ w: 2, zones: [Z('treo', 1700), Z('dot', 500, 0)] }, { w: 1, zones: [Z('ngan-keo', 1, 3), Z('kinh', 3, 3)] }, { w: 2, zones: [Z('treo', 1700), Z('dot', 500, 0)] }] }) }
  ],
  'ke-sach': [
    { id: 'mo', label: 'Mở toàn bộ', make: (p) => defaultFront('ke-sach', p)! },
    { id: 'canh-duoi', label: 'Có cánh phía dưới', make: (p) => ({ columns: defaultFront('ke-sach', p)!.columns.map(() => ({ w: 1, zones: [Z('dot', 700, 1), Z('mo', 1, 3)] })) }) },
    { id: 'kinh', label: 'Tủ sách cánh kính', make: (p) => ({ columns: defaultFront('ke-sach', p)!.columns.map(() => ({ w: 1, zones: [Z('dot', 700, 1), Z('kinh', 1, 3)] })) }) }
  ],
  'tu-ngan-keo': [
    { id: 'keo', label: 'Toàn ngăn kéo', make: (p) => defaultFront('tu-ngan-keo', p)! },
    { id: 'keo-canh', label: 'Ngăn kéo trên, cánh dưới', make: () => ({ columns: [{ w: 1, zones: [Z('dot', 2, 1), Z('ngan-keo', 1, 1)] }] }) },
    { id: 'giay', label: 'Tủ giày (cánh, nhiều đợt)', make: (p) => ({ columns: Array.from({ length: p['width']! > 700 ? 2 : 1 }, () => ({ w: 1, zones: [Z('dot', 1, 4)] })) }) }
  ],
  'tu-bep-duoi': [
    { id: 'canh', label: 'Cánh, một đợt', make: (p) => defaultFront('tu-bep-duoi', p)! },
    { id: 'keo-canh', label: 'Một khoang ngăn kéo', make: (p) => ({ columns: [{ w: 1, zones: [Z('ngan-keo', 1, 3)] }, ...defaultFront('tu-bep-duoi', { ...p, doors: Math.max(1, (p['doors'] ?? 2) - 1) })!.columns.map((c) => ({ ...c, w: c.w === 2 ? 2 : 1 }))] }) }
  ],
  'tu-bep-tren': [
    { id: 'canh', label: 'Cánh gỗ', make: (p) => defaultFront('tu-bep-tren', p)! },
    { id: 'kinh', label: 'Cánh kính', make: (p) => ({ columns: defaultFront('tu-bep-tren', p)!.columns.map((c) => ({ w: c.w, zones: [Z('kinh', 1, 1)] })) }) }
  ],
  'ke-tivi': [
    { id: 'keo-mo-keo', label: 'Ngăn kéo hai bên, hộc mở giữa', make: (p) => defaultFront('ke-tivi', p)! },
    { id: 'canh', label: 'Toàn cánh', make: () => ({ columns: [{ w: 1, zones: [Z('dot', 1, 0)] }, { w: 1, zones: [Z('dot', 1, 0)] }, { w: 1, zones: [Z('dot', 1, 0)] }] }) }
  ]
}

// ---------- Sửa cách chia (thuần) ----------

const clone = (f: FrontLayout): FrontLayout => ({ columns: f.columns.map((c) => ({ w: c.w, zones: c.zones.map((z) => ({ ...z })) })) })

/** Đổi tỉ lệ sang mm theo khung hiện tại, để sửa bằng số. */
export function frontInMm(frame: FrontFrame, front: FrontLayout): FrontLayout {
  const cells = frontCells(frame, front)
  return { columns: front.columns.map((c, i) => ({ w: Math.round(cells[i]!.w), zones: c.zones.map((z, j) => ({ ...z, h: Math.round(cells[i]!.zones[j]!.h) })) })) }
}

export function setZoneKind(front: FrontLayout, ci: number, zi: number, kind: ZoneKind): FrontLayout {
  const f = clone(front)
  const z = f.columns[ci]?.zones[zi]
  if (!z) return front
  const k = zoneKind(kind)
  const n = k.count ? Math.min(k.count.max, Math.max(k.count.min, z.n ?? k.count.def)) : undefined
  f.columns[ci]!.zones[zi] = n === undefined ? { kind, h: z.h } : { kind, h: z.h, n }
  return f
}

export function setZoneCount(front: FrontLayout, ci: number, zi: number, n: number): FrontLayout {
  const f = clone(front)
  const z = f.columns[ci]?.zones[zi]
  const k = z ? zoneKind(z.kind).count : undefined
  if (!z || !k) return front
  z.n = Math.min(k.max, Math.max(k.min, Math.round(n)))
  return f
}

/** Chia đôi một ô theo chiều cao (ô mới ở trên, cùng loại). */
export function splitZone(front: FrontLayout, ci: number, zi: number): FrontLayout {
  const f = clone(front)
  const col = f.columns[ci]
  const z = col?.zones[zi]
  if (!col || !z || col.zones.length >= MAX_ZONES) return front
  col.zones.splice(zi, 1, { ...z, h: z.h / 2 }, { ...z, h: z.h / 2 })
  return f
}

/** Bỏ một ô: ô bên dưới (hoặc trên) nhận phần chiều cao. */
export function removeZone(front: FrontLayout, ci: number, zi: number): FrontLayout {
  const f = clone(front)
  const col = f.columns[ci]
  if (!col || col.zones.length <= 1 || !col.zones[zi]) return front
  const [z] = col.zones.splice(zi, 1)
  col.zones[Math.max(0, zi - 1)]!.h += z!.h
  return f
}

/** Thêm một khoang bên phải khoang ci, chia đôi bề rộng khoang đó. */
export function addColumn(front: FrontLayout, ci: number): FrontLayout {
  const f = clone(front)
  const col = f.columns[ci]
  if (!col || f.columns.length >= MAX_COLUMNS) return front
  col.w /= 2
  f.columns.splice(ci + 1, 0, { w: col.w, zones: col.zones.map((z) => ({ ...z })) })
  return f
}

export function removeColumn(front: FrontLayout, ci: number): FrontLayout {
  const f = clone(front)
  if (f.columns.length <= 1 || !f.columns[ci]) return front
  const [c] = f.columns.splice(ci, 1)
  f.columns[Math.max(0, ci - 1)]!.w += c!.w
  return f
}

/** Đặt bề rộng khoang ci (mm lọt lòng); các khoang khác chia phần còn lại theo tỉ lệ cũ. */
export function setColumnWidth(frame: FrontFrame, front: FrontLayout, ci: number, mm: number): FrontLayout {
  const f = frontInMm(frame, front)
  if (!f.columns[ci] || f.columns.length < 2) return front
  const total = f.columns.reduce((a, c) => a + c.w, 0)
  const v = Math.min(total - MIN_COLUMN * (f.columns.length - 1), Math.max(MIN_COLUMN, mm))
  const rest = total - f.columns[ci]!.w
  f.columns.forEach((c, i) => { c.w = i === ci ? v : Math.max(MIN_COLUMN, (c.w * (total - v)) / (rest || 1)) })
  return f
}

/** Đặt chiều cao ô (mm lọt lòng); các ô khác trong khoang chia phần còn lại theo tỉ lệ cũ. */
export function setZoneHeight(frame: FrontFrame, front: FrontLayout, ci: number, zi: number, mm: number): FrontLayout {
  const f = frontInMm(frame, front)
  const col = f.columns[ci]
  if (!col?.zones[zi] || col.zones.length < 2) return front
  const total = col.zones.reduce((a, z) => a + z.h, 0)
  const v = Math.min(total - MIN_ZONE * (col.zones.length - 1), Math.max(MIN_ZONE, mm))
  const rest = total - col.zones[zi]!.h
  col.zones.forEach((z, j) => { z.h = j === zi ? v : Math.max(MIN_ZONE, (z.h * (total - v)) / (rest || 1)) })
  return f
}

/** Kéo vách giữa khoang ci và ci + 1: chỉ hai khoang này đổi bề rộng. left: bề rộng mới của khoang ci (mm). */
export function dragColumnDivider(frame: FrontFrame, front: FrontLayout, ci: number, left: number): FrontLayout {
  const f = frontInMm(frame, front)
  const a = f.columns[ci], b = f.columns[ci + 1]
  if (!a || !b) return front
  const pair = a.w + b.w
  a.w = Math.min(pair - MIN_COLUMN, Math.max(MIN_COLUMN, Math.round(left)))
  b.w = pair - a.w
  return f
}

/** Kéo vách ngang giữa ô zi và zi + 1 của khoang ci. below: chiều cao mới của ô zi (mm). */
export function dragZoneDivider(frame: FrontFrame, front: FrontLayout, ci: number, zi: number, below: number): FrontLayout {
  const f = frontInMm(frame, front)
  const col = f.columns[ci]
  const a = col?.zones[zi], b = col?.zones[zi + 1]
  if (!a || !b) return front
  const pair = a.h + b.h
  a.h = Math.min(pair - MIN_ZONE, Math.max(MIN_ZONE, Math.round(below)))
  b.h = pair - a.h
  return f
}

// ---------- Kiểm tra theo thói quen dùng ----------

export interface FrontIssue { column: number; zone?: number; message: string }

/** Cảnh báo cách chia khác thói quen dùng: đợt võng, khoang treo thấp, ngăn kéo quá cao, cánh quá cao. */
export function frontIssues(frame: FrontFrame, front: FrontLayout, floor = 0): FrontIssue[] {
  const out: FrontIssue[] = []
  const cells = frontCells(frame, front)
  cells.forEach((col, i) => {
    const w = Math.round(col.w)
    col.zones.forEach((z, j) => {
      const h = Math.round(z.h)
      const where = `Khoang ${i + 1}, ô ${j + 1}`
      if ((z.kind === 'dot' || z.kind === 'mo' || z.kind === 'kinh') && z.n > 0 && w > 900) out.push({ column: i, zone: j, message: `${where}: đợt dài ${w} mm sẽ võng khi chất đồ. Nên chia khoang hẹp hơn 900 mm.` })
      if (z.kind === 'treo' && h < 800) out.push({ column: i, zone: j, message: `${where}: khoang treo cao ${h} mm chỉ treo được đồ gấp đôi. Áo sơ mi cần khoảng 950 mm, váy và áo dài cần 1400 mm.` })
      if (z.kind === 'treo' && w < 300) out.push({ column: i, zone: j, message: `${where}: khoang treo rộng ${w} mm, quá hẹp để treo móc.` })
      if (z.kind === 'ngan-keo') {
        const fh = (z.h - GAP * (z.n + 1)) / Math.max(1, z.n)
        if (fh < 110) out.push({ column: i, zone: j, message: `${where}: mỗi ngăn kéo chỉ cao ${Math.round(fh)} mm, khó đựng đồ. Nên bớt số ngăn hoặc tăng chiều cao ô.` })
        if (floor + z.z + z.h > 1400) out.push({ column: i, zone: j, message: `${where}: ngăn kéo lên tới ${Math.round(floor + z.z + z.h)} mm so với sàn, quá tầm nhìn và tầm với. Nên đặt ngăn kéo dưới 1200 mm.` })
        if (w > 1000) out.push({ column: i, zone: j, message: `${where}: ngăn kéo rộng ${w} mm, ray dễ lệch. Nên dưới 1000 mm.` })
      }
    })
    if (i === cells.length - 1 && frame.D < 520 && cells.some((c) => c.zones.some((z) => z.kind === 'treo'))) out.push({ column: -1, message: `Tủ sâu ${frame.D} mm: móc áo sẽ chạm cánh. Khoang treo cần thân tủ sâu từ 550 mm.` })
    for (const s of doorSpans(col)) if (s.z1 - s.z0 > 2400) out.push({ column: i, message: `Khoang ${i + 1}: cánh cao ${Math.round(s.z1 - s.z0)} mm dễ cong vênh. Nên thêm một ô phía trên để chia cánh.` })
  })
  return out
}

/** Mô tả ngắn cách chia (cho AI đọc và hiện trong bảng). */
export function frontText(front: FrontLayout): string {
  return front.columns.map((c, i) => `Khoang ${i + 1}: ${c.zones.map((z) => {
    const k = zoneKind(z.kind)
    return k.count ? `${k.label.toLowerCase()} ${z.n ?? k.count.def}` : k.label.toLowerCase()
  }).join(' + ')} (từ dưới lên)`).join('; ')
}
