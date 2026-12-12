/**
 * Lệnh quản lý của Trợ lý chạy ở giao diện: dự án, tài liệu, plugin, màn hình, bản vẽ phòng, gợi ý mẫu.
 * (Lệnh dựng hình và skill chạy qua tiến trình chính, cùng đường với cổng MCP.)
 */
import { autoLayout } from '@core/autolayout'
import { buildBom } from '@core/bom'
import { emptyDoc } from '@core/commands'
import { findIssues } from '@core/geometry'
import { exporters } from '@core/extensions'
import { aiTools } from '@core/aiTools'
import { BASE_WEIGHTS, rankWithModel } from '@core/ranker'
import { parseRequirement, type PickStats } from '@core/suggest'
import { fold, SCREENS } from '@core/assistant'
import type { Sample, SdrawDoc } from '@core/types'
import type { ProjectRec } from '../preload/api'
import type { Action, View } from './store'
import { roomsOf } from './Projects'
import { registerBuiltinExporters } from './exporters'
import { sendToModel3d } from './model3dInbox'
import { sendToWizard } from './wizardInbox'
import { parseProductRequest } from '@core/productIntent'
import { productType, presetParams, type PaintMap } from '@core/productTypes'
import { blockDef, blockParams } from '@core/blocks'
import { materialForColor } from '@core/imageProduct'
import { MATERIAL_LIBRARY } from '@core/materials'
import { requirementChips } from './chatParts'

export interface AppSnapshot {
  view: View
  doc: SdrawDoc
  path: string | null
  link: { projectId: string; roomId: string } | null
  dirty: boolean
  catalog: Sample[]
  stats: PickStats
  online: boolean
}

export interface AssistantHost {
  snapshot(): AppSnapshot
  dispatch(a: Action): void
  addSample(s: Sample): void
  pick(s: Sample): void
}

export interface ToolRun { text: string; isError?: boolean; image?: string }

const TEMPLATES: Record<string, { name: string; w: number; d: number }> = {
  empty: { name: 'Phòng trống', w: 5000, d: 4000 }, living: { name: 'Phòng khách', w: 5500, d: 4500 },
  bed: { name: 'Phòng ngủ', w: 4000, d: 4000 }, dining: { name: 'Bếp và phòng ăn', w: 5000, d: 3500 }
}
const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const str = (a: Record<string, unknown>, k: string) => (typeof a[k] === 'string' ? (a[k] as string).trim() : '')
const num = (a: Record<string, unknown>, k: string) => (typeof a[k] === 'number' && Number.isFinite(a[k]) ? (a[k] as number) : undefined)
const ok = (v: unknown, lead = ''): ToolRun => ({ text: `${lead}${lead ? '\n' : ''}${typeof v === 'string' ? v : JSON.stringify(v)}` })
const fail = (text: string): ToolRun => ({ text, isError: true })

async function findProject(a: Record<string, unknown>): Promise<ProjectRec | string> {
  const list = await window.sdraw.listProjects()
  const id = str(a, 'id')
  if (id) return list.find((p) => p.id === id) ?? `Không có dự án id "${id}"`
  const q = fold(str(a, 'query'))
  if (!q) return 'Cần id hoặc tên dự án (xem list_projects)'
  const hits = list.filter((p) => fold(p.name).includes(q) || fold(p.customer).includes(q))
  if (hits.length === 1) return hits[0]!
  const exact = hits.find((p) => fold(p.name) === q)
  if (exact) return exact
  return hits.length ? `Có ${hits.length} dự án khớp "${str(a, 'query')}": ${hits.slice(0, 8).map((p) => `${p.name} (id ${p.id})`).join('; ')}. Hỏi người dùng chọn một.` : `Không thấy dự án nào khớp "${str(a, 'query')}"`
}

