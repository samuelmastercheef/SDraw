/** Chú thích MCP cho lệnh AI. Tệp riêng, chỉ import kiểu, để mọi tệp lệnh dùng được mà không vòng import. */
import type { AiAccess } from './aiTools'

/**
 * Bốn chú thích chuẩn MCP của một lệnh, khai theo hành vi thật của trình xử lý để client MCP cảnh báo đúng:
 * - readOnly: không đổi gì (mô hình, file, phần mềm trên máy).
 * - destructive: có thể xoá hoặc thay nội dung đang có (xoá mặt, khoét khối, dựng lại sản phẩm, ghi đè file/skill),
 *   kể cả khi hoàn tác được. Dời, xoay, đổi màu, thêm mới không tính là xoá.
 * - idempotent: gọi lại cùng tham số không đổi thêm gì.
 * - openWorld: chạm tới bên ngoài máy (dịch vụ đám mây, tải từ mạng).
 */
export interface ToolHints { readOnly: boolean; destructive: boolean; idempotent: boolean; openWorld: boolean }

/** Chỉ đọc. */
export const HINT_READ: ToolHints = { readOnly: true, destructive: false, idempotent: true, openWorld: false }
/** Thêm mới hoặc biến đổi không mất gì (thêm khối, dời, chép, xuất ra file mới có dấu thời gian); gọi lại là thêm lần nữa. */
export const HINT_ADD: ToolHints = { readOnly: false, destructive: false, idempotent: false, openWorld: false }
/** Đặt một giá trị (vật liệu, vai trò, tên); gọi lại cùng tham số không đổi thêm. */
export const HINT_SET: ToolHints = { readOnly: false, destructive: false, idempotent: true, openWorld: false }
/** Xoá hoặc thay nội dung đang có về một trạng thái xác định (xoá, dựng lại theo thông số, ghi đè). */
export const HINT_REPLACE: ToolHints = { readOnly: false, destructive: true, idempotent: true, openWorld: false }
/** Có thể xoá nội dung và mỗi lần gọi lại đổi tiếp (khoét, đẩy kéo, hoàn tác, chuỗi lệnh). */
export const HINT_CUT: ToolHints = { readOnly: false, destructive: true, idempotent: false, openWorld: false }

/** Lệnh không khai chú thích (gói mở rộng cũ): coi như mặc định MCP, thận trọng. */
export function defaultHints(access: AiAccess): ToolHints {
  return access === 'read' ? HINT_READ : { readOnly: false, destructive: true, idempotent: false, openWorld: access === 'paid' }
}
