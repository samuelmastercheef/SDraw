/**
 * Lệnh "hoàn thiện sản phẩm" cho cổng AI: dựng đồ nội thất theo thông số, dựng 3D từ phác thảo,
 * soạn prompt tạo hình. Thuần (không cần giao diện), đăng ký vào sổ aiTools như lệnh có sẵn.
 * File này chỉ import kiểu từ aiTools để tránh vòng import.
 */
import type { AiTool } from './aiTools'
import { HINT_ADD, HINT_READ } from './toolHints'
import { bounds, faceList, rotateFaces, type Model3, type Vec3 } from './model3d'
import { addSketchTo3d, DEFAULT_HEIGHT_MM, extrude, shapeOutline } from './sketch3d'
import { buildProduct, productIssues, sketchProduct } from './products'
import { makeShape, type Pt, type SketchDoc } from './shapes'
import { newChairSketch, newSimpleSketch, newTableSketch, type TableKind } from './furniture'
import { newSofaSketch, type SofaKind, type SofaParams } from './sofa'
import { localPrompt3d, PROMPT3D_SKILLS, type Prompt3dTarget } from './prompt3d'

/** Loại đồ dựng được theo thông số, và tham số (mm) mỗi loại nhận. */
export const FURNITURE_KINDS: Record<string, { label: string; params: string[]; make: (p: Record<string, number>) => SketchDoc }> = {
  sofa: { label: 'Sofa thẳng', params: ['width', 'depth', 'arm', 'back', 'height', 'seats'], make: (p) => newSofaSketch('straight', p as Partial<SofaParams>) },
  sofa_l: { label: 'Sofa chữ L', params: ['width', 'depth', 'chaise', 'arm', 'back', 'height', 'seats'], make: (p) => newSofaSketch('L' as SofaKind, p as Partial<SofaParams>) },
  sofa_round: { label: 'Sofa bo tròn', params: ['width', 'depth', 'arm', 'back', 'height', 'seats'], make: (p) => newSofaSketch('round' as SofaKind, p as Partial<SofaParams>) },
  table: { label: 'Bàn chữ nhật', params: ['width', 'depth', 'height', 'leg', 'inset'], make: (p) => newTableSketch('rect' as TableKind, p) },
  table_round: { label: 'Bàn tròn', params: ['width', 'height', 'leg', 'inset'], make: (p) => newTableSketch('round', p) },
  table_oval: { label: 'Bàn elip', params: ['width', 'depth', 'height', 'leg', 'inset'], make: (p) => newTableSketch('oval', p) },
  chair: { label: 'Ghế', params: ['width', 'depth', 'height', 'seatHeight', 'back', 'leg'], make: (p) => newChairSketch(p) },
  bed: { label: 'Giường', params: ['width', 'depth', 'height', 'headboard'], make: (p) => newSimpleSketch('Giường', p) },
  bookshelf: { label: 'Kệ sách', params: ['width', 'depth', 'height', 'shelves', 'panel'], make: (p) => newSimpleSketch('Kệ sách', p) },
  wardrobe: { label: 'Tủ quần áo', params: ['width', 'depth', 'height', 'doors', 'panel'], make: (p) => newSimpleSketch('Tủ quần áo', p) }
}

const POINT = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: '[x, y, z] mm, z hướng lên' }
const PT2 = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const facesOf = (m: Model3, groups: string[]) => faceList(m).filter((f) => f.group && groups.includes(f.group)).map((f) => f.id)

function boxOfGroups(m: Model3, groups: string[]) {
  const ids = new Set(facesOf(m, groups))
  const vs = new Set([...ids].flatMap((id) => [m.faces[id]!.loop, ...(m.faces[id]!.holes ?? [])].flat()))
  const b = bounds({ ...m, faces: Object.fromEntries([...ids].map((id) => [id, m.faces[id]!])), vertices: Object.fromEntries([...vs].map((v) => [v, m.vertices[v]!])) })
  return b ? { min: b.min.map(Math.round), max: b.max.map(Math.round), size: [0, 1, 2].map((i) => Math.round(b.max[i]! - b.min[i]!)) } : null
}

/** Xoay các nhóm quanh trục đứng qua tâm khung bao của chúng. */
function rotateGroups(m: Model3, groups: string[], deg: number): Model3 {
  const b = boxOfGroups(m, groups)
  if (!b || !deg) return m
  const c: Vec3 = [(b.min[0]! + b.max[0]!) / 2, (b.min[1]! + b.max[1]!) / 2, b.min[2]!]
  return rotateFaces(m, facesOf(m, groups), c, [0, 0, 1], deg)
}

function point(v: unknown, k: string): Vec3 {
  if (!Array.isArray(v) || v.length !== 3 || !v.every(isNum)) throw new Error(`Tham số "${k}" phải là [x, y, z] (mm)`)
  return v as Vec3
}

