/**
 * Lệnh AI cho dàn trang bản vẽ, bảng thống kê vật liệu và thư viện block.
 * Đăng ký vào sổ aiTools như lệnh có sẵn, nên cổng MCP và Chat thiết kế đều dùng được.
 * File này chỉ import kiểu từ aiTools để tránh vòng import.
 */
import type { AiFile, AiTool } from './aiTools'
import { HINT_ADD, HINT_READ, HINT_REPLACE } from './toolHints'
import { faceList, type Vec3 } from './model3d'
import { buildDrawingSet, PAPERS, SHEET_VIEWS, SHEET_VIEW_LABEL, setSummary, setToDxf, setToSvgs, type LayoutOptions, type Paper, type SheetInfo, type SheetView } from './layout2d'
import { bomSummary, bomToCsv, materialBom } from './materialBom'
import { blockDef, blockList, blockParams, presetParams as blockPreset } from './blocks'
import { buildProduct, issuesFix, productGroups, productIssues, productList, productSummary, updateProduct } from './products'
import { asFront, defaultFront, FRONT_PRESETS, frontText, hasFront, ZONE_KINDS } from './front'
import { applyPaints, paintRoles, paintSchemes, PRODUCT_TYPES, presetParams } from './productTypes'
import { quoteModel, vnd } from './quote'
import { cutPlan, cutPlanCsv, cutPlanSummary, cutSheetsSvg } from './cutList'
import { parseRoomGuess, roomFromPhoto } from './roomPhoto'
import { MATERIAL_LIBRARY } from './materials'
import { matchMaterials, materialForColor, MATCH_DE, type ColorPick } from './imageProduct'
import { builtinCodes, codeLabel, colorCodeMaterial, findColorCode, nearestColorCodes, searchColorCodes } from './colorCodes'
import type { Material3 } from './model3d'

const FRONT_SCHEMA = {
  type: 'object', description: 'Cách chia mặt trước: các khoang đứng từ trái sang, mỗi khoang các ô từ dưới lên. w, h là tỉ lệ (có thể ghi mm). kind: treo (thanh treo, có cánh), dot (đợt, có cánh), ngan-keo (ngăn kéo), mo (hộc mở), kinh (cánh kính). n: số đợt hoặc số ngăn kéo.',
  properties: { columns: { type: 'array', items: { type: 'object', properties: { w: { type: 'number' }, zones: { type: 'array', items: { type: 'object', properties: { kind: { type: 'string', enum: ZONE_KINDS.map((k) => k.id) }, h: { type: 'number' }, n: { type: 'number' } }, required: ['kind'] } } }, required: ['zones'] } } },
  required: ['columns']
}
const PAINTS_SCHEMA = { type: 'object', additionalProperties: { type: 'string' }, description: 'Vật liệu theo bộ phận: {vai trò: id vật liệu}, vd {"canh": "m-go-oc-cho", "hong": "m-go-trang"} (xem list_materials)' }

const COLORS_SCHEMA = { type: 'object', additionalProperties: { type: 'string' }, description: 'Màu theo bộ phận: {vai trò: "#rrggbb" hoặc mã màu như "RAL 9010"}. Màu #rrggbb (thấy trên ảnh) được khớp với mã vật liệu gần nhất theo ΔE; mã màu dùng đúng mã, ghi vào bảng vật liệu.' }
const HEX = /^#[0-9a-fA-F]{6}$/

const POINT = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: '[x, y, z] mm, z hướng lên' }
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const optStr = (v: unknown, max = 120) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

/** Đọc tham số dàn trang chung cho lệnh AI và giao diện. */
export function layoutArgs(a: Record<string, unknown>, fallbackTitle: string): { info: SheetInfo; opts: LayoutOptions } {
  const views = Array.isArray(a['views']) ? (a['views'] as unknown[]).filter((v): v is SheetView => typeof v === 'string' && v in SHEET_VIEW_LABEL) : undefined
  if (Array.isArray(a['views']) && !views?.length) throw new Error(`views gồm: ${SHEET_VIEWS.join(', ')}`)
  const paper = typeof a['paper'] === 'string' ? (a['paper'].toUpperCase() as Paper) : undefined
  if (paper && !PAPERS[paper]) throw new Error('paper là A4, A3, A2 hoặc A1')
  const info: SheetInfo = { title: optStr(a['title']) ?? fallbackTitle }
  for (const k of ['project', 'client', 'designer', 'company', 'date', 'note'] as const) { const v = optStr(a[k], k === 'note' ? 400 : 120); if (v) info[k] = v }
  const opts: LayoutOptions = {
    ...(paper ? { paper } : {}), ...(views ? { views } : {}),
    hidden: a['hidden_lines'] === true, autoDims: a['auto_dims'] !== false, bom: a['bom'] !== false,
    ...(isNum(a['scale']) && a['scale'] > 0 ? { scale: a['scale'] } : {}),
    ...(isNum(a['section_a']) ? { sectionA: a['section_a'] } : {}), ...(isNum(a['section_b']) ? { sectionB: a['section_b'] } : {})
  }
  return { info, opts }
}

