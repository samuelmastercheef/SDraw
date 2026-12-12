/**
 * Ảnh thành model 3D trắng: tách nền ảnh trước khi gửi AI dựng hình (chế độ chỉ dựng hình, không vân),
 * rồi chỉnh model trả về cho đúng thực tế: đứng trên sàn, co đúng kích thước thật, bỏ màu AI.
 * Model trắng là phôi để tách thành phần (partSplit.ts) và đổ vật liệu thật (partSkills.ts).
 */
import { faceBounds } from './components'
import { faceList, scaleFaces, translateFaces, type Model3, type Vec3 } from './model3d'
import { PROMPT3D_SKILLS } from './prompt3d'

/**
 * Tách nền đơn giản: ảnh đã có nền trong suốt thì giữ nguyên; không thì lấy màu viền ảnh làm màu nền
 * và loang từ mép vào, điểm nào gần màu nền (sai khác dưới tol) thì làm trong suốt.
 * Trả về số điểm ảnh đã xoá. Ảnh chụp nền trơn (phông trắng, tường) cho kết quả tốt; nền rối thì nên dùng ảnh PNG đã tách nền.
 */
export function removeBackground(rgba: Uint8ClampedArray, w: number, h: number, tol = 30): { removed: number; hadAlpha: boolean } {
  const n = w * h
  let clear = 0
  for (let i = 0; i < n; i++) if (rgba[i * 4 + 3]! < 250) clear++
  if (clear > n * 0.01) return { removed: 0, hadAlpha: true }
  // Màu nền: trung vị từng kênh của các điểm viền
  const border: number[] = []
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x)
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1)
  const med = (k: number) => { const v = border.map((i) => rgba[i * 4 + k]!).sort((a, b) => a - b); return v[v.length >> 1]! }
  const bg = [med(0), med(1), med(2)]
  const near = (i: number) => Math.hypot(rgba[i * 4]! - bg[0]!, rgba[i * 4 + 1]! - bg[1]!, rgba[i * 4 + 2]! - bg[2]!) < tol
  const seen = new Uint8Array(n)
  const stack: number[] = []
  for (const i of border) if (!seen[i] && near(i)) { seen[i] = 1; stack.push(i) }
  let removed = 0
  while (stack.length) {
    const i = stack.pop()!
    rgba[i * 4 + 3] = 0
    removed++
    const x = i % w, y = (i / w) | 0
    const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]
    for (const j of nb) if (j >= 0 && !seen[j]) { seen[j] = 1; if (near(j)) stack.push(j) }
  }
  return { removed, hadAlpha: false }
}

/** Kích thước chuẩn (rộng, sâu, cao, mm) theo skill sản phẩm. */
export function standardSize(skillId: string | undefined): Vec3 | undefined {
  const s = PROMPT3D_SKILLS.find((k) => k.id === skillId)
  return s ? [...s.size] as Vec3 : undefined
}

export interface FitOptions {
  /** Kích thước thật mong muốn, mm; chỉ cần một số. Ưu tiên rộng, rồi cao, rồi sâu. Co đều theo một tỉ lệ. */
  width?: number
  depth?: number
  height?: number
  /** Đặt tâm đáy tại điểm này (mặc định gốc toạ độ) */
  place?: Vec3
  /** Bỏ màu và vật liệu AI tô sẵn (mặc định có) */
  white?: boolean
}

/** Chỉnh model AI vừa nhập: co đều cho đúng kích thước thật, đặt đứng trên sàn, bỏ màu. */
export function fitImported(m: Model3, groupId: string, opts: FitOptions = {}): { model: Model3; size: Vec3; factor: number } {
  const ids = faceList(m).filter((f) => f.group === groupId).map((f) => f.id)
  if (!ids.length) throw new Error('Không thấy mô hình vừa nhập')
  // Chỉ đo các mặt vừa nhập (mô hình đang có món khác thì không được tính vào)
  const b = faceBounds(m, ids)!
  const size: Vec3 = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]]
  const want = opts.width ? [0, opts.width] : opts.height ? [2, opts.height] : opts.depth ? [1, opts.depth] : null
  const factor = want && size[want[0]!]! > 1e-6 ? want[1]! / size[want[0]!]! : 1
  if (!(factor > 0) || !Number.isFinite(factor) || factor > 1e5) throw new Error('Kích thước không hợp lệ')
  const base: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2]]
  let out = factor !== 1 ? scaleFaces(m, ids, base, factor) : m
  const place = opts.place ?? [0, 0, 0]
  out = translateFaces(out, ids, [place[0] - base[0], place[1] - base[1], place[2] - base[2]])
  if (opts.white !== false) {
    const faces = { ...out.faces }
    for (const id of ids) { const { color: _c, material: _m, ...rest } = faces[id]!; faces[id] = rest }
    out = { ...out, faces }
  }
  return { model: out, size: [size[0] * factor, size[1] * factor, size[2] * factor], factor }
}

/** Prompt tiếng Anh ngắn cho ảnh vào chế độ chỉ dựng hình (một số dịch vụ cần kèm mô tả). */
export function shapePrompt(skillId: string | undefined): string {
  const s = PROMPT3D_SKILLS.find((k) => k.id === skillId)
  return s ? `single ${s.en}, ${s.detail}, clean geometry, no background` : 'single interior furniture piece, clean geometry, no background'
}
