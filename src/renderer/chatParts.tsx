/** Phần dùng chung của Chat thiết kế: nhãn yêu cầu và mặt bằng thu nhỏ. */
import type { Requirement } from '@core/suggest'
import type { SdrawDoc } from '@core/types'

const trieu = (v: number): string => `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(v / 1_000_000)} triệu`

/** Các nhãn app hiểu từ lời khách, để người dùng thấy ngay app hiểu đúng hay sai. */
export function requirementChips(r: Requirement): string[] {
  return [
    ...r.categories, ...r.shapes, ...r.styles, ...r.materials,
    ...(r.widthMm ? [`${Math.round(r.widthMm)} mm`] : []),
    ...(r.budgetVnd ? [`≤ ${trieu(r.budgetVnd)}`] : [])
  ]
}

/** Mặt bằng thu nhỏ của một phương án bố trí. */
export function PlanThumb(props: { doc: SdrawDoc; label: string; height?: number }) {
  const { room, items, doors } = props.doc
  return (
    <svg viewBox={`-40 -40 ${room.widthMm + 80} ${room.depthMm + 80}`} width="100%" height={props.height ?? 120} role="img" aria-label={props.label} className="plan-thumb">
      <rect x={0} y={0} width={room.widthMm} height={room.depthMm} fill="none" stroke="#0D1B2A" strokeWidth={60} />
      {doors.map((d) => {
        const horiz = d.wall === 'top' || d.wall === 'bottom'
        const x = horiz ? d.offsetMm : d.wall === 'left' ? -30 : room.widthMm - 30
        const y = horiz ? (d.wall === 'top' ? -30 : room.depthMm - 30) : d.offsetMm
        return <rect key={d.id} x={x} y={y} width={horiz ? d.widthMm : 60} height={horiz ? 60 : d.widthMm} fill="#D5E2E5" stroke="#0D1B2A" strokeWidth={10} />
      })}
      {items.map((it) => (
        <rect key={it.id} x={it.cx - it.w / 2} y={it.cy - it.d / 2} width={it.w} height={it.d} fill="#E7F3F4" stroke="#0B7F8F" strokeWidth={36}
          transform={`rotate(${it.rotation} ${it.cx} ${it.cy})`} />
      ))}
    </svg>
  )
}
