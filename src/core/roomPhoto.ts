/**
 * Ảnh cả phòng → nhiều món 3D cùng lúc (P2 luồng liền mạch).
 *
 * Mỗi món là một khung khoanh trên ảnh (người dùng kéo tay hoặc AI nhìn ảnh liệt kê) kèm loại sản phẩm.
 * Một số đo thật của một món (hoặc bề rộng bức tường) cho ra tỉ lệ mm/điểm ảnh dùng chung, từ đó suy kích thước
 * các món còn lại. Món sát tường xếp thành hàng dọc tường sau theo thứ tự trái → phải như trong ảnh, món đứng
 * giữa phòng (bàn trà, ghế, bàn ăn...) đặt lên phía trước. Kết quả là một mô hình có sàn, tường và các sản phẩm
 * (Model3.products) để sửa tiếp ở Dựng 3D.
 *
 * Ảnh chụp có phối cảnh nên tỉ lệ chỉ đúng cho các món cùng khoảng cách tới máy; coi là bản nháp để sửa số.
 * Chưa tách món tự động bằng model phân đoạn (SAM 2), vì cần máy chủ GPU; AI nhìn ảnh hoặc khoanh tay thay thế.
 */
import { blockDef } from './blocks'
import { productFromPhoto, type PixelBox } from './imageProduct'
import { addBox, bounds, emptyModel, faceList, type Model3 } from './model3d'
import { buildProduct } from './products'
import { applyPaints, productTypes } from './productTypes'
import type { Swatch } from './swatches'

export interface RoomItem {
  block: string
  /** Khung khoanh món trong ảnh (điểm ảnh) */
  box: PixelBox
  name?: string
  /** Số đo thật người dùng biết (mm) */
  width?: number
  height?: number
  depth?: number
  doors?: number
  drawers?: number
  shelves?: number
  /** Ước lượng của AI (mm), chỉ dùng khi không có số đo thật hay tỉ lệ */
  guessWidth?: number
  /** true: sát tường; false: đứng giữa phòng; bỏ trống thì tự đoán */
  wall?: boolean
  /** Màu theo vai trò bộ phận, #rrggbb */
  colors?: Record<string, string>
}

export interface RoomOptions {
  /** Kích thước ảnh (điểm ảnh) */
  image: { w: number; h: number }
  /** Bề rộng thật của cả khung ảnh ở mặt tường (mm), nếu biết */
  wallWidth?: number
  /** Thêm sàn và tường sau (mặc định có) */
  shell?: boolean
  swatches?: Swatch[]
  /** Mô hình có sẵn để thêm vào (món đặt sang bên phải phần đã có, không thêm sàn tường) */
  base?: Model3
}

export interface RoomPlaced {
  index: number
  block: string
  name: string
  productId: string
  params: Record<string, number>
  size: { w: number; d: number; h: number }
  at: [number, number, number]
  wall: boolean
  /** Kích thước lấy từ đâu */
  source: 'đo' | 'tỉ lệ ảnh' | 'AI ước' | 'cỡ phổ biến'
}

export interface RoomResult {
  model: Model3
  placed: RoomPlaced[]
  /** mm trên mỗi điểm ảnh dùng chung, nếu suy được */
  mmPerPx?: number
  room: { w: number; d: number }
  notes: string[]
}

/** Loại đứng giữa phòng (không dựa tường) khi AI hay người dùng không nói rõ. */
const CENTER_HINT = /^(ban-tra|ban-an|ghe-an|ghe-don|ghe-bar|don|dao-bep)$/
/** Loại treo tường: đặt lên cao theo chân khung trong ảnh, không có thì theo cao thường gặp. */
const HANG: Record<string, number> = { 'tu-bep-tren': 1450, 'ke-treo': 1200, 'ban-tho-treo': 1300, 'dieu-hoa': 2100, 'tu-guong': 1100, tivi: 900 }

/** Món này sát tường hay giữa phòng: nói rõ thì theo, không thì theo loại và chân khung trong ảnh. */
export function isWallItem(item: RoomItem, wallFloorY: number | undefined, imageH: number): boolean {
  if (item.wall !== undefined) return item.wall
  if (CENTER_HINT.test(item.block)) return false
  if (wallFloorY !== undefined && item.box.y + item.box.h > wallFloorY + imageH * 0.08) return false
  return true
}

