/**
 * Trợ lý S Draw (chat kiểu Claude): phần thuần dùng chung cho app và máy chủ.
 * - Định dạng tin nhắn theo khối (text, image, tool_use, tool_result) giống Messages API.
 * - Kiểm tra và cắt gọn lịch sử trước khi gửi lên AI Socin (/v1/ai/agent).
 * - Bộ hiểu lệnh cục bộ: khi chưa đăng nhập hoặc máy chủ chưa có model, chat vẫn quản lý được
 *   dự án, tài liệu, plugin, skill và lệnh dựng hình bằng câu tiếng Việt hoặc lệnh gạch chéo.
 */
import { looksLikeProductRequest, parseProductRequest } from './productIntent'

export type AccessLevel = 'read' | 'edit' | 'files' | 'paid'

export type ABlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: ({ type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } })[]; is_error?: boolean }

export interface AMsg { role: 'user' | 'assistant'; content: ABlock[] }

export interface AToolDef { name: string; description: string; input_schema: Record<string, unknown> }

export interface AgentRequest {
  messages: AMsg[]
  tools: AToolDef[]
  /** Tóm tắt ngữ cảnh app lúc gửi (màn đang mở, dự án, mô hình...) */
  context: string
}

export const LIMITS = {
  messages: 60,
  tools: 120,
  toolsBytes: 160_000,
  textChars: 20_000,
  contextChars: 4_000,
  imagesKept: 2,
  imageB64: 1_600_000
}

export const ASSISTANT_SYSTEM = `Bạn là Trợ lý S Draw, làm việc ngay trong phần mềm thiết kế nội thất S Draw. Trả lời bằng tiếng Việt, ngắn gọn, rõ ràng.
Bạn quản lý giúp người dùng: dự án (list_projects, open_project, create_project, save_to_project), tài liệu và file (list_documents, open_document), plugin và phần mềm hỗ trợ (list_plugins, helper_tools_status, install_helper_tool, set_mcp_gateway), skill (list_skills, run_skill, save_skill), màn hình (open_screen) và mô hình 3D (model_info, create_product cho món nội thất hoàn chỉnh theo cỡ có sẵn, cách chia mặt trước và màu; list_product_types, quote_product, add_furniture, sketch_to_3d, add_box, push_pull, set_material, view_snapshot, export...).
Quy tắc:
- Đơn vị mm, trục Z hướng lên. Trước khi sửa mô hình, gọi model_info để biết đang có gì.
- Gộp nhiều bước dựng hình bằng run_steps để thành một bước hoàn tác. Dựng xong thì gọi view_snapshot để tự xem lại.
- Lệnh ghi file hoặc tốn phí sẽ được app hỏi người dùng; nếu bị từ chối thì dừng và hỏi lại người dùng.
- Không bịa đường dẫn, tên dự án hay id: lấy từ kết quả lệnh. Nói rõ đã làm gì và kết quả ở đâu.
- Câu hỏi chỉ cần trả lời thì trả lời, không gọi lệnh thừa.
- Việc nhiều bước (làm trọn một món, chia mặt trước tủ, phối màu, render, dàn trang bản vẽ) hoặc cần số chuẩn kích thước: gọi knowledge_search trước để làm đúng quy trình của S Draw.
- Người dùng thường không chuyên nội thất: hỏi tối đa 2 câu (loại món, một số đo), còn lại tự chọn theo cỡ có sẵn và nói rõ đã chọn gì. Món có trong thư viện thì dùng create_product, không dựng từng tấm.
- Cảnh báo kích thước là gợi ý: giải thích bằng hậu quả dễ hiểu và hỏi trước khi sửa. Giá từ quote_product là giá tham khảo.
- Chỉ báo xong sau khi đã soát: không còn cảnh báo chưa hỏi, món đứng trên sàn, mọi bộ phận có vật liệu, ảnh view_snapshot khớp yêu cầu.`

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const IMG_MIME = /^image\/(png|jpeg|webp|gif)$/

