/**
 * Cầu nối stdio ↔ HTTP cho client MCP chỉ nói stdio (Claude Desktop, ...). Chạy bằng chính file chạy của
 * S Draw ở chế độ Node (ELECTRON_RUN_AS_NODE=1), đọc địa chỉ và mã khoá từ thư mục dữ liệu của S Draw trên máy,
 * nên cấu hình của client không chứa mã khoá. Không phụ thuộc Electron, có test.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export interface BridgeTarget { url: string; token: string }

/** Đọc cổng đang chạy (ai-gateway.run.json) và mã khoá (ai-gateway.json). null nếu S Draw chưa bật cổng. */
export async function readTarget(userData: string): Promise<BridgeTarget | null> {
  try {
    const run = JSON.parse(await readFile(join(userData, 'ai-gateway.run.json'), 'utf8')) as { url?: unknown }
    const cfg = JSON.parse(await readFile(join(userData, 'ai-gateway.json'), 'utf8')) as { token?: unknown }
    if (typeof run.url !== 'string' || !/^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(run.url) || typeof cfg.token !== 'string' || !cfg.token) return null
    return { url: run.url, token: cfg.token }
  } catch { return null }
}

const NOT_RUNNING = 'S Draw chưa mở hoặc chưa bật "Cho AI kết nối (MCP)" (màn Dựng 3D, bảng AI và Skill). Mở S Draw, bật lên rồi thử lại.'

/** Chuyển một dòng JSON-RPC tới S Draw; trả về dòng trả lời (hoặc null với thông báo). */
export async function forwardLine(line: string, target: () => Promise<BridgeTarget | null>, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  let msg: unknown
  try { msg = JSON.parse(line) } catch { return JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON lỗi' } }) }
  const ids = (Array.isArray(msg) ? msg : [msg]).map((m) => (m as { id?: unknown })?.id).filter((id) => id !== undefined)
  const errorAll = (message: string) => {
    if (!ids.length) return null
    const errs = ids.map((id) => ({ jsonrpc: '2.0', id, error: { code: -32000, message } }))
    return JSON.stringify(Array.isArray(msg) ? errs : errs[0])
  }
  const t = await target()
  if (!t) return errorAll(NOT_RUNNING)
  try {
    const res = await fetchImpl(t.url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${t.token}` }, body: line })
    if (res.status === 202) return null
    if (res.status === 401) return errorAll('Mã khoá S Draw đã đổi. Khởi động lại client MCP.')
    const text = await res.text()
    if (!res.ok) return errorAll(`S Draw trả lỗi ${res.status}`)
    return text.replace(/\r?\n/g, ' ')
  } catch {
    return errorAll(NOT_RUNNING)
  }
}

/** Đọc stdin theo dòng, xử lý tuần tự, ghi trả lời ra stdout. */
export function runBridge(userData: string, input: NodeJS.ReadableStream, write: (s: string) => void, fetchImpl: typeof fetch = fetch): Promise<void> {
  let buf = ''
  let chain = Promise.resolve()
  return new Promise((resolve) => {
    input.setEncoding?.('utf8')
    input.on('data', (chunk: string | Buffer) => {
      buf += chunk.toString()
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line) continue
        chain = chain.then(async () => { const out = await forwardLine(line, () => readTarget(userData), fetchImpl); if (out) write(out + '\n') })
      }
    })
    input.on('end', () => { void chain.then(() => resolve()) })
  })
}
