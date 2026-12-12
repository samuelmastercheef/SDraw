/**
 * Bảng Thành phần ở màn Dựng 3D: tách mô hình thành thành phần, nhận vai trò theo loại sản phẩm,
 * đổ màu theo thành phần, phương án màu, và kho mẫu màu (tự đánh mã, tự mô tả, gợi ý theo thói quen).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { faceList, type Material3, type Model3 } from '@core/model3d'
import { creaseRegion, partGroups, splitParts, type SplitMode } from '@core/partSplit'
import { applyDefaultMaterials, applyScheme, applyVariant, deleteVariant, guessRoles, modelSkill, modelSkillList, paintParts, partRows, partSkill, partSkillList, saveVariant, setPartRole } from '@core/partSkills'
import { searchSwatches, suggestSwatches, type Swatch, type SwatchContext } from '@core/swatches'
import { MATERIAL_LIBRARY } from '@core/materials'
import { thumbFor } from './materialTex'

type Notify = (t: string, tone?: 'ok' | 'error') => void

/** Ghi vào kho mẫu màu các vật liệu vừa đổ cho thành phần (mỗi thành phần một lần dùng, kèm vai trò). */
export async function recordPaint(m: Model3, groupIds: string[], projectId?: string): Promise<Swatch[]> {
  const items: { material: Material3; ctx: SwatchContext }[] = []
  const category = modelSkill(m.productSkill)?.label
  for (const g of partGroups(m)) {
    if (!groupIds.includes(g.id)) continue
    const f = m.faces[g.faces[0]!]!
    const mat = f.material ? m.materials?.[f.material] : undefined
    if (mat) items.push({ material: mat, ctx: { partId: g.id, ...(g.role ? { role: g.role } : {}), ...(m.productSkill ? { modelSkill: m.productSkill } : {}), ...(category ? { category } : {}), ...(projectId ? { projectId } : {}) } })
  }
  if (!items.length || !window.sdraw?.recordSwatches) return []
  try { return await window.sdraw.recordSwatches(items) } catch { return [] }
}