/**
 * Tỉ lệ mm/điểm ảnh: lấy từ món có số đo thật (trung bình nếu nhiều món), không có thì từ bề rộng tường.
 * Chỉ món sát tường được dùng làm thước, vì món giữa phòng gần máy hơn nên to hơn trên ảnh.
 */
export function roomScale(items: RoomItem[], opts: Pick<RoomOptions, 'image' | 'wallWidth'>): number | undefined {
  const floor = wallFloor(items)
  const refs: number[] = []
  for (const it of items) {
    if (!isWallItem(it, floor, opts.image.h)) continue
    if (it.width && it.box.w > 4) refs.push(it.width / it.box.w)
    else if (it.height && it.box.h > 4 && blockDef(it.block)?.params.some((p) => p.key === 'height')) refs.push(it.height / it.box.h)
  }
  if (refs.length) return refs.reduce((a, b) => a + b, 0) / refs.length
  if (opts.wallWidth && opts.image.w > 0) return opts.wallWidth / opts.image.w
  return undefined
}

/** Chân tường ước theo chân khung của món đã nói rõ sát tường hoặc loại hay dựa tường. */
function wallFloor(items: RoomItem[]): number | undefined {
  const ys = items.filter((it) => HANG[it.block] === undefined && (it.wall === true || (it.wall === undefined && !CENTER_HINT.test(it.block)))).map((it) => it.box.y + it.box.h).sort((a, b) => a - b)
  return ys.length ? ys[Math.floor(ys.length / 2)] : undefined
}

/** Đẩy các món trong một hàng sang phải cho khỏi chồng nhau, giữ thứ tự và vị trí gần đúng như ảnh. */
function spread(row: { x: number; w: number }[], gap: number): void {
  row.sort((a, b) => a.x - b.x)
  for (let i = 1; i < row.length; i++) {
    const prev = row[i - 1]!, cur = row[i]!
    if (cur.x < prev.x + prev.w + gap) cur.x = prev.x + prev.w + gap
  }
}

/** Cao đặt món treo tường (mm): từ khoảng cách chân khung tới chân tường trong ảnh, không có thì theo loại. */
function hangZ(it: RoomItem, floor: number | undefined, pxToMm: number): number {
  const def = HANG[it.block]
  if (def === undefined) return 0
  if (floor === undefined) return def
  const z = Math.round(((floor - (it.box.y + it.box.h)) * pxToMm) / 10) * 10
  return z > 300 && z < 2600 ? z : def
}

