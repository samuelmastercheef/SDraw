/**
 * "Ảnh cả phòng" ở bước 1 của Tạo sản phẩm: thả ảnh một căn phòng, khoanh từng món (kéo trên ảnh hoặc hỏi AI
 * tìm các món), chọn loại cho từng món, gõ bề rộng thật của một món. Phần mềm suy kích thước các món còn lại theo
 * tỉ lệ ảnh, lấy màu trong từng khung, xếp món sát tường thành hàng, món giữa phòng lên phía trước, rồi dựng cả
 * phòng sang Dựng 3D. Không có mạng vẫn khoanh tay được.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { blockDef } from '@core/blocks'
import { dominantColors, type PixelBox } from '@core/imageProduct'
import { emptyModel } from '@core/model3d'
import { buildProduct } from '@core/products'
import { paintRoles, PRODUCT_ROOMS, productTypes } from '@core/productTypes'
import { parseRoomGuess, roomFromPhoto, roomGuessPrompt, type RoomItem, type RoomResult } from '@core/roomPhoto'
import type { Swatch } from '@core/swatches'
import { askVision, loadPic, MAIN_ROLES, type Pic } from './PhotoProduct'

type Notify = (t: string, tone?: 'ok' | 'error') => void

const COLORS = ['#1f8a8a', '#d9822b', '#7a5cc2', '#c23c5a', '#3b7dd8', '#5a9a3a', '#a0662a', '#5f6b7a']

const rolesCache = new Map<string, string[]>()
function rolesOf(block: string): string[] {
  let r = rolesCache.get(block)
  if (!r) {
    const b = buildProduct(emptyModel(), block, {})
    r = paintRoles(b.model, b.groupIds).map((x) => x.role).filter((x) => x !== 'thanh-treo' && x !== 'kinh')
    rolesCache.set(block, r)
  }
  return r
}

/** Màu chủ đạo trong khung rải vào hai bộ phận chính của loại. */
function autoColors(pic: Pic, box: PixelBox, block: string): Record<string, string> {
  const pal = dominantColors(pic.rgba, pic.w, pic.h, { box, k: 4 }).filter((c) => c.share >= 0.05)
  const order = [...rolesOf(block)].sort((a, b) => (MAIN_ROLES.indexOf(a) + 1 || 99) - (MAIN_ROLES.indexOf(b) + 1 || 99))
  const out: Record<string, string> = {}
  if (pal[0] && order[0]) out[order[0]] = pal[0].hex
  if (pal[1] && order[1] && pal[1].share >= 0.2) out[order[1]] = pal[1].hex
  return out
}

