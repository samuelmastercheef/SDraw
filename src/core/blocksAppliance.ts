/**
 * Khối thiết bị để dàn cảnh (S Draw 3.18): tủ lạnh, máy giặt, tivi, điều hoà, bồn cầu, lavabo sứ.
 * Không phải đồ đặt xưởng: chỉ là khối đúng kích thước để bố cục phòng chừa chỗ (hốc tủ lạnh, chỗ treo tivi...).
 * Thân chính mang vai trò thiet-bi (bảng vật liệu đếm theo cái); chi tiết trang trí không gán vai trò.
 */
import { O, P, S, type BlockDef, type BlockPart } from './blockKit'

/** Rộng × cao màn hình 16:9 theo inch đường chéo (mm). */
export const tvSize = (inch: number): { w: number; h: number } => ({ w: Math.round(inch * 22.14), h: Math.round(inch * 12.45) })

export const APPLIANCE_BLOCKS: BlockDef[] = [
  {
    id: 'tu-lanh', label: 'Tủ lạnh', category: 'Thiết bị', room: 'Thiết bị',
    hint: 'Khối tủ lạnh để chừa hốc trong bếp: ngăn đá trên, ngăn đá dưới hoặc hai cánh',
    params: [P('width', 'Rộng', 550, 950, 700), P('depth', 'Sâu', 600, 800, 700), P('height', 'Cao', 1400, 1900, 1800), O('style', 'Kiểu', ['Ngăn đá trên', 'Ngăn đá dưới', 'Hai cánh (side by side)'])],
    presets: [S('Tủ 2 cánh 0m7', { width: 700, depth: 700, height: 1800 }), S('Tủ nhỏ 0m55', { width: 550, depth: 600, height: 1450 }), S('Side by side 0m9', { width: 910, depth: 750, height: 1790, style: 2 })],
    parts: ({ width: W, depth: D, height: H, style }) => {
      const out: BlockPart[] = [{ name: 'Tủ lạnh: Thân', role: 'thiet-bi', mat: 'm-inox', x: 0, f: 0, z: 0, w: W, d: D, h: H }]
      if (style === 2) out.push({ name: 'Tủ lạnh: Khe cánh', mat: 'm-son-den', x: W * 0.45 - 2, f: -2, z: 20, w: 4, d: 2, h: H - 40 })
      else out.push({ name: 'Tủ lạnh: Khe cánh', mat: 'm-son-den', x: 0, f: -2, z: style === 1 ? H * 0.35 : H * 0.7, w: W, d: 2, h: 4 })
      return out
    }
  },
  {
    id: 'may-giat', label: 'Máy giặt', category: 'Thiết bị', room: 'Thiết bị',
    hint: 'Khối máy giặt cửa trước hoặc cửa trên',
    params: [P('width', 'Rộng', 550, 700, 600), P('depth', 'Sâu', 500, 700, 600), P('height', 'Cao', 800, 1000, 850), O('style', 'Kiểu', ['Cửa trước', 'Cửa trên'])],
    presets: [S('Cửa trước 9 kg', { width: 600, depth: 600, height: 850 }), S('Cửa trên 9 kg', { width: 560, depth: 580, height: 950, style: 1 })],
    parts: ({ width: W, depth: D, height: H, style }) => {
      const s = Math.round(W * 0.55)
      return [
        { name: 'Máy giặt: Thân', role: 'thiet-bi', mat: 'm-son-bong', x: 0, f: 0, z: 0, w: W, d: D, h: H },
        style === 1
          ? { name: 'Máy giặt: Nắp kính', mat: 'm-kinh', x: (W - s) / 2, f: (D - s) / 2, z: H, w: s, d: s, h: 4 }
          : { name: 'Máy giặt: Cửa kính', mat: 'm-kinh', x: (W - s) / 2, f: -4, z: H * 0.45 - s / 2, w: s, d: 4, h: s }
      ]
    }
  },
  {
    id: 'tivi', label: 'Tivi', category: 'Thiết bị', room: 'Thiết bị',
    hint: 'Màn hình tivi theo inch, treo tường hoặc có chân đế',
    params: [P('inch', 'Cỡ màn hình (inch)', 32, 85, 55, 1), O('mount', 'Kiểu đặt', ['Treo tường', 'Chân đế']), P('elevation', 'Mép dưới cách sàn (khi treo)', 300, 1600, 800)],
    presets: [S('55 inch', { inch: 55 }), S('43 inch', { inch: 43 }), S('65 inch', { inch: 65 }), S('75 inch', { inch: 75 })],
    parts: ({ inch, mount, elevation: E }) => {
      const { w, h } = tvSize(inch!)
      if (mount === 1) {
        const sw = Math.round(w * 0.3)
        return [
          { name: 'Tivi: Màn hình', role: 'thiet-bi', mat: 'm-son-den', x: 0, f: 100, z: 80, w, d: 40, h },
          { name: 'Tivi: Chân đế', mat: 'm-son-den', x: (w - sw) / 2, f: 0, z: 0, w: sw, d: 250, h: 80 }
        ]
      }
      return [{ name: 'Tivi: Màn hình', role: 'thiet-bi', mat: 'm-son-den', x: 0, f: 0, z: E!, w, d: 40, h }]
    }
  },
  {
    id: 'dieu-hoa', label: 'Điều hoà treo tường', category: 'Thiết bị', room: 'Thiết bị',
    hint: 'Dàn lạnh điều hoà treo tường theo công suất',
    params: [P('width', 'Rộng', 700, 1100, 800), P('depth', 'Sâu', 180, 260, 210), P('height', 'Cao', 250, 330, 280), P('elevation', 'Cách sàn', 2000, 3200, 2400)],
    presets: [S('9.000 BTU', { width: 800, depth: 200, height: 280 }), S('12.000 BTU', { width: 850, depth: 210, height: 290 }), S('18.000 BTU', { width: 1000, depth: 230, height: 310 })],
    parts: ({ width: W, depth: D, height: H, elevation: E }) => [
      { name: 'Điều hoà: Thân', role: 'thiet-bi', mat: 'm-go-trang', x: 0, f: 0, z: E!, w: W, d: D, h: H },
      { name: 'Điều hoà: Cửa gió', mat: 'm-son-den', x: 40, f: -2, z: E! + 20, w: W - 80, d: 2, h: 30 }
    ]
  },
  {
    id: 'bon-cau', label: 'Bồn cầu', category: 'Thiết bị', room: 'Thiết bị',
    hint: 'Khối bồn cầu hai khối: thân bệt và két nước',
    params: [P('width', 'Rộng', 350, 450, 380), P('depth', 'Sâu', 600, 780, 700), P('height', 'Cao (tới nắp két)', 700, 850, 780)],
    presets: [S('Bồn cầu hai khối', { width: 380, depth: 700, height: 780 }), S('Bồn cầu nhỏ', { width: 360, depth: 640, height: 720 })],
    parts: ({ width: W, depth: D, height: H }) => {
      const tank = 180, seat = 400
      return [
        { name: 'Bồn cầu: Thân bệt', role: 'thiet-bi', mat: 'm-su-trang', x: 0, f: 0, z: 0, w: W, d: D - tank, h: seat, shape: 'ellipse' },
        { name: 'Bồn cầu: Két nước', mat: 'm-su-trang', x: -20, f: D - tank, z: seat - 80, w: W + 40, d: tank, h: H - seat + 80 }
      ]
    }
  },
  {
    id: 'lavabo-su', label: 'Lavabo sứ đặt bàn', category: 'Thiết bị', room: 'Thiết bị',
    hint: 'Chậu lavabo sứ đặt trên mặt đá, kèm vòi',
    params: [P('width', 'Rộng', 400, 650, 500), P('depth', 'Sâu', 350, 480, 400), P('height', 'Cao chậu', 120, 220, 150), P('elevation', 'Cao mặt đặt chậu', 0, 950, 830)],
    presets: [S('Chậu tròn 0m5', { width: 500, depth: 400 }), S('Chậu nhỏ 0m4', { width: 400, depth: 350 })],
    parts: ({ width: W, depth: D, height: H, elevation: E }) => [
      { name: 'Lavabo: Chậu', role: 'chau', mat: 'm-su-trang', x: 0, f: 0, z: E!, w: W, d: D, h: H, shape: 'ellipse' },
      { name: 'Lavabo: Vòi', mat: 'm-inox', x: W / 2 - 20, f: D, z: E!, w: 40, d: 60, h: H + 120 }
    ]
  }
]
