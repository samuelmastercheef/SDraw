/**
 * Chọn màu theo mã thật ở bước Chọn màu: tìm mã RAL có sẵn hoặc mã hãng đã nạp (CSV), bấm để đổ cho một bộ phận.
 * Bảng mã hãng lưu trên máy này (localStorage), nạp lại được bất cứ lúc nào.
 */
import { useMemo, useState } from 'react'
import { asColorCodes, builtinCodes, codeLabel, colorCodeMaterial, parseColorTable, searchColorCodes, type ColorCode } from '@core/colorCodes'
import type { Material3 } from '@core/model3d'

const KEY = 'sdraw.colorCodes'
export function loadBrandCodes(): ColorCode[] {
  try { return asColorCodes(JSON.parse(localStorage.getItem(KEY) ?? '[]')) } catch { return [] }
}
function saveBrandCodes(list: ColorCode[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list.map(({ lab: _l, ...c }) => c))) } catch { /* bỏ qua */ }
}

export function ColorCodePicker(props: { roles: { role: string; label: string }[]; onPick: (role: string, m: Material3) => void }) {
  const [q, setQ] = useState('')
  const [role, setRole] = useState(props.roles[0]?.role ?? '')
  const [brand, setBrand] = useState('')
  const [brandCodes, setBrandCodes] = useState<ColorCode[]>(loadBrandCodes)
  const [note, setNote] = useState('')
  const all = useMemo(() => [...brandCodes, ...builtinCodes()], [brandCodes])
  const hits = useMemo(() => searchColorCodes(q, all, 18), [q, all])
  const systems = useMemo(() => [...new Set(brandCodes.map((c) => c.system))], [brandCodes])

  const load = async (f: File | undefined) => {
    if (!f) return
    const text = await f.text()
    const r = parseColorTable(text, brand.trim() || f.name.replace(/\.\w+$/, ''))
    if (!r.codes.length) { setNote(`Không đọc được mã nào trong ${f.name}. Cần các cột: mã, tên, mã màu (#rrggbb).`); return }
    // Nạp lại cùng hãng thì thay bảng cũ của hãng đó
    const names = new Set(r.codes.map((c) => c.system))
    const next = [...brandCodes.filter((c) => !names.has(c.system)), ...r.codes]
    setBrandCodes(next); saveBrandCodes(next)
    setNote(`Đã nạp ${r.codes.length} mã của ${[...names].join(', ')}${r.skipped ? `, bỏ ${r.skipped} dòng không đọc được` : ''}.`)
  }

  return (
    <details className="code-picker">
      <summary>Chọn theo mã màu thật (RAL{systems.length ? `, ${systems.join(', ')}` : ''})</summary>
      <div className="row code-search">
        <label className="field grow"><span>Mã hoặc tên màu</span>
          <input value={q} placeholder="vd RAL 9010, 7016, trắng ngà, xám" onChange={(e) => setQ(e.target.value)} />
        </label>
        <label className="field"><span>Đổ cho</span>
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            {props.roles.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
          </select>
        </label>
      </div>
      {q && !hits.length && <p className="hint">Không thấy mã nào khớp "{q}".</p>}
      <div className="code-grid">
        {hits.map((c) => (
          <button key={`${c.system}-${c.code}`} className="code-chip" title={`${codeLabel(c)} ${c.name} ${c.hex}`} onClick={() => { props.onPick(role, colorCodeMaterial(c)); setNote(`Đã đổ ${codeLabel(c)} cho ${props.roles.find((r) => r.role === role)?.label.toLowerCase() ?? role}.`) }}>
            <span className="code-dot" style={{ background: c.hex }} />
            <strong>{codeLabel(c)}</strong>
            <span className="hint">{c.name}</span>
          </button>
        ))}
      </div>
      <div className="row code-import">
        <label className="field"><span>Tên hãng</span><input value={brand} placeholder="vd An Cường" onChange={(e) => setBrand(e.target.value.slice(0, 40))} /></label>
        <label className="btn code-file">Nạp bảng mã hãng (CSV)<input type="file" accept=".csv,.tsv,.txt" hidden onChange={(e) => { void load(e.target.files?.[0]); e.target.value = '' }} /></label>
        {brandCodes.length > 0 && <button className="btn" onClick={() => { setBrandCodes([]); saveBrandCodes([]); setNote('Đã xoá các bảng mã hãng.') }}>Xoá bảng mã hãng ({brandCodes.length})</button>}
      </div>
      <p className="hint">{note || 'Bảng CSV gồm các cột: mã, tên, mã màu (#rrggbb hoặc r,g,b), vân (gỗ, đá, trơn; tuỳ chọn), hãng (tuỳ chọn). Màu trên màn hình chỉ gần đúng, đối chiếu tấm mẫu thật trước khi đặt hàng.'}</p>
    </details>
  )
}