export function RoomPhoto(props: { notify: Notify; swatches?: Swatch[]; onDraft?: (r: RoomResult | null) => void; onOpen: (r: RoomResult) => void; onClose: () => void }) {
  const [pic, setPic] = useState<Pic | null>(null)
  const [items, setItems] = useState<RoomItem[]>([])
  const [sel, setSel] = useState<number | null>(null)
  const [nextBlock, setNextBlock] = useState('tu-ao')
  const [wallWidth, setWallWidth] = useState('')
  const [drag, setDrag] = useState<{ x: number; y: number; box?: PixelBox } | null>(null)
  const [busy, setBusy] = useState(false)
  const [aiNote, setAiNote] = useState('')
  const imgRef = useRef<HTMLImageElement>(null)
  const types = useMemo(() => productTypes(), [])

  const result = useMemo(() => {
    if (!pic || !items.length) return null
    const ww = Number(wallWidth)
    return roomFromPhoto(items, { image: { w: pic.w, h: pic.h }, ...(ww > 0 ? { wallWidth: ww } : {}), ...(props.swatches ? { swatches: props.swatches } : {}) })
  }, [pic, items, wallWidth, props.swatches])
  const onDraft = props.onDraft
  useEffect(() => { onDraft?.(result) }, [result]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = async (f: Blob | undefined | null) => {
    if (!f || !f.type.startsWith('image/')) { props.notify('Cần một tệp ảnh (jpg, png, webp)', 'error'); return }
    try { setPic(await loadPic(f)); setItems([]); setSel(null); setAiNote('') } catch (e) { props.notify((e as Error).message, 'error') }
  }
  const patch = (i: number, p: Partial<RoomItem>) => setItems((xs) => xs.map((x, k) => (k === i ? { ...x, ...p } : x)))
  const remove = (i: number) => { setItems((xs) => xs.filter((_, k) => k !== i)); setSel(null) }

  const toImg = (e: React.PointerEvent) => {
    const r = imgRef.current!.getBoundingClientRect()
    return { x: Math.round(((e.clientX - r.left) / r.width) * pic!.w), y: Math.round(((e.clientY - r.top) / r.height) * pic!.h) }
  }
  const down = (e: React.PointerEvent) => { if (!pic) return; (e.target as Element).setPointerCapture?.(e.pointerId); setDrag(toImg(e)) }
  const move = (e: React.PointerEvent) => {
    if (!drag || !pic) return
    const p = toImg(e)
    const x = Math.max(0, Math.min(drag.x, p.x)), y = Math.max(0, Math.min(drag.y, p.y))
    setDrag({ ...drag, box: { x, y, w: Math.min(pic.w, Math.max(drag.x, p.x)) - x, h: Math.min(pic.h, Math.max(drag.y, p.y)) - y } })
  }
  const up = () => {
    const b = drag?.box
    setDrag(null)
    if (!pic || !b || b.w < 12 || b.h < 12) return
    setItems((xs) => [...xs, { block: nextBlock, box: b, colors: autoColors(pic, b, nextBlock) }])
    setSel(items.length)
  }

  const ask = async () => {
    if (!pic) return
    setBusy(true)
    try {
      const { text, engine } = await askVision(pic.url, roomGuessPrompt(), 'Màn Tạo sản phẩm, đọc ảnh cả phòng')
      const found = parseRoomGuess(text, { w: pic.w, h: pic.h })
      if (!found.length) throw new Error(`AI (${engine}) không tìm ra món nào đọc được; khoanh tay từng món nhé`)
      // Màu AI không đưa thì lấy trong khung ảnh
      setItems(found.map((it) => (it.colors && Object.keys(it.colors).length ? it : { ...it, colors: autoColors(pic, it.box, it.block) })))
      setSel(null)
      setAiNote(`${engine} tìm thấy ${found.length} món. Khung và loại AI đoán có thể lệch, kéo khoanh lại hoặc đổi loại nếu cần; gõ bề rộng thật của một món để các món khác suy theo.`)
    } catch (e) { props.notify((e as Error).message, 'error') } finally { setBusy(false) }
  }

  const placedOf = (i: number) => result?.placed.find((p) => p.index === i)
  const hasMeasure = items.some((it) => it.width || it.height) || Number(wallWidth) > 0

  return (
    <div className="photo-product room-photo">
      <div className="row">
        <h2 className="grow">Ảnh cả phòng</h2>
        <button className="btn" onClick={props.onClose}>Quay lại chọn loại</button>
      </div>
      <p className="hint">Thả ảnh chụp cả căn phòng hoặc một góc phòng. Khoanh từng món (hoặc nhờ AI tìm), chọn loại, gõ bề rộng thật của một món; phần mềm suy kích thước các món còn lại, lấy màu và dựng cả phòng thành 3D.</p>
      {!pic ? (
        <label className="photo-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void open(e.dataTransfer.files[0]) }}>
          <input type="file" accept="image/*" onChange={(e) => void open(e.target.files?.[0])} />
          <strong>Thả ảnh phòng vào đây</strong>
          <span className="hint">hoặc bấm để chọn ảnh</span>
        </label>
      ) : (
        <div className="photo-grid">
          <div className="photo-stage">
            <div className="photo-frame" style={{ aspectRatio: `${pic.w} / ${pic.h}` }}>
              <img ref={imgRef} src={pic.url} alt="Ảnh phòng" draggable={false} onPointerDown={down} onPointerMove={move} onPointerUp={up} />
              {items.map((it, i) => (
                <div key={i} className={sel === i ? 'room-box on' : 'room-box'} style={{ left: `${(it.box.x / pic.w) * 100}%`, top: `${(it.box.y / pic.h) * 100}%`, width: `${(it.box.w / pic.w) * 100}%`, height: `${(it.box.h / pic.h) * 100}%`, borderColor: COLORS[i % COLORS.length] }} aria-hidden="true">
                  <span style={{ background: COLORS[i % COLORS.length] }}>{i + 1}</span>
                </div>
              ))}
              {drag?.box && <div className="room-box drawing" style={{ left: `${(drag.box.x / pic.w) * 100}%`, top: `${(drag.box.y / pic.h) * 100}%`, width: `${(drag.box.w / pic.w) * 100}%`, height: `${(drag.box.h / pic.h) * 100}%` }} aria-hidden="true" />}
            </div>
            <div className="row room-next">
              <label className="field grow"><span>Khoanh món mới là</span>
                <select value={nextBlock} onChange={(e) => setNextBlock(e.target.value)}>
                  {PRODUCT_ROOMS.map((room) => <optgroup key={room} label={room}>{types.filter((t) => t.room === room).map((t) => <option key={t.block} value={t.block}>{t.label}</option>)}</optgroup>)}
                </select>
              </label>
            </div>
            <p className="hint">Kéo trên ảnh để khoanh sát một món. Khoanh xong đổi loại, số đo ở danh sách bên phải.</p>
            <div className="row">
              <label className="btn photo-file">Đổi ảnh<input type="file" accept="image/*" hidden onChange={(e) => void open(e.target.files?.[0])} /></label>
              <button className="btn" disabled={busy} onClick={() => void ask()}>{busy ? 'Đang hỏi AI…' : 'Hỏi AI tìm các món'}</button>
              {items.length > 0 && <button className="btn" onClick={() => { setItems([]); setSel(null) }}>Xoá hết khung</button>}
            </div>
            {aiNote && <p className="hint ok-line">{aiNote}</p>}
          </div>
          <div className="photo-form">
            <label className="field"><span>Bề rộng thật của cả khung ảnh ở mặt tường (mm, nếu biết)</span>
              <input type="number" min={500} max={20000} step={10} value={wallWidth} placeholder="vd 4200" onChange={(e) => setWallWidth(e.target.value)} />
            </label>
            {!items.length && <p className="hint">Chưa có món nào. Kéo trên ảnh để khoanh, hoặc bấm "Hỏi AI tìm các món".</p>}
            <div className="room-items">
              {items.map((it, i) => {
                const def = blockDef(it.block)
                const pl = placedOf(i)
                return (
                  <div key={i} className={sel === i ? 'room-item on' : 'room-item'} onClick={() => setSel(i)} role="group" aria-label={`Món ${i + 1}`}>
                    <span className="room-no" style={{ background: COLORS[i % COLORS.length] }}>{i + 1}</span>
                    <div className="room-fields">
                      <div className="row">
                        <select aria-label="Loại" value={it.block} onChange={(e) => patch(i, { block: e.target.value, colors: pic ? autoColors(pic, it.box, e.target.value) : {} })}>
                          {PRODUCT_ROOMS.map((room) => <optgroup key={room} label={room}>{types.filter((t) => t.room === room).map((t) => <option key={t.block} value={t.block}>{t.label}</option>)}</optgroup>)}
                        </select>
                        <select aria-label="Vị trí" value={it.wall === undefined ? 'auto' : it.wall ? 'wall' : 'mid'} onChange={(e) => { const v = e.target.value; const p: Partial<RoomItem> = {}; if (v !== 'auto') p.wall = v === 'wall'; setItems((xs) => xs.map((x, k) => { if (k !== i) return x; const { wall: _w, ...rest } = x; return { ...rest, ...p } })) }}>
                          <option value="auto">Tự đoán vị trí</option>
                          <option value="wall">Sát tường</option>
                          <option value="mid">Giữa phòng</option>
                        </select>
                      </div>
                      <div className="row">
                        <label className="field"><span>Rộng thật (mm)</span>
                          <input type="number" min={200} max={12000} step={10} value={it.width ?? ''} placeholder={pl ? String(pl.size.w) : ''} onChange={(e) => { const n = Number(e.target.value); setItems((xs) => xs.map((x, k) => { if (k !== i) return x; const { width: _w, ...rest } = x; return n > 0 ? { ...rest, width: n } : rest })) }} />
                        </label>
                        <span className="room-colors">{Object.values(it.colors ?? {}).map((c) => <span key={c} className="photo-dot" style={{ background: c }} title={c} />)}</span>
                        <span className="grow" />
                        <button className="chip" onClick={(e) => { e.stopPropagation(); remove(i) }}>Bỏ</button>
                      </div>
                      {pl && <p className="hint">{it.name ?? def?.label}: {pl.size.w} × {pl.size.d} × {pl.size.h} mm · {pl.wall ? 'sát tường' : 'giữa phòng'} · cỡ theo {pl.source}</p>}
                    </div>
                  </div>
                )
              })}
            </div>
            {result && (
              <>
                <p className="wizard-size">Phòng dựng ra khoảng {(result.room.w / 1000).toFixed(1)} × {(result.room.d / 1000).toFixed(1)} m, {result.placed.length} món{result.mmPerPx ? ` · tỉ lệ ${result.mmPerPx} mm/điểm ảnh` : ''}</p>
                {result.notes.slice(0, 4).map((n, i) => <p key={i} className="hint warn">{n}</p>)}
                {!hasMeasure && <p className="hint">Ảnh chụp có phối cảnh nên kích thước chỉ gần đúng. Món xa máy (sát tường) cùng tỉ lệ với nhau; sửa từng món ở Dựng 3D.</p>}
              </>
            )}
            <div className="row">
              <span className="grow" />
              <button className="btn-cta" disabled={!result} onClick={() => result && props.onOpen(result)}>Dựng cả phòng ở Dựng 3D</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
