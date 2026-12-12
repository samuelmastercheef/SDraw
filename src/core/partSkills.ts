/**
 * Kho skill hai tầng cho thành phần sản phẩm nội thất:
 * - Skill thành phần (PART_SKILLS): cánh, chân, mặt bàn, nệm... biết vật liệu hợp, độ dày chuẩn, hướng vân, cách tính bảng kê.
 *   Dùng lại giữa nhiều loại sản phẩm.
 * - Skill loại model (MODEL_SKILLS): gắn với 21 skill sản phẩm của prompt3d.ts (cùng id), khai báo sản phẩm gồm những
 *   thành phần nào và các phương án màu mẫu.
 * Cùng với đó: nhận vai trò thành phần tự động theo hình dáng và vị trí, đổ màu theo vai trò, phương án màu.
 * Skill là dữ liệu thuần: gói mở rộng (hãng, xưởng) thêm skill bằng registerPartSkill / registerModelSkill.
 */
import { MATERIAL_LIBRARY, pruneMaterials, setFaceMaterial } from './materials'
import { PROMPT3D_SKILLS } from './prompt3d'
import { bounds, faceLoops, faceList, setFaceColor, type ColorVariant3, type Material3, type Model3, type Vec3 } from './model3d'
import { partGroups } from './partSplit'

export type ShapeClass = 'post' | 'slab' | 'small' | 'bulk'

export interface PartSkill {
  /** id vai trò, lưu ở Group3.role */
  id: string
  label: string
  /** Từ khoá (tiếng Việt không dấu, tiếng Anh) để nhận vai trò từ tên nhóm hoặc lời AI */
  keywords: string[]
  /** Vật liệu hợp (id trong MATERIAL_LIBRARY), cái đầu là mặc định */
  materials: string[]
  /** Độ dày chuẩn, mm (ván 18, đá 20...) */
  thickness?: number
  /** Hướng vân: long là chạy theo cạnh dài */
  grain?: 'long' | 'short'
  /** Cách tính bảng kê: diện tích bề mặt, số cái, hay chiều dài */
  bom: 'area' | 'count' | 'length'
  /** Gợi ý làm sạch lưới AI cho phần này */
  cleanup?: string
}

const P = (id: string, label: string, keywords: string[], materials: string[], bom: PartSkill['bom'], extra: Partial<PartSkill> = {}): PartSkill =>
  ({ id, label, keywords, materials, bom, ...extra })

