/**
 * Thước Lỗ Ban cho đồ thờ (bàn thờ, tủ thờ): thước 38,8 cm, 10 cung, mỗi cung 38,8 mm.
 * Nhiều gia đình Việt chọn kích thước bàn thờ rơi vào cung tốt. Ở đây chỉ dùng để cảnh báo mềm, người dùng vẫn giữ số của mình.
 */

export interface LobanCung { name: string; good: boolean }

/** Thước 38,8 cm (âm phần, đồ thờ), cung theo thứ tự từ 0. */
export const LOBAN_388: { length: number; cung: LobanCung[] } = {
  length: 388,
  cung: [
    { name: 'Đinh', good: true }, { name: 'Hại', good: false }, { name: 'Vượng', good: true }, { name: 'Khổ', good: false }, { name: 'Nghĩa', good: true },
    { name: 'Quan', good: true }, { name: 'Tử', good: false }, { name: 'Hưng', good: true }, { name: 'Thất', good: false }, { name: 'Tài', good: true }
  ]
}

/** Cung của một kích thước (mm) trên thước, và vị trí trong cung (0..1). */
export function lobanCung(mm: number, ruler = LOBAN_388): LobanCung & { pos: number } {
  const step = ruler.length / ruler.cung.length
  const r = ((mm % ruler.length) + ruler.length) % ruler.length
  const i = Math.min(ruler.cung.length - 1, Math.floor(r / step))
  return { ...ruler.cung[i]!, pos: (r - i * step) / step }
}

/** Kích thước rơi vào cung tốt và cách mép cung ít nhất 2 mm (đo tay có sai số). */
export function lobanGood(mm: number, ruler = LOBAN_388): boolean {
  const c = lobanCung(mm, ruler)
  const step = ruler.length / ruler.cung.length
  return c.good && c.pos * step >= 2 && (1 - c.pos) * step >= 2
}

/** Số mm gần nhất (trong khoảng min..max nếu có) rơi vào cung tốt, ưu tiên số chẵn 10 mm khi lệch như nhau. */
export function lobanNearest(mm: number, min = 0, max = Infinity, ruler = LOBAN_388): number {
  const v = Math.round(mm)
  for (let d = 0; d <= ruler.length; d++) {
    const cands = d === 0 ? [v] : [v - d, v + d].sort((a, b) => (a % 10 === 0 ? 0 : 1) - (b % 10 === 0 ? 0 : 1))
    for (const c of cands) if (c >= min && c <= max && lobanGood(c, ruler)) return c
  }
  return v
}
