/**
 * Vòng lặp một lượt của Trợ lý: hỏi model → chạy các lệnh model gọi → gửi kết quả → lặp tới khi model
 * trả lời xong. Không có model (ngoại tuyến hoặc máy chủ chưa cấu hình) thì dùng bộ hiểu lệnh cục bộ.
 * Phần IO được truyền vào để test được.
 */
import { localPlan, textOf, type ABlock, type AMsg, type LocalCtx } from './assistant'

export interface ToolOutput { text: string; isError?: boolean; image?: string }
export type ModelReply = { ok: true; content: ABlock[] } | { ok: false; fallback: boolean; error: string }

export interface LoopDeps {
  /** Gọi model; null = không có model, dùng bộ hiểu lệnh cục bộ */
  model: ((messages: AMsg[]) => Promise<ModelReply>) | null
  localCtx: LocalCtx
  runTool: (name: string, input: Record<string, unknown>) => Promise<ToolOutput>
  onUpdate: (messages: AMsg[]) => void
  aborted: () => boolean
  maxSteps?: number
}

export interface TurnResult { messages: AMsg[]; source: 'llm' | 'local'; error?: string }

let seq = 0
export const toolUseId = () => `tu_${Date.now().toString(36)}_${(seq++).toString(36)}`

/** Ảnh data URL thành khối ảnh base64. */
export function imageBlock(dataUrl: string): Extract<ABlock, { type: 'image' }> | null {
  const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
  return m ? { type: 'image', source: { type: 'base64', media_type: m[1]!, data: m[2]! } } : null
}

async function runCalls(calls: Extract<ABlock, { type: 'tool_use' }>[], deps: LoopDeps): Promise<ABlock[]> {
  const out: ABlock[] = []
  for (const c of calls) {
    if (deps.aborted()) { out.push({ type: 'tool_result', tool_use_id: c.id, content: [{ type: 'text', text: 'Người dùng đã dừng trước khi chạy lệnh này.' }], is_error: true }); continue }
    const r = await deps.runTool(c.name, c.input).catch((e: Error) => ({ text: e.message, isError: true }) as ToolOutput)
    const img = r.image ? imageBlock(r.image) : null
    out.push({ type: 'tool_result', tool_use_id: c.id, content: [{ type: 'text', text: r.text.slice(0, 20_000) || '(xong)' }, ...(img ? [img] : [])], ...(r.isError ? { is_error: true } : {}) })
  }
  return out
}

/** Thêm câu của người dùng vào lịch sử (gộp vào lượt người dùng trước nếu lượt đó là kết quả lệnh). */
export function appendUser(history: AMsg[], content: ABlock[]): AMsg[] {
  const last = history[history.length - 1]
  if (last?.role === 'user') return [...history.slice(0, -1), { role: 'user', content: [...last.content, ...content] }]
  return [...history, { role: 'user', content }]
}

export async function runTurn(history: AMsg[], deps: LoopDeps): Promise<TurnResult> {
  let msgs = history
  const push = (m: AMsg) => { msgs = [...msgs, m]; deps.onUpdate(msgs) }
  const lastUser = [...history].reverse().find((m) => m.role === 'user')
  const local = async (): Promise<TurnResult> => {
    const plan = localPlan(lastUser ? textOf(lastUser) : '', deps.localCtx)
    const calls = plan.calls.map((c) => ({ type: 'tool_use' as const, id: toolUseId(), name: c.name, input: c.input }))
    push({ role: 'assistant', content: [...(plan.text ? [{ type: 'text' as const, text: plan.text }] : []), ...calls] })
    if (calls.length) {
      const results = await runCalls(calls, deps)
      push({ role: 'user', content: results })
      const bad = results.filter((r) => r.type === 'tool_result' && r.is_error).length
      push({ role: 'assistant', content: [{ type: 'text', text: bad ? `Có ${bad} lệnh chưa chạy được, xem chi tiết ở trên.` : 'Xong.' }] })
    }
    return { messages: msgs, source: 'local' }
  }
  if (!deps.model) return local()

  const max = deps.maxSteps ?? 16
  for (let step = 0; step < max; step++) {
    if (deps.aborted()) return { messages: msgs, source: 'llm' }
    const r = await deps.model(msgs)
    if (!r.ok) {
      // Máy chủ chưa có model ngay từ đầu: dùng bộ hiểu lệnh cục bộ cho lượt này
      if (r.fallback && step === 0) return local()
      push({ role: 'assistant', content: [{ type: 'text', text: `Không hỏi được AI Socin: ${r.error}` }] })
      return { messages: msgs, source: 'llm', error: r.error }
    }
    const content = r.content.length ? r.content : [{ type: 'text' as const, text: '(không có trả lời)' }]
    push({ role: 'assistant', content })
    const calls = content.filter((b): b is Extract<ABlock, { type: 'tool_use' }> => b.type === 'tool_use')
    if (!calls.length) return { messages: msgs, source: 'llm' }
    push({ role: 'user', content: await runCalls(calls, deps) })
  }
  push({ role: 'assistant', content: [{ type: 'text', text: `Đã làm ${max} bước liên tiếp nên tạm dừng. Gõ "tiếp tục" nếu muốn làm tiếp.` }] })
  return { messages: msgs, source: 'llm' }
}
