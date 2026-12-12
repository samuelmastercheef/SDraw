import { describe, expect, it } from 'vitest'
import { localPlan, parseSizes, slashMatches, titleFrom, trimHistory, validateAgentRequest, type AMsg } from './assistant'

const ctx = { skills: [{ id: 'tu-ao', name: 'Tủ áo 3 cánh' }], toolNames: ['add_box', 'model_info', 'export'] }

describe('Trợ lý: bộ hiểu lệnh trên máy', () => {
  it('quản lý dự án', () => {
    expect(localPlan('Danh sách dự án', ctx).calls).toEqual([{ name: 'list_projects', input: {} }])
    expect(localPlan('/du-an', ctx).calls[0]!.name).toBe('list_projects')
    expect(localPlan('tạo dự án Căn hộ chị Lan', ctx).calls).toEqual([{ name: 'create_project', input: { name: 'Căn hộ chị Lan' } }])
    expect(localPlan('/mo-du-an Lan', ctx).calls).toEqual([{ name: 'open_project', input: { query: 'Lan' } }])
    expect(localPlan('lưu vào dự án', ctx).calls[0]!.name).toBe('save_to_project')
  })
  it('tài liệu, plugin, skill, màn hình', () => {
    expect(localPlan('tài liệu mô hình', ctx).calls).toEqual([{ name: 'list_documents', input: { kind: 'model' } }])
    expect(localPlan('S Draw có plugin gì', ctx).calls[0]!.name).toBe('list_plugins')
    expect(localPlan('bật cổng MCP', ctx).calls).toEqual([{ name: 'set_mcp_gateway', input: { enabled: true } }])
    expect(localPlan('chạy skill tủ áo', ctx).calls).toEqual([{ name: 'run_skill', input: { skill_id: 'tu-ao' } }])
    expect(localPlan('skill', ctx).calls[0]!.name).toBe('list_skills')
    expect(localPlan('mở dựng 3D', ctx).calls).toEqual([{ name: 'open_screen', input: { screen: 'model3d' } }])
  })
  it('dựng hình và lệnh thẳng', () => {
    const p = localPlan('thêm sofa chữ L 2m4', ctx)
    expect(p.calls[0]).toEqual({ name: 'add_furniture', input: { kind: 'sofa_l', params: { width: 2400 } } })
    expect(p.calls[1]!.name).toBe('view_snapshot')
    const c = localPlan('tủ áo 3 cánh rộng 1m6 màu óc chó', ctx)
    expect(c.calls).toEqual([{ name: 'start_product', input: { text: 'tủ áo 3 cánh rộng 1m6 màu óc chó' } }])
    expect(c.text).toMatch(/3 cánh/)
    expect(localPlan('xuất glb', ctx).calls).toEqual([{ name: 'export', input: { format: 'glb' } }])
    expect(localPlan('/lenh add_box {"size":[1,2,3]}', ctx).calls).toEqual([{ name: 'add_box', input: { size: [1, 2, 3] } }])
    expect(localPlan('/lenh khong_co', ctx).calls).toEqual([])
    expect(localPlan('kể chuyện cười', ctx).calls).toEqual([])
  })
  it('đọc kích thước', () => {
    expect(parseSizes('rong 2m4 sau 90cm cao 850')).toEqual([2400, 900, 850])
    expect(parseSizes('1m85 15 trieu')).toEqual([1850])
  })
  it('lệnh gạch chéo và tên cuộc trò chuyện', () => {
    expect(slashMatches('/du').map((c) => c.cmd)).toContain('/du-an')
    expect(slashMatches('xin chao')).toEqual([])
    expect(titleFrom('/goi-y sofa chữ L vải xám')).toBe('Sofa chữ L vải xám')
  })
})

describe('Trợ lý: kiểm tra yêu cầu và cắt lịch sử', () => {
  const img = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } } as const
  it('nhận tin hợp lệ, chặn sai dạng', () => {
    const ok = validateAgentRequest({ messages: [{ role: 'user', content: [{ type: 'text', text: 'chào' }] }], tools: [{ name: 'model_info', description: 'x', input_schema: { type: 'object' } }], context: 'c' })
    expect(ok.ok).toBe(true)
    expect(validateAgentRequest({ messages: [] }).ok).toBe(false)
    expect(validateAgentRequest({ messages: [{ role: 'assistant', content: [{ type: 'text', text: 'a' }] }] }).ok).toBe(false)
    expect(validateAgentRequest({ messages: [{ role: 'user', content: [{ type: 'text', text: 'a' }] }], tools: [{ name: 'xấu tên', description: '', input_schema: {} }] }).ok).toBe(false)
    // tool_use chỉ được ở lượt assistant
    const r = validateAgentRequest({ messages: [{ role: 'user', content: [{ type: 'tool_use', id: '1', name: 'x', input: {} }, { type: 'text', text: 'a' }] }] })
    expect(r.ok && r.req.messages[0]!.content).toEqual([{ type: 'text', text: 'a' }])
  })
  it('giữ ảnh mới nhất, không bắt đầu bằng tool_result mồ côi', () => {
    const msgs: AMsg[] = [
      { role: 'user', content: [{ type: 'text', text: 'a' }, img] },
      { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'view_snapshot', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'ok' }, img] }] },
      { role: 'assistant', content: [{ type: 'text', text: 'xong' }] },
      { role: 'user', content: [{ type: 'text', text: 'b' }] }
    ]
    const t = trimHistory(msgs, 10, 1)
    expect(t[0]!.content[1]).toEqual({ type: 'text', text: '[ảnh cũ đã lược bớt]' })
    expect((t[2]!.content[0] as { content: unknown[] }).content[1]).toEqual(img)
    const cut = trimHistory(msgs, 3)
    expect(cut[0]!.role).toBe('user')
    expect(cut[0]!.content[0]!.type).toBe('text')
  })
})
