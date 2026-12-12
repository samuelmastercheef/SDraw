import { describe, expect, it } from 'vitest'
import { cleanChats, docKind, IMAGES_PER_CHAT, looksLikeDoc } from './assistantCore'

describe('Trợ lý: lưu cuộc trò chuyện và tài liệu', () => {
  it('nhận diện loại tài liệu', () => {
    expect(docKind('/a/b.sdraw3d')).toBe('model')
    expect(docKind('C:\\x\\Phòng.SDRAW')).toBe('drawing')
    expect(docKind('/a/b.glb')).toBe('export')
    expect(docKind('/a/b.exe')).toBeNull()
  })
  it('bỏ bản ghi hỏng, ghim lên đầu, chỉ giữ vài ảnh mới nhất', () => {
    const img = { type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/png', data: 'AA' } }
    const msgs = Array.from({ length: IMAGES_PER_CHAT + 2 }, () => ({ role: 'user' as const, content: [img] }))
    const out = cleanChats([{ id: 'a', title: 'A', updatedAt: 2, messages: msgs }, { id: 'b', title: 'B', updatedAt: 1, pinned: true, messages: [] }, { bad: 1 }])
    expect(out.map((c) => c.id)).toEqual(['b', 'a'])
    const kept = out[1]!.messages.filter((m) => m.content[0]!.type === 'image').length
    expect(kept).toBe(IMAGES_PER_CHAT)
    expect(out[1]!.messages[0]!.content[0]).toEqual({ type: 'text', text: '[ảnh]' })
  })
  it('kiểm tra tệp bản vẽ', () => {
    expect(looksLikeDoc({ version: 1, name: 'a', room: { widthMm: 1, depthMm: 1 }, items: [], doors: [] })).toBe(true)
    expect(looksLikeDoc({ version: 1, name: 'a' })).toBe(false)
  })
})
