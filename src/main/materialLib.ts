/**
 * Kho vật liệu thật CC0 (Poly Haven, ambientCG): tìm, tải ảnh 1K (màu, pháp tuyến, độ nhám) và lưu offline
 * ở userData/matlib/<nguồn>/<id>/. Lần sau dùng lại bản đã lưu, không cần mạng.
 * Danh sách Poly Haven được lưu 7 ngày; mất mạng thì dùng danh sách cũ và các vật liệu đã tải.
 */
import { app, ipcMain } from 'electron'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import {
  AMBIENTCG_API, POLYHAVEN_API, matchCategory, matchQuery, parseAmbientcgList, parsePolyhavenFiles, parsePolyhavenList, pickAmbientcgFiles,
  LIB_CATEGORIES, type LibItem, type MatSource
} from '../core/materialLib'
import { unzipStore } from '../core/zip'

const root = () => join(app.getPath('userData'), 'matlib')
const PAGE = 60
const INDEX_TTL = 7 * 24 * 3600 * 1000
const ALLOWED = /^https:\/\/([a-z0-9-]+\.)*(polyhaven\.com|polyhaven\.org|ambientcg\.com)\//i
// Poly Haven yêu cầu User-Agent riêng cho ứng dụng gọi API
const ua = () => `SDraw/${app.getVersion()} (+https://socin.org)`

async function get(url: string, max = 60 * 1024 * 1024): Promise<Uint8Array> {
  if (!ALLOWED.test(url)) throw new Error('Địa chỉ tải không thuộc kho vật liệu')
  const res = await fetch(url, { headers: { 'user-agent': ua() }, signal: AbortSignal.timeout(60_000), redirect: 'follow' })
  if (!res.ok) throw new Error(`Kho vật liệu trả lỗi ${res.status}`)
  if (!ALLOWED.test(res.url)) throw new Error('Kho vật liệu chuyển hướng ra ngoài')
  const buf = new Uint8Array(await res.arrayBuffer())
  if (buf.length > max) throw new Error('Tệp quá lớn')
  return buf
}
const getJson = async (url: string): Promise<unknown> => JSON.parse(new TextDecoder().decode(await get(url, 30 * 1024 * 1024)))

const safeId = (id: string) => { if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new Error('Id vật liệu không hợp lệ'); return id }
const itemDir = (source: MatSource, id: string) => join(root(), source, safeId(id))
const mimeOf = (b: Uint8Array) => (b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : 'image/jpeg')
const dataUrl = (b: Uint8Array) => `data:${mimeOf(b)};base64,${Buffer.from(b).toString('base64')}`
const isSource = (s: unknown): s is MatSource => s === 'polyhaven' || s === 'ambientcg'

async function cachedItems(): Promise<(LibItem & { cached: true })[]> {
  const out: (LibItem & { cached: true })[] = []
  for (const source of ['polyhaven', 'ambientcg'] as const) {
    let ids: string[] = []
    try { ids = await readdir(join(root(), source)) } catch { continue }
    for (const id of ids) {
      try {
        const item = JSON.parse(await readFile(join(root(), source, id, 'item.json'), 'utf8')) as LibItem
        let thumb = item.thumb
        try { thumb = dataUrl(new Uint8Array(await readFile(join(root(), source, id, 'thumb')))) } catch { /* chưa có ảnh nhỏ */ }
        out.push({ ...item, ...(thumb ? { thumb } : {}), cached: true })
      } catch { /* thư mục dở */ }
    }
  }
  return out
}

async function polyhavenIndex(): Promise<{ items: LibItem[]; offline: boolean }> {
  const file = join(root(), 'polyhaven-index.json')
  let cache: { t: number; items: LibItem[] } | null = null
  try { cache = JSON.parse(await readFile(file, 'utf8')) } catch { /* chưa có */ }
  if (cache && Date.now() - cache.t < INDEX_TTL) return { items: cache.items, offline: false }
  try {
    const items = parsePolyhavenList(await getJson(`${POLYHAVEN_API}/assets?t=textures`))
    await mkdir(root(), { recursive: true })
    await writeFile(file, JSON.stringify({ t: Date.now(), items }), 'utf8')
    return { items, offline: false }
  } catch (e) {
    if (cache) return { items: cache.items, offline: true }
    throw e
  }
}

export interface LibQuery { source: MatSource | 'cached'; q?: string; category?: string; offset?: number }