export function PartsPanel(props: {
  model: Model3
  selected: string[]
  apply: (m: Model3) => void
  select: (faceIds: string[]) => void
  notify: Notify
  /** Id cục bộ của dự án đang liên kết (ghi vào nhật ký kho mẫu màu) */
  projectId?: string
}) {
  const { model, apply, notify } = props
  const [store, setStore] = useState<Swatch[]>([])
  const [q, setQ] = useState('')
  const [variantName, setVariantName] = useState('')
  const reload = useCallback(() => { void window.sdraw?.listSwatches?.().then(setStore).catch(() => undefined) }, [])
  useEffect(reload, [reload])

  const parts = useMemo(() => partRows(model), [model])
  const selGroups = useMemo(() => [...new Set(props.selected.map((id) => model.faces[id]?.group).filter((g): g is string => !!g))], [props.selected, model])
  const selRole = selGroups.length === 1 ? model.groups[selGroups[0]!]?.role : undefined
  const sk = modelSkill(model.productSkill)
  const shown = useMemo(() => (q.trim() ? searchSwatches(store, q).slice(0, 12) : suggestSwatches(store, { role: selRole, modelSkill: model.productSkill })), [store, q, selRole, model.productSkill])

  const run = (fn: () => Model3, done?: string) => { try { apply(fn()); if (done) notify(done) } catch (e) { notify((e as Error).message, 'error') } }
  const paintAndRecord = (next: Model3, groups: string[]) => { apply(next); void recordPaint(next, groups, props.projectId).then((r) => { if (r.length) reload() }) }

  const split = (mode: SplitMode) => run(() => {
    const scope = props.selected.length ? props.selected : undefined
    const r = splitParts(model, mode, scope)
    return r.model
  }, mode === 'islands' ? 'Đã tách theo mảnh rời' : 'Đã tách theo nếp gấp')

  const allGroups = () => partGroups(model).map((g) => g.id)

  return (
    <div className="parts-panel">
      <h3>Thành phần</h3>
      <div className="field"><label htmlFor="pskill">Loại sản phẩm</label>
        <select id="pskill" value={model.productSkill ?? ''} onChange={(e) => { const { productSkill: _p, ...rest } = model; apply(e.target.value ? { ...rest, productSkill: e.target.value } : rest) }}>
          <option value="">Chưa chọn</option>
          {modelSkillList().map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </div>
      <div className="chips">
        <button className="chip" title="Mảnh nào không dính nhau thành một thành phần" onClick={() => split('islands')}>Tách theo mảnh rời</button>
        <button className="chip" title="Dừng ở nếp gấp lõm (chỗ chân nối mặt bàn). Hợp với mô hình AI liền một khối" onClick={() => split('crease')}>Tách theo nếp gấp</button>
        {props.selected.length > 0 && <button className="chip" title="Chọn thêm các mặt liền vùng với mặt đang chọn, dừng ở nếp gấp" onClick={() => props.select(creaseRegion(model, props.selected[0]!))}>Chọn vùng liền</button>}
      </div>
      {parts.length > 0 && (
        <>
          <div className="chips">
            <button className="chip" onClick={() => run(() => guessRoles(model, model.productSkill, true).model, 'Đã nhận vai trò thành phần')}>Nhận vai trò tự động</button>
            <button className="chip" onClick={() => { try { const m = applyDefaultMaterials(guessRoles(model, model.productSkill).model); paintAndRecord(m, allGroups()) } catch (e) { notify((e as Error).message, 'error') } }}>Đổ vật liệu mặc định</button>
          </div>
          {sk && sk.schemes.length > 0 && (
            <div className="chips" role="group" aria-label="Phương án màu mẫu">
              {sk.schemes.map((sc) => <button key={sc.name} className="chip" onClick={() => { try { paintAndRecord(applyScheme(model, sc), allGroups()) } catch (e) { notify((e as Error).message, 'error') } }}>{sc.name}</button>)}
            </div>
          )}
          <ul className="side-list parts-list">
            {parts.map((p) => {
              const g = model.groups[p.groupId]
              const f = faceList(model).find((x) => x.group === p.groupId)
              const mat = f?.material ? model.materials?.[f.material] : undefined
              const on = selGroups.includes(p.groupId)
              return (
                <li key={p.groupId} className={on ? 'on' : ''}>
                  <button className="part-pick" onClick={() => props.select(faceList(model).filter((x) => x.group === p.groupId).map((x) => x.id))} title="Chọn thành phần">
                    {mat ? <img src={thumbFor(mat)} alt="" /> : <span className="part-dot" style={{ background: f?.color ?? '#d9dee4' }} />}
                    <span>{g?.name ?? p.name}</span>
                  </button>
                  <select aria-label={`Vai trò của ${p.name}`} value={g?.role ?? ''} onChange={(e) => run(() => setPartRole(model, p.groupId, e.target.value || undefined))}>
                    <option value="">Vai trò…</option>
                    {(sk ? [...sk.parts.map((r) => partSkill(r)!).filter(Boolean), ...partSkillList().filter((x) => !sk.parts.includes(x.id))] : partSkillList()).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                  </select>
                  <small>{p.qty} {p.unit}{p.code ? ` · ${p.code}` : ''}</small>
                </li>
              )
            })}
          </ul>
          {selRole && partSkill(selRole) && (
            <>
              <p className="hint">{partSkill(selRole)!.label}{partSkill(selRole)!.thickness ? `, dày chuẩn ${partSkill(selRole)!.thickness} mm` : ''}{partSkill(selRole)!.cleanup ? `. ${partSkill(selRole)!.cleanup}` : ''}.</p>
              <div className="mat-grid" role="group" aria-label="Vật liệu hợp với thành phần">
                {partSkill(selRole)!.materials.map((id) => {
                  const mt = model.materials?.[id] ?? undefined
                  return <MatButton key={id} id={id} mat={mt} onPick={(m) => { try { paintAndRecord(paintParts(model, selGroups, { material: m }), selGroups) } catch (e) { notify((e as Error).message, 'error') } }} />
                })}
              </div>
            </>
          )}
          <h4 className="model3d-sub">Phương án màu</h4>
          <div className="row parts-variant">
            <input aria-label="Tên phương án" placeholder="vd Óc chó + vải be" value={variantName} onChange={(e) => setVariantName(e.target.value)} />
            <button className="chip" onClick={() => run(() => { const r = saveVariant(model, variantName || `Phương án ${Object.keys(model.variants ?? {}).length + 1}`); setVariantName(''); return r.model }, 'Đã lưu phương án màu')}>Lưu</button>
          </div>
          {Object.values(model.variants ?? {}).length > 0 && (
            <div className="chips">
              {Object.values(model.variants ?? {}).map((v) => (
                <span key={v.id} className="variant-chip">
                  <button className="chip" onClick={() => run(() => applyVariant(model, v.id), `Đã áp "${v.name}"`)}>{v.name}</button>
                  <button className="chip danger" aria-label={`Xoá phương án ${v.name}`} onClick={() => run(() => deleteVariant(model, v.id))}>×</button>
                </span>
              ))}
            </div>
          )}
        </>
      )}
      <h4 className="model3d-sub">Kho mẫu màu {store.length > 0 && <small>· {store.length} mẫu</small>}</h4>
      <div className="field"><input aria-label="Tìm mẫu màu" placeholder="Tìm mã SD-…, mã hãng, tên, mô tả" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {shown.length === 0
        ? <p className="hint">Chưa có mẫu nào. Mỗi lần đổ vật liệu cho thành phần, S Draw tự lưu mẫu, đánh mã và viết mô tả.</p>
        : (
          <ul className="side-list swatch-list">
            {shown.map((s) => (
              <li key={s.code}>
                <button className="part-pick" disabled={!selGroups.length} title={selGroups.length ? 'Đổ mẫu này cho thành phần đang chọn' : 'Chọn một thành phần để đổ mẫu'}
                  onClick={() => { try { paintAndRecord(paintParts(model, selGroups, { material: s.material }), selGroups) } catch (e) { notify((e as Error).message, 'error') } }}>
                  <img src={thumbFor(s.material)} alt="" />
                  <span><b>{s.code}</b> {s.name}{s.material.code ? ` · ${s.material.code}` : ''}<br /><small>{s.description}</small></span>
                </button>
                <SwatchEdit swatch={s} onSaved={reload} notify={notify} />
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}

function MatButton(props: { id: string; mat?: Material3; onPick: (id: string) => void }) {
  return (
    <button className="mat" title={props.mat?.name ?? props.id} aria-label={`Vật liệu ${props.mat?.name ?? props.id}`} onClick={() => props.onPick(props.id)}>
      <LibThumb id={props.id} mat={props.mat} />
    </button>
  )
}

function LibThumb(props: { id: string; mat?: Material3 }) {
  const m = props.mat ?? MATERIAL_LIBRARY.find((x) => x.id === props.id)
  return m ? <img src={thumbFor(m)} alt="" /> : null
}

/** Sửa tên, mô tả, thẻ của một mẫu (lưu vào kho, ghi nhật ký). */
function SwatchEdit(props: { swatch: Swatch; onSaved: () => void; notify: Notify }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(props.swatch.name)
  const [desc, setDesc] = useState(props.swatch.description)
  const [tags, setTags] = useState(props.swatch.tags.join(', '))
  if (!open) return <button className="chip" onClick={() => { setName(props.swatch.name); setDesc(props.swatch.description); setTags(props.swatch.tags.join(', ')); setOpen(true) }}>Sửa</button>
  const save = async () => {
    try {
      await window.sdraw.editSwatch(props.swatch.code, { name, description: desc, tags: tags.split(',') })
      setOpen(false); props.onSaved(); props.notify(`Đã lưu mẫu ${props.swatch.code}`)
    } catch (e) { props.notify((e as Error).message, 'error') }
  }
  return (
    <div className="swatch-edit">
      <input aria-label="Tên mẫu" value={name} onChange={(e) => setName(e.target.value)} />
      <textarea aria-label="Mô tả mẫu" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} />
      <input aria-label="Thẻ, cách nhau bằng dấu phẩy" placeholder="thẻ, cách nhau bằng dấu phẩy" value={tags} onChange={(e) => setTags(e.target.value)} />
      <div className="chips"><button className="chip on" onClick={() => void save()}>Lưu</button><button className="chip" onClick={() => setOpen(false)}>Huỷ</button></div>
    </div>
  )
}
