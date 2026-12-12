/**
 * Lệnh MCP điều khiển phần mềm hỗ trợ của S Draw: xem công cụ trên máy, cài, bật/tắt dịch vụ,
 * tạo hình bằng AI (Hunyuan3D trên máy, Draw Things, Tripo, Meshy) rồi đưa thẳng vào mô hình,
 * render bằng Blender chạy ngầm. Thêm phần mềm mới: viết thêm một registerMainTool ở đây hoặc trong gói mở rộng.
 *
 * An toàn: không nhận lệnh shell hay mã Python tuỳ ý từ AI; Blender chạy một kịch bản cố định của S Draw.
 * Cài đặt và dịch vụ tốn phí luôn hỏi người dùng trong app.
 */
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HINT_ADD, HINT_READ } from '../core/toolHints'
import { GEN3D_PROVIDERS, providerById, type Gen3dProviderId } from '../core/gen3d'
import { registerMainTool, type MainToolCtx, type ToolOut } from './aiGateway'
import { gen3dShared } from './gen3dIpc'
import { BLENDER_RENDER_PY, blenderArgs, parseRenderArgs } from './blenderRender'

interface Job {
  id: string
  provider: Gen3dProviderId
  state: 'running' | 'done' | 'error'
  progress: number
  text: string
  started: number
  result?: string
}
const jobs: Job[] = []

