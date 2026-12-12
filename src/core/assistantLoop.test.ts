import { describe, expect, it } from 'vitest'
import { appendUser, runTurn } from './assistantLoop'
import type { ABlock, AMsg } from './assistant'

const user = (text: string): AMsg => ({ role: 'user', content: [{ type: 'text', text }] })
const base = { localCtx: { skills: [], toolNames: [] }, onUpdate: () => undefined, aborted: () => false }

describe('Trợ lý: vòng lặp một lượt', () => {
  it('chạy lệnh model gọi rồi gửi kết quả, dừng khi model trả lời xong', async () => {
    const replies: ABlock[][] = [
      [{ type: 'text', text: 'Để mình xem' }, { type: 'tool_use', id: 'a', name: 'model_info', input: {} }],
      [{ type: 'text', text: 'Mô hình trống' }]
    ]
    const seen: AMsg[][] = []
    const ran: string[] = []
    const r = await runTurn([user('mô hình có gì')], {
      ...base,
      model: async (m) => { seen.push(m); return { ok: true, content: replies.shift()! } },
      runTool: async (name) => { ran.push(name); return { text: '{"faces":0}', image: 'data:image/png;base64,AAAA' } }
    })
    expect(ran).toEqual(['model_info'])
    expect(r.messages).toHaveLength(4)
    const res = r.messages[2]!.content[0] as Extract<ABlock, { type: 'tool_result' }>
    expect(res.tool_use_id).toBe('a')
    expect(res.content[1]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } })
    expect(seen[1]).toHaveLength(3)
    expect(r.source).toBe('llm')
  })
  it('máy chủ chưa có model thì dùng bộ hiểu lệnh trên máy', async () => {
    const r = await runTurn([user('danh sách dự án')], { ...base, model: async () => ({ ok: false, fallback: true, error: 'x' }), runTool: async () => ({ text: '[]' }) })
    expect(r.source).toBe('local')
    expect((r.messages[1]!.content[0] as { name: string }).name).toBe('list_projects')
    expect(r.messages[r.messages.length - 1]!.content[0]).toEqual({ type: 'text', text: 'Xong.' })
  })
  it('dừng giữa chừng vẫn trả kết quả cho mọi tool_use', async () => {
    let stop = false
    const r = await runTurn([user('làm')], {
      ...base, aborted: () => stop,
      model: async () => ({ ok: true, content: [{ type: 'tool_use', id: '1', name: 'a', input: {} }, { type: 'tool_use', id: '2', name: 'b', input: {} }] }),
      runTool: async () => { stop = true; return { text: 'ok' } }
    })
    const results = r.messages[2]!.content as Extract<ABlock, { type: 'tool_result' }>[]
    expect(results.map((x) => x.tool_use_id)).toEqual(['1', '2'])
    expect(results[1]!.is_error).toBe(true)
    expect(r.messages).toHaveLength(3)
  })
  it('gộp câu mới vào lượt kết quả lệnh', () => {
    const h: AMsg[] = [user('a'), { role: 'assistant', content: [{ type: 'tool_use', id: '1', name: 'x', input: {} }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: '1', content: [{ type: 'text', text: 'ok' }] }] }]
    const n = appendUser(h, [{ type: 'text', text: 'tiếp' }])
    expect(n).toHaveLength(3)
    expect(n[2]!.content.map((b) => b.type)).toEqual(['tool_result', 'text'])
  })
})
