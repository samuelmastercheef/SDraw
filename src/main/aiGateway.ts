/**
 * Cổng MCP cục bộ cho AI (Claude Desktop, Claude Code, Cursor, ...): máy chủ HTTP chỉ nghe 127.0.0.1,
 * cần mã khoá Bearer, nói JSON-RPC theo MCP (Streamable HTTP, trả JSON). Client chỉ nói stdio thì
 * dùng cầu nối mcpBridge.js (cùng app, đọc mã khoá từ máy, không cần chép khoá).
 *
 * Có ba nhóm lệnh:
 * - lệnh dựng hình trong sổ aiTools (core/aiTools.ts, core/aiStudio.ts): chạy ở giao diện, nơi giữ mô hình và lịch sử hoàn tác;
 * - lệnh của app (xem ảnh, lưu, mô hình mới...): cũng chạy ở giao diện;
 * - lệnh tiến trình chính (registerMainTool): skill, công cụ hỗ trợ (Blender, Hunyuan3D, Draw Things, Tripo...).
 * Mỗi lệnh có mức quyền (read/edit/files/paid); người dùng chọn mức cho phép, lệnh tốn phí luôn hỏi lại.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { mkdir, readFile, rm, writeFile, copyFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { app, dialog, ipcMain, type BrowserWindow } from 'electron'
import { aiToolList, HINT_ADD, HINT_CUT, HINT_READ, HINT_REPLACE, HINT_SET, type AiAccess, type AiFile, type JsonSchema } from '../core/aiTools'
import { BUILTIN_SKILLS, isSkill, skillId, type Skill } from '../core/skills'
import { ACCESS_MODES, allowed, createLog, getPrompt, PROMPTS, stepsError, visibleTools, type AccessMode, type LogEntry, type McpToolDef } from './mcpCore'

export interface GatewayStatus {
  enabled: boolean
  running: boolean
  url: string
  token: string
  error: string | null
  /** Lần gọi gần nhất (để hiện cho người dùng thấy AI đang làm gì) */
  lastCall: string | null
  mode: AccessMode
  log: LogEntry[]
  /** Cấu hình cho client chỉ nói stdio (Claude Desktop, ...): không chứa mã khoá */
  stdio: { command: string; args: string[]; env: Record<string, string> }
  /** File cấu hình Claude Desktop trên máy này (có thể chưa tồn tại) */
  claudeDesktopConfig: string
}

interface Saved { enabled: boolean; port: number; token: string; mode: AccessMode }

const DEFAULT_PORT = 39217
const PROTOCOL = '2025-06-18'

const cfgPath = () => join(app.getPath('userData'), 'ai-gateway.json')
/** Địa chỉ đang nghe, cho cầu nối stdio đọc (cùng tên trong mcpBridgeCore.ts) */
const runPath = () => join(app.getPath('userData'), 'ai-gateway.run.json')
const skillsPath = () => join(app.getPath('userData'), 'skills.json')
export const exportsDir = () => join(app.getPath('documents'), 'S Draw', 'AI')

let saved: Saved = { enabled: false, port: DEFAULT_PORT, token: '', mode: 'full' }
let server: Server | null = null
let error: string | null = null
let lastCall: string | null = null
let seq = 0
const log = createLog(50)
const pending = new Map<number, (r: RendererResult) => void>()

export interface RendererResult {
  ok: boolean
  text: string
  data?: Record<string, unknown>
  file?: AiFile
  files?: AiFile[]
  /** Ảnh PNG dạng data URL (view_snapshot) */
  image?: string
}

async function loadCfg(): Promise<void> {
  try { saved = { ...saved, ...(JSON.parse(await readFile(cfgPath(), 'utf8')) as Partial<Saved>) } } catch { /* chưa có */ }
  if (!ACCESS_MODES.includes(saved.mode)) saved.mode = 'full'
  if (!saved.token) { saved.token = randomBytes(24).toString('base64url'); await saveCfg() }
}
async function saveCfg(): Promise<void> {
  // Chỉ người dùng hiện tại đọc được (mã khoá nằm trong file này)
  await writeFile(cfgPath(), JSON.stringify(saved), { encoding: 'utf8', mode: 0o600 })
}

// ---------- Kho skill ----------

