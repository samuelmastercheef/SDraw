/**
 * Phần thuần của cổng MCP (không phụ thuộc Electron, có test): quyền theo mức, chú thích lệnh cho
 * client MCP, prompt mẫu, nhật ký lệnh, kiểm tra chuỗi lệnh.
 */
import type { AiAccess, JsonSchema } from '../core/aiTools'
import { defaultHints, type ToolHints } from '../core/toolHints'

/** Mức người dùng cho phép: read chỉ xem; edit xem và dựng hình; full thêm ghi file, công cụ ngoài, dịch vụ tốn phí (có hỏi). */
export type AccessMode = 'read' | 'edit' | 'full'
export const ACCESS_MODES: AccessMode[] = ['read', 'edit', 'full']

export interface McpToolDef {
  name: string
  description: string
  inputSchema: JsonSchema
  access: AiAccess
  title?: string
  /** Chú thích MCP theo hành vi thật; thiếu thì dùng mặc định thận trọng (defaultHints) */
  hints?: ToolHints
}

export function allowed(mode: AccessMode, access: AiAccess): boolean {
  if (access === 'read') return true
  if (access === 'edit') return mode !== 'read'
  return mode === 'full'
}

/** Danh sách lệnh gửi cho client theo mức quyền, kèm chú thích chuẩn MCP. */
export function visibleTools(defs: McpToolDef[], mode: AccessMode) {
  return defs.filter((d) => allowed(mode, d.access)).map((d) => {
    const h = d.hints ?? defaultHints(d.access)
    return {
      name: d.name,
      ...(d.title ? { title: d.title } : {}),
      description: d.description,
      inputSchema: d.inputSchema,
      annotations: { readOnlyHint: h.readOnly, destructiveHint: h.destructive, idempotentHint: h.idempotent, openWorldHint: h.openWorld }
    }
  })
}

/** Lỗi đầu tiên của chuỗi lệnh (run_steps): lệnh không có, lồng chuỗi, hoặc vượt quyền. */
export function stepsError(steps: unknown, defs: McpToolDef[], mode: AccessMode, inner: Set<string>): string | null {
  if (!Array.isArray(steps) || !steps.length) return 'steps phải là danh sách {tool, args}'
  if (steps.length > 200) return 'Tối đa 200 bước một lần'
  for (const [i, st] of steps.entries()) {
    const s = st as { tool?: unknown; args?: unknown }
    if (!s || typeof s.tool !== 'string') return `Bước ${i + 1}: thiếu tool`
    if (s.args !== undefined && (typeof s.args !== 'object' || Array.isArray(s.args) || s.args === null)) return `Bước ${i + 1}: args phải là đối tượng`
    if (!inner.has(s.tool)) return `Bước ${i + 1}: lệnh "${s.tool}" không dùng được trong chuỗi (chỉ lệnh dựng hình, đọc và xuất)`
    const d = defs.find((x) => x.name === s.tool)
    if (d && !allowed(mode, d.access)) return `Bước ${i + 1}: lệnh "${s.tool}" vượt quyền đang cho phép`
  }
  return null
}

// ---------- Nhật ký ----------

export interface LogEntry { at: number; tool: string; ok: boolean; ms: number; note: string }

export function createLog(max = 50) {
  const rows: LogEntry[] = []
  return {
    add(e: LogEntry) { rows.push({ ...e, note: e.note.slice(0, 160) }); if (rows.length > max) rows.shift() },
    list: () => [...rows].reverse()
  }
}

// ---------- Prompt mẫu ----------

export const PROMPTS = [
  {
    name: 'hoan_thien_san_pham',
    title: 'Hoàn thiện một sản phẩm nội thất trong S Draw',
    description: 'Quy trình từ ý tưởng tới mô hình 3D, vật liệu, bản vẽ và file xuất, làm ngay trong S Draw.',
    arguments: [
      { name: 'y_tuong', description: 'Ý tưởng sản phẩm, ví dụ "tủ áo 3 cánh gỗ sồi 1m8"', required: true },
      { name: 'xuat', description: 'Định dạng cần xuất (glb, pdf, dxf...), mặc định glb và pdf', required: false }
    ]
  },
  {
    name: 'kiem_tra_mo_hinh',
    title: 'Kiểm tra mô hình đang mở',
    description: 'Xem mô hình, chỉ ra chỗ sai kích thước, chồng lấn, thiếu vật liệu và đề xuất sửa.',
    arguments: []
  }
]

export function getPrompt(name: string, args: Record<string, string>): { description: string; messages: { role: 'user'; content: { type: 'text'; text: string } }[] } | null {
  const p = PROMPTS.find((x) => x.name === name)
  if (!p) return null
  let text: string
  if (name === 'hoan_thien_san_pham') {
    const idea = (args['y_tuong'] ?? '').slice(0, 1000) || 'một món nội thất'
    const out = (args['xuat'] ?? '').slice(0, 100) || 'glb và pdf'
    text = [
      `Hãy hoàn thiện sản phẩm này ngay trong S Draw: ${idea}.`,
      '1. Gọi model_info để biết mô hình đang có gì. Cần làm lại từ đầu thì new_model.',
      '2. Món có trong add_furniture (sofa, bàn, ghế, giường, kệ, tủ) thì dựng bằng add_furniture với kích thước đúng; hình tự do thì sketch_to_3d; chi tiết thêm bằng add_box, draw_rectangle + push_pull, follow_path, boolean.',
      '3. Gộp nhiều bước bằng run_steps để thành một bước hoàn tác.',
      '4. Gán vật liệu bằng list_materials rồi set_material.',
      '5. Gọi view_snapshot (iso, front, top) để tự xem lại, sửa đến khi đúng.',
      '6. Món phức tạp (hoa văn, bọc nệm) có thể dùng compose_prompt3d rồi generate_3d nếu người dùng đồng ý (helper_tools_status để xem công cụ có sẵn).',
      '7. Ghi kích thước chính bằng add_dimension, lưu bằng save_model, rồi export ' + out + '.',
      'Đơn vị mm, trục Z hướng lên. Báo lại đường dẫn file đã xuất.'
    ].join('\n')
  } else {
    text = 'Gọi model_info, find_faces và view_snapshot (iso, top, front) để kiểm tra mô hình đang mở trong S Draw. Liệt kê lỗi (kích thước bất thường, khối chồng nhau, mặt rời, thiếu vật liệu) và đề xuất cách sửa bằng các lệnh của S Draw. Chưa sửa gì khi người dùng chưa đồng ý.'
  }
  return { description: p.description, messages: [{ role: 'user', content: { type: 'text', text } }] }
}