/** Kiểm tra sơ bộ một bản phác thảo (.sdsketch) do AI gửi vào. */
function asSketch(v: unknown): SketchDoc {
  const d = v as Partial<SketchDoc> | null
  if (!d || typeof d !== 'object' || d.version !== 1 || !Array.isArray(d.shapes)) throw new Error('sketch phải là nội dung tệp .sdsketch (version 1, có shapes)')
  for (const s of d.shapes) if (!s || !Array.isArray(s.nodes) || !s.nodes.every((p) => isNum(p?.x) && isNum(p?.y))) throw new Error('Mỗi hình trong sketch cần nodes [{x, y}]')
  return { name: 'Phác thảo', category: '', kind: '', params: {}, heightMm: 0, manualEdits: true, ...d } as SketchDoc
}

interface Outline { points?: unknown; center?: unknown; radius?: unknown; radius_y?: unknown; height?: unknown; z?: unknown; smooth?: unknown; name?: unknown; color?: unknown }

/** Điểm (mm, toạ độ mô hình nhìn từ trên) của một đường bao do AI mô tả. */
export function outlinePoints(o: Outline): Pt[] {
  if (o.center !== undefined) {
    const c = o.center
    if (!Array.isArray(c) || c.length !== 2 || !c.every(isNum) || !isNum(o.radius) || o.radius <= 0) throw new Error('Hình tròn/elip cần center [x, y] và radius > 0')
    const rx = o.radius, ry = isNum(o.radius_y) && o.radius_y > 0 ? o.radius_y : rx
    const n = 32
    return Array.from({ length: n }, (_, i) => ({ x: c[0]! + rx * Math.cos((2 * Math.PI * i) / n), y: c[1]! + ry * Math.sin((2 * Math.PI * i) / n) }))
  }
  const pts = o.points
  if (!Array.isArray(pts) || pts.length < 3 || pts.length > 400) throw new Error('points cần từ 3 tới 400 điểm [x, y]')
  const nodes = pts.map((p, i) => {
    if (!Array.isArray(p) || p.length < 2 || !isNum(p[0]) || !isNum(p[1])) throw new Error(`Điểm thứ ${i + 1} phải là [x, y]`)
    return { x: p[0], y: p[1] }
  })
  return o.smooth === true ? shapeOutline(makeShape({ kind: 'path', nodes, closed: true, smooth: true })) : nodes
}

