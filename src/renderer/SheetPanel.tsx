/**
 * Thẻ Xuất ở Dựng 3D, phần Dàn trang bản vẽ: chọn khổ giấy, hình chiếu (mặt đứng, mặt bên, mặt cắt, mặt bằng, phối cảnh),
 * tự ghi kích thước, khung tên, bảng thống kê vật liệu; xem trước từng tờ và xuất PDF, DXF, ảnh PNG, CSV cho Excel.
 */
import { useMemo, useState } from 'react'
import { faceList, type Model3 } from '@core/model3d'
import { buildDrawingSet, PAPERS, SCALES, SHEET_VIEWS, SHEET_VIEW_LABEL, DEFAULT_VIEWS, setSummary, setToDxf, setToSvgs, type DrawingSet, type Paper, type SheetInfo, type SheetView } from '@core/layout2d'
import { bomToCsv, materialBom } from '@core/materialBom'
import { svgToPng } from './sheetRender'

type Notify = (t: string, tone?: 'ok' | 'error') => void

const INFO_KEY = 'sdraw.sheetInfo'
function loadInfo(): Partial<SheetInfo> {
  try { const v = JSON.parse(localStorage.getItem(INFO_KEY) ?? '{}'); return v && typeof v === 'object' ? v : {} } catch { return {} }
}
function keepInfo(v: Partial<SheetInfo>) {
  // Chỉ nhớ phần thường lặp lại giữa các bản vẽ: người vẽ, đơn vị
  try { localStorage.setItem(INFO_KEY, JSON.stringify({ designer: v.designer, company: v.company })) } catch { /* bỏ qua */ }
}
const today = () => new Date().toLocaleDateString('vi-VN')