export async function userSkills(): Promise<Skill[]> {
  try {
    const raw = JSON.parse(await readFile(skillsPath(), 'utf8'))
    return Array.isArray(raw) ? raw.filter(isSkill).map((s) => ({ ...s, builtin: false })) : []
  } catch { return [] }
}
export async function allSkills(): Promise<Skill[]> {
  const mine = await userSkills()
  return [...BUILTIN_SKILLS.filter((b) => !mine.some((s) => s.id === b.id)), ...mine]
}
export async function saveSkill(input: unknown): Promise<Skill> {
  const s0 = input as Partial<Skill>
  const s: Skill = { id: s0.id && /^[a-z0-9-]{1,64}$/.test(s0.id) ? s0.id : skillId(String(s0.name ?? '')), name: String(s0.name ?? ''), description: String(s0.description ?? ''), params: s0.params ?? [], steps: s0.steps ?? [] }
  if (!isSkill(s)) throw new Error('Skill không hợp lệ: cần name, description, params [{name, default}], steps [{tool, args}]')
  const known = new Set(aiToolList().map((t) => t.name))
  const bad = s.steps.find((st) => !known.has(st.tool))
  if (bad) throw new Error(`Bước dùng lệnh không có: ${bad.tool}`)
  const mine = (await userSkills()).filter((x) => x.id !== s.id)
  mine.push(s)
  await writeFile(skillsPath(), JSON.stringify(mine, null, 1), 'utf8')
  return s
}
export async function deleteSkill(id: string): Promise<boolean> {
  const mine = await userSkills()
  const next = mine.filter((x) => x.id !== id)
  if (next.length === mine.length) return false
  await writeFile(skillsPath(), JSON.stringify(next, null, 1), 'utf8')
  return true
}

// ---------- Lệnh ----------

const VIEWS = ['current', 'iso', 'top', 'front', 'back', 'left', 'right']
const STEP = { type: 'object', required: ['tool'], properties: { tool: { type: 'string' }, args: { type: 'object' } } }

/** Lệnh của app, chạy ở giao diện. */
const APP_TOOLS: McpToolDef[] = [
  // view_snapshot: save = true ghi ảnh ra thư mục xuất nên không khai chỉ đọc. undo/redo có thể bỏ hoặc làm lại một lần xoá.
  { name: 'view_snapshot', access: 'read', hints: HINT_ADD, title: 'Xem mô hình', description: 'Chụp ảnh khung 3D để tự xem kết quả (trả về ảnh PNG). view: iso, top, front, back, left, right hoặc current (góc người dùng đang xem). ids để chỉ chụp quanh vài nhóm. save = true để lưu ảnh vào thư mục xuất.', inputSchema: { type: 'object', properties: { view: { type: 'string', enum: VIEWS }, ids: { type: 'array', items: { type: 'string' } }, width: { type: 'number', description: 'Rộng ảnh px, 256 tới 1600, mặc định 960' }, save: { type: 'boolean' } } } },
  { name: 'show', access: 'read', hints: HINT_READ, description: 'Chọn và đưa camera tới các nhóm hoặc mặt để người dùng thấy AI đang nói tới chỗ nào.', inputSchema: { type: 'object', required: ['ids'], properties: { ids: { type: 'array', items: { type: 'string' } } } } },
  { name: 'new_model', access: 'edit', hints: HINT_CUT, description: 'Bắt đầu mô hình trống (vẫn hoàn tác được về mô hình cũ). name là tên mô hình mới.', inputSchema: { type: 'object', properties: { name: { type: 'string' } } } },
  { name: 'set_model_name', access: 'edit', hints: HINT_SET, description: 'Đổi tên mô hình (dùng làm tên file khi lưu và xuất).', inputSchema: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } } },
  { name: 'save_model', access: 'files', hints: HINT_REPLACE, description: 'Lưu mô hình (.sdraw3d): vào tệp đang mở nếu có, không thì vào thư mục xuất S Draw/AI. Trả về đường dẫn.', inputSchema: { type: 'object', properties: {} } },
  { name: 'undo', access: 'edit', hints: HINT_CUT, description: 'Hoàn tác thao tác gần nhất trên mô hình.', inputSchema: { type: 'object', properties: {} } },
  { name: 'redo', access: 'edit', hints: HINT_CUT, description: 'Làm lại thao tác vừa hoàn tác.', inputSchema: { type: 'object', properties: {} } }
]