async function list(query: LibQuery): Promise<{ items: (LibItem & { cached?: boolean })[]; total: number; offline: boolean }> {
  const cached = await cachedItems()
  const have = new Set(cached.map((c) => `${c.source}:${c.id}`))
  const mark = (xs: LibItem[]) => xs.map((x) => (have.has(`${x.source}:${x.id}`) ? { ...x, cached: true } : x))
  const offset = Math.max(0, Math.floor(query.offset ?? 0))
  const local = (xs: LibItem[]) => xs.filter((x) => matchCategory(x, query.category) && matchQuery(x, query.q))
  if (query.source === 'cached') { const xs = local(cached); return { items: xs.slice(offset, offset + PAGE), total: xs.length, offline: false } }
  try {
    if (query.source === 'polyhaven') {
      const { items, offline } = await polyhavenIndex()
      const xs = local(items)
      return { items: mark(xs.slice(offset, offset + PAGE)), total: xs.length, offline }
    }
    // ambientCG tìm phía máy chủ; nhóm vật liệu đổi thành từ khoá
    const q = [query.q?.trim(), query.category ? LIB_CATEGORIES.find((c) => c.id === query.category)?.keys[0] : undefined].filter(Boolean).join(' ')
    const url = `${AMBIENTCG_API}?type=Material&include=downloadData,previewData,tagData,displayData&sort=Popular&limit=${PAGE}&offset=${offset}${q ? `&q=${encodeURIComponent(q)}` : ''}`
    const r = parseAmbientcgList(await getJson(url))
    return { items: mark(r.items), total: r.total, offline: false }
  } catch {
    // Mất mạng: chỉ còn các vật liệu đã tải của nguồn này
    const xs = local(cached.filter((c) => c.source === query.source))
    return { items: xs.slice(offset, offset + PAGE), total: xs.length, offline: true }
  }
}

/** Tải (hoặc lấy bản đã lưu) ảnh màu, pháp tuyến, độ nhám của một vật liệu, trả về dạng data URL. */
async function fetchMaps(item: LibItem): Promise<{ item: LibItem; color: string; normal?: string; rough?: string }> {
  if (!isSource(item.source)) throw new Error('Nguồn không hợp lệ')
  const dir = itemDir(item.source, item.id)
  const read = async (n: string) => { try { return new Uint8Array(await readFile(join(dir, n))) } catch { return undefined } }
  let color: Uint8Array | undefined = await read('color'), normal: Uint8Array | undefined = await read('normal'), rough: Uint8Array | undefined = await read('rough')
  if (!color) {
    if (item.source === 'polyhaven') {
      const maps = parsePolyhavenFiles(await getJson(`${POLYHAVEN_API}/files/${safeId(item.id)}`))
      color = await get(maps.color!)
      normal = maps.normal ? await get(maps.normal).catch(() => undefined) : undefined
      rough = maps.rough ? await get(maps.rough).catch(() => undefined) : undefined
    } else {
      if (!item.zip) throw new Error('Vật liệu này chưa có gói tải 1K')
      const files = unzipStore(await get(item.zip, 200 * 1024 * 1024), (d) => new Uint8Array(inflateRawSync(d)))
      const pick = pickAmbientcgFiles([...files.keys()])
      if (!pick.color) throw new Error('Gói không có ảnh màu')
      color = files.get(pick.color)
      normal = pick.normal ? files.get(pick.normal) : undefined
      rough = pick.rough ? files.get(pick.rough) : undefined
    }
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'color'), color!)
    if (normal) await writeFile(join(dir, 'normal'), normal)
    if (rough) await writeFile(join(dir, 'rough'), rough)
    if (item.thumb && ALLOWED.test(item.thumb)) await get(item.thumb, 4 * 1024 * 1024).then((t) => writeFile(join(dir, 'thumb'), t)).catch(() => undefined)
    const { thumb: _t, ...meta } = item
    await writeFile(join(dir, 'item.json'), JSON.stringify({ ...meta, ...(item.thumb?.startsWith('https://') ? { thumb: item.thumb } : {}) }), 'utf8')
  }
  return { item, color: dataUrl(color!), ...(normal ? { normal: dataUrl(normal) } : {}), ...(rough ? { rough: dataUrl(rough) } : {}) }
}

export function registerMaterialLib(): void {
  ipcMain.handle('matlib:list', (_e, q: LibQuery) => {
    if (!q || !(isSource(q.source) || q.source === 'cached')) throw new Error('Nguồn không hợp lệ')
    return list(q)
  })
  ipcMain.handle('matlib:get', (_e, item: LibItem) => {
    if (!item || typeof item.id !== 'string' || !isSource(item.source)) throw new Error('Vật liệu không hợp lệ')
    if (item.zip !== undefined && (typeof item.zip !== 'string' || !ALLOWED.test(item.zip))) throw new Error('Địa chỉ tải không hợp lệ')
    return fetchMaps(item)
  })
}