/** Skill thành phần có sẵn. */
export const PART_SKILLS: PartSkill[] = [
  P('canh', 'Cánh tủ', ['canh', 'door', 'cua tu'], ['m-go-soi', 'm-go-oc-cho', 'm-son-bong', 'm-go-trang', 'm-mdf-xam', 'm-kinh', 'm-acrylic-trang', 'm-laminate-soi', 'm-picomat', 'm-go-gu', 'm-go-xoan-dao', 'm-guong'], 'area', { thickness: 18, grain: 'long', cleanup: 'Làm phẳng mặt cánh, vuông góc 4 cạnh' }),
  P('ngan-keo', 'Mặt ngăn kéo', ['ngan keo', 'hoc keo', 'drawer'], ['m-go-soi', 'm-go-oc-cho', 'm-son-bong', 'm-go-trang', 'm-mdf-xam', 'm-acrylic-trang', 'm-laminate-soi', 'm-picomat', 'm-go-gu'], 'area', { thickness: 18, grain: 'long', cleanup: 'Làm phẳng, các mặt ngăn kéo cùng cỡ' }),
  P('chan', 'Chân', ['chan', 'leg', 'foot'], ['m-go-soi', 'm-go-oc-cho', 'm-inox', 'm-son-den', 'm-dong'], 'count', { grain: 'long', cleanup: 'Các chân bằng nhau, thẳng đứng, chạm sàn' }),
  P('tay-nam', 'Tay nắm', ['tay nam', 'handle', 'knob'], ['m-inox', 'm-dong', 'm-son-den'], 'count', { cleanup: 'Đối xứng, cùng cỡ' }),
  P('mat-ban', 'Mặt bàn', ['mat ban', 'tabletop', 'top'], ['m-go-soi', 'm-go-oc-cho', 'm-da-marble', 'm-da-den', 'm-kinh-trong', 'm-son-bong', 'm-laminate-soi', 'm-da-thach-anh', 'm-go-gu', 'm-go-xoan-dao'], 'area', { thickness: 25, grain: 'long', cleanup: 'Làm phẳng mặt trên, nằm ngang' }),
  P('mat-da', 'Mặt đá', ['mat da', 'countertop', 'da'], ['m-da-marble', 'm-da-den', 'm-be-tong', 'm-da-thach-anh', 'm-da-kim-sa'], 'area', { thickness: 20, cleanup: 'Làm phẳng, nằm ngang, mép thẳng' }),
  P('nem', 'Nệm, đệm', ['nem', 'dem', 'cushion', 'mattress', 'seat cushion'], ['m-vai-be', 'm-vai-ni', 'm-da-bo', 'm-vai-nhung', 'm-da-pu'], 'area', { cleanup: 'Giữ bo tròn, không làm phẳng' }),
  P('tua-lung', 'Tựa lưng', ['tua lung', 'backrest', 'back'], ['m-vai-be', 'm-vai-ni', 'm-da-bo', 'm-go-oc-cho', 'm-vai-nhung', 'm-da-pu', 'm-may-tre'], 'area', { cleanup: 'Đối xứng trái phải' }),
  P('tay-vin', 'Tay vịn', ['tay vin', 'armrest', 'arm'], ['m-vai-be', 'm-vai-ni', 'm-da-bo', 'm-go-oc-cho', 'm-vai-nhung', 'm-da-pu'], 'count', { cleanup: 'Hai tay vịn đối xứng' }),
  P('mat-ngoi', 'Mặt ngồi', ['mat ngoi', 'seat'], ['m-go-soi', 'm-go-oc-cho', 'm-vai-be', 'm-da-bo', 'm-da-pu', 'm-may-tre', 'm-vai-nhung'], 'area', { thickness: 20, cleanup: 'Nằm ngang, cao 420 đến 480 mm' }),
  P('khung', 'Khung', ['khung', 'frame', 'than'], ['m-go-oc-cho', 'm-go-soi', 'm-son-den', 'm-inox', 'm-go-trang', 'm-go-gu', 'm-go-xoan-dao'], 'length', { grain: 'long', cleanup: 'Thanh thẳng, tiết diện đều' }),
  P('than', 'Thân tủ', ['than tu', 'carcass', 'body', 'cabinet'], ['m-go-trang', 'm-mdf-xam', 'm-go-soi', 'm-go-oc-cho', 'm-mdf-chong-am', 'm-picomat', 'm-go-gu', 'm-go-xoan-dao'], 'area', { thickness: 18, grain: 'long', cleanup: 'Làm phẳng, vuông góc' }),
  P('hong', 'Vách hông', ['hong', 'side panel', 'side'], ['m-go-trang', 'm-mdf-xam', 'm-go-soi', 'm-go-oc-cho', 'm-mdf-chong-am', 'm-picomat', 'm-go-gu', 'm-go-xoan-dao'], 'area', { thickness: 18, grain: 'long', cleanup: 'Làm phẳng, thẳng đứng' }),
  P('vach-hau', 'Vách hậu', ['vach hau', 'back panel'], ['m-mdf-xam', 'm-go-trang'], 'area', { thickness: 8, cleanup: 'Làm phẳng' }),
  P('ke', 'Kệ, đợt', ['ke', 'dot', 'shelf'], ['m-go-soi', 'm-go-trang', 'm-mdf-xam', 'm-kinh', 'm-mdf-chong-am', 'm-picomat', 'm-go-gu'], 'area', { thickness: 18, grain: 'long', cleanup: 'Nằm ngang, các đợt song song' }),
  P('chan-de', 'Chân đế, len chân', ['chan de', 'plinth', 'base'], ['m-son-den', 'm-mdf-xam', 'm-go-oc-cho'], 'length', { cleanup: 'Sát sàn, thẳng' }),
  P('kinh', 'Kính', ['kinh', 'glass', 'pane'], ['m-kinh-trong', 'm-kinh'], 'area', { thickness: 8, cleanup: 'Làm phẳng tuyệt đối' }),
  P('thanh-treo', 'Thanh treo', ['thanh treo', 'rail', 'rod'], ['m-inox', 'm-dong', 'm-son-den'], 'length', { cleanup: 'Thẳng, nằm ngang' }),
  P('bac-thang', 'Bậc thang', ['bac thang', 'tread', 'step'], ['m-go-oc-cho', 'm-go-soi', 'm-da-marble', 'm-be-tong'], 'area', { thickness: 30, grain: 'long', cleanup: 'Các bậc cao đều, mặt ngang' }),
  P('dau-giuong', 'Đầu giường', ['dau giuong', 'headboard'], ['m-vai-be', 'm-vai-ni', 'm-da-bo', 'm-go-oc-cho', 'm-vai-nhung', 'm-da-pu', 'm-go-xoan-dao'], 'area', { cleanup: 'Đối xứng trái phải' }),
  P('lam', 'Lam gỗ', ['lam go', 'nan lam', 'slat'], ['m-go-soi', 'm-go-oc-cho', 'm-son-den', 'm-go-trang'], 'length', { grain: 'long', cleanup: 'Các thanh song song, khe đều' }),
  P('guong', 'Gương', ['guong', 'mirror'], ['m-guong'], 'area', { thickness: 5, cleanup: 'Làm phẳng tuyệt đối' }),
  P('chau', 'Chậu rửa, lavabo', ['chau rua', 'chau lavabo', 'bon rua', 'sink', 'basin'], ['m-su-trang', 'm-inox', 'm-da-den'], 'count', { cleanup: 'Lòng chậu đều, mép phẳng' }),
  P('thiet-bi', 'Thiết bị', ['thiet bi', 'may giat', 'dieu hoa', 'lo nuong', 'man hinh', 'appliance', 'fridge', 'oven'], ['m-son-den', 'm-inox', 'm-go-trang', 'm-su-trang'], 'count', { cleanup: 'Giữ khối hộp, không tách thành phần' }),
  P('chao-den', 'Chao đèn', ['chao den', 'lampshade', 'shade'], ['m-vai-be', 'm-son-den', 'm-dong', 'm-kinh'], 'count', { cleanup: 'Tròn đều' })
]