function cleanImage(v: unknown): ABlock | null {
  if (!isObj(v) || v['type'] !== 'image' || !isObj(v['source'])) return null
  const s = v['source']
  if (s['type'] !== 'base64' || typeof s['media_type'] !== 'string' || !IMG_MIME.test(s['media_type']) || typeof s['data'] !== 'string') return null
  if (s['data'].length > LIMITS.imageB64 || !/^[A-Za-z0-9+/=]+$/.test(s['data'])) return null
  return { type: 'image', source: { type: 'base64', media_type: s['media_type'], data: s['data'] } }
}

function cleanBlock(v: unknown, role: AMsg['role']): ABlock | null {
  if (!isObj(v)) return null
  if (v['type'] === 'text' && typeof v['text'] === 'string') return { type: 'text', text: v['text'].slice(0, LIMITS.textChars) }
  if (v['type'] === 'image' && role === 'user') return cleanImage(v)
  if (v['type'] === 'tool_use' && role === 'assistant' && typeof v['id'] === 'string' && typeof v['name'] === 'string' && isObj(v['input'])) {
    return { type: 'tool_use', id: v['id'].slice(0, 80), name: v['name'].slice(0, 80), input: v['input'] }
  }
  if (v['type'] === 'tool_result' && role === 'user' && typeof v['tool_use_id'] === 'string') {
    const raw = Array.isArray(v['content']) ? v['content'] : typeof v['content'] === 'string' ? [{ type: 'text', text: v['content'] }] : []
    const content = raw.map((c) => (isObj(c) && c['type'] === 'text' && typeof c['text'] === 'string' ? { type: 'text' as const, text: c['text'].slice(0, LIMITS.textChars) } : cleanImage(c)))
      .filter((c): c is Extract<ABlock, { type: 'text' } | { type: 'image' }> => !!c)
    return { type: 'tool_result', tool_use_id: v['tool_use_id'].slice(0, 80), content: content.length ? content : [{ type: 'text', text: '(trống)' }], ...(v['is_error'] === true ? { is_error: true } : {}) }
  }
  return null
}

/** Kiểm tra yêu cầu gửi lên máy chủ. Trả về bản đã làm sạch hoặc lỗi tiếng Việt. */
export function validateAgentRequest(body: unknown): { ok: true; req: AgentRequest } | { ok: false; error: string } {
  if (!isObj(body)) return { ok: false, error: 'Thiếu nội dung' }
  const msgs = body['messages']
  if (!Array.isArray(msgs) || msgs.length === 0) return { ok: false, error: 'Thiếu tin nhắn' }
  if (msgs.length > LIMITS.messages) return { ok: false, error: `Tối đa ${LIMITS.messages} tin nhắn mỗi lần gửi` }
  const messages: AMsg[] = []
  for (const m of msgs) {
    if (!isObj(m) || (m['role'] !== 'user' && m['role'] !== 'assistant') || !Array.isArray(m['content'])) return { ok: false, error: 'Tin nhắn không đúng dạng' }
    const role = m['role']
    const content = m['content'].map((b) => cleanBlock(b, role)).filter((b): b is ABlock => !!b)
    if (!content.length) return { ok: false, error: 'Có tin nhắn trống' }
    messages.push({ role, content })
  }
  if (messages[0]!.role !== 'user' || messages[messages.length - 1]!.role !== 'user') return { ok: false, error: 'Lịch sử phải bắt đầu và kết thúc bằng lượt của người dùng' }
  const toolsRaw = Array.isArray(body['tools']) ? body['tools'] : []
  if (toolsRaw.length > LIMITS.tools) return { ok: false, error: `Tối đa ${LIMITS.tools} lệnh` }
  const tools: AToolDef[] = []
  for (const t of toolsRaw) {
    if (!isObj(t) || typeof t['name'] !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(t['name']) || typeof t['description'] !== 'string' || !isObj(t['input_schema'])) return { ok: false, error: 'Lệnh không đúng dạng' }
    tools.push({ name: t['name'], description: t['description'].slice(0, 2000), input_schema: t['input_schema'] })
  }
  if (JSON.stringify(tools).length > LIMITS.toolsBytes) return { ok: false, error: 'Danh sách lệnh quá lớn' }
  const context = typeof body['context'] === 'string' ? body['context'].slice(0, LIMITS.contextChars) : ''
  return { ok: true, req: { messages, tools, context } }
}

