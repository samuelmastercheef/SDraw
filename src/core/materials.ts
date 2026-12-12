/**
 * Vật liệu cho lõi dựng hình: thư viện vật liệu nội thất, gán vật liệu cho mặt,
 * toạ độ vân (chiếu phẳng theo mặt) và vân vẽ sẵn sinh bằng mã (không cần ảnh, không lo bản quyền ảnh).
 */
import { dot, faceNormal, faceTriangles, planeAxes, type Face3, type Material3, type MaterialPattern, type Model3, type Vec3 } from './model3d'

/** Thư viện vật liệu nội thất có sẵn. id cố định để tệp cũ vẫn khớp. */
export const MATERIAL_LIBRARY: Material3[] = [
  { id: 'm-go-soi', name: 'Gỗ sồi', color: '#c8a273', pattern: 'wood', size: 600, roughness: 0.6, clearcoat: 0.2, clearcoatRoughness: 0.4 },
  { id: 'm-go-oc-cho', name: 'Gỗ óc chó', color: '#6b4a33', pattern: 'wood', size: 600, roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.35 },
  { id: 'm-go-trang', name: 'Gỗ sơn trắng', color: '#eeeae2', pattern: 'plain', size: 1000, roughness: 0.5 },
  { id: 'm-mdf-xam', name: 'MDF phủ xám', color: '#8f949a', pattern: 'plain', size: 1000, roughness: 0.6 },
  { id: 'm-da-marble', name: 'Đá marble trắng', color: '#ecebe8', pattern: 'marble', size: 1200, roughness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.08 },
  { id: 'm-da-den', name: 'Đá granite đen', color: '#2f3134', pattern: 'marble', size: 1200, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.08 },
  { id: 'm-gach-60', name: 'Gạch lát 60×60', color: '#d8d3ca', pattern: 'tile', size: 600, roughness: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.15 },
  { id: 'm-gach-the', name: 'Gạch thẻ', color: '#a4573d', pattern: 'brick', size: 260, roughness: 0.9 },
  { id: 'm-be-tong', name: 'Bê tông mài', color: '#a9a8a4', pattern: 'concrete', size: 1500, roughness: 0.75 },
  { id: 'm-vai-ni', name: 'Vải nỉ', color: '#7c8a9a', pattern: 'fabric', size: 200, roughness: 1, sheen: 0.6 },
  { id: 'm-vai-be', name: 'Vải bố be', color: '#d6c7ab', pattern: 'fabric', size: 200, roughness: 1, sheen: 0.4 },
  { id: 'm-inox', name: 'Inox xước', color: '#c3c7cc', pattern: 'metal', size: 400, roughness: 0.35, metalness: 0.9 },
  { id: 'm-kinh', name: 'Kính mờ', color: '#cfe3e8', pattern: 'plain', size: 1000, roughness: 0.35, transmission: 0.9, ior: 1.5 },
  { id: 'm-kinh-trong', name: 'Kính trong', color: '#eef6f7', pattern: 'plain', size: 1000, roughness: 0.03, transmission: 1, ior: 1.5 },
  { id: 'm-son-bong', name: 'Sơn PU bóng trắng', color: '#f2f0ea', pattern: 'plain', size: 1000, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 },
  { id: 'm-da-bo', name: 'Da bò nâu', color: '#7a4b2e', pattern: 'concrete', size: 300, roughness: 0.55, sheen: 0.2, bump: 0.25 },
  { id: 'm-dong', name: 'Đồng thau', color: '#c9a45c', pattern: 'metal', size: 400, roughness: 0.25, metalness: 1 },
  { id: 'm-son-den', name: 'Sắt sơn tĩnh điện đen', color: '#26282b', pattern: 'plain', size: 1000, roughness: 0.45, metalness: 0.2 },
  // Vật liệu hay dùng ở nhà Việt (danh mục mẫu 3.18)
  { id: 'm-acrylic-trang', name: 'Acrylic bóng gương trắng', color: '#f4f3ef', pattern: 'plain', size: 1000, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.03 },
  { id: 'm-laminate-soi', name: 'Laminate vân sồi', color: '#c19a6b', pattern: 'wood', size: 600, roughness: 0.45, clearcoat: 0.15, clearcoatRoughness: 0.4 },
  { id: 'm-mdf-chong-am', name: 'MDF lõi xanh chống ẩm phủ trắng', color: '#ecebe6', pattern: 'plain', size: 1000, roughness: 0.5 },
  { id: 'm-picomat', name: 'Nhựa Picomat trắng', color: '#f1f0ec', pattern: 'plain', size: 1000, roughness: 0.45 },
  { id: 'm-go-gu', name: 'Gỗ gụ đỏ', color: '#6e2f1f', pattern: 'wood', size: 500, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.2 },
  { id: 'm-go-xoan-dao', name: 'Gỗ xoan đào', color: '#9a4f36', pattern: 'wood', size: 600, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.3 },
  { id: 'm-vai-nhung', name: 'Vải nhung xanh rêu', color: '#4f5d45', pattern: 'fabric', size: 200, roughness: 0.9, sheen: 0.9 },
  { id: 'm-da-pu', name: 'Da PU kem', color: '#d9cbb5', pattern: 'concrete', size: 300, roughness: 0.5, sheen: 0.2, bump: 0.15 },
  { id: 'm-da-thach-anh', name: 'Đá thạch anh trắng vân mây', color: '#f0eeea', pattern: 'marble', size: 1400, roughness: 0.2, clearcoat: 0.7, clearcoatRoughness: 0.06 },
  { id: 'm-da-kim-sa', name: 'Đá granite đen kim sa', color: '#1f2023', pattern: 'marble', size: 800, roughness: 0.25, clearcoat: 0.7, clearcoatRoughness: 0.06 },
  { id: 'm-guong', name: 'Gương', color: '#dfe6ea', pattern: 'plain', size: 1000, roughness: 0.02, metalness: 1 },
  { id: 'm-may-tre', name: 'Mây tre đan', color: '#c8a26b', pattern: 'fabric', size: 120, roughness: 0.85, bump: 0.7 },
  { id: 'm-su-trang', name: 'Sứ trắng', color: '#f3f3f1', pattern: 'plain', size: 1000, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 }
]