export const LAYOUT_SCHEMA_PROPS = {
  paper: { type: 'string', enum: Object.keys(PAPERS), description: 'Khổ giấy ngang, mặc định A3' },
  views: { type: 'array', items: { type: 'string', enum: SHEET_VIEWS }, description: `Hình đưa lên tờ: ${SHEET_VIEWS.map((v) => `${v} (${SHEET_VIEW_LABEL[v]})`).join(', ')}. Mặc định mặt đứng, mặt bên trái, hai mặt cắt, mặt bằng, phối cảnh` },
  scale: { type: 'number', description: 'Ép tỉ lệ 1:scale; bỏ trống để tự chọn tỉ lệ chuẩn lớn nhất vừa khổ' },
  auto_dims: { type: 'boolean', description: 'Tự ghi chuỗi kích thước và kích thước tổng (mặc định true)' },
  hidden_lines: { type: 'boolean' },
  bom: { type: 'boolean', description: 'Thêm tờ bảng thống kê vật liệu (mặc định true)' },
  section_a: { type: 'number', description: 'Vị trí mặt cắt A-A theo trục X (mm), mặc định giữa mô hình' },
  section_b: { type: 'number', description: 'Vị trí mặt cắt B-B theo trục Y (mm), mặc định giữa mô hình' },
  title: { type: 'string' }, project: { type: 'string' }, client: { type: 'string' }, designer: { type: 'string' },
  company: { type: 'string' }, date: { type: 'string' }, note: { type: 'string' }
}

