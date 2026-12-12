/**
 * Luồng B "Từ ảnh" ở bước 1 của Tạo sản phẩm: thả ảnh một món, phần mềm tự khoanh món (tách nền),
 * lấy màu chủ đạo, khớp mã vật liệu theo ΔE; người dùng chọn loại (hoặc hỏi AI), gõ một số đo biết trước,
 * chấm lại màu từng bộ phận nếu cần, rồi "Dùng kết quả này" để sửa tiếp ở bước 2.
 * Không có mạng vẫn chạy (trừ nút Hỏi AI khi máy cũng chưa có model Ollama).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { blockDef } from '@core/blocks'
import { dominantColors, imageGuessPrompt, materialForColor, parseImageGuess, photoAxes, sampleColor, sizeFromPhoto, type ColorPick, type ImageColor, type PixelBox } from '@core/imageProduct'
import { removeBackground } from '@core/imageTo3d'
import type { Material3 } from '@core/model3d'
import { emptyModel } from '@core/model3d'
import { buildProduct } from '@core/products'
import { paintRoles, PRODUCT_ROOMS, productType, productTypes } from '@core/productTypes'
import type { ABlock, AMsg } from '@core/assistant'
import type { Swatch } from '@core/swatches'
import { thumbFor } from './materialTex'

type Notify = (t: string, tone?: 'ok' | 'error') => void
export interface PhotoResult { block: string; params: Record<string, number>; paints: Record<string, Material3>; name?: string }

export interface Pic { url: string; w: number; h: number; rgba: Uint8ClampedArray; cut: Uint8ClampedArray; cutOk: boolean }

const MAX_SIDE = 900
// Vai trò nhận màu chủ đạo trước (màu nhiều nhất vào mặt nhìn thấy nhiều nhất)
export const MAIN_ROLES = ['canh', 'ngan-keo', 'mat-ban', 'nem', 'mat-ngoi', 'than', 'hong', 'khung', 'dau-giuong', 'tua-lung', 'chan', 'tay-nam']
const COUNT_KEYS = [['doors', 'Số cánh'], ['drawers', 'Số ngăn kéo'], ['shelves', 'Số đợt']] as const

export async function loadPic(file: Blob): Promise<Pic> {
  // Trang chỉ cho ảnh 'self' và data: (CSP), nên đọc thành data URL thay vì blob:
  const url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('Không đọc được tệp ảnh')); r.readAsDataURL(file) })
  {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Không đọc được ảnh')); i.src = url })
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k))
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0, w, h)
    const rgba = ctx.getImageData(0, 0, w, h).data
    const cut = new Uint8ClampedArray(rgba)
    const r = removeBackground(cut, w, h, 32)
    // Tách nền ăn quá nửa ảnh hoặc gần như không ăn gì thì coi như không tách được (nền rối)
    const clear = r.hadAlpha ? 1 : r.removed / (w * h)
    return { url: c.toDataURL('image/jpeg', 0.9), w, h, rgba, cut, cutOk: r.hadAlpha || (clear > 0.03 && clear < 0.85) }
  }
}

/** Khung bao các điểm còn lại sau khi tách nền. */
function opaqueBox(a: Uint8ClampedArray, w: number, h: number): PixelBox | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[(y * w + x) * 4 + 3]! >= 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** Hỏi AI nhìn ảnh: AI Socin trước, không được thì model trên máy (Ollama). */
export async function askVision(dataUrl: string, prompt: string = imageGuessPrompt(), context = 'Màn Tạo sản phẩm, đọc ảnh mẫu'): Promise<{ text: string; engine: string }> {
  const m = /^data:(image\/\w+);base64,(.+)$/.exec(dataUrl)
  if (!m) throw new Error('Ảnh không hợp lệ')
  const content: ABlock[] = [{ type: 'image', source: { type: 'base64', media_type: m[1]!, data: m[2]! } }, { type: 'text', text: prompt }]
  const messages: AMsg[] = [{ role: 'user', content }]
  const textOf = (bs: ABlock[]) => bs.map((b) => (b.type === 'text' ? b.text : '')).join('\n')
  let err = ''
  try {
    const r = await window.sdraw.net('POST', '/v1/ai/agent', { messages, tools: [], context })
    const d = r.data as { content?: ABlock[]; error?: string }
    if (r.status === 200 && Array.isArray(d.content)) return { text: textOf(d.content), engine: 'AI Socin' }
    err = d?.error ?? `mã ${r.status}`
  } catch (e) { err = (e as Error).message }
  const st = await window.sdraw.llmStatus().catch(() => null)
  if (st?.ready) {
    const r = await window.sdraw.llmChat(messages, [], context)
    if (r.ok) return { text: textOf(r.content), engine: 'model trên máy' }
    err = r.error
  }
  throw new Error(`Chưa hỏi được AI (${err || 'chưa có mạng và máy chưa cài model'}). Chọn loại và gõ số đo bằng tay vẫn được.`)
}

