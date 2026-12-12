/**
 * Trợ lý S Draw ở tiến trình chính: cấp bộ lệnh (cùng sổ lệnh với cổng MCP) và chạy lệnh cho khung chat,
 * lưu các cuộc trò chuyện, liệt kê và mở tài liệu của S Draw.
 */
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join, resolve, sep } from 'node:path'
import { app, ipcMain, shell, type BrowserWindow } from 'electron'
import { allDefs, chatCallTool } from './aiGateway'
import { ACCESS_MODES, type AccessMode } from './mcpCore'
import { isModel3 } from '../core/model3d'
import { cleanChats, docKind, looksLikeDoc, looksLikeSketch, type ChatRec, type DocEntry } from './assistantCore'

const chatsPath = () => join(app.getPath('userData'), 'assistant-chats.json')
const recentPath = () => join(app.getPath('userData'), 'recent-files.json')
/** Thư mục tài liệu của S Draw (file xuất của AI nằm trong S Draw/AI) */
export const docsRoot = () => join(app.getPath('documents'), 'S Draw')

let recent: string[] | null = null
async function loadRecent(): Promise<string[]> {
  if (recent) return recent
  try { const r = JSON.parse(await readFile(recentPath(), 'utf8')); recent = Array.isArray(r) ? r.filter((x): x is string => typeof x === 'string').slice(0, 50) : [] } catch { recent = [] }
  return recent
}
/** Ghi nhớ file vừa mở hoặc lưu, để Trợ lý tìm được tài liệu nằm ngoài thư mục S Draw. */
export async function noteRecent(path: string | null | undefined): Promise<void> {
  if (!path) return
  const list = await loadRecent()
  recent = [path, ...list.filter((p) => p !== path)].slice(0, 50)
  await writeFile(recentPath(), JSON.stringify(recent), 'utf8').catch(() => undefined)
}

async function walk(dir: string, depth: number, out: DocEntry[]): Promise<void> {
  if (depth < 0 || out.length >= 400) return
  let names: string[]
  try { names = await readdir(dir) } catch { return }
  for (const n of names) {
    if (n.startsWith('.')) continue
    const p = join(dir, n)
    const st = await stat(p).catch(() => null)
    if (!st) continue
    if (st.isDirectory()) await walk(p, depth - 1, out)
    else { const kind = docKind(p); if (kind) out.push({ path: p, name: n, kind, size: st.size, modified: st.mtimeMs, recent: false }) }
  }
}

async function listDocs(kind?: string, query?: string): Promise<DocEntry[]> {
  const out: DocEntry[] = []
  await walk(docsRoot(), 3, out)
  for (const p of await loadRecent()) {
    if (out.some((d) => d.path === p)) { out.find((d) => d.path === p)!.recent = true; continue }
    const st = await stat(p).catch(() => null)
    const k = docKind(p)
    if (st?.isFile() && k) out.push({ path: p, name: basename(p), kind: k, size: st.size, modified: st.mtimeMs, recent: true })
  }
  const q = (query ?? '').toLowerCase()
  return out.filter((d) => (!kind || d.kind === kind) && (!q || d.name.toLowerCase().includes(q))).sort((a, b) => b.modified - a.modified).slice(0, 200)
}

/** Chỉ mở file trong thư mục S Draw hoặc file người dùng đã mở/lưu bằng S Draw. */
async function knownPath(p: string): Promise<boolean> {
  const full = resolve(p)
  return full.startsWith(resolve(docsRoot()) + sep) || (await loadRecent()).includes(p)
}

export function registerAssistant(win: () => BrowserWindow | null): void {
  ipcMain.handle('assistant:tools', () => allDefs().map((d) => ({ name: d.name, description: d.description, inputSchema: d.inputSchema, access: d.access, ...(d.title ? { title: d.title } : {}) })))
  ipcMain.handle('assistant:call', async (_e, name: string, args: Record<string, unknown>, mode: AccessMode, confirmed: boolean) => {
    const r = await chatCallTool(win, String(name), args ?? {}, ACCESS_MODES.includes(mode) ? mode : 'edit', !!confirmed)
    return { text: r.text, isError: !!r.isError, ...(r.image ? { image: `data:${r.image.mimeType};base64,${r.image.data}` } : {}) }
  })
  ipcMain.handle('assistant:chats', async () => {
    try { return cleanChats(JSON.parse(await readFile(chatsPath(), 'utf8'))) } catch { return [] }
  })
  ipcMain.handle('assistant:saveChats', async (_e, chats: ChatRec[]) => {
    await writeFile(chatsPath(), JSON.stringify(cleanChats(chats)), 'utf8')
  })
  ipcMain.handle('docs:list', (_e, kind?: string, query?: string) => listDocs(kind, query))
  ipcMain.handle('docs:open', async (_e, path: string, reveal?: boolean) => {
    if (typeof path !== 'string' || !(await knownPath(path))) throw new Error('Chỉ mở được tài liệu trong thư mục S Draw hoặc file đã mở bằng S Draw (xem list_documents)')
    const st = await stat(path).catch(() => null)
    if (!st?.isFile()) throw new Error('Không thấy file này')
    if (reveal) { shell.showItemInFolder(path); return { kind: 'shown' as const, path } }
    const ext = extname(path).toLowerCase()
    if (ext === '.sdraw' || ext === '.sdsketch' || ext === '.sdraw3d') {
      if (st.size > 100 * 1024 * 1024) throw new Error('Tệp lớn hơn 100 MB')
      const parsed = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>
      await noteRecent(path)
      if (ext === '.sdsketch') { if (!looksLikeSketch(parsed)) throw new Error('Tệp không phải phác thảo hợp lệ'); return { kind: 'sketch' as const, path, doc: parsed } }
      if (ext === '.sdraw3d') {
        if (parsed['format'] !== 'sdraw3d' || !isModel3(parsed['model'])) throw new Error('Tệp không phải mô hình S Draw hợp lệ')
        return { kind: 'model' as const, path, model: parsed['model'], name: typeof parsed['name'] === 'string' ? parsed['name'] : basename(path, ext) }
      }
      if (!looksLikeDoc(parsed)) throw new Error('Tệp không phải bản vẽ S Draw hợp lệ')
      return { kind: 'drawing' as const, path, doc: parsed }
    }
    const err = await shell.openPath(path)
    if (err) throw new Error(err)
    return { kind: 'external' as const, path }
  })
}