const SKILL_TOOLS: McpToolDef[] = [
  { name: 'run_steps', access: 'edit', hints: HINT_CUT, description: 'Chạy nhiều lệnh dựng hình liên tiếp thành MỘT bước hoàn tác (nhanh hơn gọi từng lệnh). steps là [{tool, args}]; dùng kết quả bước trước bằng "$1.group_id", "$prev.face_id", "$2.group_ids[0]". Dừng ở bước lỗi và không đổi mô hình.', inputSchema: { type: 'object', required: ['steps'], properties: { steps: { type: 'array', items: STEP } } } },
  { name: 'list_skills', access: 'read', hints: HINT_READ, description: 'Liệt kê skill (quy trình mẫu có tham số) đã lưu trong S Draw: id, tên, mô tả, tham số.', inputSchema: { type: 'object', properties: {} } },
  { name: 'run_skill', access: 'edit', hints: HINT_CUT, description: 'Chạy một skill với tham số (mặc định nếu bỏ trống). Cả skill là một bước hoàn tác.', inputSchema: { type: 'object', required: ['skill_id'], properties: { skill_id: { type: 'string' }, params: { type: 'object' } } } },
  {
    name: 'save_skill', access: 'edit', hints: HINT_REPLACE,
    description: 'Lưu một quy trình thành skill để dùng lại. steps là danh sách {tool, args} dùng các lệnh dựng hình; trong args viết "${ten_tham_so}" hoặc biểu thức "${w/2 - 18}"; dùng kết quả bước trước bằng "$1.group_id", "$prev.face_id", "$3.new_groups[0]".',
    inputSchema: { type: 'object', required: ['name', 'description', 'steps'], properties: { id: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' }, params: { type: 'array', items: { type: 'object', required: ['name', 'default'], properties: { name: { type: 'string' }, label: { type: 'string' }, default: { type: ['number', 'string'] } } } }, steps: { type: 'array', items: STEP } } }
  },
  { name: 'delete_skill', access: 'edit', hints: HINT_REPLACE, description: 'Xoá một skill do người dùng hoặc AI lưu (không xoá được skill có sẵn).', inputSchema: { type: 'object', required: ['skill_id'], properties: { skill_id: { type: 'string' } } } }
]

export interface ToolOut { text: string; isError?: boolean; image?: { data: string; mimeType: string } }

export interface MainToolCtx {
  win: () => BrowserWindow | null
  /** Gửi lệnh cho giao diện (lệnh nội bộ bắt đầu bằng "__") */
  callRenderer: (payload: Record<string, unknown>) => Promise<RendererResult>
  writeExport: (f: AiFile | { kind: 'png'; data: Uint8Array; name: string }) => Promise<string>
}

/** Lệnh chạy ở tiến trình chính. Gói mở rộng và các phần của app (công cụ hỗ trợ) đăng ký thêm ở đây. */
export interface MainTool {
  def: McpToolDef
  /** Trả về câu hỏi để người dùng xác nhận trong app trước khi chạy (null: không cần hỏi) */
  confirm?: (args: Record<string, unknown>) => string | null | Promise<string | null>
  run: (args: Record<string, unknown>, ctx: MainToolCtx) => Promise<ToolOut>
}
const mainTools = new Map<string, MainTool>()
export function registerMainTool(t: MainTool): () => void {
  if (mainTools.has(t.def.name)) throw new Error(`Lệnh "${t.def.name}" đã có`)
  mainTools.set(t.def.name, t)
  return () => { mainTools.delete(t.def.name) }
}

export function allDefs(): McpToolDef[] {
  return [...aiToolList(), ...APP_TOOLS, ...SKILL_TOOLS, ...[...mainTools.values()].map((t) => t.def)]
}

function safeName(s: string): string {
  return s.replace(/[^\p{L}\p{N} _.-]+/gu, '_').trim().slice(0, 80) || 'mo-hinh'
}

let toPdfFn: (svg: string) => Promise<Buffer> = async () => { throw new Error('Chưa sẵn sàng in PDF') }

async function writeExport(f: AiFile | { kind: 'png'; data: Uint8Array; name: string }): Promise<string> {
  await mkdir(exportsDir(), { recursive: true })
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)
  const path = join(exportsDir(), `${safeName(f.name)} ${stamp}.${f.kind}`)
  await writeFile(path, f.kind === 'pdf' ? await toPdfFn(String(f.data)) : f.data)
  return path
}

function callRenderer(win: BrowserWindow, payload: Record<string, unknown>, timeoutMs = 60_000): Promise<RendererResult> {
  const id = ++seq
  return new Promise((resolve) => {
    const timer = setTimeout(() => { pending.delete(id); resolve({ ok: false, text: 'S Draw không phản hồi (quá 60 giây). Mở cửa sổ S Draw rồi thử lại.' }) }, timeoutMs)
    pending.set(id, (r) => { clearTimeout(timer); resolve(r) })
    win.webContents.send('ai:call', { id, ...payload })
  })
}

const dataUrlImage = (u: string) => {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(u)
  return m ? { mimeType: m[1]!, data: m[2]! } : null
}

async function ask(win: BrowserWindow | null, question: string): Promise<boolean> {
  const opts = { type: 'question' as const, buttons: ['Cho phép', 'Từ chối'], defaultId: 1, cancelId: 1, title: 'AI xin phép', message: 'Một AI đang kết nối với S Draw xin phép:', detail: question }
  if (win) { if (win.isMinimized()) win.restore(); win.focus() }
  const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
  return r.response === 0
}

const MODE_LABEL: Record<AccessMode, string> = { read: 'Chỉ xem', edit: 'Xem và dựng hình', full: 'Đầy đủ' }

/**
 * Ai gọi lệnh: "mcp" là AI ngoài qua cổng (dùng mức quyền của cổng, hỏi bằng hộp thoại);
 * "chat" là Trợ lý trong app (mức quyền của chat, người dùng đã đồng ý ngay trong khung chat).
 */
export interface CallOpts { source: 'mcp' | 'chat'; mode: AccessMode; confirmed?: boolean }

async function callTool(win: () => BrowserWindow | null, name: string, args: Record<string, unknown>, opts: CallOpts = { source: 'mcp', mode: saved.mode }): Promise<ToolOut> {
  lastCall = `${new Date().toLocaleTimeString('vi-VN')} ${name}${opts.source === 'chat' ? ' (Trợ lý)' : ''}`
  const t0 = Date.now()
  const out = await callToolInner(win, name, args, opts).catch((e: Error) => ({ text: e.message, isError: true }) as ToolOut)
  log.add({ at: t0, tool: opts.source === 'chat' ? `${name} · trợ lý` : name, ok: !out.isError, ms: Date.now() - t0, note: out.isError ? out.text : '' })
  return out
}

/** Lệnh cho Trợ lý trong app: cùng bộ lệnh và cùng đường chạy với cổng MCP, dù cổng có bật hay không. */
export function chatCallTool(win: () => BrowserWindow | null, name: string, args: Record<string, unknown>, mode: AccessMode, confirmed: boolean): Promise<ToolOut> {
  return callTool(win, name, args, { source: 'chat', mode: ACCESS_MODES.includes(mode) ? mode : 'edit', confirmed })
}

async function callToolInner(win: () => BrowserWindow | null, name: string, args: Record<string, unknown>, opts: CallOpts): Promise<ToolOut> {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return { text: 'arguments phải là đối tượng JSON', isError: true }
  const defs = allDefs()
  const def = defs.find((d) => d.name === name)
  if (!def) return { text: `Không có lệnh "${name}"`, isError: true }
  if (!allowed(opts.mode, def.access)) {
    return { text: opts.source === 'chat'
      ? `Trợ lý đang để mức "${MODE_LABEL[opts.mode]}", lệnh ${name} chưa được phép. Đổi mức ở ô "Quyền" dưới khung chat.`
      : `Người dùng đang để mức "${MODE_LABEL[opts.mode]}", lệnh ${name} chưa được phép. Nhờ người dùng đổi mức trong bảng "AI và Skill" của S Draw.`, isError: true }
  }
  // Lệnh ghi file hoặc tốn phí từ chat phải được người dùng bấm đồng ý trong khung chat trước
  if (opts.source === 'chat' && (def.access === 'files' || def.access === 'paid') && !opts.confirmed) return { text: 'Lệnh này cần người dùng đồng ý trong khung chat.', isError: true }

  const mt = mainTools.get(name)
  if (mt) {
    const q = mt.confirm && !opts.confirmed ? await mt.confirm(args) : null
    if (q && !(await ask(win(), q))) return { text: 'Người dùng đã từ chối.', isError: true }
    return mt.run(args, { win, callRenderer: async (p) => { const w = win(); return w ? callRenderer(w, p) : { ok: false, text: 'Cửa sổ S Draw đang đóng' } }, writeExport })
  }
  if (name === 'list_skills') return { text: JSON.stringify((await allSkills()).map((s) => ({ id: s.id, name: s.name, description: s.description, params: s.params, builtin: !!s.builtin }))) }
  if (name === 'save_skill') { const s = await saveSkill(args); win()?.webContents.send('skills:changed'); return { text: `Đã lưu skill "${s.name}" (id ${s.id})` } }
  if (name === 'delete_skill') {
    const ok = await deleteSkill(String(args['skill_id'] ?? ''))
    if (ok) win()?.webContents.send('skills:changed')
    return { text: ok ? 'Đã xoá skill' : 'Không có skill này hoặc đó là skill có sẵn', isError: !ok }
  }
  const w = win()
  if (!w) return { text: 'Cửa sổ S Draw đang đóng', isError: true }
  let payload: Record<string, unknown> = { name, args }
  if (name === 'run_skill') {
    const s = (await allSkills()).find((x) => x.id === args['skill_id'])
    if (!s) return { text: `Không có skill "${String(args['skill_id'])}" (xem list_skills)`, isError: true }
    const err = stepsError(s.steps, defs, opts.mode, new Set(aiToolList().map((t) => t.name)))
    if (err) return { text: err, isError: true }
    payload = { name, args, skill: s }
  } else if (name === 'run_steps') {
    const err = stepsError(args['steps'], defs, opts.mode, new Set(aiToolList().map((t) => t.name)))
    if (err) return { text: err, isError: true }
    const steps = (args['steps'] as { tool: string; args?: Record<string, unknown> }[]).map((s) => ({ tool: s.tool, args: s.args ?? {} }))
    payload = { name: 'run_skill', args: {}, skill: { id: 'chuoi-lenh', name: 'Chuỗi lệnh của AI', description: '', params: [], steps } satisfies Skill }
  }
  const r = await callRenderer(w, payload)
  let text = r.text
  for (const f of [...(r.file ? [r.file] : []), ...(r.files ?? [])]) if (r.ok) text += `\nĐã lưu: ${await writeExport(f)}`
  if (r.ok && r.data && !r.file) text += `\n${JSON.stringify(r.data)}`
  const image = r.ok && r.image ? dataUrlImage(r.image) : null
  if (image && args['save'] === true) text += `\nĐã lưu ảnh: ${await writeExport({ kind: 'png', data: Buffer.from(image.data, 'base64'), name: `${name}` })}`
  return { text, isError: !r.ok, ...(image ? { image } : {}) }
}

// ---------- HTTP ----------

function send(res: ServerResponse, status: number, body?: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(body === undefined ? '' : JSON.stringify(body))
}

function authorized(req: IncomingMessage): boolean {
  const h = req.headers['authorization'] ?? ''
  const got = Buffer.from(h.startsWith('Bearer ') ? h.slice(7) : '')
  const want = Buffer.from(saved.token)
  return got.length === want.length && timingSafeEqual(got, want)
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => { size += c.length; if (size > 2_000_000) { reject(new Error('Yêu cầu quá lớn')); req.destroy() } else chunks.push(c) })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

type Rpc = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, unknown> }

