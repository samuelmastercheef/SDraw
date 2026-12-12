/**
 * Hai chế độ của màn Dựng 3D: Đơn giản (mặc định, cho người không chuyên: chọn, xem, di chuyển, xoay, đo;
 * món đồ thêm từ Thư viện hoặc Tạo sản phẩm và sửa bằng số) và Chuyên sâu (đủ công cụ dựng hình kiểu SketchUp:
 * vẽ đường, cung, chữ nhật, tròn, đẩy kéo, offset, chạy dọc, co giãn).
 */
export type ToolMode = 'simple' | 'expert'

/** Công cụ có ở chế độ Đơn giản. Các công cụ khác chỉ hiện ở Chuyên sâu. */
export const SIMPLE_TOOLS = ['select', 'orbit', 'move', 'rotate', 'dim', 'tape'] as const

export const toolAllowed = (tool: string, mode: ToolMode): boolean => mode === 'expert' || (SIMPLE_TOOLS as readonly string[]).includes(tool)

/** Công cụ mở sẵn khi vào màn: Đơn giản thì Chọn, Chuyên sâu thì Chữ nhật như trước. */
export const startTool = (mode: ToolMode): 'select' | 'rect' => (mode === 'expert' ? 'rect' : 'select')

/** Đọc chế độ đã lưu; giá trị lạ hoặc chưa lưu thì Đơn giản. */
export const asToolMode = (v: unknown): ToolMode => (v === 'expert' ? 'expert' : 'simple')
