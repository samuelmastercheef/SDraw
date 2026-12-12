/**
 * Màn "Tạo sản phẩm": 5 bước cho người không chuyên, phần mềm lo phần kỹ thuật.
 * 1 Chọn loại (hoặc Tạo từ ảnh: lấy loại, cỡ, màu từ ảnh mẫu) → 2 Chọn cỡ (cỡ có sẵn hoặc gõ số, cảnh báo chuẩn) → 3 Chia mặt trước (kéo thả) hoặc kiểu dáng
 * → 4 Chọn màu theo bộ phận → 5 Gửi khách (ảnh + giá) hoặc Gửi xưởng (bản vẽ + bảng vật liệu).
 * Món dựng bằng cùng lõi với Dựng 3D (products.ts), nên mở sang Dựng 3D là sửa tiếp được.
 */
import { Suspense, lazy, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { blockDef, blockParams, matchPreset, type BlockValues } from '@core/blocks'
import { FRONT_REPLACES, frontText, hasFront, type FrontLayout } from '@core/front'
import { MATERIAL_LIBRARY } from '@core/materials'
import { emptyModel } from '@core/model3d'
import { buildProduct, issuesFix, productIssues } from '@core/products'
import { applyPaints, paintId, paintRoles, paintSchemes, PRODUCT_ROOMS, productType, productTypes, startFront, presetParams, type PaintMap } from '@core/productTypes'
import { asPriceBook, customerSheetSvg, DEFAULT_PRICES, quoteModel, setLinePrice, vnd, type PriceBook } from '@core/quote'
import { buildDrawingSet, setToDxf, setToSvgs } from '@core/layout2d'
import { bomToCsv } from '@core/materialBom'
import { cutPlan, cutPlanCsv, cutSheetsSvg } from '@core/cutList'
import { writeAsset } from '@core/assetIo'
import { FrontEditor } from './FrontEditor'
import { PhotoProduct } from './PhotoProduct'
import { RoomPhoto } from './RoomPhoto'
import type { RoomResult } from '@core/roomPhoto'
import { ColorCodePicker } from './ColorCodePicker'
import { ProductPreview, type PreviewHandle } from './ProductPreview'
import { glbImages, thumbFor } from './materialTex'
import { sendToModel3d } from './model3dInbox'
import { receiveWizard } from './wizardInbox'

const QuickRender = lazy(() => import('./QuickRender').then((m) => ({ default: m.QuickRender })))

type Notify = (t: string, tone?: 'ok' | 'error') => void

const STEPS = ['Chọn loại', 'Chọn cỡ', 'Chia mặt trước', 'Chọn màu', 'Gửi khách, gửi xưởng'] as const

interface WizardState { step: number; block: string; params: Record<string, number>; front?: FrontLayout; paints: PaintMap; name: string; customer: string; photo?: boolean; room?: boolean }

function fresh(block: string, name?: string): WizardState {
  const params = presetParams(block)
  return { step: 1, block, params, front: startFront(block, params), paints: {}, name: name ?? productType(block)?.label ?? blockDef(block)!.label, customer: '' }
}

// Giữ việc đang làm khi chuyển sang màn khác rồi quay lại
let kept: WizardState | null = null
const PRICE_KEY = 'sdraw.prices'
const loadPrices = (): PriceBook => { try { return asPriceBook(JSON.parse(localStorage.getItem(PRICE_KEY) ?? 'null')) } catch { return DEFAULT_PRICES } }

/** Hình mặt đứng nhỏ của loại sản phẩm (vẽ từ chính các tấm của block, cỡ mặc định). */
function FrontThumb({ block }: { block: string }) {
  const def = blockDef(block)!
  const p = blockParams(def, def.presets?.[0]?.params ?? {})
  const parts = def.parts(p as BlockValues).filter((x) => x.w >= 1 && x.h >= 1).sort((a, b) => b.f - a.f)
  const x0 = Math.min(...parts.map((q) => q.x)), x1 = Math.max(...parts.map((q) => q.x + q.w))
  const z0 = Math.min(...parts.map((q) => q.z)), z1 = Math.max(...parts.map((q) => q.z + q.h))
  const col = (id?: string) => MATERIAL_LIBRARY.find((m) => m.id === id)?.color ?? '#ccc'
  const pad = Math.max(x1 - x0, z1 - z0) * 0.06
  return (
    <svg viewBox={`${x0 - pad} ${-z1 - pad} ${x1 - x0 + 2 * pad} ${z1 - z0 + 2 * pad}`} className="type-thumb" aria-hidden="true">
      {parts.map((q, i) => <rect key={i} x={q.x} y={-(q.z + q.h)} width={q.w} height={q.h} rx={q.shape === 'ellipse' ? q.h / 2 : 0} fill={col(q.mat)} stroke="#3b4650" strokeWidth={Math.max(x1 - x0, z1 - z0) / 220} />)}
    </svg>
  )
}

export function ProductWizard(props: { onNotice: Notify; onOpen3d: () => void }) {
  const notify = props.onNotice
  const [s, setS] = useState<WizardState>(() => kept ?? fresh('tu-ao'))
  useEffect(() => { kept = s }, [s])
  // Chat gửi món đã hiểu từ lời nói: điền sẵn rồi mở ở bước Kích thước
  useEffect(() => receiveWizard((d) => {
    const def = blockDef(d.block)
    if (!def) return
    const params = blockParams(def, d.params)
    setS({ ...fresh(d.block, d.name), params, front: startFront(d.block, params), paints: d.paints, step: d.step ?? 2 })
  }), [])
  const set = (patch: Partial<WizardState>) => setS((cur) => ({ ...cur, ...patch }))
  const def = blockDef(s.block)!
  const front = hasFront(s.block) ? s.front : undefined

  const built = useMemo(() => {
    const r = buildProduct(emptyModel(), s.block, { ...s.params, ...(front ? { front } : {}) }, [0, 0, 0], 0, s.name === def.label ? undefined : s.name)
    return { ...r, model: applyPaints(r.model, r.groupIds, s.paints) }
  }, [s.block, s.params, front, s.paints, s.name, def.label])
  const issues = useMemo(() => productIssues(s.block, built.params, front), [s.block, built.params, front])
  const preview = useRef<PreviewHandle>(null)
  const [roomDraft, setRoomDraft] = useState<RoomResult | null>(null)
  const roomMode = s.step === 1 && !!s.room
  const types = useMemo(() => productTypes(), [])

  const chooseType = (block: string) => { setS({ ...fresh(block), step: 2 }) }
  const setParam = (key: string, v: number) => {
    const params = blockParams(def, { ...s.params, [key]: v })
    // Đổi số cánh, số ngăn khi chưa chia tay thì chia lại theo số mới
    set({ params, ...(FRONT_REPLACES.includes(key) && hasFront(s.block) ? { front: startFront(s.block, params) } : {}) })
  }
  const sizeKeys = def.params.filter((p) => p.step !== 1 && !p.options && !(p.key === 'depth' && s.block === 'ban-an' && s.params['shape'] === 1))
  const styleKeys = def.params.filter((p) => (p.step === 1 || p.options) && !(hasFront(s.block) && FRONT_REPLACES.includes(p.key)))

  return (
    <div className="wizard">
      <ol className="wizard-steps" aria-label="Các bước">
        {STEPS.map((t, i) => (
          <li key={t}><button className={s.step === i + 1 ? 'step on' : s.step > i + 1 ? 'step done' : 'step'} aria-current={s.step === i + 1 ? 'step' : undefined} onClick={() => set({ step: i + 1 })}>
            <span className="step-no">{i + 1}</span>{t}
          </button></li>
        ))}
      </ol>
      <div className="wizard-body">
        <section className="wizard-main">
          {s.step === 1 && s.photo && (
            <PhotoProduct block={s.block} notify={notify} onClose={() => set({ photo: false })}
              onDraft={(r) => { const params = blockParams(blockDef(r.block)!, r.params); setS((cur) => ({ ...cur, block: r.block, params, front: startFront(r.block, params), paints: r.paints, name: r.name ?? productType(r.block)?.label ?? blockDef(r.block)!.label })) }}
              onApply={(r) => { const params = blockParams(blockDef(r.block)!, r.params); setS({ ...fresh(r.block, r.name), params, front: startFront(r.block, params), paints: r.paints, step: 2 }); notify('Đã lấy loại, cỡ và màu từ ảnh. Sửa tiếp số đo ở đây.', 'ok') }} />
          )}
          {roomMode && (
            <RoomPhoto notify={notify} onDraft={setRoomDraft} onClose={() => { set({ room: false }); setRoomDraft(null) }}
              onOpen={(r) => {
                const name = `Phòng từ ảnh (${r.placed.length} món)`
                sendToModel3d({ kind: 'sdraw3d', name, from: 'ảnh phòng', data: new TextEncoder().encode(JSON.stringify({ format: 'sdraw3d', name, model: r.model })) })
                props.onOpen3d()
              }} />
          )}
          {s.step === 1 && !s.photo && !s.room && (
            <>
              <h2>Anh muốn làm món gì?</h2>
              <p className="hint">Chọn một loại. Kích thước, cách chia và màu chọn ở các bước sau, phần mềm tự lo phần kỹ thuật.</p>
              <button className="photo-start" onClick={() => set({ photo: true })}>
                <strong>Có ảnh mẫu? Tạo từ ảnh</strong>
                <span className="hint">Thả ảnh món đồ, phần mềm lấy loại, kích thước và màu (khớp mã vật liệu gần nhất).</span>
              </button>
              <button className="photo-start" onClick={() => set({ room: true })}>
                <strong>Có ảnh cả phòng? Dựng cả phòng từ ảnh</strong>
                <span className="hint">Khoanh từng món trong ảnh (hoặc nhờ AI tìm), gõ bề rộng thật của một món, phần mềm dựng tất cả thành 3D đúng thứ tự.</span>
              </button>
              {PRODUCT_ROOMS.map((room) => (
                <div key={room}>
                  <h3>{room}</h3>
                  <div className="type-grid">
                    {types.filter((t) => t.room === room).map((t) => (
                      <button key={t.block} className={t.block === s.block ? 'type-card on' : 'type-card'} onClick={() => chooseType(t.block)}>
                        <FrontThumb block={t.block} />
                        <strong>{t.label}</strong>
                        <span className="hint">{t.hint}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </>
          )}
          {s.step === 2 && (
            <>
              <h2>Kích thước {productType(s.block)?.label.toLowerCase() ?? def.label}</h2>
              <p className="hint">Chọn một cỡ có sẵn rồi sửa số nếu cần. Đơn vị milimét.</p>
              <div className="chips" role="group" aria-label="Cỡ có sẵn">
                {(def.presets ?? []).map((p) => (
                  <button key={p.name} className={matchPreset(def, s.params) === p.name ? 'chip on' : 'chip'} onClick={() => { const params = blockParams(def, p.params); set({ params, front: startFront(s.block, params) }) }}>{p.name}</button>
                ))}
              </div>
              <div className="block-form wizard-form">
                {sizeKeys.map((p) => <ParamField key={p.key} label={p.label} min={p.min} max={p.max} step={p.step ?? 10} value={s.params[p.key] ?? p.def} onCommit={(v) => setParam(p.key, v)} />)}
              </div>
              <label className="field wizard-name"><span>Tên sản phẩm</span><input value={s.name} onChange={(e) => set({ name: e.target.value.slice(0, 60) })} /></label>
              <Issues issues={issues} onFix={() => { const params = blockParams(def, { ...s.params, ...issuesFix(issues) }); set({ params, ...(issuesFix(issues)['doors'] !== undefined ? { front: startFront(s.block, params) } : {}) }) }} />
            </>
          )}
          {s.step === 3 && (
            <>
              <h2>{front ? 'Chia mặt trước' : 'Kiểu dáng'}</h2>
              {front && styleKeys.length > 0 && (
                <div className="block-form wizard-form">
                  {styleKeys.map((p) => <StyleField key={p.key} p={p} value={s.params[p.key] ?? p.def} onCommit={(v) => setParam(p.key, v)} />)}
                </div>
              )}
              {front ? (
                <>
                  <FrontEditor block={s.block} params={built.params} front={front} onChange={(f) => set({ front: f })} />
                  <p className="hint">{frontText(front)}</p>
                </>
              ) : styleKeys.length ? (
                <div className="block-form wizard-form">
                  {styleKeys.map((p) => <StyleField key={p.key} p={p} value={s.params[p.key] ?? p.def} onCommit={(v) => setParam(p.key, v)} />)}
                </div>
              ) : <p className="hint">Loại này không cần chia mặt trước. Bấm Tiếp để chọn màu.</p>}
              <Issues issues={issues} onFix={() => set({ params: blockParams(def, { ...s.params, ...issuesFix(issues) }) })} />
            </>
          )}
          {s.step === 4 && <PaintStep block={s.block} model={built.model} groupIds={built.groupIds} paints={s.paints} onChange={(paints) => set({ paints })} />}
          {s.step === 5 && <SendStep state={s} model={built.model} groupIds={built.groupIds} size={built.size} typeLabel={productType(s.block)?.label ?? def.label} preview={preview} notify={notify}
            onCustomer={(customer) => set({ customer })}
            onOpen3d={() => { sendToModel3d({ kind: 'product', name: s.name, block: s.block, params: built.params, ...(front ? { front } : {}), paints: s.paints }); props.onOpen3d() }} />}
          {!roomMode && <div className="row wizard-nav">
            {s.step > 1 && <button className="btn" onClick={() => set({ step: s.step - 1 })}>Quay lại</button>}
            <span className="grow" />
            {s.step === 5 ? <button className="btn" onClick={() => setS(fresh(s.block))}>Làm món mới</button> : <button className="btn-cta" onClick={() => set({ step: s.step + 1 })}>Tiếp: {STEPS[s.step]}</button>}
          </div>}
        </section>
        <aside className="wizard-side">
          {roomMode && roomDraft ? (
            <>
              <ProductPreview ref={preview} model={roomDraft.model} label="Xem trước cả phòng" />
              <p className="wizard-size"><strong>Phòng từ ảnh</strong> · {roomDraft.placed.length} món</p>
              <p className="hint">Kéo chuột để xoay. Món sát tường xếp theo thứ tự trái sang phải như trong ảnh.</p>
            </>
          ) : (
            <>
              <ProductPreview ref={preview} model={built.model} label={`Xem trước ${s.name}`} />
              <p className="wizard-size"><strong>{s.name}</strong> · {built.size.w} × {built.size.d} × {built.size.h} mm</p>
              <p className="hint">Kéo chuột để xoay. {issues.length ? `${issues.length} lưu ý kích thước.` : 'Kích thước hợp thói quen dùng phổ biến.'}</p>
            </>
          )}
        </aside>
      </div>
    </div>
  )
}

function ParamField(props: { label: string; min: number; max: number; step: number; value: number; onCommit: (v: number) => void }) {
  const [v, setV] = useState<string | null>(null)
  const commit = () => { if (v !== null && v.trim() !== '' && Number.isFinite(Number(v))) props.onCommit(Number(v)); setV(null) }
  return (
    <label className="field block-param"><span>{props.label}{props.step === 1 ? '' : ' (mm)'}</span>
      <input type="number" min={props.min} max={props.max} step={props.step} value={v ?? props.value} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit() }} />
    </label>
  )
}

function StyleField(props: { p: { key: string; label: string; min: number; max: number; options?: string[] }; value: number; onCommit: (v: number) => void }) {
  const { p } = props
  if (!p.options) return <ParamField label={p.label} min={p.min} max={p.max} step={1} value={props.value} onCommit={props.onCommit} />
  return (
    <label className="field block-param"><span>{p.label}</span>
      <select value={props.value} onChange={(e) => props.onCommit(Number(e.target.value))}>
        {p.options.map((o, i) => <option key={o} value={i}>{o}</option>)}
      </select>
    </label>
  )
}

function Issues(props: { issues: { message: string; fix?: Record<string, number> }[]; onFix: () => void }) {
  if (!props.issues.length) return <p className="hint ok-line">Kích thước hợp thói quen dùng phổ biến.</p>
  return (
    <div className="product-issues" role="status">
      {props.issues.map((i, k) => <p key={k} className="hint warn">{i.message}</p>)}
      {props.issues.some((i) => i.fix) && <div className="chips"><button className="chip on" onClick={props.onFix}>Sửa theo chuẩn</button></div>}
    </div>
  )
}

function PaintStep(props: { block: string; model: ReturnType<typeof emptyModel>; groupIds: string[]; paints: PaintMap; onChange: (p: PaintMap) => void }) {
  const rows = paintRoles(props.model, props.groupIds)
  const schemes = paintSchemes(props.block)
  return (
    <>
      <h2>Chọn màu</h2>
      <p className="hint">Chọn một bộ phối sẵn, hoặc chọn vật liệu cho từng bộ phận. Màu trên hình là màu vật liệu thật dưới ánh sáng phòng.</p>
      {schemes.length > 0 && (
        <div className="chips" role="group" aria-label="Phối sẵn">
          <span className="hint">Phối sẵn:</span>
          {schemes.map((sc) => <button key={sc.name} className="chip" onClick={() => props.onChange({ ...props.paints, ...Object.fromEntries(Object.entries(sc.paints).filter(([r]) => rows.some((x) => x.role === r))) })}>{sc.name}</button>)}
          <button className="chip" onClick={() => props.onChange({})}>Màu mặc định</button>
        </div>
      )}
      <ColorCodePicker roles={rows.map((r) => ({ role: r.role, label: r.label }))} onPick={(role, m) => props.onChange({ ...props.paints, [role]: m })} />
      <div className="paint-rows">
        {rows.map((r) => (
          <div key={r.role} className="paint-row" role="group" aria-label={r.label}>
            <span className="paint-label">{r.label}{r.count > 1 ? ` (${r.count})` : ''}</span>
            <div className="mat-swatches">
              {r.choices.map((id) => {
                const mat = MATERIAL_LIBRARY.find((m) => m.id === id) ?? props.model.materials?.[id]
                if (!mat) return null
                const on = r.material === id
                const own = paintId(props.paints[r.role]) === id ? props.paints[r.role] : undefined
                return (
                  <button key={id} className={on ? 'mat-swatch on' : 'mat-swatch'} title={mat.name} aria-label={mat.name} aria-pressed={on} onClick={() => props.onChange({ ...props.paints, [r.role]: own ?? (MATERIAL_LIBRARY.some((m) => m.id === id) ? id : mat) })}>
                    <img src={thumbFor(mat)} alt="" />
                    <span>{mat.name}</span>
                  </button>
                )
              })}
              <select aria-label={`Vật liệu khác cho ${r.label}`} value="" onChange={(e) => { if (e.target.value) props.onChange({ ...props.paints, [r.role]: e.target.value }) }}>
                <option value="">Khác…</option>
                {MATERIAL_LIBRARY.filter((m) => !r.choices.includes(m.id)).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

function SendStep(props: {
  state: WizardState; model: ReturnType<typeof emptyModel>; groupIds: string[]; size: { w: number; d: number; h: number }; typeLabel: string
  preview: RefObject<PreviewHandle | null>; notify: Notify; onCustomer: (c: string) => void; onOpen3d: () => void
}) {
  const { state: s, model, notify } = props
  const [prices, setPrices] = useState<PriceBook>(loadPrices)
  useEffect(() => { try { localStorage.setItem(PRICE_KEY, JSON.stringify(prices)) } catch { /* bỏ qua */ } }, [prices])
  const quote = useMemo(() => quoteModel(model, prices), [model, prices])
  const [image, setImage] = useState<{ src: string; aspect: number } | null>(null)
  const [render, setRender] = useState(false)
  const [busy, setBusy] = useState(false)
  // Chụp ảnh khung xem khi vào bước này (sau khi khung đã vẽ)
  useEffect(() => { const t = setTimeout(() => setImage(props.preview.current?.snapshot() ?? null), 300); return () => clearTimeout(t) }, [model]) // eslint-disable-line react-hooks/exhaustive-deps
  const parts = paintRoles(model, props.groupIds).map((r) => ({ label: r.label, material: MATERIAL_LIBRARY.find((m) => m.id === r.material)?.name ?? model.materials?.[r.material ?? '']?.name ?? '—' }))
  const date = new Date().toLocaleDateString('vi-VN')
  const guard = async (fn: () => Promise<string | null>) => {
    setBusy(true)
    try { const p = await fn(); if (p) notify(`Đã lưu ${p}`) } catch (e) { notify((e as Error).message, 'error') } finally { setBusy(false) }
  }
  const drawing = () => buildDrawingSet(model, { title: s.name, ...(s.customer ? { client: s.customer } : {}), date }, { paper: 'A3', ...(image ? { perspectiveImage: image } : {}) })
  const bytes = (src: string) => Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (c) => c.charCodeAt(0))

  return (
    <>
      <h2>Gửi khách, gửi xưởng</h2>
      <label className="field wizard-name"><span>Tên khách (in trên tờ gửi)</span><input value={s.customer} onChange={(e) => props.onCustomer(e.target.value.slice(0, 80))} /></label>
      <div className="send-grid">
        <div className="card send-card">
          <h3>Gửi khách: ảnh và giá</h3>
          {image ? <img className="send-shot" src={image.src} alt={`Ảnh ${s.name}`} /> : <div className="send-shot empty">Đang chụp ảnh…</div>}
          <div className="chips">
            <button className="chip" onClick={() => setImage(props.preview.current?.snapshot() ?? null)}>Chụp lại theo góc đang xem</button>
            <button className="chip" onClick={() => setRender(true)}>Render đẹp…</button>
          </div>
          <table className="quote-table">
            <thead><tr><th>Hạng mục</th><th>Khối lượng</th><th>Đơn giá</th><th>Thành tiền</th></tr></thead>
            <tbody>
              {quote.lines.map((l) => (
                <tr key={l.key}>
                  <td>{l.label}</td>
                  <td>{l.qty.toLocaleString('vi-VN')} {l.unit}</td>
                  <td><input type="number" step={1000} min={0} aria-label={`Đơn giá ${l.label}`} value={l.price} onChange={(e) => setPrices((p) => setLinePrice(p, l.key, Number(e.target.value)))} /></td>
                  <td>{vnd(l.amount)}</td>
                </tr>
              ))}
              <tr><td colSpan={3}>Công làm, lắp đặt <input type="number" min={0} max={300} className="pct" aria-label="Phần trăm công" value={prices.labor} onChange={(e) => setPrices((p) => ({ ...p, labor: Math.max(0, Math.min(300, Number(e.target.value) || 0)) }))} /> %</td><td>{vnd(quote.labor)}</td></tr>
              <tr className="total"><td colSpan={3}>Tổng (làm tròn nghìn)</td><td>{vnd(quote.total)}</td></tr>
            </tbody>
          </table>
          <p className="hint">Giá tham khảo. Sửa đơn giá theo xưởng của anh, máy nhớ cho lần sau.</p>
          <div className="chips">
            <button className="chip on" disabled={busy} onClick={() => void guard(() => window.sdraw.exportModel3d('pdf', customerSheetSvg({ title: s.name, size: props.size, typeLabel: props.typeLabel, parts, quote, ...(image ? { image } : {}), ...(s.customer ? { customer: s.customer } : {}), date }), `${s.name} - gửi khách`))}>Xuất PDF gửi khách</button>
            <button className="chip" disabled={busy || !image} onClick={() => image && void guard(() => window.sdraw.exportModel3d('png', bytes(image.src), s.name))}>Lưu ảnh PNG</button>
          </div>
        </div>
        <div className="card send-card">
          <h3>Gửi xưởng: bản vẽ và vật liệu</h3>
          <WorkshopSummary model={model} />
          <div className="chips">
            <button className="chip on" disabled={busy} onClick={() => void guard(async () => window.sdraw.exportModel3d('pdf', setToSvgs(drawing()).join('\n'), `${s.name} - bản vẽ`))}>Xuất bản vẽ PDF</button>
            <button className="chip" disabled={busy} onClick={() => void guard(async () => window.sdraw.exportModel3d('csv', bomToCsv(drawing().bom, s.name), `${s.name} - vật liệu`))}>Bảng vật liệu Excel</button>
            <button className="chip" disabled={busy} onClick={() => void guard(async () => window.sdraw.exportModel3d('dxf', setToDxf(drawing()), s.name))}>Bản vẽ DXF</button>
            <button className="chip on" disabled={busy} onClick={() => void guard(async () => window.sdraw.exportModel3d('csv', cutPlanCsv(cutPlan(model), s.name), `${s.name} - bảng cắt ván`))}>Bảng cắt ván Excel</button>
            <button className="chip" disabled={busy} onClick={() => void guard(async () => { const pages = cutSheetsSvg(cutPlan(model), s.name); return pages.length ? window.sdraw.exportModel3d('pdf', pages.join('\n'), `${s.name} - sơ đồ xếp ván`) : null })}>Sơ đồ xếp ván PDF</button>
          </div>
          <p className="hint">Bản vẽ gồm mặt đứng, mặt bên, mặt bằng, hai mặt cắt, phối cảnh và bảng thống kê vật liệu. Bảng cắt ván ghi số hiệu từng tấm, kích thước tinh, cạnh dán chỉ, chiều vân; sơ đồ xếp ván trên khổ 1220 × 2440 đã trừ mạch cưa 4 mm và lề 10 mm.</p>
        </div>
      </div>
      <div className="chips">
        <button className="chip" onClick={props.onOpen3d}>Mở ở Dựng 3D để sửa sâu</button>
        <button className="chip" disabled={busy} onClick={() => void guard(() => window.sdraw.saveModel3d(model, s.name, null))}>Lưu mô hình .sdraw3d</button>
      </div>
      {render && (
        <Suspense fallback={null}>
          <QuickRender name={s.name} onClose={() => setRender(false)} onNotice={notify} getView={() => props.preview.current?.view() ?? null}
            getGlb={async () => writeAsset(model, await glbImages(model.materials), { name: s.name, generator: 'S Draw' }).glb} />
        </Suspense>
      )}
    </>
  )
}

function WorkshopSummary({ model }: { model: ReturnType<typeof emptyModel> }) {
  const set = useMemo(() => { try { return buildDrawingSet(model, { title: '' }) } catch { return null } }, [model])
  const plan = useMemo(() => cutPlan(model), [model])
  const thumbs = useMemo(() => cutSheetsSvg(plan).slice(0, 6).map((svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`), [plan])
  if (!set) return null
  const edge = Math.round(plan.groups.reduce((a, g) => a + g.edgeM, 0) * 10) / 10
  const over = plan.groups.flatMap((g) => g.pieces).filter((p) => p.oversize)
  return (
    <>
      <ul className="side-list">
        <li><span>Chi tiết</span><b>{set.bom.pieces}</b></li>
        <li><span>Tấm ván 1220 × 2440 (xếp thật)</span><b>{plan.totalSheets}</b></li>
        {plan.groups.map((g) => <li key={g.letter}><span>{g.letter}. {g.material}{g.code ? ` (${g.code})` : ''} {g.T} mm</span><b>{g.sheets.length} ván, hao {g.waste}%</b></li>)}
        <li><span>Chỉ dán cạnh</span><b>{edge} m</b></li>
        {plan.outsource.length > 0 && <li><span>Đặt cắt riêng (kính, đá)</span><b>{plan.outsource.reduce((a, p) => a + p.qty, 0)} tấm</b></li>}
        <li><span>Tỉ lệ bản vẽ</span><b>1:{set.scale}</b></li>
      </ul>
      {over.length > 0 && <p className="hint warn">Tấm quá khổ ván: {over.map((p) => `${p.id} ${p.name} ${p.L}×${p.W}`).join('; ')}. Cần ván khổ lớn hoặc chia ghép.</p>}
      {thumbs.length > 0 && <div className="cut-thumbs" aria-label="Sơ đồ xếp ván">{thumbs.map((u, i) => <img key={i} src={u} alt={`Sơ đồ ván ${i + 1}`} />)}</div>}
    </>
  )
}