const INSTRUCTIONS = 'S Draw: phần mềm thiết kế và dựng hình nội thất. Đơn vị mm, trục Z hướng lên. Bắt đầu bằng model_info; xem kết quả bằng view_snapshot. Đồ nội thất chuẩn dùng add_furniture, hình tự do dùng sketch_to_3d, chi tiết dùng add_box / draw_rectangle + push_pull / boolean. Gộp nhiều bước bằng run_steps. Công cụ hỗ trợ (Hunyuan3D, Draw Things, Tripo, Meshy, Blender): helper_tools_status, generate_3d, blender_render. Mỗi lệnh sửa là một bước hoàn tác trong app; người dùng thấy mọi thay đổi ngay. Prompt "hoan_thien_san_pham" có quy trình đầy đủ.'

async function handleRpc(msg: Rpc, win: () => BrowserWindow | null): Promise<unknown | undefined> {
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id ?? null, result })
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } })
  if (!msg || typeof msg !== 'object' || typeof msg.method !== 'string') return fail(-32600, 'Yêu cầu không hợp lệ')
  if (msg.id === undefined) return undefined // thông báo (notifications/initialized...)
  switch (msg.method) {
    case 'initialize':
      return reply({
        protocolVersion: typeof msg.params?.['protocolVersion'] === 'string' ? msg.params['protocolVersion'] : PROTOCOL,
        capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } },
        serverInfo: { name: 'sdraw', title: 'S Draw', version: app.getVersion() },
        instructions: INSTRUCTIONS
      })
    case 'ping':
      return reply({})
    case 'tools/list':
      return reply({ tools: visibleTools(allDefs(), saved.mode) })
    case 'tools/call': {
      const name = String(msg.params?.['name'] ?? '')
      const args = (msg.params?.['arguments'] ?? {}) as Record<string, unknown>
      const r = await callTool(win, name, args)
      return reply({ content: [{ type: 'text', text: r.text }, ...(r.image ? [{ type: 'image', ...r.image }] : [])], isError: !!r.isError })
    }
    case 'prompts/list':
      return reply({ prompts: PROMPTS })
    case 'prompts/get': {
      const p = getPrompt(String(msg.params?.['name'] ?? ''), (msg.params?.['arguments'] ?? {}) as Record<string, string>)
      return p ? reply(p) : fail(-32602, 'Không có prompt này')
    }
    case 'resources/list':
      return reply({ resources: [] })
    default:
      return fail(-32601, `Không hỗ trợ ${msg.method}`)
  }
}