/**
 * Cắt gọn lịch sử trước khi gửi: giữ các tin gần nhất (không cắt giữa cặp tool_use/tool_result),
 * chỉ giữ vài ảnh mới nhất (ảnh cũ thay bằng chữ) để gói gửi nhỏ.
 */
export function trimHistory(messages: AMsg[], maxMessages = LIMITS.messages, imagesKept = LIMITS.imagesKept): AMsg[] {
  let start = Math.max(0, messages.length - maxMessages)
  // Bắt đầu ở một lượt người dùng có chữ (không phải tool_result mồ côi)
  while (start < messages.length && !(messages[start]!.role === 'user' && messages[start]!.content.some((b) => b.type !== 'tool_result'))) start++
  const out = messages.slice(start)
  let keep = imagesKept
  for (let i = out.length - 1; i >= 0; i--) {
    out[i] = {
      ...out[i]!,
      content: out[i]!.content.map((b) => {
        if (b.type === 'image') return keep-- > 0 ? b : { type: 'text', text: '[ảnh cũ đã lược bớt]' }
        if (b.type === 'tool_result') {
          return { ...b, content: b.content.map((c) => (c.type === 'image' ? (keep-- > 0 ? c : { type: 'text' as const, text: '[ảnh cũ đã lược bớt]' }) : c)) }
        }
        return b
      })
    }
  }
  return out
}

