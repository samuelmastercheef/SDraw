/**
 * Kéo thả ảnh thành model 3D trắng: tách nền, chọn loại sản phẩm và kích thước thật, gửi AI ở chế độ
 * chỉ dựng hình. Model về được đặt lên sàn, co đúng cỡ, bỏ màu; tuỳ chọn tách thành phần và nhận vai trò luôn.
 */
import { useEffect, useMemo, useState } from 'react'
import { GEN3D_PROVIDERS } from '@core/gen3d'
import { PROMPT3D_SKILLS } from '@core/prompt3d'
import { removeBackground, shapePrompt, standardSize } from '@core/imageTo3d'

export interface ImageTo3dResult {
  data: Uint8Array
  name: string
  skill?: string
  size: { width?: number; depth?: number; height?: number }
  splitParts: boolean
}

/** Tách nền ảnh trong trình duyệt (canvas), trả về PNG nền trong suốt, cạnh dài tối đa 1024 px. */
async function cutout(src: string): Promise<{ src: string; removed: number; hadAlpha: boolean }> {
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Không đọc được ảnh')); i.src = src })
  const k = Math.min(1, 1024 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0, c.width, c.height)
  const data = ctx.getImageData(0, 0, c.width, c.height)
  const r = removeBackground(data.data, c.width, c.height)
  ctx.putImageData(data, 0, 0)
  return { src: c.toDataURL('image/png'), removed: r.removed, hadAlpha: r.hadAlpha }
}

export function ImageTo3dDialog(props: {
  image: { src: string; name: string }
  defaultSkill?: string
  onClose: () => void
  onNotice: (t: string, tone?: 'ok' | 'error') => void
  onGlb: (r: ImageTo3dResult) => void
}) {
  const providers = useMemo(() => GEN3D_PROVIDERS.filter((p) => p.output === 'glb' && p.inputs.includes('image')), [])
  const [provider, setProvider] = useState(providers[0]!.id)
  const [keys, setKeys] = useState<Record<string, boolean>>({})
  const [skill, setSkill] = useState(props.defaultSkill ?? '')
  const [cut, setCut] = useState(true)
  const [shot, setShot] = useState<{ src: string; note: string } | null>(null)
  const [size, setSize] = useState<{ width?: number; depth?: number; height?: number }>({})
  const [split, setSplit] = useState(true)
  const [busy, setBusy] = useState<{ progress: number; text: string } | null>(null)

  useEffect(() => { void window.sdraw.gen3dStatus().then((g) => setKeys(Object.fromEntries(g.providers.map((p) => [p.id, p.hasKey])))).catch(() => undefined) }, [])
  useEffect(() => window.sdraw.onGen3dProgress((p) => setBusy({ progress: p.progress, text: p.text })), [])
  useEffect(() => {
    let alive = true
    if (!cut) { setShot({ src: props.image.src, note: 'Dùng ảnh gốc' }); return }
    void cutout(props.image.src).then((r) => { if (alive) setShot({ src: r.src, note: r.hadAlpha ? 'Ảnh đã có nền trong suốt' : r.removed ? 'Đã tách nền theo màu viền ảnh' : 'Không tìm thấy nền trơn để tách, dùng ảnh gốc' }) })
      .catch((e: Error) => props.onNotice(e.message, 'error'))
    return () => { alive = false }
  }, [cut, props.image.src]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const s = standardSize(skill); if (s) setSize({ width: s[0] }) }, [skill])

  const sel = providers.find((p) => p.id === provider)!
  const needKey = sel.where === 'cloud' && !keys[sel.id]
  const std = standardSize(skill)
  const num = (v: string) => { const n = Number(v); return n > 0 ? n : undefined }

  const go = async () => {
    if (!shot) return
    if (needKey) { props.onNotice(`Chưa có khoá ${sel.name}. Mở "Tạo hình bằng AI…" để lưu khoá, hoặc chọn Hunyuan3D trên máy.`, 'error'); return }
    setBusy({ progress: 0, text: 'Đang gửi ảnh…' })
    try {
      const r = await window.sdraw.gen3dRun({ provider, image: shot.src, prompt: shapePrompt(skill || undefined), shapeOnly: true })
      if (r.kind !== 'glb') throw new Error('Dịch vụ không trả mô hình')
      props.onGlb({ data: r.data, name: props.image.name.replace(/\.[^.]+$/, '') || r.name, ...(skill ? { skill } : {}), size, splitParts: split })
    } catch (e) { props.onNotice(`Không tạo được: ${(e as Error).message}`, 'error') } finally { setBusy(null) }
  }

  return (
    <div className="sheet-modal" role="dialog" aria-label="Ảnh thành model trắng" onClick={busy ? undefined : props.onClose}>
      <div className="sheet-box img3d-box" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h3 className="grow">Ảnh thành model 3D trắng</h3><button className="btn" disabled={!!busy} onClick={props.onClose}>Đóng</button></div>
        <div className="img3d-grid">
          <div className="img3d-preview">
            {shot ? <img src={shot.src} alt="Ảnh đầu vào" /> : <p className="hint">Đang xử lý ảnh…</p>}
            <label className="check"><input type="checkbox" checked={cut} onChange={(e) => setCut(e.target.checked)} /> Tách nền</label>
            {shot && <p className="hint">{shot.note}</p>}
          </div>
          <div className="img3d-form">
            <div className="field"><label htmlFor="i3p">Dựng bằng</label>
              <select id="i3p" value={provider} onChange={(e) => setProvider(e.target.value as typeof provider)}>
                {providers.map((p) => <option key={p.id} value={p.id}>{p.name}{p.where === 'cloud' ? (keys[p.id] ? '' : ' (chưa có khoá)') : ''}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="i3s">Loại sản phẩm</label>
              <select id="i3s" value={skill} onChange={(e) => setSkill(e.target.value)}>
                <option value="">Chưa chọn</option>
                {PROMPT3D_SKILLS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </div>
            <p className="hint">Kích thước thật (mm), chỉ cần một số, model co đều theo số đó.{std ? ` Chuẩn: ${std.join(' × ')}.` : ''}</p>
            <div className="row img3d-size">
              <div className="field"><label htmlFor="i3w">Rộng</label><input id="i3w" type="number" min={1} value={size.width ?? ''} onChange={(e) => setSize({ width: num(e.target.value) })} /></div>
              <div className="field"><label htmlFor="i3d">Sâu</label><input id="i3d" type="number" min={1} value={size.depth ?? ''} onChange={(e) => setSize({ depth: num(e.target.value) })} /></div>
              <div className="field"><label htmlFor="i3h">Cao</label><input id="i3h" type="number" min={1} value={size.height ?? ''} onChange={(e) => setSize({ height: num(e.target.value) })} /></div>
            </div>
            <label className="check"><input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} /> Tách thành phần và nhận vai trò ngay sau khi dựng</label>
            {busy
              ? (<div className="img3d-busy"><progress max={100} value={busy.progress} /> <span>{busy.text}</span> <button className="btn" onClick={() => void window.sdraw.gen3dCancel()}>Huỷ</button></div>)
              : <button className="btn-cta" disabled={!shot} onClick={() => void go()}>Dựng model trắng</button>}
            <p className="hint">Chế độ chỉ dựng hình, không tô vân: màu sẽ đổ bằng vật liệu thật ở bảng Thành phần.</p>
          </div>
        </div>
      </div>
    </div>
  )
}
