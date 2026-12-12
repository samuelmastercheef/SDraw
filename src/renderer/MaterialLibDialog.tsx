/**
 * Kho vật liệu thật CC0 (Poly Haven, ambientCG): tìm theo tên hoặc nhóm, bấm để tải ảnh màu, pháp tuyến, độ nhám
 * (lưu offline sau lần đầu) rồi đổ lên mặt hoặc thành phần đang chọn.
 */
import { useEffect, useState } from 'react'
import type { Material3 } from '@core/model3d'
import { LIB_CATEGORIES, MAT_SOURCES, libMaterial, type LibItem, type MatSource } from '@core/materialLib'
import { shrinkImage } from './materialTex'

/** Màu trung bình của ảnh (thu về 16×16), dạng #rrggbb. */
async function averageColor(src: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Không đọc được ảnh')); i.src = src })
  const c = document.createElement('canvas'); c.width = c.height = 16
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0, 16, 16)
  const d = ctx.getImageData(0, 0, 16, 16).data
  let r = 0, g = 0, b = 0
  for (let i = 0; i < d.length; i += 4) { r += d[i]!; g += d[i + 1]!; b += d[i + 2]! }
  const n = d.length / 4
  return '#' + [r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('')
}

type Src = MatSource | 'cached'

export function MaterialLibDialog(props: {
  onClose: () => void
  onPick: (m: Material3) => void
  onNotice: (t: string, tone?: 'ok' | 'error') => void
}) {
  const [source, setSource] = useState<Src>(() => { try { return (localStorage.getItem('sdraw.matlib.source') as Src) || 'polyhaven' } catch { return 'polyhaven' } })
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [offset, setOffset] = useState(0)
  const [res, setRes] = useState<{ items: (LibItem & { cached?: boolean })[]; total: number; offline: boolean } | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => { try { localStorage.setItem('sdraw.matlib.source', source) } catch { /* bỏ qua */ } }, [source])
  useEffect(() => {
    let alive = true
    setLoading(true)
    window.sdraw.matlibList({ source, q: query, ...(category ? { category } : {}), offset })
      .then((r) => { if (alive) setRes(r) })
      .catch((e: Error) => { if (alive) { setRes({ items: [], total: 0, offline: true }); props.onNotice(`Không mở được kho vật liệu: ${e.message}`, 'error') } })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [source, query, category, offset]) // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (item: LibItem) => {
    setBusy(item.id)
    try {
      const r = await window.sdraw.matlibGet(item)
      const [color, normal, rough] = await Promise.all([shrinkImage(r.color), r.normal ? shrinkImage(r.normal) : undefined, r.rough ? shrinkImage(r.rough) : undefined])
      const mat = libMaterial(r.item, { color, ...(normal ? { normal } : {}), ...(rough ? { rough } : {}) }, await averageColor(color))
      props.onPick(mat)
    } catch (e) { props.onNotice(`Không tải được vật liệu: ${(e as Error).message}`, 'error') } finally { setBusy(null) }
  }

  const PAGE = 60
  return (
    <div className="sheet-modal" role="dialog" aria-label="Kho vật liệu thật" onClick={busy ? undefined : props.onClose}>
      <div className="sheet-box matlib-box" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h3 className="grow">Kho vật liệu thật (CC0)</h3><button className="btn" disabled={!!busy} onClick={props.onClose}>Đóng</button></div>
        <div className="row matlib-bar">
          <select aria-label="Nguồn" value={source} onChange={(e) => { setSource(e.target.value as Src); setOffset(0) }}>
            {MAT_SOURCES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            <option value="cached">Đã tải (dùng offline)</option>
          </select>
          <form className="grow row" onSubmit={(e) => { e.preventDefault(); setQuery(q); setOffset(0) }}>
            <input className="grow" aria-label="Tìm vật liệu" placeholder="Tìm: oak, marble, linen…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn" type="submit">Tìm</button>
          </form>
        </div>
        <div className="chips">
          <button className={category ? 'chip' : 'chip on'} onClick={() => { setCategory(''); setOffset(0) }}>Tất cả</button>
          {LIB_CATEGORIES.map((c) => <button key={c.id} className={category === c.id ? 'chip on' : 'chip'} onClick={() => { setCategory(c.id); setOffset(0) }}>{c.label}</button>)}
        </div>
        {res?.offline && <p className="hint">Không kết nối được, đang hiện các vật liệu đã tải về máy.</p>}
        {loading && !res ? <p className="hint">Đang tải danh sách…</p> : null}
        <ul className="matlib-grid">
          {res?.items.map((it) => (
            <li key={`${it.source}:${it.id}`}>
              <button className="matlib-item" disabled={!!busy} title={`${it.name}${it.sizeMm ? ` (ô vân ${it.sizeMm} mm)` : ''}`} onClick={() => void pick(it)}>
                {it.thumb ? <img src={it.thumb} alt="" loading="lazy" /> : <span className="matlib-noimg" />}
                <span className="matlib-name">{it.name}</span>
                {busy === it.id ? <span className="matlib-tag">Đang tải…</span> : it.cached ? <span className="matlib-tag">Đã lưu</span> : null}
              </button>
            </li>
          ))}
        </ul>
        {res && !res.items.length && !loading ? <p className="hint">Không có vật liệu phù hợp.</p> : null}
        {res && res.total > PAGE ? (
          <div className="row">
            <button className="btn" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Trước</button>
            <span className="grow hint">{offset + 1}–{Math.min(offset + PAGE, res.total)} / {res.total}</span>
            <button className="btn" disabled={offset + PAGE >= res.total || loading} onClick={() => setOffset(offset + PAGE)}>Sau</button>
          </div>
        ) : null}
        <p className="hint">Vân Poly Haven và ambientCG dùng giấy phép CC0, được dùng cả cho dự án thương mại. Ảnh 1K (màu, pháp tuyến, độ nhám) được lưu trong máy sau lần tải đầu.</p>
      </div>
    </div>
  )
}