export const SHEET_TOOLS: AiTool[] = [
  {
    id: 'drawing_set', hints: HINT_ADD, access: 'files', order: 51,
    description: 'Dàn trang bản vẽ tự động gửi khách, gửi xưởng: mặt đứng, mặt bên, mặt cắt A-A/B-B, mặt bằng, phối cảnh trên một khổ giấy, tự ghi kích thước, khung tên, chú thích vật liệu MAT-01..., kèm tờ bảng thống kê vật liệu. format: pdf (nhiều tờ), dxf (mm 1:1), svg (tờ đầu), png (ảnh tờ đầu, cần cửa sổ S Draw), csv (bảng thống kê cho Excel). perspective = render để dùng ảnh khung 3D có màu thật thay cho phối cảnh nét.',
    inputSchema: {
      type: 'object', required: ['format'],
      properties: {
        format: { type: 'string', enum: ['pdf', 'dxf', 'svg', 'png', 'csv'] },
        perspective: { type: 'string', enum: ['lines', 'render'], description: 'Phối cảnh dạng nét (mặc định) hoặc ảnh render' },
        file_name: { type: 'string' },
        ...LAYOUT_SCHEMA_PROPS
      }
    },
    run: async (ctx, a) => {
      const m = ctx.model
      if (!faceList(m).length) throw new Error('Mô hình chưa có mặt nào')
      const fmt = String(a['format'])
      if (!['pdf', 'dxf', 'svg', 'png', 'csv'].includes(fmt)) throw new Error('format là pdf, dxf, svg, png hoặc csv')
      const fileName = (optStr(a['file_name'], 80) ?? `${ctx.name || 'ban-ve'} - ban ve`)
      const { info, opts } = layoutArgs(a, ctx.name || 'Bản vẽ')
      if (fmt === 'csv') {
        const b = materialBom(m)
        return { text: bomSummary(b), file: { kind: 'csv', data: bomToCsv(b, info.title), name: fileName } }
      }
      if (a['perspective'] === 'render' && fmt !== 'dxf') {
        if (!ctx.perspective) throw new Error('Phối cảnh render cần cửa sổ S Draw đang mở')
        opts.perspectiveImage = await ctx.perspective()
      }
      const set = buildDrawingSet(m, info, opts)
      let file: AiFile
      if (fmt === 'dxf') file = { kind: 'dxf', data: setToDxf(set), name: fileName }
      else if (fmt === 'png') {
        if (!ctx.svgToPng) throw new Error('Xuất ảnh cần cửa sổ S Draw đang mở')
        file = { kind: 'png', data: await ctx.svgToPng(setToSvgs(set)[0]!), name: fileName }
      } else {
        const svgs = setToSvgs(set)
        file = { kind: fmt as 'pdf' | 'svg', data: fmt === 'pdf' ? svgs.join('\n') : svgs[0]!, name: fileName }
      }
      return { text: setSummary(set), data: { scale: set.scale, paper: set.paper, pages: set.pages.length, warnings: set.warnings }, file }
    }
  },
  {
    id: 'material_bom', hints: HINT_READ, access: 'read', order: 44,
    description: 'Bảng thống kê vật liệu của mô hình: mỗi chi tiết (thành phần) Dài × Rộng × Dày, vật liệu, mã màu, ký hiệu MAT-xx, số lượng (gộp chi tiết giống nhau), và tổng theo vật liệu (m², mét dài, ước số tấm ván 1220×2440 hao hụt 15%). Gán vai trò và vật liệu cho thành phần trước để bảng đúng hơn.',
    inputSchema: { type: 'object', properties: {} },
    run: ({ model: m }) => {
      const b = materialBom(m)
      return { text: bomSummary(b), data: { parts: b.parts.map(({ groupIds: _g, ...p }) => p), materials: b.materials } }
    }
  },
  {
    id: 'cut_list', hints: HINT_READ, access: 'read', order: 45,
    description: 'Bảng cắt ván cho xưởng của một sản phẩm (product_id) hoặc cả mô hình: các tấm cần cắt theo vật liệu và độ dày (số hiệu A1, B2..., dài theo vân × rộng × dày, số lượng, cạnh dán chỉ, có xoay được không), sơ đồ xếp lên ván (mặc định 2440×1220, mạch cưa 4 mm, lề 10 mm), số ván, hao hụt, mét chỉ dán; kính, gương, đá tách ra danh sách đặt cắt riêng. file = csv (bảng cắt Excel) hoặc pdf (sơ đồ xếp ván) để lưu file.',
    inputSchema: { type: 'object', properties: { product_id: { type: 'string' }, sheet_length: { type: 'number' }, sheet_width: { type: 'number' }, kerf: { type: 'number' }, file: { type: 'string', enum: ['csv', 'pdf'] } } },
    run: ({ model: m, name }, a) => {
      const id = optStr(a['product_id'], 40)
      if (id && !m.products?.[id]) throw new Error(`Không có sản phẩm "${id}" (xem list_products)`)
      const plan = cutPlan(m, {
        ...(id ? { groupIds: productGroups(m, id) } : {}),
        ...(isNum(a['sheet_length']) && a['sheet_length'] >= 1000 ? { sheetL: a['sheet_length'] } : {}),
        ...(isNum(a['sheet_width']) && a['sheet_width'] >= 500 ? { sheetW: a['sheet_width'] } : {}),
        ...(isNum(a['kerf']) && a['kerf'] >= 0 && a['kerf'] <= 10 ? { kerf: a['kerf'] } : {})
      })
      if (!plan.groups.length && !plan.outsource.length) throw new Error('Không có tấm ván nào để cắt (món chưa có chi tiết dạng tấm có vai trò)')
      const title = (id ? m.products![id]!.name : name) || 'Mô hình'
      const data = { sheet: [plan.sheetL, plan.sheetW], kerf: plan.kerf, total_sheets: plan.totalSheets, groups: plan.groups.map((g) => ({ letter: g.letter, material: g.material, code: g.code ?? null, thickness: g.T, sheets: g.sheets.length, waste_pct: g.waste, edge_m: g.edgeM, pieces: g.pieces })), outsource: plan.outsource }
      const f = optStr(a['file'], 4)
      if (f === 'csv') return { text: cutPlanSummary(plan), data, file: { kind: 'csv', data: cutPlanCsv(plan, title), name: `${title} - bảng cắt ván` } }
      if (f === 'pdf') return { text: cutPlanSummary(plan), data, file: { kind: 'pdf', data: cutSheetsSvg(plan, title).join('\n'), name: `${title} - sơ đồ xếp ván` } }
      return { text: cutPlanSummary(plan), data }
    }
  },
  {
    id: 'list_blocks', hints: HINT_READ, access: 'read', order: 13,
    description: 'Danh sách block thư viện dựng sẵn theo nhóm phòng (phòng khách, phòng thờ, phòng ngủ, bếp, làm việc, phòng tắm, lối vào, kiến trúc, thiết bị): thông số mỗi block nhận (mm, khoảng cho phép, mặc định; thông số dạng chọn có options, giá trị là chỉ số) và các cỡ có sẵn (presets). room lọc theo nhóm phòng.',
    inputSchema: { type: 'object', properties: { room: { type: 'string' } } },
    run: (_ctx, a) => {
      const room = optStr(a['room'], 40)
      const list = blockList().filter((b) => !room || b.room === room).map((b) => ({
        id: b.id, label: b.label, category: b.category, room: b.room, hint: b.hint,
        params: b.params.map((p) => ({ key: p.key, label: p.label, min: p.min, max: p.max, default: p.def, ...(p.options ? { options: p.options } : {}) })),
        presets: (b.presets ?? []).map((x) => ({ name: x.name, params: x.params }))
      }))
      return { text: list.map((b) => `${b.id}: ${b.label} [${b.room ?? ''}] (${b.params.map((p) => p.key).join(', ')})${b.presets.length ? ` · cỡ có sẵn: ${b.presets.map((x) => x.name).join('; ')}` : ''}`).join('\n'), data: { blocks: list } }
    }
  },
  {
    id: 'place_block', hints: HINT_ADD, order: 14,
    description: 'Đặt một block thư viện vào mô hình theo thông số hoặc theo tên cỡ có sẵn preset (xem list_blocks); params ghi đè lên preset. Mỗi tấm là một nhóm đã có vai trò và vật liệu thật, nên dùng được ngay cho bảng thống kê vật liệu, đổ màu và bản vẽ. at là góc trái phía sau (mm), mặt trước hướng về -Y; rotation là độ quanh trục đứng.',
    inputSchema: {
      type: 'object', required: ['block'],
      properties: {
        block: { type: 'string', enum: blockList().map((b) => b.id) },
        preset: { type: 'string' },
        params: { type: 'object', additionalProperties: { type: 'number' } },
        at: POINT, rotation: { type: 'number' }, name: { type: 'string' }
      }
    },
    run: ({ model: m }, a) => {
      const raw = (a['params'] ?? {}) as Record<string, unknown>
      if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('params phải là đối tượng {tên: số}')
      const def = blockDef(String(a['block']))
      const pre = def && typeof a['preset'] === 'string' ? blockPreset(def, a['preset']) : null
      if (def && typeof a['preset'] === 'string' && !pre) throw new Error(`Block ${def.id} không có cỡ "${a['preset']}" (có: ${(def.presets ?? []).map((x) => x.name).join('; ')})`)
      const params = pre ? { ...pre, ...raw } : raw
      const at = a['at'] === undefined ? [0, 0, 0] : a['at']
      if (!Array.isArray(at) || at.length !== 3 || !at.every(isNum)) throw new Error('at phải là [x, y, z] (mm)')
      const r = buildProduct(m, String(a['block']), params, at as Vec3, isNum(a['rotation']) ? a['rotation'] : 0, optStr(a['name'], 60))
      const issues = productIssues(String(a['block']), r.params)
      return { model: r.model, text: `Đã đặt block ${String(a['block'])} (${r.groupIds.length} tấm), khung ${r.size.w} × ${r.size.d} × ${r.size.h} mm${issues.length ? `. Lưu ý: ${issues.map((i) => i.message).join(' ')}` : ''}`, data: { group_ids: r.groupIds, product_id: r.productId, params: r.params, size: r.size, issues } }
    }
  },
  {
    id: 'list_products', hints: HINT_READ, access: 'read', order: 15,
    description: 'Liệt kê các sản phẩm dựng theo thông số trong mô hình (tủ, kệ, giường, bàn, ghế, sofa): id, loại, thông số, khung bao và cảnh báo kích thước chưa chuẩn kèm gợi ý sửa.',
    inputSchema: { type: 'object', properties: {} },
    run: ({ model: m }) => {
      const items = productList(m).map((p) => productSummary(m, p.id)!).map((s) => ({ id: s.product.id, name: s.product.name, type: s.label, block: s.product.block, params: s.product.params, size: s.size, issues: s.issues }))
      return { text: items.length ? items.map((i) => `${i.id} ${i.name} (${i.type}) ${i.size.w} × ${i.size.d} × ${i.size.h} mm${i.issues.length ? `, ${i.issues.length} lưu ý` : ''}`).join('\n') : 'Mô hình chưa có sản phẩm dựng theo thông số.', data: { products: items } }
    }
  },
  {
    id: 'set_product_params', hints: HINT_REPLACE, order: 16,
    description: 'Sửa thông số một sản phẩm (vd {width: 1600, doors: 3}) rồi dựng lại tại chỗ, giữ màu và vật liệu đã đổ. fix_standard = true để áp mọi gợi ý sửa theo kích thước chuẩn. Xem list_products để lấy id và tên thông số.',
    inputSchema: {
      type: 'object', required: ['product_id'],
      properties: { product_id: { type: 'string' }, params: { type: 'object', additionalProperties: { type: 'number' } }, fix_standard: { type: 'boolean' }, name: { type: 'string' } }
    },
    run: ({ model: m }, a) => {
      const id = String(a['product_id'])
      const p = m.products?.[id]
      if (!p) throw new Error(`Không có sản phẩm "${id}" (xem list_products)`)
      const raw = (a['params'] ?? {}) as Record<string, unknown>
      if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('params phải là đối tượng {tên: số}')
      const patch: Record<string, unknown> = { ...raw }
      if (a['fix_standard'] === true) Object.assign(patch, issuesFix(productIssues(p.block, { ...p.params, ...(raw as Record<string, number>) })))
      const r = updateProduct(m, id, patch, optStr(a['name'], 60))
      const issues = productIssues(p.block, r.params)
      return { model: r.model, text: `Đã dựng lại ${r.model.products![id]!.name}: ${r.size.w} × ${r.size.d} × ${r.size.h} mm${issues.length ? `. Còn lưu ý: ${issues.map((i) => i.message).join(' ')}` : ''}`, data: { group_ids: r.groupIds, params: r.params, size: r.size, issues } }
    }
  },
  {
    id: 'list_product_types', hints: HINT_READ, access: 'read', order: 17,
    description: 'Luồng "Tạo sản phẩm" cho người không chuyên: các loại sản phẩm theo phòng, cỡ có sẵn của từng loại (tên preset), loại nào chia được mặt trước (khoang treo, đợt, ngăn kéo, hộc mở, cánh kính) và mẫu chia sẵn, phương án màu phối sẵn.',
    inputSchema: { type: 'object', properties: {} },
    run: () => {
      const types = PRODUCT_TYPES.map((t) => ({ ...t, presets: (blockDef(t.block)?.presets ?? []).map((p) => ({ name: p.name, params: p.params })), front: hasFront(t.block), front_presets: (FRONT_PRESETS[t.block] ?? []).map((p) => ({ id: p.id, label: p.label })), schemes: paintSchemes(t.block).map((x) => x.name) }))
      return { text: types.map((t) => `${t.block} ${t.label} (${t.room}): cỡ ${t.presets.map((p) => p.name).join('; ')}${t.front ? `; chia mặt trước: ${t.front_presets.map((p) => p.id).join(', ')}` : ''}`).join('\n'), data: { types, zone_kinds: ZONE_KINDS.map((k) => ({ id: k.id, label: k.label, hint: k.hint })) } }
    }
  },
  {
    id: 'room_from_photo', hints: HINT_ADD, order: 19,
    description: 'Dựng nhiều món cùng lúc từ ảnh cả phòng người dùng gửi. Nhìn ảnh, liệt kê từng món nội thất có trong list_product_types: block, box [x, y, rộng, cao] theo tỉ lệ 0..1 của ảnh (gốc trên trái), wall (true sát tường, false giữa phòng), width (mm, ghi measured: true nếu người dùng cho số đo thật), doors/drawers/shelves, colors theo bộ phận (#rrggbb). Một số đo thật suy ra tỉ lệ cho các món sát tường khác. Món sát tường xếp thành hàng theo thứ tự trái → phải, món giữa phòng đặt phía trước, món treo (tủ bếp trên, kệ treo) đặt lên cao. Mô hình trống thì có thêm sàn và tường; đã có món thì đặt sang bên phải.',
    inputSchema: {
      type: 'object', required: ['items'],
      properties: {
        items: { type: 'array', items: { type: 'object', required: ['block', 'box'], properties: { block: { type: 'string', enum: PRODUCT_TYPES.map((t) => t.block) }, name: { type: 'string' }, box: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 }, wall: { type: 'boolean' }, width: { type: 'number' }, measured: { type: 'boolean' }, doors: { type: 'number' }, drawers: { type: 'number' }, shelves: { type: 'number' }, colors: { type: 'object', additionalProperties: { type: 'string' } } } } },
        wall_width: { type: 'number', description: 'Bề rộng thật cả khung ảnh ở mặt tường (mm), nếu biết' },
        image_aspect: { type: 'number', description: 'Tỉ lệ rộng/cao của ảnh, mặc định 4/3' }
      }
    },
    run: ({ model: m }, a) => {
      if (!Array.isArray(a['items']) || !a['items'].length) throw new Error('items cần ít nhất một món {block, box}')
      const aspect = isNum(a['image_aspect']) && a['image_aspect'] > 0.2 && a['image_aspect'] < 5 ? a['image_aspect'] : 4 / 3
      const image = { w: 1000, h: Math.round(1000 / aspect) }
      const raw = a['items'] as Record<string, unknown>[]
      // Đọc từng món một để giữ đúng cờ measured (số đo thật) của món đó
      const items = raw.flatMap((x) => {
        const it = parseRoomGuess(JSON.stringify({ items: [x] }), image)[0]
        if (it && x['measured'] === true && it.guessWidth) { it.width = it.guessWidth; delete it.guessWidth }
        return it ? [it] : []
      })
      if (!items.length) throw new Error('Không đọc được món nào: block phải có trong list_product_types, box là [x, y, rộng, cao] tỉ lệ 0..1')
      const r = roomFromPhoto(items, { image, ...(isNum(a['wall_width']) && a['wall_width'] > 0 ? { wallWidth: a['wall_width'] } : {}), base: m })
      const lines = r.placed.map((p) => `${p.name} (${p.productId}): ${p.size.w}×${p.size.d}×${p.size.h} mm, ${p.wall ? 'sát tường' : 'giữa phòng'}, cỡ theo ${p.source}`)
      return {
        model: r.model,
        text: [`Đã dựng ${r.placed.length} món${r.mmPerPx ? ` (tỉ lệ ${r.mmPerPx} mm/điểm ảnh)` : ''}:`, ...lines, ...r.notes].join('\n'),
        data: { placed: r.placed, room: r.room, notes: r.notes, ...(r.mmPerPx ? { mm_per_px: r.mmPerPx } : {}) }
      }
    }
  },
  {
    id: 'create_product', hints: HINT_ADD, order: 18,
    description: 'Tạo một sản phẩm nội thất hoàn chỉnh theo luồng 5 bước: loại (block) → cỡ có sẵn (preset, tên như trong list_product_types) hoặc thông số → cách chia mặt trước (front, hoặc front_preset) → vật liệu theo bộ phận (paints, hoặc scheme là tên phương án phối sẵn, hoặc colors là màu #rrggbb nhìn thấy trên ảnh). Người dùng gửi ảnh một món: nhận ra loại, ước kích thước (mm), đếm số cánh, ngăn kéo, rồi gọi lệnh này với colors lấy từ ảnh. Trả về id sản phẩm, khung bao, lưu ý kích thước và giá tham khảo. Xem list_product_types.',
    inputSchema: {
      type: 'object', required: ['block'],
      properties: {
        block: { type: 'string', enum: PRODUCT_TYPES.map((t) => t.block) }, preset: { type: 'string' },
        params: { type: 'object', additionalProperties: { type: 'number' } }, front: FRONT_SCHEMA, front_preset: { type: 'string' },
        paints: PAINTS_SCHEMA, colors: COLORS_SCHEMA, scheme: { type: 'string' }, name: { type: 'string' }, at: POINT, rotation: { type: 'number' }
      }
    },
    run: ({ model: m }, a) => {
      const block = String(a['block'])
      const raw = (a['params'] ?? {}) as Record<string, unknown>
      if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('params phải là đối tượng {tên: số}')
      const params = { ...presetParams(block, optStr(a['preset'], 40)), ...Object.fromEntries(Object.entries(raw).filter(([, v]) => isNum(v))) } as Record<string, number>
      let front = a['front'] !== undefined ? asFront(a['front']) : undefined
      if (a['front'] !== undefined && !front) throw new Error('front không hợp lệ: cần {columns: [{w, zones: [{kind, h, n}]}]}')
      const fp = optStr(a['front_preset'], 40)
      if (fp) {
        const pre = FRONT_PRESETS[block]?.find((x) => x.id === fp)
        if (!pre) throw new Error(`Không có mẫu chia "${fp}" cho ${block}. Có: ${(FRONT_PRESETS[block] ?? []).map((x) => x.id).join(', ') || 'không có'}`)
        front = pre.make(params)
      }
      if (!front && hasFront(block)) front = defaultFront(block, params)
      const at = a['at'] === undefined ? [0, 0, 0] : a['at']
      if (!Array.isArray(at) || at.length !== 3 || !at.every(isNum)) throw new Error('at phải là [x, y, z] (mm)')
      const r = buildProduct(m, block, { ...params, ...(front ? { front } : {}) }, at as Vec3, isNum(a['rotation']) ? a['rotation'] : 0, optStr(a['name'], 60))
      let paints: Record<string, string | Material3> = {}
      const picks: Record<string, ColorPick> = {}
      const sc = optStr(a['scheme'], 60)
      if (sc) {
        const found = paintSchemes(block).find((x) => x.name.toLowerCase() === sc.toLowerCase())
        if (!found) throw new Error(`Không có phương án "${sc}". Có: ${paintSchemes(block).map((x) => x.name).join(', ')}`)
        paints = { ...found.paints }
      }
      const pr = a['paints']
      if (pr !== undefined) {
        if (!pr || typeof pr !== 'object' || Array.isArray(pr)) throw new Error('paints phải là {vai trò: id vật liệu}')
        for (const [role, id] of Object.entries(pr as Record<string, unknown>)) {
          if (typeof id !== 'string' || !MATERIAL_LIBRARY.some((x) => x.id === id)) throw new Error(`Vật liệu "${String(id)}" không có trong thư viện (xem list_materials)`)
          paints[role] = id
        }
      }
      const co = a['colors']
      if (co !== undefined) {
        if (!co || typeof co !== 'object' || Array.isArray(co)) throw new Error('colors phải là {vai trò: "#rrggbb"}')
        for (const [role, hex] of Object.entries(co as Record<string, unknown>)) {
          const code = typeof hex === 'string' && !HEX.test(hex) ? findColorCode(hex) : undefined
          if (code) { paints[role] = colorCodeMaterial(code); continue }
          if (typeof hex !== 'string' || !HEX.test(hex)) throw new Error(`Màu "${String(hex)}" của ${role} phải dạng #rrggbb hoặc mã màu như RAL 9010 (xem find_color_code)`)
          picks[role] = materialForColor(hex, { role })
          paints[role] = picks[role].material
        }
      }
      const model = applyPaints(r.model, r.groupIds, paints)
      const colorText = Object.entries(picks).map(([role, p]) => `${role}: ${p.note}`).join('; ')
      const issues = productIssues(block, r.params, r.front)
      const q = quoteModel(model, undefined, r.groupIds)
      return {
        model,
        text: `Đã tạo ${model.products![r.productId]!.name} ${r.size.w} × ${r.size.d} × ${r.size.h} mm (${r.groupIds.length} chi tiết)${r.front ? `. ${frontText(r.front)}` : ''}. Giá tham khảo ${vnd(q.total)}${colorText ? `. Màu từ ảnh: ${colorText}` : ''}${issues.length ? `. Lưu ý: ${issues.map((i) => i.message).join(' ')}` : ''}`,
        data: { product_id: r.productId, group_ids: r.groupIds, params: r.params, size: r.size, front: r.front ?? null, issues, quote_total: q.total, parts: paintRoles(model, r.groupIds).map((x) => ({ role: x.role, label: x.label, material: x.material })), ...(Object.keys(picks).length ? { colors: Object.fromEntries(Object.entries(picks).map(([role, p]) => [role, { material: p.material.id, name: p.material.name, exact: p.exact, delta_e: p.match?.dE ?? null }])) } : {}) }
      }
    }
  },
  {
    id: 'match_color', hints: HINT_READ, access: 'read', order: 18.5,
    description: `Khớp màu #rrggbb (lấy từ ảnh) với mã vật liệu trong thư viện theo ΔE (CIE76): dưới ${MATCH_DE} coi là cùng màu, dùng luôn mã đó; dưới 2.3 mắt thường khó phân biệt. role (canh, than, mat-ban...) để ưu tiên vật liệu hợp bộ phận.`,
    inputSchema: { type: 'object', required: ['colors'], properties: { colors: { type: 'array', items: { type: 'string' }, description: 'Các màu #rrggbb' }, role: { type: 'string' } } },
    run: (_ctx, a) => {
      const list = Array.isArray(a['colors']) ? (a['colors'] as unknown[]).filter((c): c is string => typeof c === 'string' && HEX.test(c)).slice(0, 12) : []
      if (!list.length) throw new Error('Cần colors là danh sách màu #rrggbb')
      const role = optStr(a['role'], 30)
      const rows = list.map((hex) => ({ hex, matches: matchMaterials(hex, { ...(role ? { role } : {}), limit: 3 }).map((x) => ({ id: x.material.id, name: x.material.name, delta_e: x.dE, ...(x.code ? { code: x.code } : {}) })) }))
      return { text: rows.map((r) => `${r.hex}: ${r.matches.map((x) => `${x.name} (${x.id}) ΔE ${x.delta_e}`).join('; ')}`).join('\n'), data: { threshold: MATCH_DE, colors: rows } }
    }
  },
  {
    id: 'find_color_code', hints: HINT_READ, access: 'read', order: 18.6,
    description: 'Tra kho mã màu thật (RAL Classic 215 màu, RAL Design 1822 màu): query là mã hoặc tên ("9010", "RAL 7016", "trắng", "xám", "pure white"), hoặc hex "#rrggbb" để tìm mã gần nhất theo ΔE. Dùng mã trả về trong colors của create_product (vd {"canh": "RAL 9010"}).',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, hex: { type: 'string' }, limit: { type: 'number' } } },
    run: (_ctx, a) => {
      const limit = isNum(a['limit']) ? Math.max(1, Math.min(30, Math.round(a['limit']))) : 8
      const hex = optStr(a['hex'], 7)
      const q = optStr(a['query'], 60)
      if (!hex && !q) throw new Error('Cần query (mã hoặc tên màu) hoặc hex')
      if (hex && !HEX.test(hex)) throw new Error('hex phải dạng #rrggbb')
      const rows = hex ? nearestColorCodes(hex, builtinCodes(), limit) : searchColorCodes(q!, builtinCodes(), limit).map((c) => ({ ...c, dE: undefined as number | undefined }))
      if (!rows.length) throw new Error(`Không thấy mã nào khớp "${q}"`)
      return { text: rows.map((c) => `${codeLabel(c)} ${c.name} ${c.hex}${c.dE !== undefined ? ` ΔE ${c.dE}` : ''}`).join('\n'), data: { codes: rows.map((c) => ({ code: codeLabel(c), name: c.name, hex: c.hex, ...(c.group ? { group: c.group } : {}), ...(c.dE !== undefined ? { delta_e: c.dE } : {}) })) } }
    }
  },
  {
    id: 'set_product_front', hints: HINT_REPLACE, order: 19,
    description: 'Chia lại mặt trước một sản phẩm tủ, kệ (front hoặc front_preset; front = null để bỏ cách chia, quay về số cánh), dựng lại tại chỗ, giữ màu đã đổ.',
    inputSchema: { type: 'object', required: ['product_id'], properties: { product_id: { type: 'string' }, front: { ...FRONT_SCHEMA, type: ['object', 'null'] }, front_preset: { type: 'string' } } },
    run: ({ model: m }, a) => {
      const id = String(a['product_id'])
      const p = m.products?.[id]
      if (!p) throw new Error(`Không có sản phẩm "${id}" (xem list_products)`)
      if (!hasFront(p.block)) throw new Error(`${p.name} không chia mặt trước được (chỉ tủ áo, kệ sách, tủ ngăn kéo, tủ bếp, kệ tivi)`)
      const fp = optStr(a['front_preset'], 40)
      let front: unknown = a['front']
      if (fp) {
        const pre = FRONT_PRESETS[p.block]?.find((x) => x.id === fp)
        if (!pre) throw new Error(`Không có mẫu chia "${fp}". Có: ${(FRONT_PRESETS[p.block] ?? []).map((x) => x.id).join(', ')}`)
        front = pre.make(p.params)
      }
      if (front === undefined) throw new Error('Cần front hoặc front_preset')
      const r = updateProduct(m, id, { front })
      const issues = productIssues(p.block, r.params, r.front)
      return { model: r.model, text: `Đã chia lại ${r.model.products![id]!.name}${r.front ? `: ${frontText(r.front)}` : ' theo số cánh'}${issues.length ? `. Lưu ý: ${issues.map((i) => i.message).join(' ')}` : ''}`, data: { group_ids: r.groupIds, front: r.front ?? null, issues } }
    }
  },
  {
    id: 'quote_product', hints: HINT_READ, access: 'read', order: 20,
    description: 'Giá tham khảo của một sản phẩm (hoặc cả mô hình khi bỏ trống product_id): vật tư theo m² tấm, số cái, mét dài, bản lề, ray ngăn kéo, công làm và lắp đặt. Đơn giá mặc định phổ biến; người dùng sửa đơn giá ở màn Tạo sản phẩm.',
    inputSchema: { type: 'object', properties: { product_id: { type: 'string' } } },
    run: ({ model: m }, a) => {
      const id = optStr(a['product_id'], 40)
      if (id && !m.products?.[id]) throw new Error(`Không có sản phẩm "${id}" (xem list_products)`)
      const q = quoteModel(m, undefined, id ? productGroups(m, id) : undefined)
      if (!q.lines.length) throw new Error('Chưa có gì để báo giá')
      return { text: `${q.lines.map((l) => `${l.label}: ${l.qty} ${l.unit} × ${vnd(l.price)} = ${vnd(l.amount)}`).join('\n')}\nCông ${q.laborPct}%: ${vnd(q.labor)}\nTổng: ${vnd(q.total)} (tham khảo)`, data: { ...q } }
    }
  }
]

export { blockParams }
