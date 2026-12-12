import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp', isPackaged: false },
  dialog: {}, ipcMain: { handle() {}, on() {} }, safeStorage: {}, shell: {}
}))

type H = 'read' | 'add' | 'set' | 'replace' | 'cut' | 'net' | 'netAdd'
const R = { readOnly: true, destructive: false, idempotent: true, openWorld: false }
const SHAPES: Record<H, typeof R> = {
  read: R,
  add: { readOnly: false, destructive: false, idempotent: false, openWorld: false },
  set: { readOnly: false, destructive: false, idempotent: true, openWorld: false },
  replace: { readOnly: false, destructive: true, idempotent: true, openWorld: false },
  cut: { readOnly: false, destructive: true, idempotent: false, openWorld: false },
  net: { readOnly: false, destructive: false, idempotent: true, openWorld: true },
  netAdd: { readOnly: false, destructive: false, idempotent: false, openWorld: true }
}

/**
 * Từng lệnh của cổng MCP S Draw và chú thích mong đợi. Thêm lệnh mới mà không thêm dòng ở đây thì test đỏ,
 * để không lệnh nào lên cổng thiếu chú thích hoặc chú thích sai hành vi.
 */
const EXPECTED: Record<string, H> = {
  // Chỉ đọc mô hình, thư viện, kho tri thức
  knowledge_search: 'read', model_info: 'read', find_faces: 'read', list_blocks: 'read', list_products: 'read',
  list_product_types: 'read', match_color: 'read', find_color_code: 'read', quote_product: 'read', list_components: 'read',
  list_materials: 'read', select_region: 'read', list_parts: 'read', list_part_skills: 'read', material_bom: 'read',
  cut_list: 'read', compose_prompt3d: 'read', show: 'read', list_skills: 'read', helper_tools_status: 'read', gen3d_status: 'read',
  // Thêm mới hoặc biến đổi không mất gì; xuất ra file mới có dấu thời gian
  add_box: 'add', draw_rectangle: 'add', draw_circle: 'add', follow_path: 'add', place_block: 'add', add_furniture: 'add',
  sketch_to_3d: 'add', create_product: 'add', room_from_photo: 'add', move: 'add', rotate: 'add', scale: 'add',
  copy_array: 'add', group: 'add', make_component: 'add', place_component: 'add', add_dimension: 'add', save_variant: 'add',
  export: 'add', drawing_set: 'add', view_snapshot: 'add', blender_render: 'add',
  // Đặt giá trị
  set_material: 'set', set_part_role: 'set', paint_parts: 'set', apply_scheme: 'set', apply_variant: 'set',
  auto_roles: 'set', make_unique: 'set', set_model_name: 'set',
  // Xoá hoặc thay nội dung đang có
  delete: 'replace', set_product_params: 'replace', set_product_front: 'replace', save_model: 'replace',
  save_skill: 'replace', delete_skill: 'replace',
  push_pull: 'cut', boolean: 'cut', split_parts: 'cut', new_model: 'cut', undo: 'cut', redo: 'cut',
  run_steps: 'cut', run_skill: 'cut',
  // Ra ngoài máy
  install_helper_tool: 'net', helper_service: 'net', generate_3d: 'netAdd'
}

async function defs() {
  const g = await import('./aiGateway')
  const h = await import('./helperTools')
  try { h.registerHelperTools() } catch { /* đã đăng ký ở test trước */ }
  return { all: g.allDefs(), visible: (await import('./mcpCore')).visibleTools(g.allDefs(), 'full') }
}

describe('cổng MCP: chú thích từng lệnh', () => {
  it('mọi lệnh đều khai đủ 4 chú thích boolean, đúng bảng mong đợi', async () => {
    const { all, visible } = await defs()
    expect(all.map((d) => d.name).sort()).toEqual(Object.keys(EXPECTED).sort())
    for (const d of all) {
      expect(d.hints, `${d.name} chưa khai hints`).toBeDefined()
      expect(d.hints, d.name).toEqual(SHAPES[EXPECTED[d.name]!])
    }
    for (const t of visible) {
      const a = t.annotations
      for (const k of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'] as const) expect(typeof a[k], `${t.name}.${k}`).toBe('boolean')
    }
  })

  it('chú thích khớp mức quyền: chỉ đọc đúng là lệnh read, lệnh tốn phí đều ra ngoài máy', async () => {
    const { all } = await defs()
    for (const d of all) {
      expect(d.hints!.readOnly, d.name).toBe(d.access === 'read' && d.name !== 'view_snapshot')
      if (d.access === 'paid') expect(d.hints!.openWorld, d.name).toBe(true)
      if (d.hints!.readOnly) expect(d.hints!.destructive, d.name).toBe(false)
    }
  })
})