/** Độ nổi vân mặc định theo loại vân (khi vật liệu không ghi bump). */
export const DEFAULT_BUMP: Record<MaterialPattern, number> = { plain: 0, wood: 0.3, marble: 0.08, tile: 0.6, brick: 0.8, concrete: 0.35, fabric: 0.6, metal: 0.2 }

/** Độ nổi vân thực dùng của vật liệu (0 là không có bản đồ pháp tuyến). */
export function bumpOf(m: Material3): number {
  if (m.bump !== undefined) return m.bump
  return m.texture ? 0.3 : DEFAULT_BUMP[m.pattern ?? 'plain']
}

/**
 * Màu nền hợp lệ về vật lý: vật liệu thật không phản xạ quá ~94% hay dưới ~3% ánh sáng.
 * Kẹp từng kênh sRGB vào 30..240 để sơn trắng không "trắng hơn trắng" và đen không thành hố đen khi render.
 */
export function pbrSafeColor(hex: string): string {
  return '#' + [1, 3, 5].map((i) => Math.min(240, Math.max(30, parseInt(hex.slice(i, i + 2), 16))).toString(16).padStart(2, '0')).join('')
}

/**
 * Bản đồ pháp tuyến (RGBA, quy ước glTF/OpenGL, +Y lên) từ ảnh độ cao xám w × h, lặp liền ở mép.
 * height: giá trị 0..1 mỗi điểm ảnh. strength: 0..1.
 */
export function heightToNormal(height: ArrayLike<number>, w: number, h: number, strength: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h * 4)
  const at = (x: number, y: number) => height[((y + h) % h) * w + ((x + w) % w)]!
  const k = strength * 8
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // Sobel
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1))
    // Ảnh đi từ trên xuống, trục V của vân đi lên: đảo dấu theo y
    const dy = (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1)) - (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1))
    let nx = -dx * k, ny = -dy * k, nz = 1
    const l = Math.hypot(nx, ny, nz)
    nx /= l; ny /= l; nz /= l
    const o = (y * w + x) * 4
    out[o] = (nx * 0.5 + 0.5) * 255; out[o + 1] = (ny * 0.5 + 0.5) * 255; out[o + 2] = (nz * 0.5 + 0.5) * 255; out[o + 3] = 255
  }
  return out
}

