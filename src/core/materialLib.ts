/**
 * Kho vật liệu thật CC0: Poly Haven (polyhaven.com) và ambientCG (ambientcg.com).
 * Phần lõi chỉ đọc dữ liệu API và lập Material3; tải, giải nén và lưu offline nằm ở main/materialLib.ts.
 * Cả hai nguồn dùng giấy phép CC0: được dùng thương mại, không bắt buộc ghi công (S Draw vẫn ghi nguồn trong credit).
 */
import type { Material3, MaterialPattern } from './model3d'

export type MatSource = 'polyhaven' | 'ambientcg'

export const MAT_SOURCES: { id: MatSource; name: string; site: string }[] = [
  { id: 'polyhaven', name: 'Poly Haven', site: 'https://polyhaven.com/textures' },
  { id: 'ambientcg', name: 'ambientCG', site: 'https://ambientcg.com/list?type=Material' }
]

export interface LibItem {
  source: MatSource
  /** Id của nguồn: "wood_floor_deck" (Poly Haven), "Wood049" (ambientCG) */
  id: string
  name: string
  categories: string[]
  tags: string[]
  thumb?: string
  /** Cỡ thật một ô vân, mm (Poly Haven có ghi; ambientCG thì đoán theo loại) */
  sizeMm?: number
  /** ambientCG: đường tải gói zip 1K-JPG */
  zip?: string
}

/** Đường dẫn ảnh theo vai trò. */
export interface LibMaps { color?: string; normal?: string; rough?: string }

export const POLYHAVEN_API = 'https://api.polyhaven.com'
export const AMBIENTCG_API = 'https://ambientcg.com/api/v2/full_json'

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : [])

/** Nhóm vật liệu tiếng Việt cho bộ lọc, ánh xạ sang từ khoá của nguồn. */
export const LIB_CATEGORIES: { id: string; label: string; keys: string[] }[] = [
  { id: 'wood', label: 'Gỗ', keys: ['wood', 'planks', 'floor', 'parquet', 'bark'] },
  { id: 'stone', label: 'Đá', keys: ['marble', 'granite', 'stone', 'rock', 'terrazzo', 'travertine'] },
  { id: 'tile', label: 'Gạch ốp', keys: ['tile', 'tiles', 'ceramic'] },
  { id: 'fabric', label: 'Vải, da', keys: ['fabric', 'leather', 'carpet', 'cloth', 'textile', 'wicker', 'rattan'] },
  { id: 'metal', label: 'Kim loại', keys: ['metal', 'steel', 'iron', 'brass', 'copper', 'aluminium', 'aluminum', 'chrome'] },
  { id: 'plaster', label: 'Tường, bê tông', keys: ['plaster', 'concrete', 'paint', 'wall', 'stucco', 'cement'] },
  { id: 'brick', label: 'Gạch thẻ', keys: ['brick', 'bricks'] }
]

/** Kiểu vân gần nhất (để vẽ dự phòng, tính độ nổi và nhóm mã màu). */
export function guessPattern(item: Pick<LibItem, 'categories' | 'tags' | 'name' | 'id'>): MaterialPattern {
  const words = [...item.categories, ...item.tags, item.name, item.id].join(' ').toLowerCase()
  const has = (...k: string[]) => k.some((w) => words.includes(w))
  if (has('brick')) return 'brick'
  if (has('tile', 'ceramic')) return 'tile'
  if (has('marble', 'granite', 'terrazzo', 'travertine')) return 'marble'
  if (has('wood', 'plank', 'parquet')) return 'wood'
  if (has('fabric', 'leather', 'carpet', 'cloth', 'textile')) return 'fabric'
  if (has('metal', 'steel', 'iron', 'brass', 'copper', 'alumin', 'chrome')) return 'metal'
  if (has('concrete', 'plaster', 'cement', 'stucco', 'rock', 'stone')) return 'concrete'
  return 'plain'
}

/** Cỡ ô vân mặc định khi nguồn không ghi, mm. */
export function defaultSize(p: MaterialPattern): number {
  return ({ wood: 1000, tile: 1200, marble: 1500, fabric: 400, metal: 800, concrete: 1500, brick: 1200, plain: 1000 } as const)[p]
}