/** Dựng cả phòng từ danh sách món đã khoanh. */
export function roomFromPhoto(items: RoomItem[], opts: RoomOptions): RoomResult {
  const notes: string[] = []
  const valid = items.filter((it) => blockDef(it.block) && it.box.w > 0 && it.box.h > 0)
  if (valid.length < items.length) notes.push(`Bỏ ${items.length - valid.length} món không rõ loại hoặc khung khoanh rỗng`)
  const scale = roomScale(valid, opts)
  if (!scale) notes.push('Chưa có số đo thật nào nên kích thước theo AI ước hoặc cỡ phổ biến; gõ bề rộng thật của một món để các món khác suy theo')
  const floor = wallFloor(valid)

  // Thông số từng món
  const sized = valid.map((it, index) => {
    const def = blockDef(it.block)!
    const hasUp = def.params.some((p) => p.key === 'height' || p.key === 'headboard' || p.key === 'seatHeight')
    const wall = isWallItem(it, floor, opts.image.h)
    let width = it.width, source: RoomPlaced['source'] = 'đo'
    if (!width && !it.height) {
      // Món giữa phòng đứng gần máy hơn tường nên trông to hơn: chỉ lấy tỉ lệ ảnh cho món sát tường
      if (scale && wall) { width = Math.round((it.box.w * scale) / 10) * 10; source = 'tỉ lệ ảnh' }
      else if (it.guessWidth) { width = it.guessWidth; source = 'AI ước' }
      else source = 'cỡ phổ biến'
    }
    const known = { ...(width ? { width } : {}), ...(it.height && hasUp ? { height: it.height } : {}), ...(it.depth ? { depth: it.depth } : {}), ...(it.doors ? { doors: it.doors } : {}), ...(it.drawers ? { drawers: it.drawers } : {}), ...(it.shelves ? { shelves: it.shelves } : {}) }
    const p = productFromPhoto({ block: it.block, box: { w: it.box.w, h: it.box.h }, known, ...(it.colors ? { colors: it.colors } : {}), ...(opts.swatches ? { swatches: opts.swatches } : {}) })
    for (const n of p.notes) if (!/Chiều sâu lấy theo|Chưa nhập số đo/.test(n)) notes.push(`${it.name ?? def.label}: ${n}`)
    return { it, index, def, wall, source, params: p.params, paints: p.paints }
  })

  // Dựng thử từng món để biết kích thước thật (một số loại cộng thêm chân, đầu giường...)
  const trial = sized.map((s) => ({ ...s, size: buildProduct(emptyModel(), s.it.block, s.params).size }))
  const pxToMm = scale ?? (() => {
    // Không có thước: lấy trung bình mm/px của các món theo cỡ đã có, đủ để giữ thứ tự và khoảng cách tương đối
    const r = trial.filter((t) => t.wall).map((t) => t.size.w / t.it.box.w)
    return r.length ? r.reduce((a, b) => a + b, 0) / r.length : 3
  })()

  const hung = (t: { it: RoomItem }) => HANG[t.it.block] !== undefined
  const wallRow = trial.filter((t) => t.wall && !hung(t)).map((t) => ({ t, x: Math.round(t.it.box.x * pxToMm), w: t.size.w }))
  // Món treo tường nằm trên các món đặt sàn nên xếp thành hàng riêng
  const hangRow = trial.filter((t) => t.wall && hung(t)).map((t) => ({ t, x: Math.round(t.it.box.x * pxToMm), w: t.size.w }))
  const midRow = trial.filter((t) => !t.wall).map((t) => ({ t, x: Math.round((t.it.box.x + t.it.box.w / 2) * pxToMm - t.size.w / 2), w: t.size.w }))
  spread(wallRow, 20); spread(hangRow, 20); spread(midRow, 300)
  const left = Math.min(0, ...wallRow.map((r) => r.x), ...hangRow.map((r) => r.x), ...midRow.map((r) => r.x))
  for (const r of [...wallRow, ...hangRow, ...midRow]) r.x -= left
  const wallDepth = Math.max(0, ...wallRow.map((r) => r.t.size.d))
  // Lối đi 800 mm giữa hàng sát tường và món giữa phòng
  const midY = -(wallDepth + (wallRow.length ? 800 : 0))

  const margin = 300
  const roomW = Math.max(2400, ...[...wallRow, ...hangRow, ...midRow].map((r) => r.x + r.w)) + 2 * margin
  const roomD = Math.max(3000, -midY + Math.max(0, ...midRow.map((r) => r.t.size.d)) + 1200)
  const base = opts.base && faceList(opts.base).length ? opts.base : undefined
  let model = base ?? emptyModel()
  if (base) {
    const b = bounds(base)
    const dx = (b ? Math.ceil(b.max[0] / 100) * 100 : 0) + 1000
    for (const r of [...wallRow, ...hangRow, ...midRow]) r.x += dx
  }
  if (opts.shell !== false && !base) {
    model = addBox(model, [roomW / 2 - margin, -roomD / 2, -20], roomW, roomD, 20, { name: 'Phòng:Sàn', color: '#d9cdb8' }).model
    model = addBox(model, [roomW / 2 - margin, 50, 0], roomW, 100, 2800, { name: 'Phòng:Tường sau', color: '#eeeae2' }).model
  }

  const placed: RoomPlaced[] = []
  for (const r of [...wallRow, ...hangRow, ...midRow].sort((a, b) => a.t.index - b.t.index)) {
    const y = r.t.wall ? 0 : midY
    const at: [number, number, number] = [r.x, y, r.t.wall ? hangZ(r.t.it, floor, pxToMm) : 0]
    const name = r.t.it.name ?? r.t.def.label
    const b = buildProduct(model, r.t.it.block, r.t.params, at, 0, name, 'room-photo')
    model = Object.keys(r.t.paints).length ? applyPaints(b.model, b.groupIds, r.t.paints) : b.model
    placed.push({ index: r.t.index, block: r.t.it.block, name, productId: b.productId, params: b.params, size: b.size, at, wall: r.t.wall, source: r.t.source })
  }
  return { model, placed, ...(scale ? { mmPerPx: Math.round(scale * 1000) / 1000 } : {}), room: { w: Math.round(roomW), d: Math.round(roomD) }, notes }
}

// ---------- AI nhìn ảnh phòng ----------