export interface ModelSkill {
  /** Cùng id với skill sản phẩm trong prompt3d.ts */
  id: string
  label: string
  /** Vai trò có trong sản phẩm, theo thứ tự ưu tiên khi nhận tự động */
  parts: string[]
  /** Phương án màu mẫu: vai trò → id vật liệu */
  schemes: { name: string; paints: Record<string, string> }[]
}

const S = (name: string, paints: Record<string, string>) => ({ name, paints })
const OAK_BEIGE = { 'khung': 'm-go-soi', 'chan': 'm-go-soi', 'nem': 'm-vai-be', 'tua-lung': 'm-vai-be', 'tay-vin': 'm-vai-be', 'mat-ngoi': 'm-vai-be' }
const WALNUT_GREY = { 'khung': 'm-go-oc-cho', 'chan': 'm-son-den', 'nem': 'm-vai-ni', 'tua-lung': 'm-vai-ni', 'tay-vin': 'm-vai-ni', 'mat-ngoi': 'm-vai-ni' }
const WHITE_OAK = { 'than': 'm-go-trang', 'hong': 'm-go-trang', 'canh': 'm-go-soi', 'ngan-keo': 'm-go-soi', 'tay-nam': 'm-son-den', 'chan-de': 'm-son-den', 'ke': 'm-go-trang', 'vach-hau': 'm-go-trang', 'mat-da': 'm-da-marble', 'mat-ban': 'm-go-soi', 'chan': 'm-son-den', 'kinh': 'm-kinh' }
const WALNUT_GLOSS = { 'than': 'm-go-oc-cho', 'hong': 'm-go-oc-cho', 'canh': 'm-son-bong', 'ngan-keo': 'm-son-bong', 'tay-nam': 'm-dong', 'chan-de': 'm-go-oc-cho', 'ke': 'm-go-oc-cho', 'vach-hau': 'm-mdf-xam', 'mat-da': 'm-da-den', 'mat-ban': 'm-go-oc-cho', 'chan': 'm-dong', 'kinh': 'm-kinh-trong' }
const SEAT = ['nem', 'tua-lung', 'tay-vin', 'chan', 'khung', 'mat-ngoi']
const CASE = ['canh', 'ngan-keo', 'tay-nam', 'hong', 'than', 'vach-hau', 'ke', 'chan-de', 'chan']
const TABLE = ['mat-ban', 'chan', 'khung', 'ke', 'ngan-keo', 'tay-nam']