/** Độ sáng 0..1 của ảnh RGBA, dùng làm ảnh độ cao. */
export function luminance(rgba: ArrayLike<number>, n: number): Float32Array {
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = (0.2126 * rgba[i * 4]! + 0.7152 * rgba[i * 4 + 1]! + 0.0722 * rgba[i * 4 + 2]!) / 255
  return out
}

/** Bản đồ pháp tuyến của vân vẽ sẵn (cùng đầu vào ra cùng ảnh). Mạch gạch, ron gạch lõm vào. */
export function patternNormalPixels(pattern: MaterialPattern, color: string, px = 256, strength = DEFAULT_BUMP[pattern]): Uint8ClampedArray<ArrayBuffer> {
  const lum = luminance(patternPixels(pattern, color, px), px * px)
  // Chia cho độ sáng trung bình để màu đậm hay nhạt đều nổi vân như nhau
  let mean = 0
  for (const v of lum) mean += v
  mean = mean / lum.length || 1
  for (let i = 0; i < lum.length; i++) lum[i] = lum[i]! / mean
  // Gạch thẻ: vữa sáng hơn gạch nhưng lại lõm, nên đảo
  if (pattern === 'brick') for (let i = 0; i < lum.length; i++) lum[i] = 1 - lum[i]!
  return heightToNormal(lum, px, px, strength)
}

/** Gán vật liệu cho các mặt (vật liệu được chép vào mô hình). undefined là bỏ vật liệu. */
export function setFaceMaterial(m: Model3, faceIds: Iterable<string>, mat: Material3 | undefined): Model3 {
  const faces = { ...m.faces }
  const materials = { ...(m.materials ?? {}) }
  if (mat) materials[mat.id] = mat
  for (const id of faceIds) {
    const f = faces[id]
    if (!f) continue
    const { material: _old, color: _c, ...rest } = f
    faces[id] = mat ? { ...rest, material: mat.id } : rest
  }
  return pruneMaterials({ ...m, faces, materials })
}

/** Sửa thông số một vật liệu đã có trong mô hình (đổi cỡ vân, màu, tên). */
export function updateMaterial(m: Model3, id: string, patch: Partial<Omit<Material3, 'id'>>): Model3 {
  const cur = m.materials?.[id]
  if (!cur) return m
  const next: Material3 = { ...cur, ...patch, id }
  if (!(next.size > 0)) throw new Error('Cỡ vân phải lớn hơn 0')
  return { ...m, materials: { ...m.materials, [id]: next } }
}

/** Bỏ vật liệu không còn mặt nào dùng. */
export function pruneMaterials(m: Model3): Model3 {
  if (!m.materials) return m
  const used = new Set(Object.values(m.faces).map((f) => f.material).filter(Boolean))
  const materials = Object.fromEntries(Object.entries(m.materials).filter(([id]) => used.has(id)))
  if (!Object.keys(materials).length) { const { materials: _m, ...rest } = m; return rest }
  return { ...m, materials }
}

/** Vật liệu do người dùng tạo từ ảnh vân. */
export function textureMaterial(id: string, name: string, dataUrl: string, size = 600): Material3 {
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(dataUrl)) throw new Error('Ảnh vân phải là PNG, JPEG hoặc WebP')
  if (dataUrl.length > 4_000_000) throw new Error('Ảnh vân quá lớn (tối đa khoảng 3 MB)')
  return { id, name: name.slice(0, 60) || 'Ảnh vân', color: '#ffffff', texture: dataUrl, size }
}

/** Toạ độ vân của một điểm trên mặt: chiếu lên mặt phẳng của mặt, đơn vị là số ô vân. */
export function uvAt(p: Vec3, axes: [Vec3, Vec3], size: number): [number, number] {
  return [dot(p, axes[0]) / size, dot(p, axes[1]) / size]
}

/** Tam giác của mặt kèm toạ độ vân từng đỉnh. */
export function faceTrianglesUV(m: Model3, f: Face3, size: number): { tri: [Vec3, Vec3, Vec3]; uv: [number, number][] }[] {
  const axes = planeAxes(faceNormal(m, f))
  return faceTriangles(m, f).map((tri) => ({ tri, uv: tri.map((p) => uvAt(p, axes, size)) }))
}