/** Độ nhám và kim loại khởi đầu theo kiểu vân (ảnh độ nhám, nếu có, nhân thêm vào). */
export function defaultPbr(p: MaterialPattern): Pick<Material3, 'roughness' | 'metalness' | 'sheen' | 'clearcoat'> {
  if (p === 'metal') return { roughness: 1, metalness: 1 }
  if (p === 'fabric') return { roughness: 1, sheen: 0.4 }
  if (p === 'marble' || p === 'tile') return { roughness: 1, clearcoat: 0.3 }
  return { roughness: 1 }
}

export function matchCategory(item: Pick<LibItem, 'categories' | 'tags' | 'name' | 'id'>, cat: string | undefined): boolean {
  if (!cat) return true
  const c = LIB_CATEGORIES.find((x) => x.id === cat)
  if (!c) return true
  const words = [...item.categories, ...item.tags, item.name, item.id].join(' ').toLowerCase()
  return c.keys.some((k) => words.includes(k))
}

export function matchQuery(item: LibItem, q: string | undefined): boolean {
  const s = (q ?? '').trim().toLowerCase()
  if (!s) return true
  const words = [item.name, item.id, ...item.categories, ...item.tags].join(' ').toLowerCase()
  return s.split(/\s+/).every((w) => words.includes(w))
}

// ---------- Poly Haven ----------