const MODEL_PARTS: Record<string, { parts: string[]; schemes: ModelSkill['schemes'] }> = {
  'sofa': { parts: SEAT, schemes: [S('Sồi + vải be', OAK_BEIGE), S('Óc chó + nỉ xám', WALNUT_GREY)] },
  'sofa-l': { parts: SEAT, schemes: [S('Sồi + vải be', OAK_BEIGE), S('Óc chó + nỉ xám', WALNUT_GREY)] },
  'armchair': { parts: SEAT, schemes: [S('Sồi + vải be', OAK_BEIGE), S('Óc chó + da bò', { ...WALNUT_GREY, nem: 'm-da-bo', 'tua-lung': 'm-da-bo', 'tay-vin': 'm-go-oc-cho' })] },
  'coffee-table': { parts: TABLE, schemes: [S('Đá trắng + chân đen', { 'mat-ban': 'm-da-marble', chan: 'm-son-den', ke: 'm-go-soi' }), S('Óc chó', { 'mat-ban': 'm-go-oc-cho', chan: 'm-go-oc-cho', ke: 'm-go-oc-cho' })] },
  'tv-stand': { parts: CASE, schemes: [S('Trắng + sồi', WHITE_OAK), S('Óc chó + sơn bóng', WALNUT_GLOSS)] },
  'bookshelf': { parts: ['hong', 'ke', 'vach-hau', 'chan-de', 'canh'], schemes: [S('Trắng + sồi', { ...WHITE_OAK, ke: 'm-go-soi' }), S('Óc chó', WALNUT_GLOSS)] },
  'bed': { parts: ['dau-giuong', 'khung', 'nem', 'chan'], schemes: [S('Sồi + vải be', { 'dau-giuong': 'm-vai-be', khung: 'm-go-soi', nem: 'm-vai-be', chan: 'm-go-soi' }), S('Óc chó + nỉ xám', { 'dau-giuong': 'm-vai-ni', khung: 'm-go-oc-cho', nem: 'm-vai-be', chan: 'm-son-den' })] },
  'wardrobe': { parts: CASE, schemes: [S('Trắng + sồi', WHITE_OAK), S('Óc chó + sơn bóng', WALNUT_GLOSS)] },
  'nightstand': { parts: CASE, schemes: [S('Trắng + sồi', WHITE_OAK), S('Óc chó + đồng', WALNUT_GLOSS)] },
  'dresser': { parts: ['mat-ban', 'ngan-keo', 'tay-nam', 'chan', 'khung', 'kinh'], schemes: [S('Trắng + sồi', WHITE_OAK), S('Óc chó + đồng', WALNUT_GLOSS)] },
  'dining-table': { parts: TABLE, schemes: [S('Sồi', { 'mat-ban': 'm-go-soi', chan: 'm-go-soi', khung: 'm-go-soi' }), S('Đá đen + chân đồng', { 'mat-ban': 'm-da-den', chan: 'm-dong', khung: 'm-dong' })] },
  'dining-chair': { parts: ['mat-ngoi', 'tua-lung', 'chan', 'khung', 'nem'], schemes: [S('Sồi + vải be', OAK_BEIGE), S('Óc chó + da bò', { ...WALNUT_GREY, nem: 'm-da-bo', 'mat-ngoi': 'm-da-bo', 'tua-lung': 'm-go-oc-cho' })] },
  'kitchen': { parts: ['canh', 'ngan-keo', 'tay-nam', 'mat-da', 'than', 'chan-de', 'hong', 'kinh'], schemes: [S('Trắng + đá trắng', { ...WHITE_OAK, canh: 'm-son-bong', 'ngan-keo': 'm-son-bong' }), S('Óc chó + đá đen', WALNUT_GLOSS)] },
  'bar-stool': { parts: ['mat-ngoi', 'chan', 'khung', 'tua-lung'], schemes: [S('Sồi + chân đen', { 'mat-ngoi': 'm-go-soi', chan: 'm-son-den', khung: 'm-son-den', 'tua-lung': 'm-go-soi' }), S('Da bò + đồng', { 'mat-ngoi': 'm-da-bo', chan: 'm-dong', khung: 'm-dong', 'tua-lung': 'm-da-bo' })] },
  'desk': { parts: TABLE, schemes: [S('Sồi + chân đen', { 'mat-ban': 'm-go-soi', chan: 'm-son-den', khung: 'm-son-den', 'ngan-keo': 'm-go-trang', 'tay-nam': 'm-son-den' }), S('Trắng', { 'mat-ban': 'm-go-trang', chan: 'm-go-trang', khung: 'm-go-trang', 'ngan-keo': 'm-go-trang', 'tay-nam': 'm-inox' })] },
  'office-chair': { parts: ['mat-ngoi', 'tua-lung', 'tay-vin', 'chan', 'khung', 'nem'], schemes: [S('Đen', { 'mat-ngoi': 'm-vai-ni', 'tua-lung': 'm-vai-ni', 'tay-vin': 'm-son-den', chan: 'm-son-den', khung: 'm-son-den', nem: 'm-vai-ni' }), S('Xám + inox', { 'mat-ngoi': 'm-vai-ni', 'tua-lung': 'm-vai-ni', 'tay-vin': 'm-inox', chan: 'm-inox', khung: 'm-inox', nem: 'm-vai-ni' })] },
  'door': { parts: ['canh', 'khung', 'tay-nam', 'kinh'], schemes: [S('Sồi + tay inox', { canh: 'm-go-soi', khung: 'm-go-soi', 'tay-nam': 'm-inox', kinh: 'm-kinh' }), S('Sơn trắng + tay đen', { canh: 'm-son-bong', khung: 'm-go-trang', 'tay-nam': 'm-son-den', kinh: 'm-kinh' })] },
  'window': { parts: ['khung', 'kinh', 'tay-nam'], schemes: [S('Nhôm đen', { khung: 'm-son-den', kinh: 'm-kinh-trong', 'tay-nam': 'm-son-den' }), S('Gỗ sồi', { khung: 'm-go-soi', kinh: 'm-kinh-trong', 'tay-nam': 'm-dong' })] },
  'stairs': { parts: ['bac-thang', 'khung', 'thanh-treo', 'kinh'], schemes: [S('Gỗ óc chó + tay đen', { 'bac-thang': 'm-go-oc-cho', khung: 'm-son-den', 'thanh-treo': 'm-son-den', kinh: 'm-kinh-trong' }), S('Đá trắng + inox', { 'bac-thang': 'm-da-marble', khung: 'm-inox', 'thanh-treo': 'm-inox', kinh: 'm-kinh-trong' })] },
  'lamp': { parts: ['chao-den', 'khung', 'chan-de'], schemes: [S('Vải be + đồng', { 'chao-den': 'm-vai-be', khung: 'm-dong', 'chan-de': 'm-dong' }), S('Đen', { 'chao-den': 'm-son-den', khung: 'm-son-den', 'chan-de': 'm-son-den' })] },
  'partition': { parts: ['khung', 'chan-de'], schemes: [S('Sồi', { khung: 'm-go-soi', 'chan-de': 'm-go-soi' }), S('Óc chó', { khung: 'm-go-oc-cho', 'chan-de': 'm-son-den' })] }
}

