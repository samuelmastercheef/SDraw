import { describe, expect, it } from 'vitest'
import { cleanLlmConfig, fromOllama, localTools, ollamaBody, toOllama, DEFAULT_LOCAL_MODEL } from './localLlm'
import type { AMsg } from './assistant'

const img = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } } as const

describe('Model trên máy (Ollama)', () => {
  it('đổi lịch sử sang dạng Ollama: lệnh, kết quả lệnh, ảnh', () => {
    const msgs: AMsg[] = [
      { role: 'user', content: [{ type: 'text', text: 'dựng tủ' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'ok' }, { type: 'tool_use', id: 't1', name: 'view_snapshot', input: { view: 'iso' } }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'ảnh' }, img], is_error: true }, { type: 'text', text: 'tiếp' }] }
    ]
    const o = toOllama(msgs, 'Màn Dựng 3D')
    expect(o[0]!.role).toBe('system')
    expect(o[0]!.content).toContain('Màn Dựng 3D')
    expect(o[2]).toEqual({ role: 'assistant', content: 'ok', tool_calls: [{ function: { name: 'view_snapshot', arguments: { view: 'iso' } } }] })
    expect(o[3]).toEqual({ role: 'tool', content: 'LỖI: ảnh', tool_name: 'view_snapshot', images: ['AAAA'] })
    expect(o[4]).toEqual({ role: 'user', content: 'tiếp' })
  })
  it('đọc trả lời: tool_calls, lệnh viết trong chữ, bỏ phần suy nghĩ, bỏ lệnh lạ', () => {
    const names = new Set(['model_info', 'add_box'])
    const a = fromOllama({ content: '<think>x</think>Để mình xem', tool_calls: [{ function: { name: 'model_info', arguments: {} } }, { function: { name: 'rm_rf', arguments: {} } }] }, names)
    expect(a.map((b) => b.type)).toEqual(['text', 'tool_use'])
    expect(a[0]).toEqual({ type: 'text', text: 'Để mình xem' })
    const b = fromOllama({ content: '```json\n{"name":"add_box","arguments":{"size":[1,2,3]}}\n```' }, names)
    expect(b).toHaveLength(1)
    expect(b[0]).toMatchObject({ type: 'tool_use', name: 'add_box', input: { size: [1, 2, 3] } })
    const c = fromOllama({ content: '', tool_calls: [{ function: { name: 'add_box', arguments: '{"size":[1,1,1]}' } }] }, names)
    expect(c[0]).toMatchObject({ name: 'add_box', input: { size: [1, 1, 1] } })
  })
  it('rút gọn bộ lệnh cho model nhỏ, gói gửi tắt suy nghĩ và đặt ngữ cảnh', () => {
    const tools = [{ name: 'model_info', description: 'x'.repeat(500), input_schema: { type: 'object' } }, { name: 'split_parts', description: 'y', input_schema: {} }]
    expect(localTools(tools).map((t) => t.name)).toEqual(['model_info'])
    expect(localTools(tools)[0]!.description.length).toBeLessThanOrEqual(320)
    const body = ollamaBody('qwen3.5:4b', [{ role: 'user', content: [{ type: 'text', text: 'a' }] }], tools, '')
    expect(body.think).toBe(false)
    expect(body.options.num_ctx).toBeGreaterThanOrEqual(8192)
    expect(body.tools).toHaveLength(1)
  })
  it('cấu hình hỏng thì về mặc định', () => {
    expect(cleanLlmConfig({ mode: 'x', model: 'a; rm' })).toEqual({ mode: 'auto', model: DEFAULT_LOCAL_MODEL })
    expect(cleanLlmConfig({ mode: 'local', model: 'gemma4:e4b' })).toEqual({ mode: 'local', model: 'gemma4:e4b' })
  })
})
