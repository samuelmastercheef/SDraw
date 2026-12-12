/**
 * Bộ ghép block: kiểu dữ liệu và các cụm tấm dùng chung (hộp tủ, cánh, đợt, ngăn kéo) cho mọi block thư viện.
 * Tách riêng để các tệp danh mục (blocks.ts, blocksVn.ts, blocksAppliance.ts) cùng dùng mà không vòng lặp nhập.
 */
import type { FrontLayout } from './front'

export interface BlockParam {
  key: string
  label: string
  min: number
  max: number
  def: number
  step?: number
  /** Thông số dạng chọn (bước Kết cấu): giá trị là chỉ số trong danh sách, min 0, max = số lựa chọn - 1 */
  options?: string[]
}

/** Cỡ có sẵn để chọn nhanh (bước Kích thước), vd "Tủ 3 cánh 1m8". Thông số nào không ghi thì giữ mặc định. */
export interface BlockPreset { name: string; params: Record<string, number> }

/** Nhóm phòng của thư viện (bước Ý tưởng). */
export const ROOMS = ['Phòng khách', 'Phòng thờ', 'Phòng ngủ', 'Bếp và phòng ăn', 'Làm việc', 'Phòng tắm', 'Lối vào và khác', 'Kiến trúc', 'Thiết bị'] as const
export type Room = typeof ROOMS[number]

/** Một tấm/khối của block, toạ độ cục bộ (mm): x từ trái sang, f từ mặt trước vào trong, z từ sàn lên. */
export interface BlockPart { name: string; role?: string; mat?: string; x: number; f: number; z: number; w: number; d: number; h: number; /** Khối đùn từ elip nội tiếp w × d (mặt bàn tròn) thay cho hộp */ shape?: 'ellipse' }

/** Thông số block đã kẹp (mm, số lượng); khoá nào block không dùng thì bỏ qua. */
export type BlockValues = Record<'width' | 'depth' | 'height' | 'doors' | 'drawers' | 'shelves' | 'elevation' | 'leg' | 'length' | 'headboard' | 'wall' | 'sill' | 'thickness' | 'shape' | 'inset' | 'seats' | 'arm' | 'back' | 'chaise' | 'seatHeight'
  | 'doorType' | 'inside' | 'topBox' | 'mount' | 'storage' | 'tiers' | 'backPanel' | 'basins' | 'fronts' | 'mirror' | 'mirrorHeight'
  | 'overhang' | 'func' | 'openBottom' | 'sinks' | 'rack' | 'inch' | 'style' | 'drawerRow'
  | 'slat' | 'gap' | 'runRight' | 'upper' | 'layout' | 'rail' | 'corner' | 'light', number>

export interface BlockDef {
  id: string
  label: string
  category: string
  /** Mô tả ngắn cho người dùng và AI */
  hint: string
  params: BlockParam[]
  /** Loại sản phẩm (skill loại model) để đổ màu theo phương án */
  productSkill?: string
  /** Nhóm phòng hiện trong thư viện và bước Ý tưởng của luồng Tạo sản phẩm */
  room?: Room
  /** Cỡ có sẵn, cái đầu là cỡ phổ biến nhất */
  presets?: BlockPreset[]
  /** front: cách chia mặt trước (front.ts) cho tủ, kệ; bỏ trống là dựng theo số cánh, số đợt, số ngăn */
  parts(p: BlockValues, front?: FrontLayout): BlockPart[]
}


export const P = (key: string, label: string, min: number, max: number, def: number, step = 10): BlockParam => ({ key, label, min, max, def, step })
/** Thông số dạng chọn: lựa chọn thứ def là mặc định. */
export const O = (key: string, label: string, options: string[], def = 0): BlockParam => ({ key, label, min: 0, max: options.length - 1, def, step: 1, options })
export const T = 18
/** Cỡ có sẵn */
export const S = (name: string, params: Record<string, number>): BlockPreset => ({ name, params })

/** Hộp tủ cơ bản: hông, nóc, đáy, hậu, chân đế lùi vào. */
export function carcass(name: string, W: number, D: number, H: number, plinth: number, opts: { top?: boolean; mat?: string } = {}): BlockPart[] {
  const mat = opts.mat ?? 'm-go-trang'
  const out: BlockPart[] = [
    { name: `${name}: Hông trái`, role: 'hong', mat, x: 0, f: 0, z: 0, w: T, d: D, h: H },
    { name: `${name}: Hông phải`, role: 'hong', mat, x: W - T, f: 0, z: 0, w: T, d: D, h: H },
    { name: `${name}: Đáy`, role: 'ke', mat, x: T, f: 0, z: plinth, w: W - 2 * T, d: D - 8, h: T },
    { name: `${name}: Hậu`, role: 'vach-hau', mat: 'm-mdf-xam', x: T, f: D - 8, z: plinth, w: W - 2 * T, d: 8, h: H - plinth - (opts.top === false ? 0 : T) }
  ]
  if (opts.top !== false) out.push({ name: `${name}: Nóc`, role: 'ke', mat, x: T, f: 0, z: H - T, w: W - 2 * T, d: D - 8, h: T })
  if (plinth > 0) out.push({ name: `${name}: Len chân`, role: 'chan-de', mat: 'm-son-den', x: T, f: 40, z: 0, w: W - 2 * T, d: T, h: plinth })
  return out
}

/** Cánh chia đều, khe 3 mm, kèm tay nắm. */
export function doors(name: string, W: number, z: number, h: number, n: number, mat = 'm-go-soi', handleZ?: number): BlockPart[] {
  const out: BlockPart[] = []
  const gap = 3, dw = (W - gap * (n + 1)) / n
  for (let i = 0; i < n; i++) {
    const x = gap + i * (dw + gap)
    out.push({ name: `${name}: Cánh ${i + 1}`, role: 'canh', mat, x, f: -T, z, w: dw, d: T, h })
    const hx = i % 2 === 0 && i < n - 1 ? x + dw - 40 : x + 25
    out.push({ name: `${name}: Tay nắm ${i + 1}`, role: 'tay-nam', mat: 'm-inox', x: hx, f: -T - 25, z: handleZ ?? z + h / 2 - 80, w: 15, d: 25, h: 160 })
  }
  return out
}

export function shelves(name: string, W: number, D: number, z0: number, z1: number, n: number, mat = 'm-go-trang'): BlockPart[] {
  const out: BlockPart[] = []
  const step = (z1 - z0) / (n + 1)
  for (let i = 1; i <= n; i++) out.push({ name: `${name}: Đợt ${i}`, role: 'ke', mat, x: T, f: 20, z: z0 + step * i - T / 2, w: W - 2 * T, d: D - 28, h: T })
  return out
}

export function drawers(name: string, W: number, z0: number, z1: number, n: number, mat = 'm-go-soi'): BlockPart[] {
  const out: BlockPart[] = []
  const gap = 3, dh = (z1 - z0 - gap * (n + 1)) / n
  for (let i = 0; i < n; i++) {
    const z = z0 + gap + i * (dh + gap)
    out.push({ name: `${name}: Mặt ngăn kéo ${i + 1}`, role: 'ngan-keo', mat, x: gap, f: -T, z, w: W - 2 * gap, d: T, h: dh })
    out.push({ name: `${name}: Tay nắm ngăn ${i + 1}`, role: 'tay-nam', mat: 'm-inox', x: W / 2 - 80, f: -T - 25, z: z + dh / 2 - 7, w: 160, d: 25, h: 15 })
  }
  return out
}
