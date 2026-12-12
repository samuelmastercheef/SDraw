/**
 * Model ngôn ngữ chạy trên máy (Ollama) cho Trợ lý khi không có mạng hoặc người dùng chọn chạy trên máy.
 * Phần thuần: danh sách model đề xuất, đổi tin nhắn giữa dạng khối (Messages API) và dạng Ollama /api/chat,
 * rút gọn bộ lệnh cho model nhỏ.
 */
import { ASSISTANT_SYSTEM, trimHistory, type ABlock, type AMsg, type AToolDef } from './assistant'

export interface LocalModel { id: string; label: string; sizeGb: number; ramGb: number; note: string; recommended?: boolean }

/** Model nhỏ có gọi lệnh (tools) trong thư viện Ollama, xếp theo máy 16 GB RAM. */
export const LOCAL_MODELS: LocalModel[] = [
  { id: 'qwen3.5:4b', label: 'Qwen3.5 4B', sizeGb: 3.4, ramGb: 6, recommended: true, note: 'Đề xuất cho máy 16 GB: gọi lệnh tốt, hiểu tiếng Việt khá, đọc được ảnh.' },
  { id: 'qwen3.5:2b', label: 'Qwen3.5 2B', sizeGb: 2.7, ramGb: 4, note: 'Nhẹ hơn, nhanh hơn, cho máy 8 GB; câu dài nhiều bước kém hơn.' },
  { id: 'gemma4:e4b', label: 'Gemma 4 E4B', sizeGb: 6.6, ramGb: 9, note: 'Phương án thay (Apache 2.0), nặng hơn, đọc được ảnh.' },
  { id: 'qwen3.5:9b', label: 'Qwen3.5 9B', sizeGb: 6.6, ramGb: 11, note: 'Mạnh nhất vừa máy 16 GB, nhưng chậm và chiếm nhiều RAM khi đang dựng 3D.' }
]
export const DEFAULT_LOCAL_MODEL = 'qwen3.5:4b'
export const OLLAMA_URL = 'http://127.0.0.1:11434'
/** Ngữ cảnh đủ cho bộ lệnh rút gọn và vài lượt hội thoại, không ngốn RAM */
export const LOCAL_NUM_CTX = 16384

/** Tự động: có mạng dùng AI Socin, mất mạng dùng model trên máy. */
export type LlmMode = 'auto' | 'socin' | 'local'
export interface LlmConfig { mode: LlmMode; model: string }
export const DEFAULT_LLM: LlmConfig = { mode: 'auto', model: DEFAULT_LOCAL_MODEL }

export function cleanLlmConfig(v: unknown): LlmConfig {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<LlmConfig>
  const mode = o.mode === 'socin' || o.mode === 'local' ? o.mode : 'auto'
  const model = typeof o.model === 'string' && /^[a-z0-9._:/-]{2,80}$/i.test(o.model) ? o.model : DEFAULT_LOCAL_MODEL
  return { mode, model }
}

/** Lệnh giữ lại cho model nhỏ: quản lý app và các lệnh dựng hình chính (mô tả rút ngắn). */
export const LOCAL_CORE_TOOLS = new Set([
  'app_status', 'open_screen', 'list_projects', 'open_project', 'create_project', 'save_to_project', 'rename_project', 'delete_project',
  'list_documents', 'open_document', 'list_plugins', 'set_mcp_gateway', 'room_info', 'suggest_samples', 'add_sample_to_room', 'auto_layout_room', 'export_room',
  'knowledge_search', 'model_info', 'start_product', 'create_product', 'match_color', 'find_color_code', 'list_product_types', 'quote_product', 'cut_list', 'add_furniture', 'sketch_to_3d', 'add_box', 'move', 'delete', 'list_materials', 'set_material', 'view_snapshot', 'export', 'run_steps',
  'list_skills', 'run_skill', 'undo', 'redo', 'new_model', 'save_model', 'helper_tools_status'
])

export function localTools(tools: AToolDef[]): AToolDef[] {
  return tools.filter((t) => LOCAL_CORE_TOOLS.has(t.name)).map((t) => ({ ...t, description: t.description.length > 320 ? `${t.description.slice(0, 317)}…` : t.description }))
}

