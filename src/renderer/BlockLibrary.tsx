/**
 * Thẻ Thư viện ở Dựng 3D: block dựng sẵn theo thông số (tủ áo, tủ bếp, kệ, bàn, giường, cửa...) và block của người dùng.
 * Mỗi tấm của block là một thành phần có vai trò và vật liệu, nên đặt vào là có ngay bảng thống kê và đổ màu.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { bounds, emptyModel, faceList, type Model3, type Vec3 } from '@core/model3d'
import { buildProduct } from '@core/products'
import { ROOMS, blockParams, blockSize, blocksByRoom, extractBlock, insertBlockModel, matchPreset, placeBlock, presetParams, type BlockDef, type UserBlock } from '@core/blocks'
import { productIssues } from '@core/products'
import { projectSheetView } from '@core/layout2d'

type Notify = (t: string, tone?: 'ok' | 'error') => void
type Where = 'right' | 'origin' | 'selection'

const MINE = 'Của tôi'
const previews = new Map<string, string>()

/** Ảnh nét phối cảnh nhỏ của block với thông số mặc định (tính một lần). */
function blockPreview(def: BlockDef): string {
  const hit = previews.get(def.id)
  if (hit) return hit
  let svg = ''
  try {
    const m = placeBlock(emptyModel(), def.id).model
    const d = projectSheetView(m, 'iso')
    const w = d.max[0] - d.min[0] || 1, h = d.max[1] - d.min[1] || 1
    const k = 72 / Math.max(w, h)
    const ox = (80 - w * k) / 2, oy = (80 - h * k) / 2
    const X = (x: number) => (ox + (x - d.min[0]) * k).toFixed(1), Y = (y: number) => (oy + (d.max[1] - y) * k).toFixed(1)
    const path = d.segments.filter((s) => !s.hidden).map((s) => `M${X(s.a[0])} ${Y(s.a[1])}L${X(s.b[0])} ${Y(s.b[1])}`).join('')
    svg = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><path d="${path}" stroke="#1d3c45" stroke-width="0.8" fill="none" stroke-linecap="round"/></svg>`)}`
  } catch { /* để trống */ }
  previews.set(def.id, svg)
  return svg
}

