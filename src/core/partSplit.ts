/**
 * Tách mô hình thành thành phần (khung, chân, mặt, nệm...), thuần thuật toán, không cần mạng:
 * - Theo khối rời: các mảnh không chung cạnh với nhau.
 * - Theo nếp gấp lõm: lan qua các cạnh lồi (mép ngoài của một khối) và dừng ở nếp gấp lõm sắc
 *   (chỗ chân nối mặt bàn, tựa lưng nối mặt ngồi). Cách này hợp với lưới liền một khối do AI tạo ra.
 * Mỗi phần thành một nhóm; nhóm là đơn vị để gán vai trò và đổ màu (partSkills.ts).
 */
import { dot, edgeFaces, faceArea, faceCentroid, faceList, faceNormal, groupFaces, sub, type Model3 } from './model3d'

/** Láng giềng qua cạnh chung, chỉ trong tập mặt cho trước. */
function adjacency(m: Model3, scope: Set<string>): Map<string, string[]> {
  const adj = new Map<string, string[]>()
  for (const id of scope) adj.set(id, [])
  for (const fs of edgeFaces(m).values()) {
    const inScope = fs.filter((f) => scope.has(f))
    for (let i = 0; i < inScope.length; i++) for (let j = i + 1; j < inScope.length; j++) {
      adj.get(inScope[i]!)!.push(inScope[j]!)
      adj.get(inScope[j]!)!.push(inScope[i]!)
    }
  }
  return adj
}

function scopeOf(m: Model3, faceIds?: Iterable<string>): Set<string> {
  const s = new Set<string>()
  for (const id of faceIds ?? Object.keys(m.faces)) if (m.faces[id]) s.add(id)
  return s
}

/** Các khối rời (chung cạnh thì cùng khối), lớn trước. */
export function islands(m: Model3, faceIds?: Iterable<string>): string[][] {
  const scope = scopeOf(m, faceIds)
  const adj = adjacency(m, scope)
  const seen = new Set<string>()
  const out: string[][] = []
  for (const start of scope) {
    if (seen.has(start)) continue
    const part: string[] = []
    const stack = [start]
    seen.add(start)
    while (stack.length) {
      const f = stack.pop()!
      part.push(f)
      for (const g of adj.get(f)!) if (!seen.has(g)) { seen.add(g); stack.push(g) }
    }
    out.push(part)
  }
  return out.sort((a, b) => b.length - a.length)
}

/**
 * Cạnh giữa hai mặt có phải nếp gấp lõm sắc hơn góc giới hạn không.
 * Lõm: mặt b nằm phía trước mặt phẳng của a (nhìn từ ngoài vào thì tạo thành góc trong).
 */
function concaveCrease(m: Model3, a: string, b: string, cosLimit: number): boolean {
  const fa = m.faces[a]!, fb = m.faces[b]!
  const na = faceNormal(m, fa), nb = faceNormal(m, fb)
  if (dot(na, nb) > cosLimit) return false
  const d = sub(faceCentroid(m, fb), faceCentroid(m, fa))
  return dot(na, d) > 1e-6 || dot(nb, sub(faceCentroid(m, fa), faceCentroid(m, fb))) > 1e-6
}

/**
 * Vùng liền quanh một mặt: lan qua cạnh lồi và cạnh phẳng, dừng ở nếp gấp lõm sắc hơn angleDeg.
 * Dùng cho công cụ "chọn vùng" khi tách tay.
 */
export function creaseRegion(m: Model3, seed: string, angleDeg = 25, faceIds?: Iterable<string>): string[] {
  if (!m.faces[seed]) return []
  const scope = scopeOf(m, faceIds ?? islands(m).find((p) => p.includes(seed)))
  const adj = adjacency(m, scope)
  const cos = Math.cos((angleDeg * Math.PI) / 180)
  const seen = new Set([seed])
  const stack = [seed]
  while (stack.length) {
    const f = stack.pop()!
    for (const g of adj.get(f) ?? []) if (!seen.has(g) && !concaveCrease(m, f, g, cos)) { seen.add(g); stack.push(g) }
  }
  return [...seen]
}

