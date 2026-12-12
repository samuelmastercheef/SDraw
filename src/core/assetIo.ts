/**
 * Ghi và đọc model S Draw theo chuẩn SDraw Asset v1 (sdrawAsset.ts): mỗi thành phần một nút glTF,
 * khối SDRAW_asset mang vai trò, vật liệu, mã màu, khối lượng và phương án màu.
 * Nhập lại tệp SDraw giữ nguyên thành phần, vai trò và vật liệu; tệp .glb thường thì mỗi lưới thành một thành phần.
 */
import { bounds, faceList, isMaterial3, translateFaces, type ColorVariant3, type Material3, type Model3, type Vec3 } from './model3d'
import { glbNodeGroups, importMesh, toGlb, type GlbImages } from './model3dIo'
import { parseGlb } from './mesh'
import { partRows } from './partSkills'
import { setFaceMaterial } from './materials'
import { SDRAW_ASSET_EXT, SDRAW_ASSET_VERSION, readAsset, type AssetCheck, type AssetMaterial, type AssetPart, type SdrawAsset } from './sdrawAsset'

export interface AssetMeta {
  name: string
  id?: string
  author?: string
  license?: string
  tags?: string[]
  source?: string
  /** vd "S Draw 3.16.0" */
  generator: string
  created?: string
}