/** Skill loại model, một cho mỗi skill sản phẩm của prompt3d. */
export const MODEL_SKILLS: ModelSkill[] = PROMPT3D_SKILLS.map((s) => ({ id: s.id, label: s.label, parts: MODEL_PARTS[s.id]?.parts ?? ['khung'], schemes: MODEL_PARTS[s.id]?.schemes ?? [] }))

const partReg = new Map(PART_SKILLS.map((p) => [p.id, p]))
const modelReg = new Map(MODEL_SKILLS.map((p) => [p.id, p]))

/** Gói mở rộng thêm hoặc thay skill thành phần. */
export function registerPartSkill(p: PartSkill): void {
  if (!/^[a-z0-9-]{1,40}$/.test(p.id)) throw new Error('id skill thành phần chỉ gồm chữ thường, số, gạch ngang')
  partReg.set(p.id, p)
}
/** Gói mở rộng thêm hoặc thay skill loại model. */
export function registerModelSkill(s: ModelSkill): void {
  if (!/^[a-z0-9-]{1,64}$/.test(s.id)) throw new Error('id skill loại model không hợp lệ')
  modelReg.set(s.id, s)
}
export const partSkill = (id: string | undefined): PartSkill | undefined => (id ? partReg.get(id) : undefined)
export const modelSkill = (id: string | undefined): ModelSkill | undefined => (id ? modelReg.get(id) : undefined)
export const partSkillList = (): PartSkill[] => [...partReg.values()]
export const modelSkillList = (): ModelSkill[] => [...modelReg.values()]