/** GET /assets?t=textures: { id: { name, categories, tags, dimensions?: [mm, mm], type } } */
export function parsePolyhavenList(json: unknown): LibItem[] {
  if (!isObj(json)) throw new Error('Poly Haven trả dữ liệu lạ')
  const out: LibItem[] = []
  for (const [id, a] of Object.entries(json)) {
    if (!isObj(a) || !/^[a-z0-9_-]{1,80}$/i.test(id)) continue
    if (a['type'] !== undefined && a['type'] !== 1) continue
    const dim = Array.isArray(a['dimensions']) ? (a['dimensions'] as unknown[]).filter((v): v is number => typeof v === 'number' && v > 0) : []
    out.push({
      source: 'polyhaven', id, name: typeof a['name'] === 'string' ? a['name'] : id,
      categories: strs(a['categories']), tags: strs(a['tags']),
      thumb: `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=256&height=256`,
      ...(dim.length ? { sizeMm: Math.round(Math.max(...dim)) } : {})
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

/** GET /files/{id}: { Diffuse: { "1k": { jpg: { url } } }, nor_gl: ..., Rough: ... } */
export function parsePolyhavenFiles(json: unknown, res = '1k'): LibMaps {
  if (!isObj(json)) throw new Error('Poly Haven trả dữ liệu lạ')
  const pick = (...keys: string[]): string | undefined => {
    for (const k of keys) {
      const byRes = json[k]
      if (!isObj(byRes)) continue
      const r = (isObj(byRes[res]) ? byRes[res] : isObj(byRes['1k']) ? byRes['1k'] : byRes[Object.keys(byRes).sort()[0]!]) as Record<string, unknown> | undefined
      if (!isObj(r)) continue
      for (const fmt of ['jpg', 'png']) { const f = r[fmt]; if (isObj(f) && typeof f['url'] === 'string' && f['url'].startsWith('https://')) return f['url'] }
    }
    return undefined
  }
  const maps: LibMaps = {}
  const color = pick('Diffuse', 'diffuse', 'Color', 'albedo')
  const normal = pick('nor_gl', 'Normal', 'normal')
  const rough = pick('Rough', 'rough', 'Roughness')
  if (color) maps.color = color
  if (normal) maps.normal = normal
  if (rough) maps.rough = rough
  if (!maps.color) throw new Error('Vật liệu không có ảnh màu')
  return maps
}

// ---------- ambientCG ----------

/** full_json?type=Material&include=downloadData,previewData: { foundAssets: [{ assetId, displayName, tags, previewImage, downloadFolders }] } */
export function parseAmbientcgList(json: unknown): { items: LibItem[]; total: number } {
  if (!isObj(json) || !Array.isArray(json['foundAssets'])) throw new Error('ambientCG trả dữ liệu lạ')
  const items: LibItem[] = []
  for (const a of json['foundAssets'] as unknown[]) {
    if (!isObj(a) || typeof a['assetId'] !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(a['assetId'])) continue
    const id = a['assetId']
    const prev = isObj(a['previewImage']) ? a['previewImage'] : {}
    const thumb = ['256-PNG', '256-JPG-FFFFFF', '128-PNG', '512-PNG'].map((k) => prev[k]).find((v): v is string => typeof v === 'string' && v.startsWith('https://'))
    // Gói 1K-JPG trong downloadFolders.default.downloadFiletypeCategories.zip.downloads
    let zip: string | undefined
    const folders = isObj(a['downloadFolders']) ? a['downloadFolders'] : {}
    for (const f of Object.values(folders)) {
      const cats = isObj(f) && isObj(f['downloadFiletypeCategories']) ? f['downloadFiletypeCategories'] : {}
      const z = isObj(cats['zip']) && Array.isArray(cats['zip']['downloads']) ? (cats['zip']['downloads'] as unknown[]) : []
      const best = ['1K-JPG', '2K-JPG', '1K-PNG'].map((att) => z.find((d) => isObj(d) && d['attribute'] === att)).find(Boolean) as Record<string, unknown> | undefined
      if (best && typeof best['downloadLink'] === 'string' && best['downloadLink'].startsWith('https://')) { zip = best['downloadLink']; break }
    }
    const cat = typeof a['displayCategory'] === 'string' ? [a['displayCategory']] : []
    items.push({
      source: 'ambientcg', id, name: typeof a['displayName'] === 'string' ? a['displayName'] : id,
      categories: cat, tags: strs(a['tags']),
      ...(thumb ? { thumb } : {}), ...(zip ? { zip } : {})
    })
  }
  const total = typeof json['numberOfResults'] === 'number' ? json['numberOfResults'] : items.length
  return { items, total }
}

/** Chọn ảnh trong gói zip ambientCG theo đuôi tên: _Color, _NormalGL, _Roughness. */
export function pickAmbientcgFiles(names: string[]): { color?: string; normal?: string; rough?: string } {
  const find = (re: RegExp) => names.find((n) => re.test(n) && /\.(jpe?g|png)$/i.test(n))
  const color = find(/_(Color|BaseColor|Albedo|Diffuse)\./i)
  const normal = find(/_NormalGL\./i) ?? find(/_Normal\./i)
  const rough = find(/_Roughness\./i)
  return { ...(color ? { color } : {}), ...(normal ? { normal } : {}), ...(rough ? { rough } : {}) }
}

// ---------- Lập vật liệu ----------

const SRC_NAME: Record<MatSource, string> = { polyhaven: 'Poly Haven', ambientcg: 'ambientCG' }

/**
 * Vật liệu S Draw từ ảnh đã tải (data URL). avgColor: màu trung bình của ảnh màu (để vẽ phẳng, gợi ý mã màu).
 * Id ổn định theo nguồn nên đổ cùng vật liệu lên nhiều mặt chỉ lưu một lần.
 */
export function libMaterial(item: LibItem, maps: { color: string; normal?: string; rough?: string }, avgColor: string): Material3 {
  const pattern = guessPattern(item)
  const pbr = defaultPbr(pattern)
  return {
    id: `lib-${item.source === 'polyhaven' ? 'ph' : 'acg'}-${item.id.toLowerCase().replace(/[^a-z0-9-]/g, '-')}`.slice(0, 60),
    name: item.name.slice(0, 60),
    color: /^#[0-9a-fA-F]{6}$/.test(avgColor) ? avgColor : '#999999',
    pattern,
    texture: maps.color,
    ...(maps.normal ? { normalMap: maps.normal } : {}),
    ...(maps.rough ? { roughnessMap: maps.rough } : {}),
    size: item.sizeMm ?? defaultSize(pattern),
    ...pbr,
    ...(!maps.rough ? { roughness: pattern === 'metal' ? 0.35 : pattern === 'marble' || pattern === 'tile' ? 0.25 : 0.7 } : {}),
    // Bản đồ pháp tuyến thật: độ nổi 0.5 ứng với cường độ gốc của ảnh
    ...(maps.normal ? { bump: 0.5 } : {}),
    credit: `${SRC_NAME[item.source]}, CC0`
  }
}