/** Phần chữ của một tin nhắn (bỏ lệnh và ảnh). */
export function textOf(m: AMsg): string {
  return m.content.filter((b): b is Extract<ABlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n').trim()
}

/** Tên cuộc trò chuyện tự đặt từ câu đầu của người dùng. */
export function titleFrom(text: string): string {
  const t = text.replace(/\s+/g, ' ').replace(/^\/\S+\s*/, '').trim()
  if (!t) return 'Cuộc trò chuyện mới'
  return t.length > 48 ? `${t.slice(0, 47).trimEnd()}…` : t.charAt(0).toUpperCase() + t.slice(1)
}

// ---------- Lệnh quản lý của app (chạy ở giao diện) ----------

export interface AppToolDef { name: string; description: string; access: AccessLevel; inputSchema: Record<string, unknown>; title: string }

export const SCREENS: Record<string, string> = {
  projects: 'Dự án', assistant: 'Trợ lý', chat: 'Gợi ý mẫu', importplan: 'Nhập mặt bằng', product: 'Tạo sản phẩm (5 bước)', sketch: 'Phác thảo', layout: 'Bố cục phòng',
  model3d: 'Dựng 3D', view3d: 'Xem 3D', export: 'Xuất', library: 'Thư viện mẫu', store: 'Store', settings: 'Cài đặt'
}

export const APP_TOOLS: AppToolDef[] = [
  { name: 'app_status', access: 'read', title: 'Tình trạng app', description: 'Tình trạng S Draw lúc này: màn đang mở, bản vẽ phòng đang mở (tên, kích thước, số món, thuộc dự án nào), có thay đổi chưa lưu, số mẫu trong kho, đã đăng nhập Socin chưa.', inputSchema: { type: 'object', properties: {} } },
  { name: 'open_screen', access: 'read', title: 'Mở màn hình', description: `Chuyển sang một màn hình của S Draw. screen: ${Object.entries(SCREENS).map(([k, v]) => `${k} (${v})`).join(', ')}.`, inputSchema: { type: 'object', required: ['screen'], properties: { screen: { type: 'string', enum: Object.keys(SCREENS) } } } },
  { name: 'start_product', access: 'read', title: 'Tạo sản phẩm', description: 'Mở màn Tạo sản phẩm đã điền sẵn một món để người dùng xem và sửa tiếp (không cần mạng). text: câu của người dùng như "tủ áo 3 cánh rộng 1m6 màu óc chó" (tự hiểu loại, cỡ, số cánh, màu); hoặc ghi rõ block (xem list_product_types), preset, params (mm), paints {vai trò: id vật liệu}, colors {vai trò: "#rrggbb"}, name. step: bước mở ra (2 kích thước, 3 chia mặt trước, 4 màu).', inputSchema: { type: 'object', properties: { text: { type: 'string' }, block: { type: 'string' }, preset: { type: 'string' }, params: { type: 'object', additionalProperties: { type: 'number' } }, paints: { type: 'object', additionalProperties: { type: 'string' } }, colors: { type: 'object', additionalProperties: { type: 'string' } }, name: { type: 'string' }, step: { type: 'number' } } } },
  { name: 'list_projects', access: 'read', title: 'Danh sách dự án', description: 'Liệt kê dự án đã lưu: id, tên, khách hàng, số phòng, lần sửa cuối. query để lọc theo tên hoặc khách.', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
  { name: 'open_project', access: 'edit', title: 'Mở dự án', description: 'Mở một dự án (theo id hoặc tên gần đúng) vào màn Bố cục phòng. room là tên hoặc id phòng nếu dự án có nhiều phòng.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, query: { type: 'string' }, room: { type: 'string' } } } },
  { name: 'create_project', access: 'edit', title: 'Tạo dự án', description: 'Tạo dự án mới với một phòng và mở ra. template: empty (5×4 m), living (phòng khách), bed (phòng ngủ), dining (bếp và phòng ăn). Có thể cho width_mm, depth_mm.', inputSchema: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, customer: { type: 'string' }, template: { type: 'string', enum: ['empty', 'living', 'bed', 'dining'] }, width_mm: { type: 'number' }, depth_mm: { type: 'number' } } } },
  { name: 'save_to_project', access: 'edit', title: 'Lưu vào dự án', description: 'Lưu bản vẽ phòng đang mở vào dự án của nó (hoặc thành dự án mới nếu chưa thuộc dự án nào).', inputSchema: { type: 'object', properties: { customer: { type: 'string' } } } },
  { name: 'rename_project', access: 'edit', title: 'Đổi tên dự án', description: 'Đổi tên hoặc khách hàng của dự án.', inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, name: { type: 'string' }, customer: { type: 'string' } } } },
  { name: 'delete_project', access: 'files', title: 'Xoá dự án', description: 'Xoá hẳn một dự án khỏi máy (người dùng phải đồng ý).', inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } },
  { name: 'list_documents', access: 'read', title: 'Tài liệu', description: 'Liệt kê tài liệu và file của S Draw trong thư mục Tài liệu/S Draw (bản vẽ .sdraw, mô hình .sdraw3d, phác thảo .sdsketch, file xuất glb/pdf/dxf/xlsx/png...). kind để lọc: drawing, model, sketch, export, image. query để lọc theo tên.', inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['drawing', 'model', 'sketch', 'export', 'image'] }, query: { type: 'string' } } } },
  { name: 'open_document', access: 'edit', title: 'Mở tài liệu', description: 'Mở một tài liệu theo đường dẫn lấy từ list_documents: .sdraw vào Bố cục, .sdraw3d vào Dựng 3D, .sdsketch vào Phác thảo; file khác mở bằng ứng dụng mặc định của máy. reveal = true để hiện file trong Finder/Explorer.', inputSchema: { type: 'object', required: ['path'], properties: { path: { type: 'string' }, reveal: { type: 'boolean' } } } },
  { name: 'list_plugins', access: 'read', title: 'Plugin', description: 'Liệt kê plugin của S Draw: bộ xuất file, gói lệnh AI, phần mềm hỗ trợ (Blender, Hunyuan3D, Draw Things...), dịch vụ tạo hình, cổng MCP cho AI ngoài, và số skill.', inputSchema: { type: 'object', properties: {} } },
  { name: 'set_mcp_gateway', access: 'files', title: 'Cổng MCP', description: 'Bật hoặc tắt cổng MCP để AI ngoài (Claude Desktop, Claude Code, Cursor) điều khiển S Draw; mode: read, edit, full.', inputSchema: { type: 'object', required: ['enabled'], properties: { enabled: { type: 'boolean' }, mode: { type: 'string', enum: ['read', 'edit', 'full'] } } } },
  { name: 'room_info', access: 'read', title: 'Bản vẽ phòng', description: 'Chi tiết bản vẽ phòng đang mở: kích thước phòng, cửa, từng món (id, tên, loại, kích thước, vị trí), lỗi bố trí, bảng kê và tạm tính.', inputSchema: { type: 'object', properties: {} } },
  { name: 'suggest_samples', access: 'read', title: 'Gợi ý mẫu', description: 'Tìm mẫu trong kho riêng theo yêu cầu của khách (tiếng Việt, ví dụ "sofa chữ L vải xám 2m4, 15 triệu"). Trả về mẫu hợp nhất kèm lý do.', inputSchema: { type: 'object', required: ['text'], properties: { text: { type: 'string' }, limit: { type: 'number' } } } },
  { name: 'add_sample_to_room', access: 'edit', title: 'Đưa mẫu vào phòng', description: 'Đưa một mẫu trong kho (sample_id lấy từ suggest_samples) vào bản vẽ phòng đang mở, tự tìm chỗ trống.', inputSchema: { type: 'object', required: ['sample_id'], properties: { sample_id: { type: 'string' } } } },
  { name: 'auto_layout_room', access: 'edit', title: 'Tự xếp phòng', description: 'Tự xếp các mẫu (sample_ids) vào phòng đang mở theo quy tắc dựa tường, chừa lối đi, không chắn cửa.', inputSchema: { type: 'object', required: ['sample_ids'], properties: { sample_ids: { type: 'array', items: { type: 'string' } } } } },
  { name: 'export_room', access: 'files', title: 'Xuất bản vẽ phòng', description: 'Xuất bản vẽ phòng đang mở: dxf (bản vẽ), xlsx (bảng kê Excel), sketchup (file nhập SketchUp). Người dùng chọn nơi lưu.', inputSchema: { type: 'object', required: ['format'], properties: { format: { type: 'string', enum: ['dxf', 'xlsx', 'sketchup'] } } } }
]