const need = () => {
  const g = gen3dShared()
  if (!g) throw new Error('Cổng tạo hình chưa sẵn sàng')
  return g
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const jobView = (j: Job) => ({ job_id: j.id, provider: j.provider, state: j.state, progress: j.progress, text: j.text, seconds: Math.round((Date.now() - j.started) / 1000), ...(j.result ? { result: j.result } : {}) })

async function finishJob(j: Job, ctx: MainToolCtx, r: Awaited<ReturnType<ReturnType<typeof need>['run']>>, name: string): Promise<void> {
  if (r.kind === 'glb') {
    // Đưa mô hình vào khung 3D thành một nhóm (hoàn tác được)
    const imp = await ctx.callRenderer({ name: '__import_glb', args: { name }, data: r.data })
    j.result = imp.ok ? `${imp.text}${imp.data ? ` ${JSON.stringify(imp.data)}` : ''}` : `Tạo xong nhưng chưa đưa vào được: ${imp.text}`
    if (!imp.ok) j.result += `. File: ${await ctx.writeExport({ kind: 'glb', data: r.data, name })}`
  } else {
    const m = /^data:image\/\w+;base64,(.+)$/.exec(r.dataUrl)
    j.result = m ? `Ảnh đã lưu: ${await ctx.writeExport({ kind: 'png', data: Buffer.from(m[1]!, 'base64'), name })}` : 'Ảnh trả về không đọc được'
  }
}

async function waitJob(j: Job, seconds: number): Promise<void> {
  const until = Date.now() + Math.min(50, Math.max(0, seconds)) * 1000
  while (j.state === 'running' && Date.now() < until) await sleep(500)
}

export function registerHelperTools(): void {
  // Chú thích: install_helper_tool tải từ mạng (Homebrew/winget/uv); helper_service bật Hunyuan lần đầu tải mô hình từ mạng;
  // generate_3d gọi Tripo/Meshy trên đám mây. Ba lệnh này khai openWorld.
  registerMainTool({
    def: {
      name: 'helper_tools_status', access: 'read', hints: HINT_READ, title: 'Phần mềm hỗ trợ',
      description: 'Trạng thái phần mềm hỗ trợ của S Draw trên máy này: Hunyuan3D-2 (AI dựng 3D trên máy), Draw Things / ComfyUI (vẽ ảnh AI), Blender (render, sửa lưới), uv, git, Homebrew/winget; và các dịch vụ tạo hình (đã có khoá API chưa). Gọi trước khi dùng generate_3d, blender_render, install_helper_tool.',
      inputSchema: { type: 'object', properties: {} }
    },
    run: async () => {
      const g = need()
      const st = await g.tools.status()
      const providers = await Promise.all(GEN3D_PROVIDERS.map(async (p) => ({
        id: p.id, name: p.name, where: p.where, inputs: p.inputs, output: p.output,
        ready: p.where === 'cloud' ? await g.hasKey(p.id) : st.tools.some((t) => t.id === p.tool && t.service === 'running'),
        needs: p.where === 'cloud' ? 'khoá API (người dùng nhập trong Tạo hình bằng AI)' : `công cụ ${p.tool} đang chạy`
      })))
      const tools = st.tools.map((t) => ({ id: t.id, name: t.name, installed: t.ok, note: t.note, service: t.service, auto_install: t.auto, optional: t.optional, heavy: t.heavy || undefined }))
      return { text: JSON.stringify({ platform: st.platform, tools, providers, hunyuan_server: g.tools.hunyuanRunning(), jobs: jobs.slice(-5).map(jobView) }) }
    }
  })

  registerMainTool({
    def: {
      name: 'install_helper_tool', access: 'paid', hints: { readOnly: false, destructive: false, idempotent: true, openWorld: true },
      description: 'Cài phần mềm hỗ trợ còn thiếu bằng Homebrew (Mac) hoặc winget (Windows), Hunyuan3D-2 bằng uv. Người dùng phải bấm đồng ý trong S Draw. Chạy nền; xem tiến độ bằng helper_tools_status.',
      inputSchema: { type: 'object', required: ['ids'], properties: { ids: { type: 'array', items: { type: 'string', enum: ['git', 'uv', 'hunyuan', 'drawthings', 'blender', 'ollama'] } } } }
    },
    confirm: (a) => `Cài phần mềm: ${(Array.isArray(a['ids']) ? a['ids'] : []).join(', ')}. Có thể tải nhiều GB và mất một lúc.`,
    run: async (a) => {
      const ids = Array.isArray(a['ids']) ? a['ids'].filter((x): x is string => typeof x === 'string').slice(0, 10) : []
      if (!ids.length) return { text: 'Cần ids', isError: true }
      const g = need()
      void g.tools.install(ids).catch(() => undefined)
      return { text: `Đã bắt đầu cài ${ids.join(', ')}. Gọi helper_tools_status sau ít phút để xem kết quả.` }
    }
  })

  registerMainTool({
    def: {
      name: 'helper_service', access: 'edit', hints: { readOnly: false, destructive: false, idempotent: true, openWorld: true },
      description: 'Bật hoặc tắt dịch vụ hỗ trợ: hunyuan (máy chủ Hunyuan3D-2 trên máy, lần đầu tải mô hình vài GB), drawthings (mở app Draw Things trên Mac; người dùng cần bật API Server trong app).',
      inputSchema: { type: 'object', required: ['service', 'action'], properties: { service: { type: 'string', enum: ['hunyuan', 'drawthings'] }, action: { type: 'string', enum: ['start', 'stop'] } } }
    },
    run: async (a) => {
      const g = need()
      const svc = a['service'], act = a['action']
      if (svc === 'hunyuan') {
        if (act === 'stop') { g.tools.stopHunyuan(); return { text: 'Đã tắt máy chủ Hunyuan3D-2' } }
        g.tools.startHunyuan()
        return { text: 'Đang bật máy chủ Hunyuan3D-2 (cổng 8081). Lần đầu có thể mất vài phút để tải mô hình; xem helper_tools_status.' }
      }
      if (svc === 'drawthings') {
        if (process.platform !== 'darwin') return { text: 'Draw Things chỉ có trên Mac', isError: true }
        if (act === 'stop') return { text: 'Hãy tắt Draw Things trong app (S Draw không tắt app của người dùng).', isError: true }
        spawn('open', ['-a', 'Draw Things'], { stdio: 'ignore', detached: true }).unref()
        return { text: 'Đã mở Draw Things. Người dùng cần bật Settings > API Server (HTTP, cổng 7860).' }
      }
      return { text: 'service phải là hunyuan hoặc drawthings', isError: true }
    }
  })

  registerMainTool({
    def: {
      name: 'generate_3d', access: 'paid', hints: { readOnly: false, destructive: false, idempotent: false, openWorld: true }, title: 'Tạo hình bằng AI',
      description: 'Tạo mô hình 3D (GLB) hoặc ảnh bằng AI qua phần mềm hỗ trợ: hunyuan-local (trên máy, miễn phí), tripo / meshy (đám mây, tốn phí theo tài khoản người dùng, luôn hỏi người dùng), drawthings (ảnh ý tưởng, ảnh vân). Mô hình tạo xong được đưa thẳng vào khung 3D thành một nhóm. Nên soạn prompt bằng compose_prompt3d trước. Chạy nền: trả về job_id, xem bằng gen3d_status.',
      inputSchema: { type: 'object', required: ['provider', 'prompt'], properties: { provider: { type: 'string', enum: GEN3D_PROVIDERS.map((p) => p.id) }, prompt: { type: 'string', description: 'Tiếng Anh, tối đa 1000 ký tự' }, name: { type: 'string' }, wait_seconds: { type: 'number', description: 'Chờ tối đa (0 tới 50 giây) trước khi trả lời' } } }
    },
    confirm: (a) => {
      const p = providerById(String(a['provider']))
      if (!p || p.where !== 'cloud') return null
      return `Tạo hình bằng ${p.name} (đám mây, trừ credit tài khoản ${p.name} của bạn).\nPrompt: ${String(a['prompt'] ?? '').slice(0, 300)}`
    },
    run: async (a, ctx): Promise<ToolOut> => {
      const p = providerById(String(a['provider']))
      if (!p) return { text: 'provider không hợp lệ', isError: true }
      const prompt = String(a['prompt'] ?? '').trim()
      if (!prompt) return { text: 'Cần prompt', isError: true }
      const g = need()
      if (g.busy()) return { text: 'Đang tạo một mô hình khác, chờ xong (gen3d_status) rồi thử lại.', isError: true }
      const name = typeof a['name'] === 'string' && a['name'].trim() ? a['name'].trim().slice(0, 60) : `AI ${p.name}`
      const j: Job = { id: `j${Date.now().toString(36)}`, provider: p.id, state: 'running', progress: 0, text: 'Đang gửi', started: Date.now() }
      jobs.push(j); if (jobs.length > 20) jobs.shift()
      void g.run({ provider: p.id, prompt }, (pr) => { j.progress = pr.progress; j.text = pr.text })
        .then(async (r) => { await finishJob(j, ctx, r, name); j.state = 'done'; j.progress = 100; j.text = 'Xong' })
        .catch((e: Error) => { j.state = 'error'; j.text = e.message })
      await waitJob(j, typeof a['wait_seconds'] === 'number' ? a['wait_seconds'] : 5)
      return { text: JSON.stringify(jobView(j)), isError: j.state === 'error' }
    }
  })

  registerMainTool({
    def: {
      name: 'gen3d_status', access: 'read', hints: HINT_READ,
      description: 'Tiến độ lượt tạo hình (generate_3d). Không có job_id thì trả lượt gần nhất. wait_seconds để chờ tối đa 50 giây.',
      inputSchema: { type: 'object', properties: { job_id: { type: 'string' }, wait_seconds: { type: 'number' } } }
    },
    run: async (a) => {
      const j = typeof a['job_id'] === 'string' ? jobs.find((x) => x.id === a['job_id']) : jobs[jobs.length - 1]
      if (!j) return { text: 'Chưa có lượt tạo hình nào', isError: true }
      await waitJob(j, typeof a['wait_seconds'] === 'number' ? a['wait_seconds'] : 0)
      return { text: JSON.stringify(jobView(j)), isError: j.state === 'error' }
    }
  })

  registerMainTool({
    def: {
      name: 'blender_render', access: 'files', hints: HINT_ADD, title: 'Render bằng Blender',
      description: 'Render ảnh mô hình đang mở bằng Blender chạy ngầm (cần Blender, xem helper_tools_status). view: iso, front, top, left, right; engine: cycles (đẹp, chậm) hoặc eevee (nhanh); samples 1 tới 512; width × height px. Ảnh lưu vào thư mục xuất và trả về để xem.',
      inputSchema: { type: 'object', properties: { view: { type: 'string', enum: ['iso', 'front', 'top', 'left', 'right'] }, engine: { type: 'string', enum: ['cycles', 'eevee'] }, samples: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } } }
    },
    run: async (a, ctx) => {
      const g = need()
      const bin = await g.tools.binPath('blender')
      if (!bin) return { text: 'Chưa có Blender. Gọi install_helper_tool với ids ["blender"] (người dùng sẽ được hỏi) hoặc cài từ blender.org.', isError: true }
      const opt = parseRenderArgs(a)
      const glb = await ctx.callRenderer({ name: '__export_glb', args: {} })
      if (!glb.ok || !glb.file || !(glb.file.data instanceof Uint8Array)) return { text: glb.text || 'Không lấy được mô hình', isError: true }
      const dir = await mkdtemp(join(tmpdir(), 'sdraw-blender-'))
      try {
        const inp = join(dir, 'in.glb'), out = join(dir, 'out.png'), py = join(dir, 'render.py')
        await writeFile(inp, glb.file.data)
        await writeFile(py, BLENDER_RENDER_PY, 'utf8')
        const code = await new Promise<{ code: number; tail: string }>((resolve) => {
          let tail = ''
          const p = spawn(bin, blenderArgs(py, inp, out, opt), { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
          const keep = (d: Buffer) => { tail = (tail + d.toString()).slice(-1500) }
          p.stdout.on('data', keep); p.stderr.on('data', keep)
          const timer = setTimeout(() => p.kill(), 10 * 60_000)
          p.on('error', (e) => { clearTimeout(timer); resolve({ code: 1, tail: e.message }) })
          p.on('close', (c) => { clearTimeout(timer); resolve({ code: c ?? 1, tail }) })
        })
        const png = await readFile(out).catch(() => null)
        if (code.code !== 0 || !png) return { text: `Blender render lỗi (mã ${code.code}): ${code.tail.split('\n').slice(-6).join(' ')}`, isError: true }
        const path = await ctx.writeExport({ kind: 'png', data: png, name: `${glb.file.name} render` })
        return { text: `Đã render (${opt.engine}, ${opt.samples} mẫu, ${opt.width}×${opt.height}). Đã lưu: ${path}`, image: { data: png.toString('base64'), mimeType: 'image/png' } }
      } finally { await rm(dir, { recursive: true, force: true }).catch(() => undefined) }
    }
  })
}
