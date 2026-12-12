/**
 * Hộp thư cho màn Tạo sản phẩm: Chat (kể cả ngoại tuyến) gửi một món đã hiểu từ lời nói tới,
 * màn Tạo sản phẩm nhận khi mở ra và điền sẵn loại, cỡ, màu.
 */
import type { PaintMap } from '@core/productTypes'

export interface WizardDelivery { block: string; params: Record<string, number>; paints: PaintMap; name?: string; step?: number }

let pending: WizardDelivery | null = null
let listener: ((d: WizardDelivery) => void) | null = null

export function sendToWizard(d: WizardDelivery): void {
  if (listener) listener(d)
  else pending = d
}

export function receiveWizard(fn: (d: WizardDelivery) => void): () => void {
  listener = fn
  if (pending) { const d = pending; pending = null; fn(d) }
  return () => { if (listener === fn) listener = null }
}