// ---------- Lệnh gạch chéo ----------

export interface SlashCommand { cmd: string; label: string; hint: string; text: string }

export const SLASH_COMMANDS: SlashCommand[] = [
  { cmd: '/giup', label: 'Trợ giúp', hint: 'Trợ lý làm được gì', text: '/giup' },
  { cmd: '/du-an', label: 'Dự án', hint: 'Liệt kê dự án đã lưu', text: '/du-an' },
  { cmd: '/tao-du-an', label: 'Tạo dự án', hint: 'Tạo dự án mới: /tao-du-an Căn hộ chị Lan', text: '/tao-du-an ' },
  { cmd: '/mo-du-an', label: 'Mở dự án', hint: 'Mở dự án theo tên: /mo-du-an Lan', text: '/mo-du-an ' },
  { cmd: '/luu', label: 'Lưu vào dự án', hint: 'Lưu bản vẽ phòng đang mở vào dự án', text: '/luu' },
  { cmd: '/tai-lieu', label: 'Tài liệu', hint: 'File bản vẽ, mô hình, file xuất', text: '/tai-lieu' },
  { cmd: '/plugin', label: 'Plugin', hint: 'Bộ xuất, phần mềm hỗ trợ, cổng MCP', text: '/plugin' },
  { cmd: '/skill', label: 'Skill', hint: 'Liệt kê skill; /skill tên để chạy', text: '/skill' },
  { cmd: '/lenh', label: 'Lệnh', hint: 'Danh sách lệnh; /lenh tên {json} để chạy thẳng', text: '/lenh' },
  { cmd: '/mo', label: 'Mở màn', hint: 'Mở màn: /mo dựng 3d', text: '/mo ' },
  { cmd: '/mo-hinh', label: 'Mô hình', hint: 'Mô hình 3D đang có gì', text: '/mo-hinh' },
  { cmd: '/xem', label: 'Xem mô hình', hint: 'Chụp ảnh mô hình 3D (iso)', text: '/xem' },
  { cmd: '/goi-y', label: 'Gợi ý mẫu', hint: 'Tìm mẫu trong kho: /goi-y sofa chữ L 2m4', text: '/goi-y ' },
  { cmd: '/xuat', label: 'Xuất', hint: 'Xuất mô hình: /xuat glb (obj, stl, pdf, dxf, svg)', text: '/xuat ' }
]