// ---------- Nhận vai trò ----------

export interface PartFeature {
  groupId: string
  min: Vec3
  max: Vec3
  size: Vec3
  shape: ShapeClass
  /** Trục mỏng nhất (slab) hoặc trục dài nhất (post): 0 x, 1 y, 2 z */
  axis: 0 | 1 | 2
}

function boxOf(m: Model3, faces: string[]): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const id of faces) for (const v of faceLoops(m.faces[id]!).flat()) {
    const p = m.vertices[v]!
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, p[k]!); max[k] = Math.max(max[k]!, p[k]!) }
  }
  return { min, max }
}

/** Hình dáng một thành phần: thanh (chân, khung), tấm (cánh, mặt), nhỏ (tay nắm), khối (nệm, thân). */
export function partFeature(m: Model3, groupId: string, faces: string[], modelSize: number): PartFeature {
  const { min, max } = boxOf(m, faces)
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]]
  const order = ([0, 1, 2] as const).slice().sort((a, b) => size[a] - size[b])
  const [a, b, c] = order.map((k) => size[k])
  let shape: ShapeClass, axis: 0 | 1 | 2
  if (c! < Math.max(250, modelSize * 0.12) && c! < modelSize * 0.3) { shape = 'small'; axis = order[2]! }
  else if (c! > 3 * b!) { shape = 'post'; axis = order[2]! }
  else if (a! <= 80 && a! < 0.25 * b!) { shape = 'slab'; axis = order[0]! }
  else { shape = 'bulk'; axis = order[0]! }
  return { groupId, min, max, size, shape, axis }
}

/** Vai trò ứng viên theo hình dáng và vị trí trong sản phẩm, ưu tiên trước. */
export function roleCandidates(f: PartFeature, model: { min: Vec3; max: Vec3 }): string[] {
  const H = Math.max(1, model.max[2] - model.min[2]), D = Math.max(1, model.max[1] - model.min[1])
  const onFloor = f.min[2] <= model.min[2] + 0.05 * H
  const atTop = f.max[2] >= model.max[2] - 0.12 * H
  const front = f.min[1] <= model.min[1] + 0.15 * D
  const back = f.max[1] >= model.max[1] - 0.15 * D
  switch (f.shape) {
    case 'small': return ['tay-nam', 'chan']
    case 'post':
      if (f.axis === 2) return onFloor ? ['chan', 'khung', 'tay-vin'] : ['khung', 'tay-vin', 'chan']
      return onFloor ? ['chan-de', 'khung', 'thanh-treo'] : ['thanh-treo', 'tay-vin', 'khung', 'tay-nam']
    case 'slab':
      if (f.axis === 2) {
        if (atTop) return ['mat-da', 'mat-ban', 'mat-ngoi', 'ke', 'bac-thang', 'khung']
        if (onFloor) return ['chan-de', 'ke', 'bac-thang', 'mat-ngoi', 'khung']
        return ['mat-ngoi', 'ke', 'bac-thang', 'mat-ban', 'khung']
      }
      if (f.axis === 1) {
        if (back && !front) return ['vach-hau', 'tua-lung', 'dau-giuong', 'kinh', 'canh', 'khung']
        return ['canh', 'ngan-keo', 'kinh', 'tua-lung', 'dau-giuong', 'vach-hau', 'khung']
      }
      return ['hong', 'tay-vin', 'canh', 'kinh', 'khung']
    default:
      if (atTop && back) return ['tua-lung', 'dau-giuong', 'chao-den', 'than', 'nem']
      return ['nem', 'than', 'mat-ngoi', 'tua-lung', 'chao-den', 'khung']
  }
}

/**
 * Nhận vai trò cho các nhóm. Có skill loại model thì chỉ chọn vai trò sản phẩm đó có.
 * Nhóm đã có vai trò giữ nguyên trừ khi overwrite. Nhóm dùng vật liệu kính thì là kính.
 */
