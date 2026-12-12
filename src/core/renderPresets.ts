/** Thông số render dùng chung cho render nhanh trong app (dò tia GPU) và render chuẩn Blender Cycles. */

export const RENDER_SIZES: { id: string; label: string; size?: [number, number] }[] = [
  { id: 'view', label: 'Theo khung nhìn' },
  { id: 'hd', label: '1280 × 720', size: [1280, 720] },
  { id: 'fhd', label: '1920 × 1080', size: [1920, 1080] },
  { id: 'square', label: '1080 × 1080', size: [1080, 1080] },
  { id: 'portrait', label: '1080 × 1350 (dọc)', size: [1080, 1350] },
  { id: '4k', label: '3840 × 2160', size: [3840, 2160] }
]

/** Cỡ ảnh theo lựa chọn; "theo khung nhìn" giữ tỉ lệ khung, cạnh dài tối đa 1600 px. */
export function renderSize(id: string, viewW: number, viewH: number): [number, number] {
  const s = RENDER_SIZES.find((x) => x.id === id)?.size
  if (s) return s
  const w = Math.max(1, viewW), h = Math.max(1, viewH)
  const k = Math.min(1, 1600 / Math.max(w, h))
  return [Math.max(64, Math.round(w * k)), Math.max(64, Math.round(h * k))]
}

/** samples: dò tia trong app; cycles: số mẫu Blender (đã có khử nhiễu OpenImageDenoise nên cần ít hơn) */
export const RENDER_QUALITY: { id: string; label: string; samples: number; bounces: number; cycles: number }[] = [
  { id: 'draft', label: 'Nháp', samples: 64, bounces: 4, cycles: 32 },
  { id: 'good', label: 'Đẹp', samples: 256, bounces: 6, cycles: 128 },
  { id: 'best', label: 'Rất đẹp', samples: 1024, bounces: 8, cycles: 512 }
]

export interface RenderLight {
  id: 'studio' | 'day' | 'warm'
  label: string
  background: string
  floor: string
  env: number
  sun: number
  sunColor: string
  /** Hướng tới mặt trời (x, y, z), Z lên */
  sunDir: [number, number, number]
  exposure: number
}

export const RENDER_LIGHTS: RenderLight[] = [
  { id: 'studio', label: 'Studio trắng', background: '#f3f2ef', floor: '#ecebe7', env: 0.9, sun: 1.2, sunColor: '#ffffff', sunDir: [0.35, -0.5, 0.8], exposure: 1 },
  { id: 'day', label: 'Ban ngày', background: '#e9eef2', floor: '#e6e2db', env: 0.7, sun: 2.4, sunColor: '#fff6ea', sunDir: [0.6, -0.4, 0.7], exposure: 1 },
  { id: 'warm', label: 'Chiều ấm', background: '#efe6dc', floor: '#e4d9cc', env: 0.45, sun: 2.8, sunColor: '#ffd9a8', sunDir: [0.8, -0.3, 0.35], exposure: 1.05 }
]
