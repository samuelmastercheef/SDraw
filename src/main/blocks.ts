/**
 * Kho block của người dùng: userData/blocks/index.json (danh sách, ảnh nhỏ) và mỗi block một tệp <id>.sdraw3d.
 * Block là mô hình S Draw đầy đủ (nhóm, vai trò, vật liệu), chèn lại bằng insertBlockModel ở giao diện.
 */
import { app, ipcMain } from 'electron'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isModel3, type Model3 } from '../core/model3d'
import type { UserBlock } from '../core/blocks'


const dir = () => join(app.getPath('userData'), 'blocks')
const indexFile = () => join(dir(), 'index.json')
const safeId = (id: unknown) => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)

async function readIndex(): Promise<UserBlock[]> {
  try {
    const raw = JSON.parse(await readFile(indexFile(), 'utf8'))
    return Array.isArray(raw) ? raw.filter((b) => b && safeId(b.id) && typeof b.name === 'string') : []
  } catch { return [] }
}

async function writeIndex(list: UserBlock[]): Promise<void> {
  await mkdir(dir(), { recursive: true })
  const tmp = indexFile() + '.tmp'
  await writeFile(tmp, JSON.stringify(list, null, 1), 'utf8')
  await rename(tmp, indexFile())
}

let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn, fn)
  queue = p.catch(() => undefined)
  return p
}

export function registerBlocks(): void {
  ipcMain.handle('blocks:list', () => readIndex())
  ipcMain.handle('blocks:save', (_e, b: { name: string; category?: string; model: Model3; thumb?: string; size?: [number, number, number] }) => serial(async () => {
    if (!b || typeof b.name !== 'string' || !b.name.trim()) throw new Error('Block cần có tên')
    if (!isModel3(b.model)) throw new Error('Mô hình block không hợp lệ')
    const json = JSON.stringify({ format: 'sdraw3d', name: b.name, model: b.model })
    if (json.length > 30 * 1024 * 1024) throw new Error('Block lớn hơn 30 MB')
    const thumb = typeof b.thumb === 'string' && b.thumb.startsWith('data:image/') && b.thumb.length < 400_000 ? b.thumb : undefined
    const item: UserBlock = {
      id: randomUUID(), name: b.name.trim().slice(0, 80), category: (typeof b.category === 'string' && b.category.trim() ? b.category.trim() : 'Của tôi').slice(0, 40),
      ...(thumb ? { thumb } : {}), ...(Array.isArray(b.size) && b.size.length === 3 && b.size.every((x) => typeof x === 'number') ? { size: b.size } : {}), created: new Date().toISOString()
    }
    await mkdir(dir(), { recursive: true })
    await writeFile(join(dir(), `${item.id}.sdraw3d`), json, 'utf8')
    await writeIndex([item, ...(await readIndex())])
    return item
  }))
  ipcMain.handle('blocks:load', async (_e, id: string) => {
    if (!safeId(id)) return null
    try {
      const parsed = JSON.parse(await readFile(join(dir(), `${id}.sdraw3d`), 'utf8')) as { model?: unknown }
      return isModel3(parsed.model) ? parsed.model : null
    } catch { return null }
  })
  ipcMain.handle('blocks:delete', (_e, id: string) => serial(async () => {
    if (!safeId(id)) return false
    await rm(join(dir(), `${id}.sdraw3d`), { force: true })
    await writeIndex((await readIndex()).filter((b) => b.id !== id))
    return true
  }))
}