export function SheetPanel(props: {
  model: Model3
  name: string
  notify: Notify
  /** Chụp phối cảnh có màu thật từ khung 3D */
  perspective: () => Promise<{ src: string; aspect: number } | null>
}) {
  const { model, notify } = props
  const [paper, setPaper] = useState<Paper>('A3')
  const [scale, setScale] = useState(0)
  const [views, setViews] = useState<SheetView[]>(DEFAULT_VIEWS)
  const [autoDims, setAutoDims] = useState(true)
  const [hidden, setHidden] = useState(false)
  const [bom, setBom] = useState(true)
  const [persp, setPersp] = useState<'lines' | 'render'>('lines')
  const [info, setInfo] = useState<Partial<SheetInfo>>(() => ({ date: today(), ...loadInfo() }))
  const [preview, setPreview] = useState<{ set: DrawingSet; svgs: string[]; page: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const empty = !faceList(model).length
  const quick = useMemo(() => (empty ? null : materialBom(model)), [model, empty])

  const setField = (k: keyof SheetInfo, v: string) => setInfo((cur) => { const next = { ...cur, [k]: v }; keepInfo(next); return next })
  const fullInfo = (): SheetInfo => ({ ...info, title: info.title?.trim() || props.name || 'Bản vẽ' })

  const make = async (): Promise<DrawingSet> => {
    const img = persp === 'render' && views.includes('iso') ? await props.perspective() : null
    return buildDrawingSet(model, fullInfo(), { paper, views, autoDims, hidden, bom, ...(scale ? { scale } : {}), ...(img ? { perspectiveImage: img } : {}) })
  }
  const guard = async (fn: () => Promise<void>) => {
    if (empty) { notify('Mô hình chưa có gì để vẽ.'); return }
    setBusy(true)
    try { await fn() } catch (e) { notify((e as Error).message, 'error') } finally { setBusy(false) }
  }
  const fileName = () => `${fullInfo().title} - ban ve`
  const show = () => guard(async () => {
    const set = await make()
    setPreview({ set, svgs: setToSvgs(set), page: 0 })
    if (set.warnings.length) notify(set.warnings.join('. '), 'error')
  })
  const exportAs = (kind: 'pdf' | 'dxf' | 'png' | 'csv', ready?: DrawingSet, page = 0) => guard(async () => {
    if (kind === 'csv') {
      const p = await window.sdraw.exportModel3d('csv', bomToCsv(materialBom(model), fullInfo().title), `${fullInfo().title} - thong ke vat lieu`)
      if (p) notify(`Đã xuất bảng thống kê: ${p}`)
      return
    }
    const set = ready ?? await make()
    const svgs = setToSvgs(set)
    const data = kind === 'pdf' ? svgs.join('\n') : kind === 'dxf' ? setToDxf(set) : await svgToPng(svgs[page] ?? svgs[0]!)
    const p = await window.sdraw.exportModel3d(kind, data, kind === 'png' && page ? `${fileName()} to ${page + 1}` : fileName())
    if (p) notify(`${setSummary(set)}. Đã lưu: ${p}`)
  })

  const toggleView = (v: SheetView, on: boolean) => setViews((cur) => (on ? SHEET_VIEWS.filter((x) => x === v || cur.includes(x)) : cur.filter((x) => x !== v)))

  return (
    <div className="sheet-panel">
      <h3>Dàn trang bản vẽ</h3>
      <p className="hint">Tự xếp mặt đứng, mặt cắt, mặt bằng, phối cảnh lên khổ giấy, tự ghi kích thước, khung tên và bảng thống kê vật liệu.</p>
      <div className="row sheet-row">
        <label className="field grow"><span>Khổ giấy</span>
          <select value={paper} onChange={(e) => setPaper(e.target.value as Paper)}>{(Object.keys(PAPERS) as Paper[]).map((p) => <option key={p} value={p}>{p} ngang</option>)}</select>
        </label>
        <label className="field grow"><span>Tỉ lệ</span>
          <select value={scale} onChange={(e) => setScale(Number(e.target.value))}>
            <option value={0}>Tự động</option>
            {SCALES.filter((s) => s >= 5 && s <= 200).map((s) => <option key={s} value={s}>1:{s}</option>)}
          </select>
        </label>
      </div>
      <div className="draw-views sheet-views" role="group" aria-label="Hình đưa lên tờ">
        {SHEET_VIEWS.map((v) => (
          <label key={v} className="check"><input type="checkbox" checked={views.includes(v)} onChange={(e) => toggleView(v, e.target.checked)} />{SHEET_VIEW_LABEL[v]}</label>
        ))}
      </div>
      <div className="draw-views">
        <label className="check"><input type="checkbox" checked={autoDims} onChange={(e) => setAutoDims(e.target.checked)} />Tự ghi kích thước</label>
        <label className="check"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />Vẽ nét khuất</label>
        <label className="check"><input type="checkbox" checked={bom} onChange={(e) => setBom(e.target.checked)} />Thêm tờ bảng thống kê vật liệu</label>
        {views.includes('iso') && (
          <label className="field"><span>Phối cảnh</span>
            <select value={persp} onChange={(e) => setPersp(e.target.value as 'lines' | 'render')}>
              <option value="lines">Nét đen trắng (in rõ, có trong DXF)</option>
              <option value="render">Ảnh màu thật từ khung 3D</option>
            </select>
          </label>
        )}
      </div>
      <details className="sheet-info">
        <summary>Khung tên</summary>
        {([['title', 'Tên bản vẽ', props.name || 'Bản vẽ'], ['project', 'Công trình', ''], ['client', 'Khách hàng', ''], ['designer', 'Thiết kế', ''], ['company', 'Đơn vị', 'S DRAW'], ['date', 'Ngày', today()], ['note', 'Ghi chú', 'vd Ván MDF chống ẩm, dán cạnh PVC 1 mm']] as [keyof SheetInfo, string, string][]).map(([k, label, ph]) => (
          <label key={k} className="field"><span>{label}</span><input value={info[k] ?? ''} placeholder={ph} onChange={(e) => setField(k, e.target.value)} /></label>
        ))}
      </details>
      <div className="chips">
        <button className="chip on" disabled={busy} onClick={() => void show()}>Xem bản vẽ</button>
        <button className="chip" disabled={busy} onClick={() => void exportAs('pdf')}>PDF</button>
        <button className="chip" disabled={busy} onClick={() => void exportAs('dxf')}>DXF</button>
        <button className="chip" disabled={busy} onClick={() => void exportAs('png')}>Ảnh</button>
        <button className="chip" disabled={busy || empty} onClick={() => void exportAs('csv')}>Excel</button>
      </div>
      {quick && quick.parts.length > 0 && (
        <details className="sheet-bom">
          <summary>Thống kê vật liệu · {quick.pieces} chi tiết</summary>
          <table className="bom-mini">
            <thead><tr><th>KH</th><th>Vật liệu</th><th>m²</th><th>Tấm</th></tr></thead>
            <tbody>{quick.materials.map((s) => (
              <tr key={s.tag}><td><i style={{ background: s.color ?? '#fff' }} />{s.tag}</td><td>{s.material}{s.code ? ` · ${s.code}` : ''}</td><td>{s.area || ''}{s.length ? `${s.area ? ' + ' : ''}${s.length} m` : ''}</td><td>{s.sheets ? `~${s.sheets}` : ''}</td></tr>
            ))}</tbody>
          </table>
          <p className="hint">Gán vai trò và vật liệu ở thẻ Màu để bảng đúng hơn. Số tấm là ước tính (ván 1220×2440, hao hụt 15%).</p>
        </details>
      )}
      {preview && (
        <div className="sheet-modal" role="dialog" aria-label="Xem bản vẽ" onClick={() => setPreview(null)}>
          <div className="sheet-box" onClick={(e) => e.stopPropagation()}>
            {preview.svgs.length > 1 && (
              <div className="chips" role="tablist" aria-label="Các tờ">
                {preview.svgs.map((_, i) => (
                  <button key={i} role="tab" aria-selected={preview.page === i} className={preview.page === i ? 'chip on' : 'chip'} onClick={() => setPreview({ ...preview, page: i })}>
                    Tờ {i + 1}{preview.set.pages[i]!.kind === 'bom' ? ' · Bảng thống kê' : ''}
                  </button>
                ))}
              </div>
            )}
            <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.svgs[preview.page]!)}`} alt={`Tờ ${preview.page + 1}`} />
            <div className="row">
              <span className="grow hint">{setSummary(preview.set)}</span>
              <button className="btn" disabled={busy} onClick={() => void exportAs('pdf', preview.set)}>Xuất PDF</button>
              <button className="btn" disabled={busy} onClick={() => void exportAs('dxf', preview.set)}>Xuất DXF</button>
              <button className="btn" disabled={busy} onClick={() => void exportAs('png', preview.set, preview.page)}>Ảnh tờ này</button>
              <button className="btn" onClick={() => setPreview(null)}>Đóng</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