// ---------- Vân vẽ sẵn ----------

function hexRgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
}

/** Nhiễu giá trị lặp liền (tileable) theo lưới period, dùng cho vân. */
function makeNoise(seed: number) {
  let s = seed >>> 0
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
  const table = Array.from({ length: 64 * 64 }, rand)
  const at = (x: number, y: number, period: number) => table[(((x % period) + period) % period) * 64 + (((y % period) + period) % period)]!
  const smooth = (t: number) => t * t * (3 - 2 * t)
  const value = (x: number, y: number, period: number) => {
    const x0 = Math.floor(x), y0 = Math.floor(y)
    const fx = smooth(x - x0), fy = smooth(y - y0)
    const a = at(x0, y0, period), b = at(x0 + 1, y0, period), c = at(x0, y0 + 1, period), d = at(x0 + 1, y0 + 1, period)
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy
  }
  /** Nhiễu nhiều tầng, u v trong [0,1) */
  return (u: number, v: number, base = 4, octaves = 4) => {
    let sum = 0, amp = 1, norm = 0
    for (let o = 0; o < octaves; o++) {
      const p = base << o
      sum += value(u * p, v * p, p) * amp
      norm += amp
      amp *= 0.5
    }
    return sum / norm
  }
}

/**
 * Điểm ảnh RGBA (px × px) của vân vẽ sẵn, lặp liền khi lát kề nhau.
 * Cùng đầu vào luôn ra cùng ảnh, để xem trên màn hình và xuất GLB giống nhau.
 */
export function patternPixels(pattern: MaterialPattern, color: string, px = 256): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(px * px * 4)
  const [r, g, b] = hexRgb(color)
  const noise = makeNoise(pattern.length * 7919 + r * 31 + g * 17 + b)
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    const u = x / px, v = y / px
    let k = 1
    switch (pattern) {
      case 'wood': {
        // Thớ gỗ chạy theo trục u: sóng theo v bị nhiễu uốn
        const w = Math.sin((v * 18 + noise(u, v, 2, 3) * 3) * Math.PI * 2)
        k = 0.86 + 0.1 * w + 0.08 * (noise(u, v, 16, 2) - 0.5)
        break
      }
      case 'marble': {
        const n = noise(u, v, 2, 5)
        const vein = Math.abs(Math.sin((u + v + n * 2.5) * Math.PI * 3))
        k = 1 - 0.28 * Math.pow(1 - vein, 8) - 0.05 * (noise(u, v, 8, 3) - 0.5)
        break
      }
      case 'tile': {
        const e = Math.min(u, v, 1 - u, 1 - v)
        k = e < 0.008 ? 0.72 : 0.97 + 0.05 * (noise(u, v, 4, 3) - 0.5)
        break
      }
      case 'brick': {
        // 4 hàng gạch mỗi ô, hàng lẻ lệch nửa viên
        const row = Math.floor(v * 4)
        const bu = (u * 2 + (row % 2) * 0.5) % 1
        const bv = (v * 4) % 1
        const mortar = bu < 0.025 || bu > 0.975 || bv < 0.06 || bv > 0.94
        k = mortar ? 1.45 : 0.9 + 0.15 * (noise(u, v, 8, 3) - 0.5) + 0.08 * (((row * 7 + Math.floor(u * 2 + (row % 2) * 0.5)) % 5) / 5 - 0.4)
        break
      }
      case 'concrete':
        k = 0.92 + 0.18 * (noise(u, v, 4, 5) - 0.5) + (noise(u, v, 32, 1) > 0.93 ? -0.12 : 0)
        break
      case 'fabric': {
        const wx = Math.sin(u * px * Math.PI * 0.5), wy = Math.sin(v * px * Math.PI * 0.5)
        k = 0.92 + 0.05 * wx * wy + 0.06 * (noise(u, v, 8, 2) - 0.5)
        break
      }
      case 'metal':
        // Xước chạy theo trục u
        k = 0.93 + 0.1 * (noise(u * 0.02, v, 64, 2) - 0.5)
        break
      default:
        k = 1
    }
    const o = (y * px + x) * 4
    out[o] = r * k; out[o + 1] = g * k; out[o + 2] = b * k; out[o + 3] = 255
  }
  return out
}