const toAssetMaterial = (m: Material3): AssetMaterial => { const { texture: _t, normalMap: _n, roughnessMap: _r, ...rest } = m; return rest }
const newId = () => `sd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Lập khối SDRAW_asset cho mô hình. Thứ tự parts khớp thứ tự nút khi xuất theo nhóm. */
export function buildAsset(m: Model3, meta: AssetMeta): SdrawAsset {
  const b = bounds(m)
  if (!b) throw new Error('Mô hình chưa có mặt nào')
  const rows = new Map(partRows(m).map((r) => [r.groupId, r]))
  const firstFace = new Map<string, { color?: string; material?: string }>()
  for (const f of faceList(m)) { const g = f.group && m.groups[f.group] ? f.group : ''; if (!firstFace.has(g)) firstFace.set(g, f) }
  const parts: AssetPart[] = glbNodeGroups(m).map((g, node) => {
    const grp = g ? m.groups[g] : undefined
    const f = firstFace.get(g)
    const mat = f?.material ? m.materials?.[f.material] : undefined
    const row = g ? rows.get(g) : undefined
    return {
      node, id: g || 'loose', name: grp?.name ?? 'Hình rời',
      ...(grp?.role ? { role: grp.role } : {}),
      ...(mat ? { material: toAssetMaterial(mat) } : f?.color ? { color: f.color } : {}),
      ...(row ? { bom: { qty: row.qty, unit: row.unit } } : {})
    }
  })
  const r = (v: number) => Math.round(v * 10) / 10
  const ids = new Set(parts.map((p) => p.id))
  const variants = Object.values(m.variants ?? {}).map((v) => ({
    id: v.id, name: v.name,
    paints: Object.fromEntries(Object.entries(v.paints).filter(([gid]) => ids.has(gid)).map(([gid, p]) => [gid, { ...(p.color ? { color: p.color } : {}), ...(p.material ? { material: toAssetMaterial(p.material) } : {}) }]))
  }))
  return {
    version: SDRAW_ASSET_VERSION,
    id: meta.id ?? newId(),
    name: meta.name.trim().slice(0, 200) || 'Model S Draw',
    ...(m.productSkill ? { category: m.productSkill } : {}),
    units: 'mm',
    dimensions: { width: r(b.max[0] - b.min[0]), depth: r(b.max[1] - b.min[1]), height: r(b.max[2] - b.min[2]) },
    parts,
    ...(variants.length ? { variants } : {}),
    ...(meta.tags?.length ? { tags: meta.tags } : {}),
    ...(meta.author ? { author: meta.author } : {}),
    ...(meta.license ? { license: meta.license } : {}),
    ...(meta.source ? { source: meta.source } : {}),
    generator: meta.generator,
    created: meta.created ?? new Date().toISOString()
  }
}

/** Xuất .glb chuẩn SDraw Asset v1. */
export function writeAsset(m: Model3, images: GlbImages, meta: AssetMeta): { glb: Uint8Array; asset: SdrawAsset } {
  const asset = buildAsset(m, meta)
  return { glb: toGlb(m, images, { byGroup: true, extensions: { [SDRAW_ASSET_EXT]: asset } }), asset }
}

export interface AssetImport {
  model: Model3
  groupIds: string[]
  asset?: SdrawAsset
  check: AssetCheck
}

const roleOfExtras = (x: unknown): string | undefined => {
  const r = (x as { sdraw?: { role?: unknown } } | undefined)?.sdraw?.role
  return typeof r === 'string' && /^[a-z0-9-]{1,40}$/.test(r) ? r : undefined
}

/**
 * Nhập .glb vào mô hình: tệp SDraw giữ thành phần, vai trò, vật liệu, phương án màu; tệp thường thì mỗi lưới một thành phần.
 * place: đặt tâm đáy model tại điểm này (mặc định giữ nguyên toạ độ trong tệp).
 */
export function importAsset(m: Model3, glb: Uint8Array, name: string, opts: { place?: Vec3 } = {}): AssetImport {
  const { asset, check } = readAsset(glb)
  const mesh = parseGlb(glb)
  const r = importMesh(m, 'glb', mesh, asset?.name ?? name, undefined, { byParts: true })
  let out = r.model
  const groups = { ...out.groups }
  const byPart = new Map<string, string>()
  // Vật liệu: cùng id mà khác nội dung với vật liệu đã có thì đổi id để không đè
  const matFor = (am: AssetMaterial): Material3 | undefined => {
    if (!isMaterial3(am)) return undefined
    const cur = out.materials?.[am.id]
    if (!cur || JSON.stringify(cur) === JSON.stringify(am)) return am as Material3
    return { ...(am as Material3), id: `${am.id}-${out.seq}` }
  }
  mesh.parts?.forEach((p, i) => {
    const gid = r.partGroups[i]
    if (!gid) return
    const part = asset?.parts.find((ap) => ap.node === i)
    const role = part?.role ?? roleOfExtras(p.extras)
    groups[gid] = { ...groups[gid]!, ...(part?.name ? { name: part.name } : {}), ...(role ? { role } : {}) }
    if (part) byPart.set(part.id, gid)
  })
  out = { ...out, groups }
  if (asset) {
    for (const part of asset.parts) {
      const gid = byPart.get(part.id)
      if (!gid) continue
      const faces = faceList(out).filter((f) => f.group === gid).map((f) => f.id)
      const mat = part.material ? matFor(part.material) : undefined
      if (mat) out = setFaceMaterial(out, faces, mat)
      else if (part.color) {
        const fs = { ...out.faces }
        for (const id of faces) fs[id] = { ...fs[id]!, color: part.color }
        out = { ...out, faces: fs }
      }
    }
    if (asset.category && !out.productSkill) out = { ...out, productSkill: asset.category }
    if (asset.variants?.length) {
      const variants: Record<string, ColorVariant3> = { ...(out.variants ?? {}) }
      for (const v of asset.variants) {
        const paints: ColorVariant3['paints'] = {}
        for (const [pid, p] of Object.entries(v.paints)) {
          const gid = byPart.get(pid)
          const mat = p.material && isMaterial3(p.material) ? (p.material as Material3) : undefined
          if (gid) paints[gid] = { ...(p.color ? { color: p.color } : {}), ...(mat ? { material: mat } : {}) }
        }
        let id = v.id
        while (variants[id]) id = `${v.id}-${out.seq}`
        if (Object.keys(paints).length) variants[id] = { id, name: v.name, paints }
      }
      if (Object.keys(variants).length) out = { ...out, variants }
    }
  }
  if (opts.place) {
    const ids = new Set(r.groupIds)
    const faces = faceList(out).filter((f) => f.group && ids.has(f.group)).map((f) => f.id)
    const sub: Model3 = { ...out, faces: Object.fromEntries(faces.map((id) => [id, out.faces[id]!])) }
    const b = bounds(sub)!
    out = translateFaces(out, faces, [opts.place[0] - (b.min[0] + b.max[0]) / 2, opts.place[1] - (b.min[1] + b.max[1]) / 2, opts.place[2] - b.min[2]])
  }
  return { model: out, groupIds: r.groupIds, ...(asset ? { asset } : {}), check }
}