/** Câu hỏi gửi model nhìn ảnh: liệt kê mọi món nội thất kèm khung theo tỉ lệ 0..1, trả JSON. */
export function roomGuessPrompt(): string {
  const types = productTypes().map((t) => `${t.block} (${t.label})`).join(', ')
  return [
    'Ảnh là một căn phòng có nhiều món nội thất. Liệt kê từng món và trả lời CHỈ bằng một khối JSON dạng {"items":[...]}, không giải thích.',
    `Mỗi món: "block" là một mã trong danh sách: ${types}. Món không có trong danh sách thì bỏ qua (đồ trang trí, đèn, rèm, cây).`,
    '"name": tên ngắn tiếng Việt; "box": [x, y, rộng, cao] của khung bao món, theo tỉ lệ 0..1 của ảnh (gốc ở góc trên bên trái);',
    '"wall": true nếu món dựa tường, false nếu đứng giữa phòng; "width": ước bề rộng thật (mm) theo cỡ thường gặp ở Việt Nam;',
    '"doors", "drawers", "shelves": số cánh, ngăn kéo, đợt nhìn thấy (bỏ trống nếu không có);',
    '"colors": màu theo bộ phận {"vai-tro": "#rrggbb"}; vai trò: canh, ngan-keo, than, hong, mat-ban, chan, khung, nem, tay-nam.',
    'Ví dụ: {"items":[{"block":"tu-ao","name":"Tủ áo","box":[0.05,0.2,0.3,0.7],"wall":true,"width":1600,"doors":3,"colors":{"canh":"#e9e4da"}}]}'
  ].join('\n')
}

const num = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = typeof v === 'string' ? Number(v.replace(/[^\d.]/g, '')) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n) : undefined
}

/** Bóc danh sách món trong câu trả lời của AI, đổi khung tỉ lệ thành điểm ảnh. Chịu được ```json, chữ thừa, mảng trần. */
export function parseRoomGuess(text: string, image: { w: number; h: number }): RoomItem[] {
  const s = text.search(/[[{]/), e = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'))
  if (s < 0 || e <= s) return []
  let o: unknown
  try { o = JSON.parse(text.slice(s, e + 1)) } catch { return [] }
  const arr = Array.isArray(o) ? o : o && typeof o === 'object' && Array.isArray((o as { items?: unknown }).items) ? (o as { items: unknown[] }).items : []
  const ids = new Set(productTypes().map((t) => t.block))
  const out: RoomItem[] = []
  for (const x of arr.slice(0, 20)) {
    if (!x || typeof x !== 'object') continue
    const r = x as Record<string, unknown>
    if (typeof r['block'] !== 'string' || !ids.has(r['block'])) continue
    const b = Array.isArray(r['box']) ? (r['box'] as unknown[]).map(Number) : []
    if (b.length !== 4 || b.some((v) => !Number.isFinite(v))) continue
    // Có AI trả điểm ảnh thay vì tỉ lệ: số lớn hơn 1 thì coi là điểm ảnh
    const px = b.some((v) => v > 1.5)
    const [bx, by, bw, bh] = px ? b : [b[0]! * image.w, b[1]! * image.h, b[2]! * image.w, b[3]! * image.h]
    const x0 = Math.max(0, Math.round(bx!)), y0 = Math.max(0, Math.round(by!))
    const box = { x: x0, y: y0, w: Math.min(image.w - x0, Math.round(bw!)), h: Math.min(image.h - y0, Math.round(bh!)) }
    if (box.w < 4 || box.h < 4) continue
    const colors: Record<string, string> = {}
    if (r['colors'] && typeof r['colors'] === 'object') for (const [role, v] of Object.entries(r['colors'] as Record<string, unknown>)) if (typeof v === 'string' && /^#?[0-9a-fA-F]{6}$/.test(v.trim())) colors[role] = `#${v.trim().replace('#', '').toLowerCase()}`
    const it: RoomItem = { block: r['block'], box, ...(Object.keys(colors).length ? { colors } : {}) }
    if (typeof r['name'] === 'string' && r['name'].trim()) it.name = r['name'].trim().slice(0, 60)
    if (typeof r['wall'] === 'boolean') it.wall = r['wall']
    const w = num(r['width'], 200, 12000); if (w) it.guessWidth = w
    for (const k of ['doors', 'drawers', 'shelves'] as const) { const n = num(r[k], 1, 12); if (n) it[k] = n }
    out.push(it)
  }
  return out
}
