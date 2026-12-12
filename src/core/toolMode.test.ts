import { describe, expect, it } from 'vitest'
import { asToolMode, startTool, toolAllowed } from './toolMode'

describe('chế độ Dựng 3D', () => {
  it('Đơn giản chỉ có công cụ chọn, xem, di chuyển, xoay, đo', () => {
    for (const t of ['select', 'orbit', 'move', 'rotate', 'dim', 'tape']) expect(toolAllowed(t, 'simple')).toBe(true)
    for (const t of ['line', 'arc', 'rect', 'circle', 'pushpull', 'offset', 'follow', 'scale']) expect(toolAllowed(t, 'simple')).toBe(false)
    expect(toolAllowed('pushpull', 'expert')).toBe(true)
  })
  it('mặc định Đơn giản, mở sẵn công cụ phù hợp', () => {
    expect(asToolMode(null)).toBe('simple'); expect(asToolMode('x')).toBe('simple'); expect(asToolMode('expert')).toBe('expert')
    expect(startTool('simple')).toBe('select'); expect(startTool('expert')).toBe('rect')
  })
})