export function BlockLibrary(props: {
  model: Model3
  selected: string[]
  apply: (m: Model3) => void
  select: (faceIds: string[]) => void
  notify: Notify
  /** Ảnh nhỏ của phần đang chọn (lưu kèm block người dùng) */
  thumb: (faceIds: string[]) => string | null
}) {
  const { model, notify } = props
  const [cat, setCat] = useState<string>('Phòng khách')
  const [pick, setPick] = useState<BlockDef | null>(null)
  const [vals, setVals] = useState<Record<string, number>>({})
  const [where, setWhere] = useState<Where>('right')
  const [rot, setRot] = useState(0)
  const [mine, setMine] = useState<UserBlock[]>([])
  const [newName, setNewName] = useState('')
  const reload = useCallback(() => { void window.sdraw?.listBlocks?.().then(setMine).catch(() => undefined) }, [])
  useEffect(reload, [reload])

  const shown = useMemo(() => blocksByRoom(cat), [cat])
  const rooms = useMemo(() => ROOMS.filter((r) => blocksByRoom(r).length > 0), [])
  const choose = (b: BlockDef) => { setPick(b); setVals(blockParams(b)) }
  const size = pick ? blockSize(pick, blockParams(pick, vals)) : null
  const preset = pick ? matchPreset(pick, vals) : undefined
  const issues = pick ? productIssues(pick.id, blockParams(pick, vals)) : []

  /** Góc trái phía sau nơi đặt block. */
  const anchor = (): Vec3 => {
    if (where === 'origin') return [0, 0, 0]
    const scope = where === 'selection' && props.selected.length
      ? { ...model, faces: Object.fromEntries(props.selected.filter((id) => model.faces[id]).map((id) => [id, model.faces[id]!])) }
      : model
    const b = bounds(scope)
    return b ? [Math.round(b.max[0] + (where === 'selection' ? 0 : 100)), Math.round(b.max[1]), 0] : [0, 0, 0]
  }
  const done = (m: Model3, groupIds: string[], text: string) => {
    props.apply(m)
    const set = new Set(groupIds)
    props.select(faceList(m).filter((f) => f.group && set.has(f.group)).map((f) => f.id))
    notify(text)
  }
  const place = () => {
    if (!pick) return
    try {
      const r = buildProduct(model, pick.id, vals, anchor(), rot)
      done(r.model, r.groupIds, `Đã đặt ${pick.label} ${r.size.w} × ${r.size.d} × ${r.size.h} mm (${r.groupIds.length} tấm, đã gán vai trò và vật liệu). Sửa kích thước ở thẻ Hình khối.`)
    } catch (e) { notify((e as Error).message, 'error') }
  }
  const insertMine = async (b: UserBlock) => {
    try {
      const bm = await window.sdraw.loadBlock(b.id)
      if (!bm) { notify('Không đọc được block này', 'error'); return }
      const r = insertBlockModel(model, bm, anchor(), rot, b.name)
      done(r.model, r.groupIds, `Đã chèn block "${b.name}"`)
    } catch (e) { notify((e as Error).message, 'error') }
  }
  const saveSelection = async () => {
    if (!props.selected.length) { notify('Chọn phần cần lưu thành block trước.'); return }
    try {
      const bm = extractBlock(model, props.selected)
      const b = bounds(bm)
      const name = newName.trim() || `Block ${mine.length + 1}`
      const thumb = props.thumb(props.selected) ?? undefined
      await window.sdraw.saveBlock({ name, category: MINE, model: bm, ...(thumb ? { thumb } : {}), ...(b ? { size: [0, 1, 2].map((i) => Math.round(b.max[i]! - b.min[i]!)) as [number, number, number] } : {}) })
      setNewName(''); reload(); setCat(MINE); notify(`Đã lưu block "${name}" vào thư viện`)
    } catch (e) { notify((e as Error).message, 'error') }
  }
  const importFile = async () => {
    try {
      const r = await window.sdraw.openModel3d()
      if (!r) return
      if (!faceList(r.model).length) { notify('Tệp không có hình', 'error'); return }
      const b = bounds(r.model)
      await window.sdraw.saveBlock({ name: r.name, category: MINE, model: r.model, ...(b ? { size: [0, 1, 2].map((i) => Math.round(b.max[i]! - b.min[i]!)) as [number, number, number] } : {}) })
      reload(); setCat(MINE); notify(`Đã thêm "${r.name}" vào thư viện block`)
    } catch (e) { notify((e as Error).message, 'error') }
  }
  const remove = async (b: UserBlock) => {
    try { await window.sdraw.deleteBlock(b.id); reload() } catch (e) { notify((e as Error).message, 'error') }
  }

  return (
    <div className="block-lib">
      <h3>Thư viện block</h3>
      <div className="chips" role="tablist" aria-label="Nhóm block">
        {[...rooms, MINE].map((c) => (
          <button key={c} role="tab" aria-selected={cat === c} className={cat === c ? 'chip on' : 'chip'} onClick={() => { setCat(c); setPick(null) }}>{c}</button>
        ))}
      </div>
      {cat !== MINE && (
        <ul className="block-grid">
          {shown.map((b) => (
            <li key={b.id}>
              <button className={pick?.id === b.id ? 'block-item on' : 'block-item'} title={b.hint} onClick={() => choose(b)}>
                <img src={blockPreview(b)} alt="" />
                <span>{b.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {cat !== MINE && pick && (
        <div className="block-form">
          <p className="hint">{pick.hint}. Khung {size?.w} × {size?.d} × {size?.h} mm.</p>
          {!!pick.presets?.length && (
            <div className="chips" role="group" aria-label="Cỡ có sẵn">
              {pick.presets.map((ps) => (
                <button key={ps.name} className={preset === ps.name ? 'chip on' : 'chip'} onClick={() => setVals(presetParams(pick, ps.name) ?? vals)}>{ps.name}</button>
              ))}
            </div>
          )}
          {pick.params.map((p) => p.options ? (
            <label key={p.key} className="field block-param"><span>{p.label}</span>
              <select value={vals[p.key] ?? p.def} onChange={(e) => setVals((cur) => ({ ...cur, [p.key]: Number(e.target.value) }))}>
                {p.options.map((o, i) => <option key={o} value={i}>{o}</option>)}
              </select>
            </label>
          ) : (
            <label key={p.key} className="field block-param"><span>{p.label}{p.step === 1 ? '' : ' (mm)'}</span>
              <input type="number" min={p.min} max={p.max} step={p.step ?? 10} value={vals[p.key] ?? p.def}
                onChange={(e) => setVals((cur) => ({ ...cur, [p.key]: Number(e.target.value) }))}
                onBlur={() => setVals(blockParams(pick, vals))} />
            </label>
          ))}
          {issues.map((i, k) => <p key={k} className="hint warn">{i.message}</p>)}
        </div>
      )}
      {cat === MINE && (
        <>
          <div className="row parts-variant">
            <input aria-label="Tên block mới" placeholder="Tên block, vd Tủ giày 2 tầng" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <button className="chip" disabled={!props.selected.length} title={props.selected.length ? '' : 'Chọn phần cần lưu trước'} onClick={() => void saveSelection()}>Lưu phần đang chọn</button>
          </div>
          <div className="chips"><button className="chip" onClick={() => void importFile()}>Nhập tệp .sdraw3d…</button></div>
          {mine.length === 0
            ? <p className="hint">Chưa có block riêng. Chọn một món đã dựng rồi bấm Lưu phần đang chọn để dùng lại ở dự án khác.</p>
            : (
              <ul className="block-grid">
                {mine.map((b) => (
                  <li key={b.id}>
                    <button className="block-item" title={b.size ? `${b.size.join(' × ')} mm` : b.name} onClick={() => void insertMine(b)}>
                      {b.thumb ? <img src={b.thumb} alt="" /> : <span className="block-noimg" aria-hidden="true">▢</span>}
                      <span>{b.name}</span>
                    </button>
                    <button className="chip danger block-del" aria-label={`Xoá block ${b.name}`} onClick={() => void remove(b)}>×</button>
                  </li>
                ))}
              </ul>
            )}
        </>
      )}
      <div className="row sheet-row">
        <label className="field grow"><span>Đặt ở</span>
          <select value={where} onChange={(e) => setWhere(e.target.value as Where)}>
            <option value="right">Cạnh phải mô hình</option>
            <option value="selection">Sát phải phần đang chọn</option>
            <option value="origin">Gốc toạ độ</option>
          </select>
        </label>
        <label className="field"><span>Xoay</span>
          <select value={rot} onChange={(e) => setRot(Number(e.target.value))}>{[0, 90, 180, 270].map((r) => <option key={r} value={r}>{r}°</option>)}</select>
        </label>
      </div>
      {cat !== MINE && <div className="chips"><button className="chip on" disabled={!pick} onClick={place}>Đặt vào mô hình</button></div>}
    </div>
  )
}