export async function runAppTool(name: string, a: Record<string, unknown>, host: AssistantHost): Promise<ToolRun> {
  const s = host.snapshot()
  const go = (view: View) => host.dispatch({ type: 'view', view })
  switch (name) {
    case 'app_status': {
      const projects = await window.sdraw.listProjects()
      return ok({
        screen: SCREENS[s.view] ?? s.view, room: { name: s.doc.name, width_mm: s.doc.room.widthMm, depth_mm: s.doc.room.depthMm, items: s.doc.items.length, file: s.path },
        project: s.link ? projects.find((p) => p.id === s.link!.projectId)?.name ?? null : null, unsaved: s.dirty, samples: s.catalog.length, projects: projects.length, socin: s.online ? 'đã đăng nhập' : 'ngoại tuyến'
      })
    }
    case 'open_screen': {
      const screen = str(a, 'screen')
      if (!(screen in SCREENS)) return fail(`screen phải là: ${Object.keys(SCREENS).join(', ')}`)
      go((screen === 'assistant' ? 'chat' : screen) as View)
      return ok(`Đã mở màn ${SCREENS[screen]}`)
    }
    case 'start_product': {
      const text = str(a, 'text')
      let block = str(a, 'block')
      let params: Record<string, number> = {}
      let paints: PaintMap = {}
      let said: string[] = []
      if (text) {
        const r = parseProductRequest(text)
        if (!r && !block) return fail(`Chưa nhận ra loại sản phẩm trong "${text}". Ghi rõ loại (tủ áo, kệ sách, giường, sofa, tủ bếp dưới...) hoặc truyền block (xem list_product_types).`)
        if (r && (!block || block === r.block)) { block = r.block; params = r.params; paints = r.paints; said = r.understood }
      }
      const def = blockDef(block)
      if (!def || !productType(block)) return fail(`Không có loại sản phẩm "${block}" (xem list_product_types)`)
      try { if (str(a, 'preset') || !Object.keys(params).length) params = { ...presetParams(block, str(a, 'preset') || undefined), ...params } } catch (e) { return fail((e as Error).message) }
      const extra = a['params'] && typeof a['params'] === 'object' ? Object.fromEntries(Object.entries(a['params'] as Record<string, unknown>).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) as Record<string, number> : {}
      params = blockParams(def, { ...params, ...extra })
      if (a['paints'] && typeof a['paints'] === 'object') for (const [role, m] of Object.entries(a['paints'] as Record<string, unknown>)) if (typeof m === 'string' && MATERIAL_LIBRARY.some((x) => x.id === m)) paints[role] = m
      if (a['colors'] && typeof a['colors'] === 'object') for (const [role, hex] of Object.entries(a['colors'] as Record<string, unknown>)) if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) paints[role] = materialForColor(hex, { role }).material
      const name = str(a, 'name') || undefined
      const step = num(a, 'step')
      sendToWizard({ block, params, paints, ...(name ? { name } : {}), ...(step && step >= 1 && step <= 5 ? { step: Math.round(step) } : {}) })
      go('product')
      const dims = ['width', 'depth', 'height', 'length'].filter((k) => params[k] !== undefined).map((k) => params[k]).join(' × ')
      return ok(`Đã mở Tạo sản phẩm: ${said.length ? said.join(', ') : productType(block)!.label} (${dims} mm). Người dùng sửa tiếp ở màn này.`)
    }
    case 'list_projects': {
      const q = fold(str(a, 'query'))
      const list = (await window.sdraw.listProjects()).filter((p) => !q || fold(p.name).includes(q) || fold(p.customer).includes(q))
      return ok({ count: list.length, projects: list.sort((x, y) => y.updatedAt - x.updatedAt).slice(0, 50).map((p) => ({ id: p.id, name: p.name, customer: p.customer || undefined, rooms: roomsOf(p).map((r) => r.doc.name), updated: new Date(p.updatedAt).toLocaleString('vi-VN'), open: s.link?.projectId === p.id })) })
    }
    case 'open_project': {
      const p = await findProject(a)
      if (typeof p === 'string') return fail(p)
      const rooms = roomsOf(p)
      const rq = fold(str(a, 'room'))
      const room = rq ? rooms.find((r) => r.id === str(a, 'room') || fold(r.doc.name).includes(rq)) : rooms[0]
      if (!room) return fail(`Dự án "${p.name}" không có phòng "${str(a, 'room')}". Các phòng: ${rooms.map((r) => r.doc.name).join(', ')}`)
      host.dispatch({ type: 'openRoom', doc: room.doc, projectId: p.id, roomId: room.id })
      go('layout')
      return ok(`Đã mở dự án "${p.name}", phòng "${room.doc.name}" (${room.doc.items.length} món)${rooms.length > 1 ? `. Dự án có ${rooms.length} phòng: ${rooms.map((r) => r.doc.name).join(', ')}` : ''}`)
    }
    case 'create_project': {
      const t = TEMPLATES[str(a, 'template')] ?? TEMPLATES['empty']!
      const nm = str(a, 'name') || t.name
      const doc = emptyDoc(nm, num(a, 'width_mm') ?? t.w, num(a, 'depth_mm') ?? t.d)
      const id = newId()
      await window.sdraw.saveProject({ id, name: nm, customer: str(a, 'customer'), updatedAt: Date.now(), doc })
      host.dispatch({ type: 'openRoom', doc, projectId: id, roomId: 'main' })
      return ok({ id, name: nm, room_mm: [doc.room.widthMm, doc.room.depthMm] }, `Đã tạo và mở dự án "${nm}"`)
    }
    case 'save_to_project': {
      const list = await window.sdraw.listProjects()
      const linked = s.link ? list.find((p) => p.id === s.link!.projectId) : undefined
      if (linked) {
        const rooms = roomsOf(linked).map((r) => (r.id === s.link!.roomId ? { ...r, doc: s.doc } : r))
        await window.sdraw.saveProject({ ...linked, updatedAt: Date.now(), doc: rooms[0]!.doc, ...(linked.rooms ? { rooms } : {}) })
        return ok(`Đã lưu phòng "${s.doc.name}" vào dự án "${linked.name}"`)
      }
      const id = newId()
      await window.sdraw.saveProject({ id, name: s.doc.name, customer: str(a, 'customer'), updatedAt: Date.now(), doc: s.doc })
      host.dispatch({ type: 'openRoom', doc: s.doc, projectId: id, roomId: 'main' })
      return ok(`Bản vẽ chưa thuộc dự án nào: đã lưu thành dự án mới "${s.doc.name}" (id ${id})`)
    }
    case 'rename_project': {
      const p = await findProject(a)
      if (typeof p === 'string') return fail(p)
      await window.sdraw.saveProject({ ...p, ...(str(a, 'name') ? { name: str(a, 'name') } : {}), ...(typeof a['customer'] === 'string' ? { customer: str(a, 'customer') } : {}), updatedAt: Date.now() })
      return ok(`Đã cập nhật dự án "${str(a, 'name') || p.name}"`)
    }
    case 'delete_project': {
      const p = await findProject(a)
      if (typeof p === 'string') return fail(p)
      await window.sdraw.deleteProject(p.id)
      return ok(`Đã xoá dự án "${p.name}"`)
    }
    case 'list_documents': {
      const docs = await window.sdraw.docsList(str(a, 'kind') || undefined, str(a, 'query') || undefined)
      return ok({ count: docs.length, folder: 'Tài liệu/S Draw', documents: docs.slice(0, 60).map((d) => ({ name: d.name, kind: d.kind, path: d.path, size_kb: Math.round(d.size / 1024), modified: new Date(d.modified).toLocaleString('vi-VN'), ...(d.recent ? { recent: true } : {}) })) })
    }
    case 'open_document': {
      const r = await window.sdraw.docsOpen(str(a, 'path'), a['reveal'] === true)
      if (r.kind === 'drawing') { host.dispatch({ type: 'loadDoc', doc: r.doc, path: r.path }); go('layout'); return ok(`Đã mở bản vẽ "${r.doc.name}" trong Bố cục phòng`) }
      if (r.kind === 'sketch') { host.dispatch({ type: 'sketchLoad', doc: r.doc, path: r.path }); go('sketch'); return ok(`Đã mở phác thảo "${r.doc.name}"`) }
      if (r.kind === 'model') {
        sendToModel3d({ kind: 'sdraw3d', name: r.name, data: new TextEncoder().encode(JSON.stringify({ format: 'sdraw3d', name: r.name, model: r.model })) })
        go('model3d')
        return ok(`Đã mở mô hình "${r.name}" trong Dựng 3D`)
      }
      return ok(r.kind === 'shown' ? `Đã hiện file trong thư mục: ${r.path}` : `Đã mở bằng ứng dụng mặc định: ${r.path}`)
    }
    case 'list_plugins': {
      registerBuiltinExporters()
      const [tools, gen, gw, skills] = await Promise.all([
        window.sdraw.toolsStatus().catch(() => null), window.sdraw.gen3dStatus().catch(() => null),
        window.sdraw.aiStatus().catch(() => null), window.sdraw.listSkills().catch(() => [])
      ])
      const cmds = aiTools.list()
      return ok({
        exporters: exporters.list().map((e) => ({ id: e.id, name: e.label, tier: e.tier ?? 'core' })),
        ai_command_packs: [...new Set(cmds.map((c) => c.tier ?? 'core'))].map((t) => ({ tier: t, commands: cmds.filter((c) => (c.tier ?? 'core') === t).length })),
        helper_tools: tools?.tools.map((t) => ({ id: t.id, name: t.name, installed: t.ok, service: t.service, note: t.note || undefined })) ?? 'không đọc được',
        gen3d_services: gen?.providers.map((p) => ({ id: p.id, has_key: p.hasKey })) ?? [],
        mcp_gateway: gw ? { enabled: gw.enabled, running: gw.running, mode: gw.mode } : null,
        skills: { total: skills.length, mine: skills.filter((x) => !x.builtin).length },
        sketchup_plugin: 'Có plugin SketchUp đi kèm (xem docs/SKETCHUP-PLUGIN.md)'
      })
    }
    case 'set_mcp_gateway': {
      let st = await window.sdraw.aiSetEnabled(a['enabled'] === true)
      const mode = str(a, 'mode')
      if (mode === 'read' || mode === 'edit' || mode === 'full') st = await window.sdraw.aiSetMode(mode)
      return ok(st.enabled ? `Cổng MCP đang ${st.running ? `mở ở ${st.url}` : `bật nhưng chưa mở được${st.error ? `: ${st.error}` : ''}`}, mức ${st.mode}` : 'Đã tắt cổng MCP')
    }
    case 'room_info': {
      const bom = buildBom(s.doc, s.catalog)
      return ok({
        name: s.doc.name, room_mm: [s.doc.room.widthMm, s.doc.room.depthMm], doors: s.doc.doors.length,
        items: s.doc.items.map((i) => ({ id: i.id, name: i.name, size_mm: [i.w, i.d], at_mm: [Math.round(i.cx), Math.round(i.cy)], rotation: i.rotation })),
        issues: findIssues(s.doc).map((i) => i.message), total_vnd: bom.total, unpriced: bom.unpriced
      })
    }
    case 'suggest_samples': {
      const req = parseRequirement(str(a, 'text'))
      const res = rankWithModel(s.catalog, req, BASE_WEIGHTS, s.stats, Math.min(12, Math.max(1, num(a, 'limit') ?? 6)))
      return ok({ understood: requirementChips(req), samples: res.map((r) => ({ id: r.sample.id, name: r.sample.name, category: r.sample.category, size_mm: [r.sample.w, r.sample.d, r.sample.h], price_vnd: r.sample.listPrice ?? null, reasons: r.reasons })) }, res.length ? '' : 'Không có mẫu đúng loại trong kho riêng.')
    }
    case 'add_sample_to_room': {
      const smp = s.catalog.find((x) => x.id === str(a, 'sample_id'))
      if (!smp) return fail('Không có mẫu này trong kho (lấy sample_id từ suggest_samples)')
      host.pick(smp); host.addSample(smp)
      return ok(`Đã đưa "${smp.name}" vào bản vẽ phòng "${s.doc.name}"`)
    }
    case 'auto_layout_room': {
      const ids = Array.isArray(a['sample_ids']) ? (a['sample_ids'] as unknown[]).map(String) : []
      const picks = ids.map((id) => s.catalog.find((x) => x.id === id)).filter((x): x is Sample => !!x)
      if (!picks.length) return fail('Không có mẫu hợp lệ trong sample_ids')
      picks.forEach((p) => host.pick(p))
      const r = autoLayout(s.doc, picks)
      host.dispatch({ type: 'edit', doc: r.doc })
      go('layout')
      return ok(`Đã xếp ${r.placed.length} món vào phòng${r.unplaced.length ? `. Không còn chỗ cho: ${r.unplaced.join(', ')}` : ''}`)
    }
    case 'export_room': {
      const f = str(a, 'format')
      const file = f === 'dxf' ? await window.sdraw.exportDxf(s.doc) : f === 'xlsx' ? await window.sdraw.exportXlsx(s.doc, s.catalog) : f === 'sketchup' ? await window.sdraw.exportSketchupJson(s.doc, s.catalog) : undefined
      if (file === undefined) return fail('format phải là dxf, xlsx hoặc sketchup')
      return file ? ok(`Đã xuất: ${file}`) : fail('Người dùng đã huỷ hộp thoại lưu')
    }
  }
  return fail(`Không có lệnh "${name}"`)
}
