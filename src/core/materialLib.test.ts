import { describe, expect, it } from 'vitest'
import { guessPattern, libMaterial, matchCategory, matchQuery, parseAmbientcgList, parsePolyhavenFiles, parsePolyhavenList, pickAmbientcgFiles } from './materialLib'
import { addBox, emptyModel, faceList, isMaterial3 } from './model3d'
import { setFaceMaterial } from './materials'
import { toGlb } from './model3dIo'
import { readGlbJson } from './sdrawAsset'
import { unzipStore, zipStore } from './zip'
import { deflateRawSync, inflateRawSync } from 'node:zlib'

// Dữ liệu mẫu theo đúng dạng API công khai của hai nguồn (rút gọn)
const PH_LIST = {
  wood_floor_deck: { name: 'Wood Floor Deck', type: 1, categories: ['wood', 'floor'], tags: ['planks', 'oak'], dimensions: [2000, 2000] },
  marble_01: { name: 'Marble 01', type: 1, categories: ['marble', 'stone'], tags: ['white', 'polished'] },
  some_hdri: { name: 'Studio', type: 0, categories: ['indoor'], tags: [] },
  'bad id!': { name: 'x', type: 1 }
}
const PH_FILES = {
  Diffuse: { '1k': { jpg: { url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/wood_floor_deck/wood_floor_deck_diff_1k.jpg', size: 1 } }, '2k': { jpg: { url: 'https://dl.polyhaven.org/2k.jpg' } } },
  nor_gl: { '1k': { jpg: { url: 'https://dl.polyhaven.org/nor_gl_1k.jpg' }, png: { url: 'https://dl.polyhaven.org/nor_gl_1k.png' } } },
  nor_dx: { '1k': { jpg: { url: 'https://dl.polyhaven.org/nor_dx_1k.jpg' } } },
  Rough: { '1k': { jpg: { url: 'https://dl.polyhaven.org/rough_1k.jpg' } } },
  blend: { '1k': { blend: { url: 'https://dl.polyhaven.org/x.blend' } } }
}
const ACG = {
  numberOfResults: 812,
  foundAssets: [{
    assetId: 'Wood049', displayName: 'Wood 049', displayCategory: 'Wood', tags: ['wood', 'oak', 'planks'],
    previewImage: { '128-PNG': 'https://acg-media.struffelproductions.com/file/ambientCG-Web/media/thumbnail/128-PNG/Wood049.png', '256-PNG': 'https://acg-media.struffelproductions.com/file/ambientCG-Web/media/thumbnail/256-PNG/Wood049.png' },
    downloadFolders: { default: { downloadFiletypeCategories: { zip: { downloads: [
      { attribute: '2K-JPG', downloadLink: 'https://ambientcg.com/get?file=Wood049_2K-JPG.zip' },
      { attribute: '1K-JPG', downloadLink: 'https://ambientcg.com/get?file=Wood049_1K-JPG.zip' }
    ] } } } }
  }, { displayName: 'thiếu id' }]
}

describe('kho vật liệu thật CC0', () => {
  it('Poly Haven: đọc danh sách (bỏ HDRI, id lạ), cỡ ô vân mm, ảnh 1K màu, pháp tuyến OpenGL, độ nhám', () => {
    const items = parsePolyhavenList(PH_LIST)
    expect(items.map((i) => i.id)).toEqual(['marble_01', 'wood_floor_deck'])
    expect(items.find((i) => i.id === 'wood_floor_deck')!.sizeMm).toBe(2000)
    const maps = parsePolyhavenFiles(PH_FILES)
    expect(maps.color).toContain('diff_1k.jpg')
    expect(maps.normal).toContain('nor_gl_1k.jpg')
    expect(maps.rough).toContain('rough_1k')
    expect(() => parsePolyhavenFiles({ blend: {} })).toThrow()
  })

  it('ambientCG: đọc danh sách, chọn gói 1K-JPG, ảnh nhỏ 256, chọn ảnh trong gói theo tên', () => {
    const r = parseAmbientcgList(ACG)
    expect(r.total).toBe(812)
    expect(r.items).toHaveLength(1)
    expect(r.items[0]!.zip).toBe('https://ambientcg.com/get?file=Wood049_1K-JPG.zip')
    expect(r.items[0]!.thumb).toContain('256-PNG')
    expect(pickAmbientcgFiles(['Wood049_1K-JPG.usdc', 'Wood049_1K-JPG_Color.jpg', 'Wood049_1K-JPG_NormalDX.jpg', 'Wood049_1K-JPG_NormalGL.jpg', 'Wood049_1K-JPG_Roughness.jpg', 'Wood049.png']))
      .toEqual({ color: 'Wood049_1K-JPG_Color.jpg', normal: 'Wood049_1K-JPG_NormalGL.jpg', rough: 'Wood049_1K-JPG_Roughness.jpg' })
  })

  it('đọc được zip nén deflate (gói ambientCG) qua hàm giải nén của main', () => {
    const data = new TextEncoder().encode('ảnh giả '.repeat(200))
    const stored = zipStore([{ name: 'x_Color.jpg', data }])
    // Đổi mục lưu thành mục nén deflate để giống gói thật
    const comp = deflateRawSync(data)
    const head = stored.slice(0, 30 + 11), cen = stored.slice(30 + 11 + data.length)
    const hv = new DataView(head.buffer); hv.setUint16(8, 8, true); hv.setUint32(18, comp.length, true)
    const cv = new DataView(cen.buffer); cv.setUint16(10, 8, true); cv.setUint32(20, comp.length, true)
    const ev = new DataView(cen.buffer, cen.length - 22); ev.setUint32(16, head.length + comp.length, true)
    const zip = new Uint8Array([...head, ...comp, ...cen])
    expect(() => unzipStore(zip)).toThrow(/bị nén/)
    expect(new TextDecoder().decode(unzipStore(zip, (d) => new Uint8Array(inflateRawSync(d))).get('x_Color.jpg'))).toBe('ảnh giả '.repeat(200))
  })

  it('đoán kiểu vân, lọc theo nhóm và từ khoá', () => {
    const [marble, wood] = parsePolyhavenList(PH_LIST)
    expect(guessPattern(wood!)).toBe('wood')
    expect(guessPattern(marble!)).toBe('marble')
    expect(matchCategory(wood!, 'wood')).toBe(true)
    expect(matchCategory(wood!, 'metal')).toBe(false)
    expect(matchQuery(wood!, 'oak deck')).toBe(true)
    expect(matchQuery(wood!, 'oak linen')).toBe(false)
  })

  it('lập vật liệu: id ổn định, ảnh thật, ghi nguồn CC0, nhúng GLB đủ ảnh màu, pháp tuyến, độ nhám', () => {
    const wood = parsePolyhavenList(PH_LIST).find((i) => i.id === 'wood_floor_deck')!
    const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const m = libMaterial(wood, { color: px, normal: px, rough: px }, '#8a6a4a')
    expect(isMaterial3(m)).toBe(true)
    expect(m).toMatchObject({ id: 'lib-ph-wood_floor_deck'.replace(/_/g, '-'), size: 2000, pattern: 'wood', roughness: 1, bump: 0.5, credit: 'Poly Haven, CC0' })
    let model = addBox(emptyModel(), [0, 0, 0], 600, 600, 600).model
    model = setFaceMaterial(model, faceList(model).map((f) => f.id), m)
    const bytes = Uint8Array.from(atob(px.split(',')[1]!), (c) => c.charCodeAt(0))
    const img = { mime: 'image/png' as const, data: bytes }
    const json = readGlbJson(toGlb(model, { [m.id]: { ...img, normal: img, rough: img } })) as { materials: { normalTexture?: unknown; pbrMetallicRoughness: { metallicRoughnessTexture?: unknown; baseColorTexture?: unknown } }[]; images: unknown[] }
    expect(json.images).toHaveLength(3)
    expect(json.materials[0]!.normalTexture).toBeDefined()
    expect(json.materials[0]!.pbrMetallicRoughness.metallicRoughnessTexture).toBeDefined()
  })
})
