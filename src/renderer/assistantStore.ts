/**
 * Kho trạng thái của Chat thiết kế (Trợ lý): danh sách cuộc trò chuyện, lượt đang chạy, thẻ xin phép.
 * Nằm ngoài React để lượt chat vẫn chạy khi người dùng (hoặc lệnh) chuyển sang màn khác.
 */
import { useSyncExternalStore } from 'react'
import { APP_TOOLS, contextLine, textOf, titleFrom, trimHistory, type ABlock, type AMsg, type AToolDef, type AccessLevel } from '@core/assistant'
import { appendUser, runTurn, type ModelReply, type ToolOutput } from '@core/assistantLoop'
import type { AssistantToolDef, ChatRec, LlmStatus } from '../preload/api'
import { runAppTool, type AssistantHost } from './assistantApp'

export type ChatMode = 'read' | 'edit' | 'full'
export interface PermissionAsk { id: string; tool: string; title: string; access: AccessLevel; input: Record<string, unknown> }

export interface AssistantState {
  chats: ChatRec[]
  currentId: string | null
  busy: boolean
  /** Lệnh đang chạy (hiện "Đang …") */
  running: string | null
  ask: PermissionAsk | null
  mode: ChatMode
  source: 'llm' | 'local' | null
  loaded: boolean
  /** Khung chat thu gọn bên phải khi đang ở màn khác */
  dockOpen: boolean
  /** Ai trả lời lượt gần nhất: AI Socin, model trên máy (Ollama) hay bộ hiểu lệnh */
  engine: 'socin' | 'device' | 'rules' | null
  llm: LlmStatus | null
}

let state: AssistantState = { chats: [], currentId: null, busy: false, running: null, ask: null, mode: loadMode(), source: null, loaded: false, dockOpen: false, engine: null, llm: null }
const listeners = new Set<() => void>()
const set = (patch: Partial<AssistantState>) => { state = { ...state, ...patch }; listeners.forEach((f) => f()) }

function loadMode(): ChatMode {
  try { const m = localStorage.getItem('sdraw.chatMode'); return m === 'read' || m === 'full' ? m : 'edit' } catch { return 'edit' }
}

export function useAssistant(): AssistantState {
  return useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, () => state)
}
export const getAssistant = () => state

let host: AssistantHost | null = null
export function setAssistantHost(h: AssistantHost | null): void { host = h }

// ---------- Lưu cuộc trò chuyện ----------

let saveTimer: ReturnType<typeof setTimeout> | null = null
function persist(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { void window.sdraw.assistantSaveChats(state.chats).catch(() => undefined) }, 600)
}
export async function loadChats(): Promise<void> {
  if (state.loaded) return
  const chats = await window.sdraw.assistantChats().catch(() => [] as ChatRec[])
  set({ chats, loaded: true, currentId: state.currentId ?? null })
}

const current = (): ChatRec | null => state.chats.find((c) => c.id === state.currentId) ?? null
function putChat(c: ChatRec): void {
  set({ chats: [c, ...state.chats.filter((x) => x.id !== c.id)] })
  persist()
}

export function newChat(): void { if (!state.busy) set({ currentId: null }) }
export function openChat(id: string): void { if (!state.busy) set({ currentId: id }) }
export function deleteChat(id: string): void {
  if (state.busy && id === state.currentId) return
  set({ chats: state.chats.filter((c) => c.id !== id), currentId: state.currentId === id ? null : state.currentId })
  persist()
}
export function renameChat(id: string, title: string): void {
  const c = state.chats.find((x) => x.id === id)
  if (c && title.trim()) putChat({ ...c, title: title.trim().slice(0, 120) })
}
export function pinChat(id: string): void {
  const c = state.chats.find((x) => x.id === id)
  if (c) { set({ chats: state.chats.map((x) => (x.id === id ? { ...x, pinned: !x.pinned } : x)) }); persist() }
}
export function setMode(mode: ChatMode): void {
  try { localStorage.setItem('sdraw.chatMode', mode) } catch { /* bỏ qua */ }
  set({ mode })
}
export function setDock(open: boolean): void { set({ dockOpen: open }) }

// ---------- Model trên máy (Ollama) ----------