/**
 * Chia tập mặt thành các vùng theo nếp gấp lõm. Vùng quá nhỏ (dưới minShare diện tích của khối)
 * được nhập vào vùng kề có chung nhiều cạnh nhất, để không vụn thành từng tam giác.
 */
export function creaseRegions(m: Model3, faceIds?: Iterable<string>, angleDeg = 25, minShare = 0.01): string[][] {
  const out: string[][] = []
  for (const isl of islands(m, faceIds)) {
    const scope = new Set(isl)
    const adj = adjacency(m, scope)
    const cos = Math.cos((angleDeg * Math.PI) / 180)
    const regionOf = new Map<string, number>()
    const regions: string[][] = []
    for (const start of isl) {
      if (regionOf.has(start)) continue
      const idx = regions.length
      const r: string[] = []
      const stack = [start]
      regionOf.set(start, idx)
      while (stack.length) {
        const f = stack.pop()!
        r.push(f)
        for (const g of adj.get(f)!) if (!regionOf.has(g) && !concaveCrease(m, f, g, cos)) { regionOf.set(g, idx); stack.push(g) }
      }
      regions.push(r)
    }
    // Nhập vùng nhỏ
    const area = (r: string[]) => r.reduce((s, id) => s + faceArea(m, m.faces[id]!), 0)
    const total = area(isl)
    let merged = true
    while (merged && regions.filter((r) => r.length).length > 1) {
      merged = false
      const live = regions.map((r, i) => ({ i, a: r.length ? area(r) : Infinity })).filter((x) => x.a < Infinity).sort((a, b) => a.a - b.a)
      const small = live[0]!
      if (small.a >= total * minShare) break
      const votes = new Map<number, number>()
      for (const f of regions[small.i]!) for (const g of adj.get(f)!) { const j = regionOf.get(g)!; if (j !== small.i) votes.set(j, (votes.get(j) ?? 0) + 1) }
      const target = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
      if (target === undefined) break
      for (const f of regions[small.i]!) { regionOf.set(f, target); regions[target]!.push(f) }
      regions[small.i] = []
      merged = true
    }
    out.push(...regions.filter((r) => r.length))
  }
  return out
}

export type SplitMode = 'islands' | 'crease'

/**
 * Tách thành thành phần: mỗi phần một nhóm tên "Phần n". Trả về id các nhóm mới.
 * Tập mặt trống là cả mô hình. Phần chỉ có một vùng thì giữ nguyên, không tạo nhóm thừa.
 */
export function splitParts(m: Model3, mode: SplitMode, faceIds?: Iterable<string>, angleDeg = 25): { model: Model3; groupIds: string[] } {
  const parts = mode === 'islands' ? islands(m, faceIds) : creaseRegions(m, faceIds, angleDeg)
  if (!parts.length) throw new Error('Mô hình chưa có mặt nào')
  let model = m
  const groupIds: string[] = []
  parts.forEach((p, i) => {
    const r = groupFaces(model, p, `Phần ${i + 1}`)
    model = r.model
    groupIds.push(r.groupId)
  })
  return { model, groupIds }
}

/** Các nhóm (thành phần) đang có, kèm số mặt. */
export function partGroups(m: Model3): { id: string; name: string; role?: string; faces: string[] }[] {
  const by = new Map<string, string[]>()
  for (const f of faceList(m)) if (f.group) by.set(f.group, [...(by.get(f.group) ?? []), f.id])
  return [...by.entries()].map(([id, faces]) => ({ id, name: m.groups[id]?.name ?? id, ...(m.groups[id]?.role ? { role: m.groups[id]!.role } : {}), faces }))
}
