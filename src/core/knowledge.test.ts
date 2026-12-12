import { describe, expect, it } from 'vitest'
import { KNOWLEDGE, foldVi, knowledgeDoc, searchKnowledge } from './knowledge'
import { aiTools, runAiTool } from './aiTools'
import { emptyModel } from './model3d'

describe('kho tri thức S Draw', () => {
  it('có luật S Draw và các skill quy trình', () => {
    const docs = new Set(KNOWLEDGE.chunks.map((c) => c.doc))
    for (const id of ['rule.sdraw', 'sdraw.quy-trinh.tao-san-pham', 'sdraw.chuan.kich-thuoc', 'sdraw.quy-trinh.chia-mat-truoc', 'sdraw.kiem-tra.truoc-khi-giao', 'sdraw.quy-trinh.dan-trang', 'sdraw.mau.tu-ao']) expect(docs.has(id)).toBe(true)
    expect(KNOWLEDGE.chunks.some((c) => c.doc.startsWith('mcp.'))).toBe(false)
  })

  it('bỏ dấu tiếng Việt', () => {
    expect(foldVi('Tủ áo, Đợt kệ!')).toBe('tu ao dot ke')
  })

  it('tìm đúng skill theo câu hỏi', () => {
    expect(searchKnowledge('khoang treo váy dài cao bao nhiêu')[0]!.chunk.doc).toMatch(/chia-mat-truoc|kich-thuoc/)
    expect(searchKnowledge('bàn ăn cao bao nhiêu là chuẩn')[0]!.chunk.doc).toBe('sdraw.chuan.kich-thuoc')
    expect(searchKnowledge('dàn trang bản vẽ gửi xưởng mặt cắt').map((h) => h.chunk.doc)).toContain('sdraw.quy-trinh.dan-trang')
    expect(searchKnowledge('và là của')).toEqual([])
  })

  it('đọc trọn một tài liệu', () => {
    expect(knowledgeDoc('sdraw.quy-trinh.tao-san-pham').length).toBeGreaterThan(3)
    expect(knowledgeDoc('khong-co')).toEqual([])
  })

  it('lệnh knowledge_search chỉ xem, trả đoạn có nguồn', async () => {
    expect(aiTools.get('knowledge_search')?.access).toBe('read')
    const ctx = { model: emptyModel(), name: 'thu' } as Parameters<typeof runAiTool>[0]
    const r = await runAiTool(ctx, 'knowledge_search', { query: 'tủ áo sâu bao nhiêu để móc áo không chạm cánh' })
    expect(r.text).toMatch(/\[sdraw\./)
    const d = await runAiTool(ctx, 'knowledge_search', { doc: 'rule.sdraw' })
    expect(d.text).toMatch(/Luật S Draw/)
    await expect(runAiTool(ctx, 'knowledge_search', {})).rejects.toThrow(/query/)
  })
})