export async function refreshLlm(): Promise<LlmStatus | null> {
  const llm = await window.sdraw.llmStatus().catch(() => null)
  set({ llm })
  return llm
}
let progressOff: (() => void) | null = null
export function watchLlmProgress(): void {
  if (progressOff) return
  progressOff = window.sdraw.onLlmProgress((p) => { if (state.llm) set({ llm: { ...state.llm, pulling: p } }); if (!p) void refreshLlm() })
}

// ---------- Lệnh và quyền ----------

const APP_NAMES = new Set(APP_TOOLS.map((t) => t.name))
let mainDefs: AssistantToolDef[] | null = null
async function allTools(): Promise<AssistantToolDef[]> {
  if (!mainDefs) mainDefs = await window.sdraw.assistantTools().catch(() => [])
  return [...APP_TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, access: t.access, title: t.title })), ...mainDefs.filter((d) => !APP_NAMES.has(d.name))]
}
export async function toolCatalog(): Promise<AssistantToolDef[]> { return allTools() }

export function allowedBy(mode: ChatMode, access: AccessLevel): boolean {
  return access === 'read' || (access === 'edit' ? mode !== 'read' : mode === 'full')
}

/** Lệnh đã được cho phép luôn trong cuộc trò chuyện này (không áp dụng cho lệnh tốn phí) */
const always = new Map<string, Set<string>>()
let answer: ((v: 'once' | 'always' | 'deny') => void) | null = null
export function answerAsk(v: 'once' | 'always' | 'deny'): void {
  const a = answer
  answer = null
  set({ ask: null })
  a?.(v)
}

let abort = false
export function stop(): void {
  abort = true
  if (answer) answerAsk('deny')
}

async function runTool(chatId: string, defs: AssistantToolDef[], name: string, input: Record<string, unknown>): Promise<ToolOutput> {
  const def = defs.find((d) => d.name === name)
  if (!def) return { text: `Không có lệnh "${name}"`, isError: true }
  if (!allowedBy(state.mode, def.access)) return { text: `Trợ lý đang để quyền "${MODE_LABEL[state.mode]}", lệnh ${name} chưa được phép. Nhờ người dùng đổi quyền ở ô "Quyền" dưới khung chat.`, isError: true }
  let confirmed = false
  if (def.access === 'files' || def.access === 'paid') {
    const set0 = always.get(chatId)
    if (def.access === 'files' && set0?.has(name)) confirmed = true
    else {
      const v = await new Promise<'once' | 'always' | 'deny'>((resolve) => {
        answer = resolve
        set({ ask: { id: `${Date.now()}`, tool: name, title: def.title ?? name, access: def.access, input } })
      })
      if (v === 'deny') return { text: 'Người dùng đã từ chối lệnh này.', isError: true }
      if (v === 'always' && def.access === 'files') always.set(chatId, new Set([...(set0 ?? []), name]))
      confirmed = true
    }
  }
  set({ running: def.title ?? name })
  try {
    if (APP_NAMES.has(name)) {
      if (!host) return { text: 'S Draw chưa sẵn sàng', isError: true }
      return await runAppTool(name, input, host)
    }
    return await window.sdraw.assistantCall(name, input, state.mode, confirmed)
  } finally { set({ running: null }) }
}

export const MODE_LABEL: Record<ChatMode, string> = { read: 'Chỉ xem', edit: 'Xem và dựng hình', full: 'Đầy đủ' }

// ---------- Gửi tin ----------