function hostOk(req: IncomingMessage, port: number): boolean {
  const host = req.headers.host ?? ''
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`
}

async function start(win: () => BrowserWindow | null): Promise<void> {
  if (server) return
  const srv = createServer((req, res) => {
    const port = (srv.address() as { port: number } | null)?.port ?? 0
    // Chặn trang web gọi vào (DNS rebinding, CSRF): chỉ nhận Host cục bộ và không có Origin của trình duyệt
    if (!hostOk(req, port) || req.headers.origin) return send(res, 403, { error: 'forbidden' })
    if (!authorized(req)) return send(res, 401, { error: 'unauthorized' })
    if (req.url !== '/mcp') return send(res, 404, { error: 'not found' })
    if (req.method !== 'POST') return send(res, 405)
    readBody(req).then(async (raw) => {
      let msg: Rpc | Rpc[]
      try { msg = JSON.parse(raw) } catch { return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON lỗi' } }) }
      const batch = Array.isArray(msg) ? msg : [msg]
      if (batch.length > 50) return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Gói quá nhiều yêu cầu' } })
      const out = []
      // Tuần tự: mỗi lệnh thấy mô hình sau lệnh trước
      for (const m of batch) { const r = await handleRpc(m, win); if (r !== undefined) out.push(r) }
      if (!out.length) { res.writeHead(202); res.end(); return }
      send(res, 200, Array.isArray(msg) ? out : out[0])
    }).catch((e: Error) => send(res, 400, { error: e.message }))
  })
  await new Promise<void>((resolve) => {
    srv.once('error', (e: NodeJS.ErrnoException) => {
      if (e.code === 'EADDRINUSE' && saved.port === DEFAULT_PORT) {
        // Cổng mặc định bận: lấy cổng trống bất kỳ (cầu nối stdio đọc cổng thật ở ai-gateway.run.json)
        srv.listen(0, '127.0.0.1', () => resolve())
      } else { error = e.message; resolve() }
    })
    srv.listen(saved.port, '127.0.0.1', () => resolve())
  })
  if (srv.listening) {
    server = srv; error = null
    await writeFile(runPath(), JSON.stringify({ url: status().url, pid: process.pid }), { encoding: 'utf8', mode: 0o600 }).catch(() => undefined)
  } else srv.close()
}

function stop(): void {
  if (!server) return
  server.close()
  server = null
  // Chỉ xoá file địa chỉ của chính tiến trình này (có thể còn một S Draw khác đang chạy)
  void readFile(runPath(), 'utf8').then((raw) => {
    if ((JSON.parse(raw) as { pid?: number }).pid === process.pid) return rm(runPath(), { force: true })
  }).catch(() => undefined)
}

// ---------- Cầu nối stdio và Claude Desktop ----------

/** File mcpBridge.js nằm ngoài gói asar (asarUnpack) để Electron chạy ở chế độ Node đọc được. */
function bridgePath(): string {
  return join(__dirname, 'mcpBridge.js').replace(`app.asar${process.platform === 'win32' ? '\\' : '/'}`, `app.asar.unpacked${process.platform === 'win32' ? '\\' : '/'}`)
}
function stdioConfig() {
  return { command: process.execPath, args: [bridgePath(), app.getPath('userData')], env: { ELECTRON_RUN_AS_NODE: '1' } }
}
function claudeDesktopConfigPath(): string {
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
  if (process.platform === 'win32') return join(process.env['APPDATA'] || join(homedir(), 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json')
  return join(homedir(), '.config', 'Claude', 'claude_desktop_config.json')
}

/** Thêm S Draw vào cấu hình Claude Desktop (giữ nguyên các máy chủ khác, sao lưu file cũ). */
async function installClaudeDesktop(): Promise<string> {
  const path = claudeDesktopConfigPath()
  let cfg: Record<string, unknown> = {}
  if (existsSync(path)) {
    const raw = await readFile(path, 'utf8')
    try { cfg = raw.trim() ? JSON.parse(raw) as Record<string, unknown> : {} } catch { throw new Error(`File ${path} đang lỗi JSON, S Draw không sửa để tránh mất cấu hình. Sửa file đó rồi thử lại.`) }
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error(`File ${path} không đúng dạng cấu hình`)
    await copyFile(path, `${path}.bak-sdraw`)
  } else await mkdir(dirname(path), { recursive: true })
  const servers = (cfg['mcpServers'] && typeof cfg['mcpServers'] === 'object' ? cfg['mcpServers'] : {}) as Record<string, unknown>
  cfg['mcpServers'] = { ...servers, sdraw: stdioConfig() }
  await writeFile(path, JSON.stringify(cfg, null, 2), 'utf8')
  return path
}

export function status(): GatewayStatus {
  const port = (server?.address() as { port: number } | null)?.port ?? saved.port
  return { enabled: saved.enabled, running: !!server, url: `http://127.0.0.1:${port}/mcp`, token: saved.token, error, lastCall, mode: saved.mode, log: log.list().slice(0, 12), stdio: stdioConfig(), claudeDesktopConfig: claudeDesktopConfigPath() }
}

