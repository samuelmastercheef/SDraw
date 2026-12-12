/**
 * Model trò chuyện chạy trên máy (Ollama) cho Chat thiết kế: trạng thái, chọn chế độ, tải model
 * (người dùng bấm đồng ý trong app trước), và một lượt hội thoại có gọi lệnh.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, ipcMain, type BrowserWindow } from 'electron'
import type { AMsg, AToolDef } from '../core/assistant'
import { cleanLlmConfig, fromOllama, localTools, ollamaBody, OLLAMA_URL, type LlmConfig } from '../core/localLlm'
import { gen3dShared } from './gen3dIpc'

const cfgPath = () => join(app.getPath('userData'), 'assistant-llm.json')
let cfg: LlmConfig | null = null
async function loadCfg(): Promise<LlmConfig> {
  if (cfg) return cfg
  try { cfg = cleanLlmConfig(JSON.parse(await readFile(cfgPath(), 'utf8'))) } catch { cfg = cleanLlmConfig({}) }
  return cfg
}

export interface LlmStatus { config: LlmConfig; installed: boolean; running: boolean; models: string[]; ready: boolean; pulling: { model: string; percent: number; text: string } | null }

let pulling: LlmStatus['pulling'] = null

async function listModels(): Promise<string[] | null> {
  try {
    const r = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(2000) })
    if (!r.ok) return null
    const d = (await r.json()) as { models?: { name?: string }[] }
    return (d.models ?? []).map((m) => String(m.name ?? '')).filter(Boolean)
  } catch { return null }
}

export async function llmStatus(): Promise<LlmStatus> {
  const config = await loadCfg()
  const models = await listModels()
  let installed = models !== null
  if (!installed) {
    const st = await gen3dShared()?.tools.status().catch(() => null)
    installed = !!st?.tools.find((t) => t.id === 'ollama')?.ok
  }
  const has = (models ?? []).some((m) => m === config.model || m === `${config.model}:latest`)
  return { config, installed, running: models !== null, models: models ?? [], ready: models !== null && has, pulling }
}

async function pull(win: () => BrowserWindow | null, model: string): Promise<void> {
  if (pulling) throw new Error('Đang tải một model, chờ xong.')
  if (!(await listModels())) await gen3dShared()?.tools.startOllama()
  pulling = { model, percent: 0, text: 'Bắt đầu tải' }
  const send = () => win()?.webContents.send('llm:progress', pulling)
  try {
    const r = await fetch(`${OLLAMA_URL}/api/pull`, { method: 'POST', body: JSON.stringify({ model, stream: true }) })
    if (!r.ok || !r.body) throw new Error(`Ollama trả về ${r.status}`)
    const reader = r.body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
        if (!line) continue
        const ev = JSON.parse(line) as { status?: string; total?: number; completed?: number; error?: string }
        if (ev.error) throw new Error(ev.error)
        pulling = { model, percent: ev.total ? Math.round(((ev.completed ?? 0) / ev.total) * 100) : pulling!.percent, text: ev.status ?? '' }
        send()
      }
    }
  } finally {
    pulling = null
    win()?.webContents.send('llm:progress', null)
  }
}

export async function llmChat(messages: AMsg[], tools: AToolDef[], context: string): Promise<{ ok: true; content: unknown[] } | { ok: false; error: string }> {
  const c = await loadCfg()
  try {
    if (!(await listModels())) await gen3dShared()?.tools.startOllama()
    const body = ollamaBody(c.model, messages, tools, context)
    const r = await fetch(`${OLLAMA_URL}/api/chat`, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) })
    const d = (await r.json().catch(() => ({}))) as { message?: Parameters<typeof fromOllama>[0]; error?: string }
    if (!r.ok) return { ok: false, error: d.error ?? `Ollama trả về ${r.status}` }
    return { ok: true, content: fromOllama(d.message, new Set(localTools(tools).map((t) => t.name))) }
  } catch (e) {
    return { ok: false, error: `Model trên máy chưa chạy được (${(e as Error).message}). Kiểm tra Ollama trong mục công cụ trên máy.` }
  }
}

export function registerLocalLlm(win: () => BrowserWindow | null): void {
  ipcMain.handle('llm:status', () => llmStatus())
  ipcMain.handle('llm:setConfig', async (_e, patch: Partial<LlmConfig>) => {
    cfg = cleanLlmConfig({ ...(await loadCfg()), ...patch })
    await writeFile(cfgPath(), JSON.stringify(cfg), 'utf8')
    return llmStatus()
  })
  ipcMain.handle('llm:start', async () => { await gen3dShared()?.tools.startOllama(); return llmStatus() })
  // Người dùng đã bấm đồng ý tải trong app (thẻ cài đặt của Chat thiết kế)
  ipcMain.handle('llm:pull', async (_e, model: string) => { await pull(win, cleanLlmConfig({ model }).model); return llmStatus() })
  ipcMain.handle('llm:chat', (_e, messages: AMsg[], tools: AToolDef[], context: string) => llmChat(messages, tools, String(context ?? '')))
}