export function guessRoles(m: Model3, modelSkillId?: string, overwrite = false): { model: Model3; roles: Record<string, string> } {
  const b = bounds(m)
  if (!b) throw new Error('Mô hình chưa có mặt nào')
  const sk = modelSkill(modelSkillId)
  const allowed = sk ? new Set(sk.parts) : null
  const modelSize = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2])
  const groups = { ...m.groups }
  const roles: Record<string, string> = {}
  for (const g of partGroups(m)) {
    if (g.role && !overwrite) { roles[g.id] = g.role; continue }
    const glass = g.faces.some((id) => { const mat = m.faces[id]!.material; return !!(mat && m.materials?.[mat]?.transmission) })
    let role: string | undefined
    if (glass && (!allowed || allowed.has('kinh'))) role = 'kinh'
    if (!role) {
      const named = byKeyword(g.name)
      if (named && (!allowed || allowed.has(named))) role = named
    }
    if (!role) {
      const cands = roleCandidates(partFeature(m, g.id, g.faces, modelSize), b)
      role = (allowed ? cands.find((r) => allowed.has(r)) ?? sk!.parts[0] : cands[0]) ?? 'khung'
    }
    groups[g.id] = { ...groups[g.id]!, role }
    roles[g.id] = role
  }
  // Nhóm còn tên tự đặt "Phần n" thì đổi theo vai trò: "Chân 1", "Chân 2", "Mặt bàn"
  const byRole = new Map<string, string[]>()
  for (const [gid, r] of Object.entries(roles)) if (/^Phần \d+$/.test(groups[gid]!.name)) byRole.set(r, [...(byRole.get(r) ?? []), gid])
  for (const [r, gids] of byRole) {
    const label = partReg.get(r)?.label ?? r
    gids.forEach((gid, i) => { groups[gid] = { ...groups[gid]!, name: gids.length > 1 ? `${label} ${i + 1}` : label } })
  }
  return { model: { ...m, groups }, roles }
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()

/** Vai trò từ tên (vd nhóm tên "Chân trước trái" là chân). */
export function byKeyword(name: string): string | undefined {
  const n = fold(name)
  let best: { id: string; len: number } | undefined
  for (const p of partReg.values()) for (const k of p.keywords) if (n.includes(k) && (!best || k.length > best.len)) best = { id: p.id, len: k.length }
  return best?.id
}

export function setPartRole(m: Model3, groupId: string, role: string | undefined): Model3 {
  const g = m.groups[groupId]
  if (!g) throw new Error(`Không có nhóm "${groupId}"`)
  if (role !== undefined && !partReg.has(role)) throw new Error(`Không có vai trò "${role}" (xem list_part_skills)`)
  const { role: _r, ...rest } = g
  return { ...m, groups: { ...m.groups, [groupId]: role ? { ...rest, role } : rest } }
}

// ---------- Đổ màu theo thành phần ----------

const groupFacesOf = (m: Model3, groupIds: Iterable<string>): string[] => {
  const s = new Set(groupIds)
  return faceList(m).filter((f) => f.group && s.has(f.group)).map((f) => f.id)
}

const libMaterial = (m: Model3, id: string): Material3 => {
  const mat = m.materials?.[id] ?? MATERIAL_LIBRARY.find((x) => x.id === id)
  if (!mat) throw new Error(`Không có vật liệu "${id}"`)
  return mat
}

