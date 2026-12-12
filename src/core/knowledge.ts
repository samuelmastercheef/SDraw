/**
 * Kho tri thức S Draw cho Chat thiết kế và cổng MCP: luật, skill quy trình (tạo sản phẩm, chia mặt trước, màu,
 * render, soát, dàn trang), số chuẩn kích thước, thẻ mẫu và thẻ bộ phận. Lấy từ kho tri thức Socin
 * (repo social, docs/socin-pack/knowledge) bằng scripts/sync-knowledge.py, đóng gói cùng app nên chạy cả khi mất mạng.
 * Tìm bằng từ khoá (bỏ dấu), không cần model nhúng: đủ cho vài trăm đoạn và model nhỏ chạy trên máy.
 */
import data from './knowledge.json'
import type { AiTool } from './aiTools'
import { HINT_READ } from './toolHints'

export interface KnowledgeChunk { id: string; doc: string; title: string; heading: string; type: string; text: string }

export const KNOWLEDGE: { source: string; chunks: KnowledgeChunk[] } = data as { source: string; chunks: KnowledgeChunk[] }

/** Bỏ dấu tiếng Việt, chữ thường, chỉ giữ chữ và số. */
export function foldVi(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

const STOP = new Set(['va', 'la', 'cua', 'cho', 'cac', 'nhung', 'mot', 'co', 'khong', 'thi', 'de', 'voi', 'trong', 'nao', 'gi', 'the', 'bao', 'nhieu', 'lam', 'sao', 'nhu', 'toi', 'minh', 'em', 'anh', 'ban', 'hay', 'duoc', 'nen', 'can', 'muon', 'ra', 'vao', 'o', 'tu', 'den'])

interface Indexed { chunk: KnowledgeChunk; head: string; body: string }
let index: Indexed[] | null = null
const getIndex = (): Indexed[] => (index ??= KNOWLEDGE.chunks.map((c) => ({ chunk: c, head: ` ${foldVi(`${c.title} ${c.heading} ${c.doc.replace(/[.-]/g, ' ')}`)} `, body: ` ${foldVi(c.text)} ` })))

/** Ưu tiên luật và skill quy trình hơn thẻ tra cứu khi điểm bằng nhau. */
const typeBoost = (c: KnowledgeChunk): number =>
  c.doc.startsWith('rule.') ? 1.5 : /^sdraw\.(quy-trinh|chuan|kiem-tra)\./.test(c.doc) ? 1.3 : c.type === 'playbook' ? 1.1 : 1

export interface KnowledgeHit { chunk: KnowledgeChunk; score: number }

/** Tìm các đoạn hợp câu hỏi: từ khớp ở tiêu đề tính 3 điểm, ở nội dung 1 điểm; cụm hai từ liền khớp thêm điểm. */
export function searchKnowledge(query: string, limit = 3): KnowledgeHit[] {
  const words = foldVi(query).split(' ').filter((w) => w.length >= 2 && !STOP.has(w))
  if (!words.length) return []
  const pairs = words.slice(1).map((w, i) => `${words[i]} ${w}`)
  const hits: KnowledgeHit[] = []
  for (const it of getIndex()) {
    let s = 0
    for (const w of words) {
      const k = ` ${w} `
      if (it.head.includes(k)) s += 3
      else if (it.body.includes(k)) s += 1
    }
    if (!s) continue
    for (const p of pairs) if (it.head.includes(` ${p} `) || it.body.includes(` ${p} `)) s += 2
    hits.push({ chunk: it.chunk, score: s * typeBoost(it.chunk) })
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, Math.max(1, Math.min(8, limit)))
}

/** Toàn văn một tài liệu theo id (vd sdraw.quy-trinh.tao-san-pham), ghép các mục. */
export function knowledgeDoc(id: string): KnowledgeChunk[] {
  return KNOWLEDGE.chunks.filter((c) => c.doc === id)
}

const MAX_CHARS = 6000
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

export const KNOWLEDGE_TOOLS: AiTool[] = [
  {
    id: 'knowledge_search', hints: HINT_READ, access: 'read', order: 0.5,
    description: 'Tra kho tri thức S Draw (có sẵn trong app, chạy cả khi mất mạng): cách làm từng bước (tạo sản phẩm từ mẫu, phác thảo thành 3D, chia mặt trước tủ, vật liệu và màu, render, tự soát, dàn trang bản vẽ), số chuẩn kích thước nội thất, cỡ có sẵn và phương án màu của từng mẫu, vật liệu hợp từng bộ phận. Gọi trước khi làm việc nhiều bước hoặc khi cần số chuẩn. doc = id tài liệu (vd "sdraw.quy-trinh.tao-san-pham", "sdraw.mau.tu-ao") để đọc trọn một tài liệu.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Câu hỏi hoặc từ khoá tiếng Việt, vd "khoang treo váy dài cao bao nhiêu"' }, doc: { type: 'string' }, limit: { type: 'number', description: 'Số đoạn trả về, mặc định 3, tối đa 8' } } },
    run: (_ctx, a) => {
      const doc = typeof a['doc'] === 'string' ? a['doc'].trim().slice(0, 80) : ''
      if (doc) {
        const parts = knowledgeDoc(doc)
        if (!parts.length) throw new Error(`Không có tài liệu "${doc}". Tìm bằng query trước.`)
        const text = clip(parts.map((c) => `## ${c.heading}\n${c.text}`).join('\n\n'), MAX_CHARS * 2)
        return { text: `# ${parts[0]!.title} (${doc})\n\n${text}`, data: { doc, sections: parts.map((c) => c.heading) } }
      }
      const q = typeof a['query'] === 'string' ? a['query'].slice(0, 300) : ''
      if (!q.trim()) throw new Error('Cần query (câu hỏi) hoặc doc (id tài liệu)')
      const limit = typeof a['limit'] === 'number' && Number.isFinite(a['limit']) ? a['limit'] : 3
      const hits = searchKnowledge(q, limit)
      if (!hits.length) return { text: 'Kho tri thức S Draw không có đoạn nào khớp. Thử từ khoá khác, hoặc làm theo mô tả lệnh.', data: { hits: [] } }
      const per = Math.floor(MAX_CHARS / hits.length)
      return {
        text: hits.map((h) => `[${h.chunk.doc}] ${h.chunk.title}: ${h.chunk.heading}\n${clip(h.chunk.text, per)}`).join('\n\n---\n\n'),
        data: { hits: hits.map((h) => ({ id: h.chunk.id, doc: h.chunk.doc, title: h.chunk.title, heading: h.chunk.heading, score: Math.round(h.score * 10) / 10 })) }
      }
    }
  }
]