export async function registerAiGateway(win: () => BrowserWindow | null, toPdf: (svg: string) => Promise<Buffer>): Promise<void> {
  toPdfFn = toPdf
  await loadCfg()
  ipcMain.on('ai:result', (_e, r: { id: number } & RendererResult) => {
    const done = pending.get(r?.id)
    if (done) {
      pending.delete(r.id)
      done({
        ok: !!r.ok, text: String(r.text ?? ''), ...(r.data ? { data: r.data } : {}), ...(r.file ? { file: r.file } : {}),
        ...(Array.isArray(r.files) ? { files: r.files.slice(0, 20) } : {}), ...(typeof r.image === 'string' ? { image: r.image } : {})
      })
    }
  })
  ipcMain.handle('ai:status', () => status())
  ipcMain.handle('ai:setEnabled', async (_e, on: boolean) => {
    saved.enabled = !!on
    await saveCfg()
    if (saved.enabled) await start(win)
    else stop()
    return status()
  })
  ipcMain.handle('ai:setMode', async (_e, mode: AccessMode) => {
    if (!ACCESS_MODES.includes(mode)) throw new Error('Mức không hợp lệ')
    saved.mode = mode
    await saveCfg()
    return status()
  })
  ipcMain.handle('ai:newToken', async () => {
    saved.token = randomBytes(24).toString('base64url')
    await saveCfg()
    return status()
  })
  ipcMain.handle('ai:installClaudeDesktop', () => installClaudeDesktop())
  ipcMain.handle('skills:list', () => allSkills())
  ipcMain.handle('skills:save', (_e, s: unknown) => saveSkill(s))
  ipcMain.handle('skills:delete', (_e, id: string) => deleteSkill(String(id)))
  if (saved.enabled) await start(win)
  app.on('before-quit', stop)
}

export type { AiAccess, JsonSchema }
