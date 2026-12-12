/** Phần thuần của Trợ lý ở tiến trình chính (không phụ thuộc Electron, có test). */
import type { AMsg } from '../core/assistant'

export type DocKind = 'drawing' | 'model' | 'sketch' | 'export' | 'image'
export interface DocEntry { path: string; name: string; kind: DocKind; size: number; modified: number; recent: boolean }

const KINDS: Record<string, DocKind> = {
  sdraw: 'drawing', sdraw3d: 'model', sdsketch: 'sketch',
  glb: 'export', obj: 'export', stl: 'export', pdf: 'export', dxf: 'export', svg: 'export', xlsx: 'export', json: 'export',
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image'
}
export function docKind(path: string): DocKind | null {
  const m = /\.([a-z0-9]+)$/i.exec(path)
  return m ? KINDS[m[1]!.toLowerCase()] ?? null : null
}

export interface ChatRec {
  id: string
  title: string
  updatedAt: number
  /** Dự án đang mở khi bắt đầu cuộc trò chuyện (để lọc theo dự án) */
  projectId?: string | null
  pinned?: boolean
  messages: AMsg[]
}

export const MAX_CHATS = 100
/** Ảnh giữ lại trong mỗi cuộc trò chuyện khi lưu (ảnh cũ hơn thay bằng chữ để file nhỏ) */
export const IMAGES_PER_CHAT = 4

/** Làm sạch danh sách cuộc trò chuyện trước khi lưu hoặc sau khi đọc. */
export function cleanChats(raw: unknown): ChatRec[] {
  if (!Array.isArray(raw)) return []
  const ok = raw.filter((c): c is ChatRec => !!c && typeof c === 'object' && typeof (c as ChatRec).id === 'string' && typeof (c as ChatRec).title === 'string' && Array.isArray((c as ChatRec).messages))
  return ok
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt)
    .slice(0, MAX_CHATS)
    .map((c) => {
      let keep = IMAGES_PER_CHAT
      const messages = [...c.messages].reverse().map((m) => ({
        ...m,
        content: m.content.map((b) => {
          if (b.type === 'image') return keep-- > 0 ? b : { type: 'text' as const, text: '[ảnh]' }
          if (b.type === 'tool_result') return { ...b, content: b.content.map((x) => (x.type === 'image' && keep-- <= 0 ? { type: 'text' as const, text: '[ảnh]' } : x)) }
          return b
        })
      })).reverse()
      return { id: c.id, title: c.title.slice(0, 120), updatedAt: Number(c.updatedAt) || 0, ...(c.projectId ? { projectId: c.projectId } : {}), ...(c.pinned ? { pinned: true } : {}), messages: messages.slice(-400) }
    })
}

/** Kiểm tra nhanh tệp bản vẽ phòng (.sdraw) và phác thảo (.sdsketch) trước khi mở từ chat. */
export function looksLikeDoc(v: unknown): boolean {
  const d = v as { version?: unknown; name?: unknown; room?: { widthMm?: unknown; depthMm?: unknown }; items?: unknown; doors?: unknown } | null
  return !!d && d.version === 1 && typeof d.name === 'string' && typeof d.room?.widthMm === 'number' && typeof d.room?.depthMm === 'number' && Array.isArray(d.items) && Array.isArray(d.doors)
}
export function looksLikeSketch(v: unknown): boolean {
  const d = v as { version?: unknown; name?: unknown; shapes?: unknown } | null
  return !!d && d.version === 1 && typeof d.name === 'string' && Array.isArray(d.shapes)
}
