/**
 * Chia mặt trước tủ bằng kéo thả (bước 3 của Tạo sản phẩm, và trong bảng Sản phẩm):
 * kéo một loại ô (khoang treo, đợt, ngăn kéo, hộc mở, cánh kính) thả vào ô; kéo vách để đổi bề rộng, chiều cao;
 * hoặc bấm ô rồi sửa bằng số. Hình vẽ đúng tỉ lệ, lấy từ cùng phép tính với hình 3D.
 */
import { useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import {
  addColumn, doorCount, doorSpans, dragColumnDivider, dragZoneDivider, frontCells, frontFrame, FRONT_PRESETS, removeColumn, removeZone,
  setColumnWidth, setZoneCount, setZoneHeight, setZoneKind, splitZone, ZONE_KINDS, zoneKind, type FrontLayout, type ZoneKind
} from '@core/front'

const T = 18
const FILL: Record<ZoneKind, string> = { treo: '#e7f1f8', dot: '#eef2e6', 'ngan-keo': '#f8efe2', mo: '#ffffff', kinh: '#e3f4f6' }
const DND = 'application/x-sdraw-zone'

/** Nhãn ô: "3 đợt", "2 ngăn kéo", "Khoang treo", "Ngăn có cánh"... */
function zoneLabel(kind: ZoneKind, n: number): string {
  if (kind === 'treo') return 'Khoang treo'
  if (kind === 'ngan-keo') return `${n} ngăn kéo`
  if (kind === 'dot') return n ? `${n} đợt` : 'Ngăn có cánh'
  if (kind === 'kinh') return n ? `Kính, ${n} đợt` : 'Cánh kính'
  return n ? `Hộc mở, ${n} đợt` : 'Hộc mở'
}

type Drag = { kind: 'col'; ci: number } | { kind: 'zone'; ci: number; zi: number }

export function FrontEditor(props: { block: string; params: Record<string, number>; front: FrontLayout; onChange: (f: FrontLayout) => void; compact?: boolean }) {
  const { block, params, front, onChange } = props
  const frame = useMemo(() => frontFrame(block, params), [block, params])
  const cells = useMemo(() => (frame ? frontCells(frame, front) : []), [frame, front])
  const [sel, setSel] = useState<{ ci: number; zi: number }>({ ci: 0, zi: 0 })
  const [pick, setPick] = useState<ZoneKind | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<Drag | null>(null)
  if (!frame) return null
  const W = frame.W, H = frame.outer1 + (block === 'tu-bep-duoi' ? 23 : 0)
  const ci = Math.min(sel.ci, cells.length - 1), col = cells[ci]!
  const zi = Math.min(sel.zi, col.zones.length - 1), zone = col.zones[zi]!
  const zk = zoneKind(zone.kind)
  const y = (z: number) => H - z

  const toMm = (e: { clientX: number; clientY: number }): [number, number] | null => {
    const svg = svgRef.current
    const m = svg?.getScreenCTM()
    if (!svg || !m) return null
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return [p.x, H - p.y]
  }
  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    const d = drag.current
    const p = d ? toMm(e) : null
    if (!d || !p) return
    if (d.kind === 'col') onChange(dragColumnDivider(frame, front, d.ci, p[0] - cells[d.ci]!.x - T / 2))
    else onChange(dragZoneDivider(frame, front, d.ci, d.zi, p[1] - cells[d.ci]!.zones[d.zi]!.z - T / 2))
  }
  const startDrag = (d: Drag) => (e: RPointerEvent<SVGRectElement>) => {
    e.stopPropagation()
    drag.current = d
    svgRef.current?.setPointerCapture(e.pointerId)
  }
  const drop = (c: number, z: number, kind: ZoneKind) => { onChange(setZoneKind(front, c, z, kind)); setSel({ ci: c, zi: z }) }
  const selectZone = (c: number, z: number) => {
    if (pick) { drop(c, z, pick); setPick(null); return }
    setSel({ ci: c, zi: z })
  }
  const fs = Math.max(40, Math.min(W, H) / 16)

  return (
    <div className={props.compact ? 'front-editor compact' : 'front-editor'}>
      {FRONT_PRESETS[block]?.length ? (
        <div className="chips" role="group" aria-label="Mẫu chia sẵn">
          <span className="hint">Mẫu chia sẵn:</span>
          {FRONT_PRESETS[block]!.map((p) => <button key={p.id} className="chip" onClick={() => { onChange(p.make(params)); setSel({ ci: 0, zi: 0 }) }}>{p.label}</button>)}
        </div>
      ) : null}
      <div className="chips zone-palette" role="group" aria-label="Loại ô (kéo thả vào ô)">
        {ZONE_KINDS.map((k) => (
          <button key={k.id} className={pick === k.id ? 'chip on zone-chip' : 'chip zone-chip'} draggable title={`${k.hint}. Kéo thả vào một ô, hoặc bấm rồi bấm ô.`}
            style={{ background: FILL[k.id] }}
            onDragStart={(e) => { e.dataTransfer.setData(DND, k.id); e.dataTransfer.effectAllowed = 'copy' }}
            onClick={() => setPick(pick === k.id ? null : k.id)}>{k.label}</button>
        ))}
      </div>
      <svg ref={svgRef} className="front-svg" viewBox={`${-fs} ${-fs} ${W + 2 * fs} ${H + 2.4 * fs}`} role="img" aria-label="Mặt trước tủ"
        onPointerMove={onMove} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}>
        <rect x={0} y={y(H)} width={W} height={H} fill="#d9d4ca" stroke="#55636f" strokeWidth={fs / 12} />
        {frame.outer0 > 0 && <rect x={0} y={y(frame.outer0)} width={W} height={frame.outer0} fill="#3b3f44" />}
        {cells.map((c, i) => c.zones.map((z, j) => {
          const on = i === ci && j === zi
          const n = z.n
          const inner: JSX.Element[] = []
          if (z.kind === 'treo') {
            const ry = y(z.z + z.h - 70)
            inner.push(<line key="r" x1={c.x + 10} x2={c.x + c.w - 10} y1={ry} y2={ry} stroke="#55636f" strokeWidth={fs / 6} />)
            for (let k = 0; k < Math.max(1, Math.floor(c.w / 160)); k++) {
              const hx = c.x + (c.w / (Math.max(1, Math.floor(c.w / 160)) + 1)) * (k + 1)
              inner.push(<path key={`h${k}`} d={`M${hx} ${ry} l${-60} ${120} h120 z`} fill="none" stroke="#8a9aa6" strokeWidth={fs / 14} />)
            }
          } else if (z.kind === 'ngan-keo') {
            const fh = (z.outer1 - z.outer0 - 3 * (n + 1)) / Math.max(1, n)
            for (let k = 0; k < n; k++) {
              const fz = z.outer0 + 3 + k * (fh + 3)
              inner.push(<rect key={`d${k}`} x={c.outer0 + 3} y={y(fz + fh)} width={c.outer1 - c.outer0 - 6} height={fh} fill="#c8a273" fillOpacity={0.35} stroke="#7a5a3a" strokeWidth={fs / 14} />)
              inner.push(<line key={`k${k}`} x1={(c.outer0 + c.outer1) / 2 - 80} x2={(c.outer0 + c.outer1) / 2 + 80} y1={y(fz + fh / 2)} y2={y(fz + fh / 2)} stroke="#55636f" strokeWidth={fs / 5} strokeLinecap="round" />)
            }
          } else {
            const step = z.h / (n + 1)
            for (let k = 1; k <= n; k++) inner.push(<rect key={`s${k}`} x={c.x} y={y(z.z + step * k + T / 2)} width={c.w} height={T} fill="#a89a84" />)
          }
          return (
            <g key={`${i}-${j}`} className="front-zone" onClick={() => selectZone(i, j)}
              onDragOver={(e) => { if (e.dataTransfer.types.includes(DND)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}
              onDrop={(e) => { const k = e.dataTransfer.getData(DND) as ZoneKind; if (k) { e.preventDefault(); drop(i, j, k) } }}>
              <rect x={c.x} y={y(z.z + z.h)} width={c.w} height={z.h} fill={FILL[z.kind]} stroke={on ? '#1f7a8c' : 'none'} strokeWidth={on ? fs / 5 : 0} data-zone={`${i}-${j}`} aria-label={`Khoang ${i + 1}, ô ${j + 1}: ${zoneLabel(z.kind, n)}`} />
              {inner}
              {(() => {
                // Chữ co theo bề rộng khoang; khoang quá hẹp thì chỉ hiện ở bảng bên dưới
                const t = zoneLabel(z.kind, n)
                const f = Math.min(fs, (c.w * 1.6) / Math.max(4, t.length), z.h / 2.6)
                if (f < fs * 0.45) return null
                return (
                  <>
                    <text x={c.x + c.w / 2} y={y(z.z + z.h / 2) + f / 3} textAnchor="middle" fontSize={f} fill="#0d1b2a" pointerEvents="none">{t}</text>
                    <text x={c.x + c.w / 2} y={y(z.z + z.h / 2) + f * 1.4} textAnchor="middle" fontSize={f * 0.7} fill="#55636f" pointerEvents="none">{Math.round(z.h)} mm</text>
                  </>
                )
              })()}
            </g>
          )
        }))}
        {/* Cánh: nét đứt, kính tô xanh nhạt */}
        {cells.map((c, i) => {
          const nd = doorCount(c.outer1 - c.outer0), dw = (c.outer1 - c.outer0) / nd
          return doorSpans(c).map((s, k) => Array.from({ length: nd }, (_, d) => (
            <rect key={`door${i}-${k}-${d}`} x={c.outer0 + d * dw + 4} y={y(s.z1) + 4} width={dw - 8} height={s.z1 - s.z0 - 8} fill={s.type === 'kinh' ? '#bfe3ea' : 'none'} fillOpacity={0.35}
              stroke={s.type === 'kinh' ? '#2a9d8f' : '#7a5a3a'} strokeDasharray={`${fs / 2} ${fs / 3}`} strokeWidth={fs / 14} pointerEvents="none" />
          )))
        })}
        {/* Vách kéo được */}
        {cells.slice(1).map((c, i) => (
          <rect key={`vd${i}`} className="front-handle ew" x={c.x - T - 10} y={y(frame.z1)} width={T + 20} height={frame.z1 - frame.z0} fill="#55636f" fillOpacity={0.55} onPointerDown={startDrag({ kind: 'col', ci: i })} aria-label={`Vách đứng giữa khoang ${i + 1} và ${i + 2}`} />
        ))}
        {cells.map((c, i) => c.zones.slice(1).map((z, j) => (
          <rect key={`vn${i}-${j}`} className="front-handle ns" x={c.x} y={y(z.z) - 10} width={c.w} height={T + 20} fill="#55636f" fillOpacity={0.55} onPointerDown={startDrag({ kind: 'zone', ci: i, zi: j })} aria-label={`Vách ngang khoang ${i + 1}`} />
        )))}
        {/* Kích thước khoang */}
        {cells.map((c, i) => <text key={`w${i}`} x={c.x + c.w / 2} y={H + fs * 1.5} textAnchor="middle" fontSize={fs * 0.8} fill="#1f5fff">{Math.round(c.w)}</text>)}
        <text x={W / 2} y={-fs * 0.3} textAnchor="middle" fontSize={fs * 0.8} fill="#1f5fff">{W} mm</text>
      </svg>
      <p className="hint">{pick ? `Bấm vào ô để đặt "${zoneKind(pick).label}".` : 'Kéo một loại ô thả vào ô trên hình, kéo vách xám để đổi kích thước, hoặc bấm ô để sửa bằng số.'}</p>
      <div className="front-sel" role="group" aria-label="Ô đang chọn">
        <strong>Khoang {ci + 1}, ô {zi + 1} (tính từ dưới): {zk.label}</strong>
        <div className="row wrap">
          {zk.count && (
            <label className="field inline"><span>{zk.count.label}</span>
              <span className="stepper">
                <button className="chip" aria-label="Bớt" onClick={() => onChange(setZoneCount(front, ci, zi, zone.n - 1))}>−</button>
                <b>{zone.n}</b>
                <button className="chip" aria-label="Thêm" onClick={() => onChange(setZoneCount(front, ci, zi, zone.n + 1))}>+</button>
              </span>
            </label>
          )}
          {col.zones.length > 1 && <NumField label="Cao ô (mm)" value={Math.round(zone.h)} onCommit={(v) => onChange(setZoneHeight(frame, front, ci, zi, v))} />}
          {cells.length > 1 && <NumField label="Rộng khoang (mm)" value={Math.round(col.w)} onCommit={(v) => onChange(setColumnWidth(frame, front, ci, v))} />}
        </div>
        <div className="chips">
          <button className="chip" onClick={() => onChange(splitZone(front, ci, zi))}>Chia đôi ô theo chiều cao</button>
          {col.zones.length > 1 && <button className="chip" onClick={() => { onChange(removeZone(front, ci, zi)); setSel({ ci, zi: Math.max(0, zi - 1) }) }}>Bỏ ô này</button>}
          <button className="chip" onClick={() => onChange(addColumn(front, ci))}>Chia đôi khoang</button>
          {cells.length > 1 && <button className="chip" onClick={() => { onChange(removeColumn(front, ci)); setSel({ ci: Math.max(0, ci - 1), zi: 0 }) }}>Bỏ khoang này</button>}
        </div>
      </div>
    </div>
  )
}

function NumField(props: { label: string; value: number; onCommit: (v: number) => void }) {
  const [v, setV] = useState<string | null>(null)
  const commit = () => { if (v !== null && Number.isFinite(Number(v))) props.onCommit(Number(v)); setV(null) }
  return (
    <label className="field inline"><span>{props.label}</span>
      <input type="number" step={10} value={v ?? props.value} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit() }} />
    </label>
  )
}