export async function send(text: string, images: string[] = []): Promise<void> {
  const q = text.trim()
  if ((!q && !images.length) || state.busy) return
  abort = false
  const snap = host?.snapshot()
  let chat = current()
  if (!chat) {
    chat = { id: `c${Date.now().toString(36)}`, title: titleFrom(q || 'Ảnh'), updatedAt: Date.now(), projectId: snap?.link?.projectId ?? null, messages: [] }
    set({ currentId: chat.id })
  }
  const content: ABlock[] = [
    ...images.map((u) => { const m = /^data:(image\/\w+);base64,(.+)$/.exec(u); return m ? { type: 'image' as const, source: { type: 'base64' as const, media_type: m[1]!, data: m[2]! } } : null }).filter((b): b is Extract<ABlock, { type: 'image' }> => !!b),
    ...(q ? [{ type: 'text' as const, text: q }] : [])
  ]
  const chatId = chat.id
  const base = chat
  putChat({ ...chat, updatedAt: Date.now(), messages: appendUser(chat.messages, content) })
  set({ busy: true })
  try {
    const defs = await allTools()
    const visible = defs.filter((d) => allowedBy(state.mode, d.access))
    const apiTools: AToolDef[] = visible.map((d) => ({ name: d.name, description: d.description, input_schema: d.inputSchema }))
    const skills = await window.sdraw.listSkills().catch(() => [])
    const online = !!snap?.online
    const projects = snap?.link ? await window.sdraw.listProjects().catch(() => []) : []
    const context = snap ? contextLine({ screen: snap.view, room: snap.doc.name, roomItems: snap.doc.items.length, project: projects.find((p) => p.id === snap.link?.projectId)?.name ?? null, dirty: snap.dirty, online, samples: snap.catalog.length }) : ''
    const llm = await refreshLlm()
    const pref = llm?.config.mode ?? 'auto'
    const socin = online && pref !== 'local'
      ? async (messages: AMsg[]): Promise<ModelReply> => {
        const r = await window.sdraw.net('POST', '/v1/ai/agent', { messages: trimHistory(messages), tools: apiTools, context })
        const d = r.data as { content?: ABlock[]; error?: string; fallback?: boolean }
        if (r.status === 200 && Array.isArray(d.content)) return { ok: true, content: d.content }
        return { ok: false, fallback: !!d.fallback || r.status === 0 || r.status === 404, error: d.error ?? `mã ${r.status}` }
      }
      : null
    const device = llm?.ready && pref !== 'socin'
      ? async (messages: AMsg[]): Promise<ModelReply> => {
        const r = await window.sdraw.llmChat(messages, apiTools, context)
        return r.ok ? { ok: true, content: r.content } : { ok: false, fallback: false, error: r.error }
      }
      : null
    // Tự động: hỏi AI Socin trước; mất mạng hoặc máy chủ chưa có model thì chuyển sang model trên máy cho cả lượt
    let onDevice = !socin
    const model = socin || device
      ? async (messages: AMsg[]): Promise<ModelReply> => {
        if (!onDevice && socin) {
          const r = await socin(messages)
          if (r.ok) { set({ engine: 'socin' }); return r }
          if (!r.fallback || !device) return r
          onDevice = true
        }
        set({ engine: 'device' })
        return device!(messages)
      }
      : null
    const res = await runTurn(current()?.messages ?? [], {
      model,
      localCtx: { skills: skills.map((s) => ({ id: s.id, name: s.name })), toolNames: visible.map((d) => d.name) },
      runTool: (name, input) => runTool(chatId, defs, name, input),
      onUpdate: (messages) => { const c = state.chats.find((x) => x.id === chatId) ?? base; putChat({ ...c, updatedAt: Date.now(), messages }) },
      aborted: () => abort
    })
    set({ source: res.source, ...(res.source === 'local' ? { engine: 'rules' as const } : {}) })
  } finally {
    set({ busy: false, running: null })
  }
}

/** Gửi lại câu hỏi cuối (bỏ các trả lời sau nó). */
export async function retry(): Promise<void> {
  const c = current()
  if (!c || state.busy) return
  let i = c.messages.length - 1
  while (i >= 0 && !(c.messages[i]!.role === 'user' && c.messages[i]!.content.some((b) => b.type === 'text'))) i--
  if (i < 0) return
  const q = textOf(c.messages[i]!)
  putChat({ ...c, messages: c.messages.slice(0, i) })
  await send(q)
}

/** Nút bấm trong khối kết quả (Mở dự án, Đưa vào bản vẽ...): chạy thẳng lệnh của app, không qua model. */
export async function quickRun(name: string, input: Record<string, unknown>): Promise<ToolOutput> {
  if (!host) return { text: 'S Draw chưa sẵn sàng', isError: true }
  const def = APP_TOOLS.find((t) => t.name === name)
  if (!def) return { text: `Không có lệnh "${name}"`, isError: true }
  return runAppTool(name, input, host).catch((e: Error) => ({ text: e.message, isError: true }))
}