export interface OllamaMsg { role: 'system' | 'user' | 'assistant' | 'tool'; content: string; images?: string[]; tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[]; tool_name?: string }

/** Lịch sử dạng khối → tin nhắn Ollama. Ảnh chỉ giữ ảnh mới nhất (model nhỏ, ngữ cảnh ngắn). */
export function toOllama(messages: AMsg[], context: string, maxMessages = 24): OllamaMsg[] {
  const hist = trimHistory(messages, maxMessages, 1)
  const names = new Map<string, string>()
  const out: OllamaMsg[] = [{ role: 'system', content: context ? `${ASSISTANT_SYSTEM}\n\nNgữ cảnh lúc này: ${context}` : ASSISTANT_SYSTEM }]
  for (const m of hist) {
    if (m.role === 'assistant') {
      const text = m.content.filter((b): b is Extract<ABlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n')
      const calls = m.content.filter((b): b is Extract<ABlock, { type: 'tool_use' }> => b.type === 'tool_use')
      calls.forEach((c) => names.set(c.id, c.name))
      out.push({ role: 'assistant', content: text, ...(calls.length ? { tool_calls: calls.map((c) => ({ function: { name: c.name, arguments: c.input } })) } : {}) })
      continue
    }
    const texts: string[] = []
    const images: string[] = []
    for (const b of m.content) {
      if (b.type === 'text') texts.push(b.text)
      else if (b.type === 'image') images.push(b.source.data)
      else if (b.type === 'tool_result') {
        const t = b.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n').slice(0, 6000)
        const imgs = b.content.filter((c): c is Extract<ABlock, { type: 'image' }> => c.type === 'image').map((c) => c.source.data)
        out.push({ role: 'tool', content: `${b.is_error ? 'LỖI: ' : ''}${t}`, tool_name: names.get(b.tool_use_id) ?? '', ...(imgs.length ? { images: imgs } : {}) })
      }
    }
    if (texts.length || images.length) out.push({ role: 'user', content: texts.join('\n'), ...(images.length ? { images } : {}) })
  }
  return out
}

let n = 0
/** Trả lời của Ollama → khối (text, tool_use). Model nhỏ đôi khi viết lệnh dạng JSON trong chữ: nhận luôn nếu đúng tên lệnh. */
export function fromOllama(msg: { content?: string; tool_calls?: { function?: { name?: string; arguments?: unknown } }[] } | undefined, toolNames: Set<string>): ABlock[] {
  const out: ABlock[] = []
  let text = (msg?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim()
  const calls = (msg?.tool_calls ?? []).flatMap((c) => {
    const name = c.function?.name ?? ''
    let args = c.function?.arguments
    if (typeof args === 'string') { try { args = JSON.parse(args) } catch { args = {} } }
    return toolNames.has(name) ? [{ name, input: (args && typeof args === 'object' && !Array.isArray(args) ? args : {}) as Record<string, unknown> }] : []
  })
  if (!calls.length && text) {
    const m = /^\s*(?:```(?:json)?\s*)?(\{[\s\S]*\})\s*(?:```)?\s*$/.exec(text)
    if (m) {
      try {
        const j = JSON.parse(m[1]!) as { name?: unknown; arguments?: unknown; parameters?: unknown }
        if (typeof j.name === 'string' && toolNames.has(j.name)) {
          const a = j.arguments ?? j.parameters
          calls.push({ name: j.name, input: (a && typeof a === 'object' ? a : {}) as Record<string, unknown> })
          text = ''
        }
      } catch { /* chữ thường */ }
    }
  }
  if (text) out.push({ type: 'text', text })
  for (const c of calls) out.push({ type: 'tool_use', id: `lc_${Date.now().toString(36)}_${(n++).toString(36)}`, name: c.name, input: c.input })
  return out
}

/** Gói gửi tới Ollama /api/chat. */
export function ollamaBody(model: string, messages: AMsg[], tools: AToolDef[], context: string) {
  return {
    model,
    stream: false,
    think: false,
    keep_alive: '10m',
    options: { num_ctx: LOCAL_NUM_CTX, temperature: 0.2 },
    messages: toOllama(messages, context),
    tools: localTools(tools).map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }))
  }
}