/** Đổ vật liệu (hoặc màu) cho cả các thành phần. */
export function paintParts(m: Model3, groupIds: string[], paint: { material?: Material3 | string; color?: string }): Model3 {
  const faces = groupFacesOf(m, groupIds)
  if (!faces.length) throw new Error('Chưa chọn thành phần nào')
  if (paint.material) return setFaceMaterial(m, faces, typeof paint.material === 'string' ? libMaterial(m, paint.material) : paint.material)
  if (paint.color && /^#[0-9a-fA-F]{6}$/.test(paint.color)) return pruneMaterials(setFaceColor(m, faces, paint.color))
  throw new Error('Cần vật liệu hoặc màu #rrggbb')
}

/** Các nhóm có vai trò này. */
export const groupsWithRole = (m: Model3, role: string): string[] => Object.values(m.groups).filter((g) => g.role === role).map((g) => g.id)

/** Áp phương án màu mẫu của skill loại model (theo vai trò). Vai trò không có trong phương án thì giữ nguyên. */
export function applyScheme(m: Model3, scheme: { paints: Record<string, string> }): Model3 {
  let out = m
  for (const [role, mat] of Object.entries(scheme.paints)) {
    const gs = groupsWithRole(out, role)
    if (gs.length) out = paintParts(out, gs, { material: mat })
  }
  return out
}

/** Vật liệu mặc định theo vai trò cho các thành phần chưa có vật liệu. */
export function applyDefaultMaterials(m: Model3): Model3 {
  let out = m
  for (const g of partGroups(m)) {
    if (!g.role || g.faces.some((id) => m.faces[id]!.material)) continue
    const def = partReg.get(g.role)?.materials[0]
    if (def) out = paintParts(out, [g.id], { material: def })
  }
  return out
}

// ---------- Phương án màu (lưu trong mô hình) ----------

/** Lưu cách đổ màu hiện tại của mọi thành phần thành một phương án. */
export function saveVariant(m: Model3, name: string, id?: string): { model: Model3; id: string } {
  const paints: ColorVariant3['paints'] = {}
  for (const g of partGroups(m)) {
    const f = m.faces[g.faces[0]!]!
    if (f.material && m.materials?.[f.material]) paints[g.id] = { material: m.materials[f.material]! }
    else if (f.color) paints[g.id] = { color: f.color }
  }
  if (!Object.keys(paints).length) throw new Error('Chưa có thành phần nào được đổ màu')
  const vid = id ?? `pa${Object.keys(m.variants ?? {}).length + 1}-${m.seq}`
  const v: ColorVariant3 = { id: vid, name: name.trim().slice(0, 60) || 'Phương án', paints }
  return { model: { ...m, variants: { ...(m.variants ?? {}), [vid]: v } }, id: vid }
}

export function applyVariant(m: Model3, id: string): Model3 {
  const v = m.variants?.[id]
  if (!v) throw new Error(`Không có phương án "${id}"`)
  let out = m
  for (const [gid, p] of Object.entries(v.paints)) {
    if (!out.groups[gid]) continue
    out = p.material ? paintParts(out, [gid], { material: p.material }) : p.color ? paintParts(out, [gid], { color: p.color }) : out
  }
  return out
}

export function deleteVariant(m: Model3, id: string): Model3 {
  if (!m.variants?.[id]) return m
  const { [id]: _v, ...rest } = m.variants
  const { variants: _all, ...base } = m
  return Object.keys(rest).length ? { ...base, variants: rest } : base
}

// ---------- Bảng kê theo thành phần ----------

export interface PartRow {
  groupId: string
  name: string
  role?: string
  roleLabel?: string
  material?: string
  code?: string
  /** Theo cách tính của skill: m² bề mặt, số cái, hoặc mét dài */
  qty: number
  unit: 'm²' | 'cái' | 'm'
}

/** Mỗi thành phần một dòng: vai trò, vật liệu, mã màu, khối lượng theo cách tính của skill. */
export function partRows(m: Model3): PartRow[] {
  return partGroups(m).map((g) => {
    const sk = partSkill(g.role)
    const f = m.faces[g.faces[0]!]!
    const mat = f.material ? m.materials?.[f.material] : undefined
    const { min, max } = boxOf(m, g.faces)
    let qty: number, unit: PartRow['unit']
    if (sk?.bom === 'count') { qty = 1; unit = 'cái' }
    else if (sk?.bom === 'length') { qty = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 1000; unit = 'm' }
    else {
      // Diện tích tấm: hai cạnh lớn của hộp bao (mặt nhìn thấy chính)
      const s = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].sort((a, b) => b - a)
      qty = (s[0]! * s[1]!) / 1e6; unit = 'm²'
    }
    return {
      groupId: g.id, name: g.name, ...(g.role ? { role: g.role, roleLabel: sk?.label ?? g.role } : {}),
      ...(mat ? { material: mat.name, ...(mat.code ? { code: mat.code } : {}) } : f.color ? { material: f.color } : {}),
      qty: Math.round(qty * 1000) / 1000, unit
    }
  })
}