export function slashMatches(input: string): SlashCommand[] {
  if (!input.startsWith('/') || /\s/.test(input)) return []
  const q = fold(input)
  return SLASH_COMMANDS.filter((c) => fold(c.cmd).startsWith(q) || fold(c.label).includes(q.slice(1)))
}

// ---------- Bộ hiểu lệnh cục bộ ----------

/** Bỏ dấu tiếng Việt và viết thường để so khớp. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase().trim()
}

export interface LocalCtx { skills: { id: string; name: string }[]; toolNames: string[] }
export interface LocalPlan { text: string; calls: { name: string; input: Record<string, unknown> }[] }

const SCREEN_WORDS: [RegExp, string][] = [
  [/tao san pham|lam san pham|5 buoc/, 'product'],
  [/dung 3d|model3d|3d mo hinh/, 'model3d'], [/xem 3d|view3d/, 'view3d'], [/phac thao|sketch/, 'sketch'], [/bo cuc|layout|ban ve phong/, 'layout'],
  [/nhap mat bang|mat bang/, 'importplan'], [/xuat|export/, 'export'], [/thu vien|kho mau|library/, 'library'], [/store|cua hang/, 'store'],
  [/cai dat|settings/, 'settings'], [/du an|projects/, 'projects'], [/goi y mau/, 'chat']
]

const FURNITURE_WORDS: [RegExp, string][] = [
  [/sofa (chu )?l\b|sofa goc/, 'sofa_l'], [/sofa (bo )?tron/, 'sofa_round'], [/sofa/, 'sofa'], [/ban tron/, 'table_round'], [/ban (elip|oval)/, 'table_oval'],
  [/\bban\b/, 'table'], [/\bghe\b/, 'chair'], [/giuong/, 'bed'], [/ke sach|\bke\b/, 'bookshelf'], [/tu (quan )?ao|\btu\b/, 'wardrobe']
]

/** Đọc kích thước kiểu "2m4", "2,4m", "2400", "1m8 x 60". Trả về mm. */
export function parseSizes(f: string): number[] {
  const out: number[] = []
  const re = /(\d+(?:[.,]\d+)?)\s*(m(?!m)|mm|cm)?(\d{1,2})?/g
  for (const m of f.matchAll(re)) {
    const n = Number(m[1]!.replace(',', '.'))
    if (!Number.isFinite(n)) continue
    let mm: number
    if (m[2] === 'm') mm = n * 1000 + (m[3] ? Number(m[3].padEnd(2, '0')) * 10 : 0)
    else if (m[2] === 'cm') mm = n * 10
    else if (m[2] === 'mm' || n >= 100) mm = n
    else continue
    if (mm >= 100 && mm <= 20000) out.push(Math.round(mm))
  }
  return out
}

export const HELP_TEXT = `Mình là Trợ lý S Draw. Bạn có thể nói tự nhiên hoặc gõ "/" để chọn lệnh:
- Dự án: "danh sách dự án", "tạo dự án Căn hộ chị Lan", "mở dự án Lan", "lưu vào dự án"
- Tài liệu: "tài liệu của tôi", "mở file …"
- Plugin: "plugin", "phần mềm hỗ trợ", "bật cổng MCP"
- Skill: "skill", "chạy skill tủ áo"
- Màn hình: "mở dựng 3D", "mở phác thảo"
- Tạo sản phẩm: "tủ áo 3 cánh rộng 1m6 màu óc chó", "giường 1m6x2m gỗ sồi", "tủ bếp trên 2m4 cánh trắng bóng"
- Mô hình 3D: "mô hình có gì", "thêm sofa chữ L 2m4 vào mô hình", "xem mô hình", "xuất glb", "hoàn tác"
- Gợi ý mẫu: "gợi ý sofa vải xám 2m4 15 triệu"
Khi đăng nhập Socin, trợ lý dùng AI Socin để hiểu câu dài và tự làm nhiều bước.`

