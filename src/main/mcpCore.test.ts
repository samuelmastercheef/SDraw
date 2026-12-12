import { describe, expect, it } from 'vitest'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { allowed, createLog, getPrompt, PROMPTS, stepsError, visibleTools, type McpToolDef } from './mcpCore'
import { forwardLine, readTarget, runBridge } from './mcpBridgeCore'
import { blenderArgs, parseRenderArgs } from './blenderRender'

const defs: McpToolDef[] = [
  { name: 'model_info', description: 'đọc', inputSchema: { type: 'object' }, access: 'read' },
  { name: 'add_box', description: 'sửa', inputSchema: { type: 'object' }, access: 'edit' },
  { name: 'export', description: 'ghi', inputSchema: { type: 'object' }, access: 'files' },
  { name: 'generate_3d', description: 'tốn phí', inputSchema: { type: 'object' }, access: 'paid' }
]

describe('cổng MCP: quyền', () => {
  it('mức read chỉ thấy lệnh đọc, edit thêm dựng hình, full thấy hết', () => {
    expect(visibleTools(defs, 'read').map((t) => t.name)).toEqual(['model_info'])
    expect(visibleTools(defs, 'edit').map((t) => t.name)).toEqual(['model_info', 'add_box'])
    expect(visibleTools(defs, 'full')).toHaveLength(4)
    expect(allowed('edit', 'files')).toBe(false)
    const ann = visibleTools(defs, 'full')
    expect(ann[0]!.annotations.readOnlyHint).toBe(true)
    expect(ann[3]!.annotations.openWorldHint).toBe(true)
    // Lệnh không khai chú thích: mặc định thận trọng (có thể xoá, không lặp lại an toàn)
    expect(ann[1]!.annotations).toEqual({ readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false })
  })

  it('chú thích khai ở lệnh được trả nguyên cho client', () => {
    const d: McpToolDef = { name: 'set_material', description: 'đổi', inputSchema: { type: 'object' }, access: 'edit', hints: { readOnly: false, destructive: false, idempotent: true, openWorld: false } }
    expect(visibleTools([d], 'edit')[0]!.annotations).toEqual({ readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false })
  })

  it('chuỗi lệnh: chặn lệnh lạ, lồng chuỗi và vượt quyền', () => {
    const inner = new Set(['model_info', 'add_box', 'export'])
    expect(stepsError([{ tool: 'add_box', args: {} }], defs, 'edit', inner)).toBeNull()
    expect(stepsError([{ tool: 'export', args: {} }], defs, 'edit', inner)).toMatch(/vượt quyền/)
    expect(stepsError([{ tool: 'run_steps' }], defs, 'full', inner)).toMatch(/không dùng được/)
    expect(stepsError([{ tool: 'generate_3d' }], defs, 'full', inner)).toMatch(/không dùng được/)
    expect(stepsError([], defs, 'full', inner)).toMatch(/steps/)
    expect(stepsError([{ tool: 'add_box', args: [] }], defs, 'full', inner)).toMatch(/args/)
  })

  it('nhật ký giữ tối đa và mới nhất lên đầu', () => {
    const log = createLog(3)
    for (let i = 0; i < 5; i++) log.add({ at: i, tool: `t${i}`, ok: true, ms: 1, note: '' })
    expect(log.list().map((x) => x.tool)).toEqual(['t4', 't3', 't2'])
  })

  it('prompt mẫu có tham số ý tưởng', () => {
    expect(PROMPTS.map((p) => p.name)).toContain('hoan_thien_san_pham')
    const p = getPrompt('hoan_thien_san_pham', { y_tuong: 'tủ giày 1m2' })!
    expect(p.messages[0]!.content.text).toMatch(/tủ giày 1m2/)
    expect(getPrompt('khong-co', {})).toBeNull()
  })
})

describe('cầu nối stdio', () => {
  it('đọc địa chỉ và mã khoá trên máy, bỏ địa chỉ không phải 127.0.0.1', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sdraw-bridge-'))
    expect(await readTarget(dir)).toBeNull()
    await writeFile(join(dir, 'ai-gateway.json'), JSON.stringify({ token: 'abc' }))
    await writeFile(join(dir, 'ai-gateway.run.json'), JSON.stringify({ url: 'http://evil.example/mcp' }))
    expect(await readTarget(dir)).toBeNull()
    await writeFile(join(dir, 'ai-gateway.run.json'), JSON.stringify({ url: 'http://127.0.0.1:39217/mcp' }))
    expect(await readTarget(dir)).toEqual({ url: 'http://127.0.0.1:39217/mcp', token: 'abc' })
  })

  it('chuyển yêu cầu kèm mã khoá; S Draw chưa mở thì trả lỗi rõ cho đúng id', async () => {
    const seen: { url: string; auth: string }[] = []
    const fake = (async (url: string, init: RequestInit) => {
      seen.push({ url, auth: (init.headers as Record<string, string>)['authorization']! })
      return new Response('{"jsonrpc":"2.0","id":1,"result":{}}', { status: 200 })
    }) as unknown as typeof fetch
    const t = async () => ({ url: 'http://127.0.0.1:1/mcp', token: 'k' })
    expect(await forwardLine('{"jsonrpc":"2.0","id":1,"method":"ping"}', t, fake)).toContain('"result"')
    expect(seen[0]!.auth).toBe('Bearer k')
    const down = JSON.parse((await forwardLine('{"jsonrpc":"2.0","id":7,"method":"tools/list"}', async () => null, fake))!)
    expect(down.id).toBe(7)
    expect(down.error.message).toMatch(/chưa mở/)
    expect(await forwardLine('{"jsonrpc":"2.0","method":"notifications/initialized"}', async () => null, fake)).toBeNull()
    expect(await forwardLine('{lỗi', t, fake)).toContain('-32700')
  })

  it('đọc stdin theo dòng, trả lời theo thứ tự', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sdraw-bridge-'))
    await writeFile(join(dir, 'ai-gateway.json'), JSON.stringify({ token: 'abc' }))
    await writeFile(join(dir, 'ai-gateway.run.json'), JSON.stringify({ url: 'http://127.0.0.1:39217/mcp' }))
    const fake = (async (_u: string, init: RequestInit) => {
      const id = JSON.parse(String(init.body)).id
      await new Promise((r) => setTimeout(r, id === 1 ? 20 : 0))
      return new Response(JSON.stringify({ jsonrpc: '2.0', id, result: {} }))
    }) as unknown as typeof fetch
    const input = new PassThrough()
    const out: string[] = []
    const done = runBridge(dir, input, (s) => out.push(s), fake)
    input.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n{"jsonrpc":"2.0","id":2,')
    input.end('"method":"ping"}\n')
    await done
    expect(out.map((l) => JSON.parse(l).id)).toEqual([1, 2])
  })
})

describe('render Blender', () => {
  it('tham số bị kẹp trong giới hạn, không lọt chữ lạ vào dòng lệnh', () => {
    const o = parseRenderArgs({ view: 'rm -rf', engine: 'eevee', samples: 9999, width: 10 })
    expect(o).toEqual({ view: 'iso', engine: 'eevee', samples: 512, width: 256, height: 960 })
    const args = blenderArgs('/t/r.py', '/t/in.glb', '/t/out.png', o)
    expect(args.slice(0, 2)).toEqual(['-b', '--factory-startup'])
    expect(args.slice(-7)).toEqual(['/t/in.glb', '/t/out.png', 'iso', 'eevee', '512', '256', '960'])
  })
})
