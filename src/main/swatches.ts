/**
 * Lưu kho mẫu màu (userData/swatches.json) và nhật ký dùng mẫu (userData/swatch-events.jsonl, một sự kiện một dòng).
 * Nhật ký chỉ ghi thêm, không sửa, để mô hình học thói quen phối màu hoặc đồng bộ Socin đọc lại sau này.
 * Ghi tuần tự qua một hàng đợi để hai lần đổ màu liền nhau không đè nhau.
 */
import { app, ipcMain } from 'electron'
import { appendFile, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { editSwatch, isSwatch, recordSwatch, type Swatch, type SwatchContext, type SwatchEvent } from '../core/swatches'
import type { Material3 } from '../core/model3d'

const storeFile = () => join(app.getPath('userData'), 'swatches.json')
const eventsFile = () => join(app.getPath('userData'), 'swatch-events.jsonl')

export async function readSwatches(): Promise<Swatch[]> {
  try {
    const raw = JSON.parse(await readFile(storeFile(), 'utf8'))
    return Array.isArray(raw) ? raw.filter(isSwatch) : []
  } catch { return [] }
}

async function write(store: Swatch[], events: SwatchEvent[]): Promise<void> {
  const tmp = storeFile() + '.tmp'
  await writeFile(tmp, JSON.stringify(store, null, 1), 'utf8')
  await rename(tmp, storeFile())
  if (events.length) await appendFile(eventsFile(), events.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')
}

let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn, fn)
  queue = p.catch(() => undefined)
  return p
}

export function registerSwatches(): void {
  ipcMain.handle('swatches:list', () => readSwatches())
  // Ghi một hoặc nhiều lần dùng (đổ màu cho nhiều thành phần cùng lúc)
  ipcMain.handle('swatches:record', (_e, items: { material: Material3; ctx?: SwatchContext }[]) => serial(async () => {
    let store = await readSwatches()
    const events: SwatchEvent[] = []
    const out: Swatch[] = []
    for (const it of Array.isArray(items) ? items.slice(0, 200) : []) {
      const r = recordSwatch(store, it.material, { ...(it.ctx ?? {}), now: undefined })
      store = r.store; events.push(r.event); out.push(r.swatch)
    }
    await write(store, events)
    return out
  }))
  ipcMain.handle('swatches:edit', (_e, code: string, patch: { name?: string; description?: string; tags?: string[]; material?: Material3 }) => serial(async () => {
    const r = editSwatch(await readSwatches(), String(code), patch ?? {})
    await write(r.store, [r.event])
    return r.swatch
  }))
  ipcMain.handle('swatches:delete', (_e, code: string) => serial(async () => {
    const store = await readSwatches()
    const s = store.find((x) => x.code === code)
    if (!s) return false
    await write(store.filter((x) => x.code !== code), [{ t: new Date().toISOString(), action: 'delete', code: s.code }])
    return true
  }))
}