/** Hiểu câu ngắn thành lệnh khi không có model ngôn ngữ. Không chắc thì trả lời hướng dẫn, không đoán bừa. */
export function localPlan(input: string, ctx: LocalCtx): LocalPlan {
  const raw = input.trim()
  const f = fold(raw)
  const one = (name: string, inp: Record<string, unknown> = {}, text = ''): LocalPlan => ({ text, calls: [{ name, input: inp }] })
  const after = (re: RegExp) => raw.replace(re, '').trim()

  if (!f) return { text: HELP_TEXT, calls: [] }
  // Lệnh thẳng: /lenh ten {json}
  const direct = /^\/lenh\s+([a-z0-9_]+)\s*(\{[\s\S]*\})?\s*$/i.exec(raw)
  if (direct) {
    const name = direct[1]!
    if (!ctx.toolNames.includes(name)) return { text: `Không có lệnh "${name}". Gõ /lenh để xem danh sách.`, calls: [] }
    try { return one(name, direct[2] ? JSON.parse(direct[2]) as Record<string, unknown> : {}) } catch { return { text: 'Tham số phải là JSON, ví dụ: /lenh add_box {"size":[600,400,700]}', calls: [] } }
  }
  if (/^\/lenh\b/.test(f)) return { text: `Các lệnh có thể dùng (${ctx.toolNames.length}):\n${ctx.toolNames.join(', ')}\n\nChạy thẳng: /lenh tên {json}`, calls: [] }
  if (/^\/giup|^(tro giup|giup|help)\b|lam duoc gi/.test(f)) return { text: HELP_TEXT, calls: [] }

  if (/^\/tao-du-an|^tao (mot )?du an/.test(f)) {
    const name = after(/^\/tao-du-an|^tạo (một )?dự án/i).replace(/^(mới|moi)\s*/i, '')
    return name ? one('create_project', { name }) : { text: 'Bạn muốn đặt tên dự án là gì? Ví dụ: "tạo dự án Căn hộ chị Lan".', calls: [] }
  }
  if (/^\/mo-du-an|^mo du an/.test(f)) {
    const q = after(/^\/mo-du-an|^mở dự án/i)
    return q ? one('open_project', { query: q }) : one('list_projects', {}, 'Bạn muốn mở dự án nào? Đây là danh sách:')
  }
  if (/^\/luu\b|luu (vao )?du an/.test(f)) return one('save_to_project')
  if (/^\/du-an|^(danh sach )?du an( cua (toi|minh))?$|cac du an/.test(f)) return one('list_projects')
  if (/^\/tai-lieu|tai lieu|^file\b|cac file/.test(f)) {
    const kind = /mo hinh/.test(f) ? 'model' : /phac thao/.test(f) ? 'sketch' : /ban ve/.test(f) ? 'drawing' : /anh/.test(f) ? 'image' : /xuat/.test(f) ? 'export' : undefined
    return one('list_documents', kind ? { kind } : {})
  }
  if (/(bat|mo) cong mcp/.test(f)) return one('set_mcp_gateway', { enabled: true })
  if (/tat cong mcp/.test(f)) return one('set_mcp_gateway', { enabled: false })
  if (/^\/plugin|plugin|tien ich|phan mem ho tro|mo rong/.test(f)) return one('list_plugins')

  const runSkill = /^(\/skill|chay skill)\s+(.+)$/.exec(f)
  if (runSkill) {
    const q = runSkill[2]!
    const s = ctx.skills.find((x) => fold(x.name) === q || x.id === q) ?? ctx.skills.find((x) => fold(x.name).includes(q) || q.includes(fold(x.name)))
    return s ? one('run_skill', { skill_id: s.id }) : { text: `Không thấy skill "${runSkill[2]}". Gõ /skill để xem danh sách.`, calls: [] }
  }
  if (/^\/skill|^(cac |danh sach )?skill/.test(f)) return one('list_skills')

  if (/^\/mo\s|^mo (man|trang)?\s*/.test(f) && !/mo (file|tai lieu)/.test(f)) {
    const rest = f.replace(/^\/mo\s+|^mo (man|trang)?\s*/, '')
    const hit = SCREEN_WORDS.find(([re]) => re.test(rest))
    if (hit) return one('open_screen', { screen: hit[1] })
  }

  if (/^\/xem\b|xem (lai )?mo hinh|chup (anh )?mo hinh/.test(f)) {
    const view = /tren|top/.test(f) ? 'top' : /truoc|front/.test(f) ? 'front' : 'iso'
    return one('view_snapshot', { view })
  }
  if (/^\/mo-hinh|mo hinh (co gi|dang co|hien tai)|thong tin mo hinh/.test(f)) return one('model_info')
  if (/^(hoan tac|undo)\b/.test(f)) return one('undo')
  if (/^(lam lai|redo)\b/.test(f)) return one('redo')
  if (/luu mo hinh/.test(f)) return one('save_model')
  const exp = /^(\/xuat|xuat)\s*(file\s*)?(glb|obj|stl|pdf|dxf|svg)\b/.exec(f)
  if (exp) return one('export', { format: exp[3] })
  if (/^(xuat)\s*(file\s*)?(excel|xlsx|bang ke)/.test(f)) return one('export_room', { format: 'xlsx' })
  if (/^\/goi-y|^(goi y|tim mau)/.test(f)) {
    const text = after(/^\/goi-y|^(gợi ý|tìm mẫu)/i)
    return text ? one('suggest_samples', { text }) : { text: 'Bạn mô tả yêu cầu của khách nhé, ví dụ "gợi ý sofa chữ L vải xám 2m4".', calls: [] }
  }
  // Luồng C: yêu cầu làm một món → mở Tạo sản phẩm điền sẵn
  if (looksLikeProductRequest(raw)) {
    const r = parseProductRequest(raw)
    if (r) return one('start_product', { text: raw }, `Mình hiểu: ${r.understood.join(', ')}. Mở Tạo sản phẩm để bạn xem và sửa tiếp.`)
  }
  if (/^(them|dung|ve|tao)\b/.test(f)) {
    const hit = FURNITURE_WORDS.find(([re]) => re.test(f))
    if (hit) {
      const sizes = parseSizes(f)
      const params: Record<string, number> = {}
      if (sizes[0]) params['width'] = sizes[0]
      if (sizes[1] && hit[1] !== 'table_round') params['depth'] = sizes[1]
      if (sizes[2]) params['height'] = sizes[2]
      return { text: '', calls: [{ name: 'add_furniture', input: { kind: hit[1], ...(Object.keys(params).length ? { params } : {}) } }, { name: 'view_snapshot', input: { view: 'iso' } }] }
    }
  }
  if (/^(trang thai|tinh trang)/.test(f)) return one('app_status')
  return { text: `Khi chưa có AI Socin, mình chỉ hiểu các câu lệnh ngắn.\n\n${HELP_TEXT}`, calls: [] }
}

/** Ngữ cảnh ngắn gửi kèm mỗi lượt để model biết người dùng đang ở đâu. */
export function contextLine(s: { screen: string; room: string; roomItems: number; project: string | null; dirty: boolean; online: boolean; samples: number }): string {
  return [
    `Màn đang mở: ${SCREENS[s.screen] ?? s.screen}`,
    `Bản vẽ phòng: "${s.room}" (${s.roomItems} món)${s.project ? `, thuộc dự án "${s.project}"` : ', chưa thuộc dự án'}${s.dirty ? ', có thay đổi chưa lưu' : ''}`,
    `Kho mẫu: ${s.samples} mẫu`,
    `Socin: ${s.online ? 'đã đăng nhập' : 'ngoại tuyến'}`
  ].join('. ')
}