export function PhotoProduct(props: { block: string; notify: Notify; onApply: (r: PhotoResult) => void; onDraft?: (r: PhotoResult) => void; onClose: () => void }) {
  const [pic, setPic] = useState<Pic | null>(null)
  const [box, setBox] = useState<PixelBox | null>(null)
  const [block, setBlock] = useState(props.block)
  const [axis, setAxis] = useState<'width' | 'height'>('width')
  const [known, setKnown] = useState('')
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [colors, setColors] = useState<Record<string, string>>({})
  const [picking, setPicking] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [aiNote, setAiNote] = useState('')
  const [name, setName] = useState<string | undefined>()
  const [swatches, setSwatches] = useState<Swatch[]>([])
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const types = useMemo(() => productTypes(), [])
  const def = blockDef(block)!

  useEffect(() => { void window.sdraw?.listSwatches?.().then(setSwatches).catch(() => {}) }, [])

  // Bộ phận của loại đang chọn (dựng thử cỡ phổ biến để biết có cánh, mặt bàn, chân...)
  const roles = useMemo(() => { const r = buildProduct(emptyModel(), block, {}); return paintRoles(r.model, r.groupIds).filter((x) => x.role !== 'thanh-treo' && x.role !== 'kinh') }, [block])
  const palette: ImageColor[] = useMemo(() => (pic ? dominantColors(pic.cutOk ? pic.cut : pic.rgba, pic.w, pic.h, { ...(box ? { box } : {}), k: 5 }).filter((c) => c.share >= 0.03) : []), [pic, box])

  // Màu chủ đạo tự rải vào các bộ phận chính (người dùng chưa chấm tay)
  const auto = useMemo(() => {
    const order = [...roles].sort((a, b) => (MAIN_ROLES.indexOf(a.role) + 1 || 99) - (MAIN_ROLES.indexOf(b.role) + 1 || 99))
    const out: Record<string, string> = {}
    order.slice(0, Math.min(2, palette.length)).forEach((r, i) => { out[r.role] = palette[i]!.hex })
    return out
  }, [roles, palette])
  const finalColors = { ...auto, ...colors }
  const picks: Record<string, ColorPick> = useMemo(() => Object.fromEntries(Object.entries(finalColors).filter(([r, hex]) => /^#[0-9a-fA-F]{6}$/.test(hex) && roles.some((x) => x.role === r)).map(([role, hex]) => [role, materialForColor(hex, { role, swatches })])), [JSON.stringify(finalColors), roles, swatches]) // eslint-disable-line react-hooks/exhaustive-deps

  const knownNum = Number(known)
  const size = useMemo(() => sizeFromPhoto(block, box ?? { w: pic?.w ?? 0, h: pic?.h ?? 0 }, { ...(knownNum > 0 ? { [axis]: knownNum } : {}), ...counts }), [block, box, pic, knownNum, axis, counts])
  const ax = photoAxes(block)

  const open = async (f: Blob | undefined | null) => {
    if (!f || !f.type.startsWith('image/')) { props.notify('Cần một tệp ảnh (jpg, png, webp)', 'error'); return }
    try {
      const p = await loadPic(f)
      setPic(p); setColors({}); setAiNote(''); setName(undefined)
      setBox(p.cutOk ? opaqueBox(p.cut, p.w, p.h) : { x: Math.round(p.w * 0.05), y: Math.round(p.h * 0.05), w: Math.round(p.w * 0.9), h: Math.round(p.h * 0.9) })
    } catch (e) { props.notify((e as Error).message, 'error') }
  }

  const toImg = (e: React.PointerEvent | React.MouseEvent) => {
    const el = imgRef.current!, r = el.getBoundingClientRect()
    return { x: Math.round(((e.clientX - r.left) / r.width) * pic!.w), y: Math.round(((e.clientY - r.top) / r.height) * pic!.h) }
  }
  const down = (e: React.PointerEvent) => {
    if (!pic) return
    const p = toImg(e)
    if (picking) {
      const hex = sampleColor(pic.rgba, pic.w, pic.h, p.x, p.y, 4)
      if (hex) setColors((c) => ({ ...c, [picking]: hex }))
      setPicking(null)
      return
    }
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    setDrag(p)
  }
  const move = (e: React.PointerEvent) => {
    if (!drag || !pic) return
    const p = toImg(e)
    const x = Math.max(0, Math.min(drag.x, p.x)), y = Math.max(0, Math.min(drag.y, p.y))
    setBox({ x, y, w: Math.min(pic.w, Math.max(drag.x, p.x)) - x, h: Math.min(pic.h, Math.max(drag.y, p.y)) - y })
  }
  const up = () => { setDrag(null); if (box && (box.w < 8 || box.h < 8)) setBox(null) }

  const ask = async () => {
    if (!pic) return
    setBusy(true)
    try {
      const { text, engine } = await askVision(pic.url)
      const g = parseImageGuess(text)
      if (!g) throw new Error(`AI (${engine}) trả lời không đúng dạng; chọn loại bằng tay nhé`)
      if (g.block) setBlock(g.block)
      if (g.name) setName(g.name)
      const b = blockDef(g.block ?? block)!
      const c: Record<string, number> = {}
      for (const [k] of COUNT_KEYS) if (g[k] && b.params.some((p) => p.key === k)) c[k] = g[k]!
      setCounts(c)
      if (!known && g.width) { setAxis('width'); setKnown(String(g.width)) }
      if (Object.keys(g.colors).length) setColors(g.colors)
      setAiNote(`${engine} đoán: ${productType(g.block ?? '')?.label ?? 'chưa rõ loại'}${g.width ? `, rộng khoảng ${g.width} mm` : ''}${g.height ? `, cao ${g.height} mm` : ''}. Số đo AI chỉ là ước lượng, sửa lại nếu anh biết số thật.`)
    } catch (e) { props.notify((e as Error).message, 'error') } finally { setBusy(false) }
  }

  const result: PhotoResult = useMemo(() => ({ block, params: size.params, paints: Object.fromEntries(Object.entries(picks).map(([r, p]) => [r, p.material])), ...(name ? { name } : {}) }), [block, size, picks, name])
  // Khung xem trước bên phải dựng theo kết quả đang đọc
  const onDraft = props.onDraft
  useEffect(() => { if (pic) onDraft?.(result) }, [result, pic]) // eslint-disable-line react-hooks/exhaustive-deps
  const apply = () => props.onApply(result)

  return (
    <div className="photo-product">
      <div className="row">
        <h2 className="grow">Tạo từ ảnh</h2>
        <button className="btn" onClick={props.onClose}>Chọn loại bằng tay</button>
      </div>
      <p className="hint">Thả ảnh chụp thẳng mặt trước món đồ (ảnh mẫu, ảnh khách gửi). Phần mềm tự khoanh món, lấy màu và tìm mã vật liệu gần nhất. Anh chọn loại, gõ một số đo biết trước, phần còn lại phần mềm suy ra.</p>
      {!pic ? (
        <label className="photo-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void open(e.dataTransfer.files[0]) }}>
          <input type="file" accept="image/*" onChange={(e) => void open(e.target.files?.[0])} />
          <strong>Thả ảnh vào đây</strong>
          <span className="hint">hoặc bấm để chọn ảnh</span>
        </label>
      ) : (
        <div className="photo-grid">
          <div className="photo-stage">
            <div className={picking ? 'photo-frame picking' : 'photo-frame'} style={{ aspectRatio: `${pic.w} / ${pic.h}` }}>
              <img ref={imgRef} src={pic.url} alt="Ảnh mẫu" draggable={false} onPointerDown={down} onPointerMove={move} onPointerUp={up} />
              {box && <div className="photo-box" style={{ left: `${(box.x / pic.w) * 100}%`, top: `${(box.y / pic.h) * 100}%`, width: `${(box.w / pic.w) * 100}%`, height: `${(box.h / pic.h) * 100}%` }} aria-hidden="true" />}
            </div>
            <p className="hint">{picking ? `Bấm vào chỗ ${roles.find((r) => r.role === picking)?.label.toLowerCase() ?? picking} trên ảnh để lấy màu.` : `Kéo trên ảnh để khoanh lại món đồ${pic.cutOk ? ' (đã tự khoanh theo nền)' : ''}. Khung khoanh sát món thì kích thước suy ra mới đúng.`}</p>
            <div className="row">
              <label className="btn photo-file">Đổi ảnh<input type="file" accept="image/*" hidden onChange={(e) => void open(e.target.files?.[0])} /></label>
              <button className="btn" disabled={busy} onClick={() => void ask()}>{busy ? 'Đang hỏi AI…' : 'Hỏi AI nhận món'}</button>
            </div>
            {aiNote && <p className="hint ok-line">{aiNote}</p>}
          </div>
          <div className="photo-form">
            <label className="field"><span>Loại sản phẩm</span>
              <select value={block} onChange={(e) => { setBlock(e.target.value); setCounts({}); setColors({}) }}>
                {PRODUCT_ROOMS.map((room) => (
                  <optgroup key={room} label={room}>
                    {types.filter((t) => t.room === room).map((t) => <option key={t.block} value={t.block}>{t.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <div className="row photo-known">
              <label className="field"><span>Số đo biết trước (mm)</span>
                <input type="number" min={100} max={12000} step={10} value={known} placeholder="vd 1600" onChange={(e) => setKnown(e.target.value)} />
              </label>
              <label className="field"><span>là chiều</span>
                <select value={axis} onChange={(e) => setAxis(e.target.value as 'width' | 'height')}>
                  <option value="width">{def.params.find((p) => p.key === ax.across)?.label ?? 'Rộng'}</option>
                  {ax.up && <option value="height">{def.params.find((p) => p.key === ax.up)?.label ?? 'Cao'}</option>}
                </select>
              </label>
            </div>
            {COUNT_KEYS.filter(([k]) => def.params.some((p) => p.key === k)).length > 0 && (
              <div className="row photo-known">
                {COUNT_KEYS.filter(([k]) => def.params.some((p) => p.key === k)).map(([k, label]) => {
                  const p = def.params.find((x) => x.key === k)!
                  return (
                    <label key={k} className="field"><span>{label} trên ảnh</span>
                      <input type="number" min={p.min} max={p.max} step={1} value={counts[k] ?? ''} placeholder={String(size.params[k] ?? p.def)} onChange={(e) => setCounts((c) => { const n = Number(e.target.value); const o = { ...c }; if (n > 0) o[k] = n; else delete o[k]; return o })} />
                    </label>
                  )
                })}
              </div>
            )}
            <p className="wizard-size">
              Suy ra: {def.params.filter((p) => !p.options && p.step !== 1 && ['width', 'depth', 'height', 'length', 'headboard', 'seatHeight'].includes(p.key)).map((p) => `${p.label.toLowerCase()} ${size.params[p.key]}`).join(' · ')} mm
            </p>
            {size.notes.map((n, i) => <p key={i} className="hint warn">{n}</p>)}
            {palette.length > 0 && (
              <div className="chips" role="group" aria-label="Màu chủ đạo trong ảnh">
                <span className="hint">Màu trong ảnh:</span>
                {palette.map((c) => <span key={c.hex} className="photo-dot" style={{ background: c.hex }} title={`${c.hex} · ${Math.round(c.share * 100)}%`} />)}
              </div>
            )}
            <div className="paint-rows">
              {roles.map((r) => {
                const pick = picks[r.role]
                return (
                  <div key={r.role} className="paint-row photo-role" role="group" aria-label={r.label}>
                    <span className="paint-label">{r.label}</span>
                    {pick ? (
                      <>
                        <span className="photo-dot" style={{ background: finalColors[r.role] }} title={`Màu ảnh ${finalColors[r.role]}`} />
                        <img className="photo-mat" src={thumbFor(pick.material)} alt="" />
                        <span className="photo-note">{pick.exact ? pick.material.name : 'Màu riêng theo ảnh'}<br /><span className="hint">{pick.exact ? `ΔE ${pick.match?.dE}${pick.match?.code ? ` · mã ${pick.match.code}` : ''}` : `bề mặt ${pick.surface?.toLowerCase() ?? '—'}; không có mã sẵn đủ gần (ΔE ${pick.match?.dE ?? '—'})`}</span></span>
                      </>
                    ) : <span className="hint photo-note">Giữ màu mặc định</span>}
                    <span className="grow" />
                    <div className="chips">
                      <button className={picking === r.role ? 'chip on' : 'chip'} disabled={!pic} onClick={() => setPicking(picking === r.role ? null : r.role)}>Chấm trên ảnh</button>
                      {palette.slice(0, 4).map((c) => <button key={c.hex} className="chip photo-chip" aria-label={`Dùng màu ${c.hex}`} title={c.hex} onClick={() => setColors((x) => ({ ...x, [r.role]: c.hex }))}><span className="photo-dot" style={{ background: c.hex }} /></button>)}
                      {finalColors[r.role] && <button className="chip" onClick={() => setColors((x) => { const o = { ...x }; delete o[r.role]; if (auto[r.role]) o[r.role] = ''; return o })}>Bỏ</button>}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="row">
              <span className="grow" />
              <button className="btn-cta" onClick={apply}>Dùng kết quả này, sửa tiếp</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
