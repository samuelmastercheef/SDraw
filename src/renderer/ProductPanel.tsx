/**
 * Bảng Sản phẩm ở màn Dựng 3D (thẻ Hình khối): món dựng theo thông số (từ Phác thảo, Thư viện block, Chat)
 * sửa bằng số như Rộng, Sâu, Cao, số cánh thay vì Đẩy kéo; dựng lại tại chỗ, giữ màu; cảnh báo kích thước chưa chuẩn.
 */
import { useEffect, useMemo, useState } from 'react'
import { blockDef, blockParams, matchPreset } from '@core/blocks'
import { faceList, type Model3 } from '@core/model3d'
import { issuesFix, productGroups, productList, productOfGroup, productSummary, updateProduct } from '@core/products'
import { defaultFront, FRONT_REPLACES, frontText, hasFront, type FrontLayout } from '@core/front'
import { FrontEditor } from './FrontEditor'

type Notify = (t: string, tone?: 'ok' | 'error') => void

export function ProductPanel(props: { model: Model3; groups: string[]; apply: (m: Model3) => void; select: (faceIds: string[]) => void; notify: Notify }) {
  const { model, apply, select, notify } = props
  const products = useMemo(() => productList(model), [model])
  // Sản phẩm đang chọn: mọi nhóm đang chọn cùng thuộc một sản phẩm
  const current = useMemo(() => {
    // Chưa chọn gì và mô hình chỉ có một món: hiện luôn món đó (không phủ màu chọn lên món, dễ xem màu thật)
    if (!props.groups.length) return products.length === 1 ? products[0]!.id : undefined
    const ids = new Set(props.groups.map((g) => productOfGroup(model, g)?.id))
    return ids.size === 1 && !ids.has(undefined) ? [...ids][0]! : undefined
  }, [model, props.groups, products])
  const info = current ? productSummary(model, current) : null
  const def = info ? blockDef(info.product.block) : undefined
  const [draft, setDraft] = useState<Record<string, number>>({})
  const [frontOpen, setFrontOpen] = useState(false)
  useEffect(() => { setDraft(info ? { ...info.product.params } : {}) }, [current, info?.product.params]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!products.length) return null

  const selectProduct = (m: Model3, id: string) => {
    const gs = new Set(productGroups(m, id))
    select(faceList(m).filter((f) => f.group && gs.has(f.group)).map((f) => f.id))
  }
  const rebuild = (patch: Record<string, number | FrontLayout | null>, note?: string) => {
    if (!current) return
    try {
      const r = updateProduct(model, current, patch)
      const wasSelected = props.groups.length > 0
      apply(r.model)
      if (wasSelected) selectProduct(r.model, current)
      notify(note ?? `Đã dựng lại ${r.model.products![current]!.name}: ${r.size.w} × ${r.size.d} × ${r.size.h} mm, giữ màu đã đổ`)
    } catch (e) { notify((e as Error).message, 'error') }
  }
  const commit = (key: string) => {
    if (!info || draft[key] === info.product.params[key]) return
    if (!Number.isFinite(draft[key])) { setDraft({ ...info.product.params }); return }
    rebuild({ [key]: draft[key]! })
  }

  if (!info || !def) {
    return (
      <>
        <h3>Sản phẩm</h3>
        <p className="hint">Bấm một món để sửa kích thước bằng số.</p>
        <ul className="side-list comp-list">
          {products.map((p) => (
            <li key={p.id}>
              <span>{p.name}</span>
              <button className="chip" onClick={() => selectProduct(model, p.id)}>Chọn</button>
            </li>
          ))}
        </ul>
      </>
    )
  }
  return (
    <>
      <h3>Sản phẩm · {info.product.name}</h3>
      <p className="hint">{info.label}, khung {info.size.w} × {info.size.d} × {info.size.h} mm. Sửa số rồi bấm Enter: món dựng lại tại chỗ, giữ màu đã đổ.</p>
      {!!def.presets?.length && (
        <div className="chips" role="group" aria-label="Cỡ có sẵn">
          {def.presets.map((ps) => (
            <button key={ps.name} className={matchPreset(def, info.product.params) === ps.name ? 'chip on' : 'chip'}
              onClick={() => rebuild({ ...blockParams(def, info.product.params), ...ps.params }, `Đã đổi sang cỡ ${ps.name}, giữ màu đã đổ`)}>{ps.name}</button>
          ))}
        </div>
      )}
      <div className="block-form" role="group" aria-label="Thông số sản phẩm">
        {def.params.filter((p) => !(info.product.front && FRONT_REPLACES.includes(p.key))).map((p) => p.options ? (
          <label key={p.key} className="field block-param"><span>{p.label}</span>
            <select value={draft[p.key] ?? p.def} onChange={(e) => rebuild({ [p.key]: Number(e.target.value) })}>
              {p.options.map((o, i) => <option key={o} value={i}>{o}</option>)}
            </select>
          </label>
        ) : (
          <label key={p.key} className="field block-param"><span>{p.label}{p.step === 1 ? '' : ' (mm)'}</span>
            <input type="number" min={p.min} max={p.max} step={p.step ?? 10} value={draft[p.key] ?? p.def}
              onChange={(e) => setDraft((cur) => ({ ...cur, [p.key]: Number(e.target.value) }))}
              onBlur={() => commit(p.key)}
              onKeyDown={(e) => { if (e.key === 'Enter') commit(p.key) }} />
          </label>
        ))}
      </div>
      {hasFront(info.product.block) && (
        <>
          <div className="chips">
            {info.product.front
              ? <button className="chip" onClick={() => setFrontOpen(!frontOpen)}>{frontOpen ? 'Ẩn chia mặt trước' : 'Sửa chia mặt trước'}</button>
              : <button className="chip" onClick={() => { setFrontOpen(true); rebuild({ front: defaultFront(info.product.block, info.product.params)! }, 'Đã chuyển sang chia mặt trước theo khoang, giữ màu đã đổ') }}>Chia mặt trước (khoang treo, ngăn kéo…)</button>}
          </div>
          {info.product.front && !frontOpen && <p className="hint">{frontText(info.product.front)}</p>}
          {info.product.front && frontOpen && <FrontEditor compact block={info.product.block} params={info.product.params} front={info.product.front} onChange={(f) => rebuild({ front: f }, 'Đã chia lại mặt trước, giữ màu đã đổ')} />}
        </>
      )}
      {info.issues.length > 0 ? (
        <div className="product-issues" role="status">
          {info.issues.map((i, k) => <p key={k} className="hint warn">{i.message}</p>)}
          {info.issues.some((i) => i.fix) && <div className="chips"><button className="chip on" onClick={() => rebuild(issuesFix(info.issues), 'Đã sửa theo kích thước chuẩn')}>Sửa theo chuẩn</button></div>}
        </div>
      ) : <p className="hint">Kích thước hợp thói quen dùng phổ biến.</p>}
    </>
  )
}