export const STUDIO_TOOLS: AiTool[] = [
  {
    id: 'add_furniture', hints: HINT_ADD, order: 15,
    description: `Dựng một món nội thất hoàn chỉnh theo thông số (mỗi bộ phận là một nhóm, như dựng từ mẫu phác thảo trong app). kind: ${Object.entries(FURNITURE_KINDS).map(([k, v]) => `${k} (${v.label}: ${v.params.join(', ')})`).join('; ')}. Bỏ trống tham số thì dùng kích thước chuẩn. at là góc trái phía sau của món (mm).`,
    inputSchema: {
      type: 'object', required: ['kind'],
      properties: {
        kind: { type: 'string', enum: Object.keys(FURNITURE_KINDS) },
        params: { type: 'object', additionalProperties: { type: 'number' }, description: 'Thông số mm (seats, shelves, doors là số lượng)' },
        at: POINT, rotation: { type: 'number', description: 'Độ quanh trục đứng' }, name: { type: 'string' }
      }
    },
    run: ({ model: m }, a) => {
      const k = FURNITURE_KINDS[String(a['kind'])]
      if (!k) throw new Error(`kind phải là một trong: ${Object.keys(FURNITURE_KINDS).join(', ')}`)
      const raw = (a['params'] ?? {}) as Record<string, unknown>
      if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('params phải là đối tượng {tên: số}')
      const params = Object.fromEntries(Object.entries(raw).filter(([key, v]) => k.params.includes(key) && isNum(v))) as Record<string, number>
      const doc = k.make(params)
      if (typeof a['name'] === 'string' && a['name'].trim()) doc.name = a['name'].trim().slice(0, 80)
      const prod = sketchProduct(doc)
      if (!prod) throw new Error('Không dựng được món này')
      const rot = isNum(a['rotation']) ? a['rotation'] : 0
      const r = buildProduct(m, prod.block, prod.params, a['at'] === undefined ? [0, 0, 0] : point(a['at'], 'at'), rot, doc.name)
      const model = r.model
      const box = boxOfGroups(model, r.groupIds)
      const issues = productIssues(prod.block, r.params)
      return { model, text: `Đã dựng ${doc.name} (${r.groupIds.length} bộ phận), khung ${box?.size.join(' × ')} mm${issues.length ? `. Lưu ý: ${issues.map((i) => i.message).join(' ')}` : ''}`, data: { group_ids: r.groupIds, product_id: r.productId, params: doc.params, box, issues } }
    }
  },
  {
    id: 'sketch_to_3d', hints: HINT_ADD, order: 16,
    description: 'Dựng 3D từ phác thảo nhìn từ trên xuống: mỗi đường bao khép kín (points [[x,y],...] hoặc center + radius cho tròn/elip) được đùn từ cao độ z lên height, thành một nhóm. smooth = true để làm mượt đường cong qua các điểm. Hoặc truyền sketch là nội dung tệp .sdsketch của S Draw. Toạ độ mm của mô hình (X phải, Y vào trong, Z lên).',
    inputSchema: {
      type: 'object',
      properties: {
        outlines: {
          type: 'array',
          items: {
            type: 'object',
            properties: { points: { type: 'array', items: PT2 }, center: PT2, radius: { type: 'number' }, radius_y: { type: 'number' }, height: { type: 'number' }, z: { type: 'number' }, smooth: { type: 'boolean' }, name: { type: 'string' }, color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' } }
          }
        },
        sketch: { type: 'object', description: 'Nội dung tệp .sdsketch (thay cho outlines)' },
        at: POINT,
        height: { type: 'number', description: `Chiều cao mặc định (mm), mặc định ${DEFAULT_HEIGHT_MM}` },
        name: { type: 'string' }
      }
    },
    run: ({ model: m }, a) => {
      const label = typeof a['name'] === 'string' && a['name'].trim() ? a['name'].trim().slice(0, 80) : 'Phác thảo'
      if (a['sketch'] !== undefined) {
        const doc = asSketch(a['sketch'])
        if (typeof a['name'] === 'string') doc.name = label
        if (isNum(a['height']) && a['height'] > 0) doc.heightMm = a['height']
        const r = addSketchTo3d(m, doc, a['at'] === undefined ? [0, 0, 0] : point(a['at'], 'at'))
        if (!r.groupIds.length) throw new Error('Bản phác thảo không có hình khép kín nào dựng được')
        return { model: r.model, text: `Đã dựng ${r.groupIds.length} nhóm từ phác thảo${r.skipped ? `, bỏ ${r.skipped} hình hỏng` : ''}`, data: { group_ids: r.groupIds, skipped: r.skipped } }
      }
      const list = a['outlines']
      if (!Array.isArray(list) || !list.length || list.length > 200) throw new Error('Cần outlines (1 tới 200 đường bao) hoặc sketch')
      const defH = isNum(a['height']) && a['height'] > 0 ? a['height'] : DEFAULT_HEIGHT_MM
      const off: Vec3 = a['at'] === undefined ? [0, 0, 0] : point(a['at'], 'at')
      let model = m
      const groupIds: string[] = []
      for (const [i, o] of (list as Outline[]).entries()) {
        const h = isNum(o.height) && o.height > 0 ? o.height : defH
        const z = isNum(o.z) ? o.z : 0
        const color = typeof o.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : '#9fb7c4'
        const pts: Vec3[] = outlinePoints(o).map((p) => [off[0] + p.x, off[1] + p.y, off[2] + z])
        try {
          const r = extrude(model, pts, h, `${label}: ${typeof o.name === 'string' && o.name ? o.name.slice(0, 60) : `Hình ${i + 1}`}`, color)
          model = r.model
          groupIds.push(r.groupId)
        } catch (e) {
          throw new Error(`Đường bao thứ ${i + 1}: ${(e as Error).message}`)
        }
      }
      return { model, text: `Đã dựng ${groupIds.length} khối từ phác thảo`, data: { group_ids: groupIds } }
    }
  },
  {
    id: 'compose_prompt3d', hints: HINT_READ, access: 'read', order: 60,
    description: 'Soạn prompt tiếng Anh chuẩn nội thất cho AI tạo hình (Tripo, Meshy, Hunyuan3D, Draw Things) từ ý tưởng tiếng Việt. skill là loại sản phẩm để thêm chi tiết và kích thước chuẩn. Dùng trước generate_3d.',
    inputSchema: {
      type: 'object', required: ['text'],
      properties: {
        text: { type: 'string', description: 'Ý tưởng, ví dụ "tủ áo gỗ sồi 3 cánh 1m8"' },
        target: { type: 'string', enum: ['model', 'image'], description: 'model: ra mô hình 3D; image: ra ảnh ý tưởng hoặc ảnh vân' },
        skill: { type: 'string', enum: PROMPT3D_SKILLS.map((k) => k.id) },
        provider: { type: 'string' }
      }
    },
    run: (_ctx, a) => {
      const text = typeof a['text'] === 'string' ? a['text'] : ''
      const target: Prompt3dTarget = a['target'] === 'image' ? 'image' : 'model'
      const r = localPrompt3d({ text, target, ...(typeof a['skill'] === 'string' ? { skill: a['skill'] } : {}), ...(typeof a['provider'] === 'string' ? { provider: a['provider'] } : {}) })
      return { text: `${r.prompt}${r.notes.length ? `\nGợi ý: ${r.notes.join(' ')}` : ''}`, data: { prompt: r.prompt, notes: r.notes } }
    }
  }
]
