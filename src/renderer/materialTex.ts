/** Vân vật liệu cho màn Dựng 3D: tạo texture three.js, ảnh nhỏ cho bảng chọn, ảnh PNG để nhúng GLB. */
import * as THREE from 'three'
import type { Material3 } from '@core/model3d'
import { bumpOf, heightToNormal, luminance, patternNormalPixels, patternPixels, pbrSafeColor } from '@core/materials'
import type { GlbImages } from '@core/model3dIo'

const keyOf = (m: Material3) => (m.texture ? `img:${m.id}:${m.texture.length}:${m.texture.slice(-32)}` : `pat:${m.pattern ?? 'plain'}:${m.color}`)

function patternCanvas(m: Material3, px: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = px
  const ctx = c.getContext('2d')!
  ctx.putImageData(new ImageData(patternPixels(m.pattern ?? 'plain', pbrSafeColor(m.color), px), px, px), 0, 0)
  return c
}

/** Bản đồ pháp tuyến dạng canvas; null khi vật liệu phẳng. Ảnh vân thì tính từ độ sáng của ảnh. */
async function normalCanvas(m: Material3, px = 256): Promise<HTMLCanvasElement | null> {
  const strength = bumpOf(m)
  if (!(strength > 0)) return null
  let pixels: Uint8ClampedArray<ArrayBuffer>, w = px, h = px
  if (m.texture) {
    const img = await loadImage(m.texture)
    const k = Math.min(1, 512 / Math.max(img.width, img.height))
    w = Math.max(1, Math.round(img.width * k)); h = Math.max(1, Math.round(img.height * k))
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0, w, h)
    pixels = heightToNormal(luminance(ctx.getImageData(0, 0, w, h).data, w * h), w, h, strength)
  } else return patternNormalCanvas(m, px)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  c.getContext('2d')!.putImageData(new ImageData(pixels, w, h), 0, 0)
  return c
}

function patternNormalCanvas(m: Material3, px: number): HTMLCanvasElement | null {
  const strength = bumpOf(m)
  if (!(strength > 0) || (m.pattern ?? 'plain') === 'plain') return null
  const c = document.createElement('canvas'); c.width = c.height = px
  c.getContext('2d')!.putImageData(new ImageData(patternNormalPixels(m.pattern!, m.color, px, strength), px, px), 0, 0)
  return c
}

const normalCache = new Map<string, THREE.Texture | null>()
const mapCache = new Map<string, THREE.Texture>()

/** Ảnh dữ liệu thật (pháp tuyến, độ nhám) của vật liệu kho CC0: nạp một lần, không quản lý màu. */
function dataTexture(url: string): THREE.Texture {
  const k = `${url.length}:${url.slice(-48)}`
  let t = mapCache.get(k)
  if (!t) {
    t = new THREE.TextureLoader().load(url)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.colorSpace = THREE.NoColorSpace
    t.anisotropy = 4
    mapCache.set(k, t)
  }
  return t
}

/** Bản đồ độ nhám thật (null khi vật liệu không có). */
export function roughnessFor(m: Material3): THREE.Texture | null {
  return m.roughnessMap ? dataTexture(m.roughnessMap) : null
}

/** Texture pháp tuyến lặp của vật liệu (null khi phẳng). Ảnh vân: trả texture rỗng trước, điền khi tính xong. */
export function normalFor(m: Material3): THREE.Texture | null {
  if (m.normalMap) return bumpOf(m) > 0 ? dataTexture(m.normalMap) : null
  const k = `${keyOf(m)}:n${bumpOf(m)}`
  if (normalCache.has(k)) return normalCache.get(k)!
  if (!(bumpOf(m) > 0) || (!m.texture && (m.pattern ?? 'plain') === 'plain')) { normalCache.set(k, null); return null }
  // Vân vẽ sẵn tính ngay; ảnh vân tính bất đồng bộ, khởi đầu bằng ảnh phẳng 1×1 (pháp tuyến thẳng lên)
  const flat = document.createElement('canvas'); flat.width = flat.height = 1
  const fctx = flat.getContext('2d')!; fctx.fillStyle = 'rgb(128,128,255)'; fctx.fillRect(0, 0, 1, 1)
  const t = new THREE.CanvasTexture(m.texture ? flat : (patternNormalCanvas(m, 256) ?? flat))
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.NoColorSpace
  t.anisotropy = 4
  normalCache.set(k, t)
  if (m.texture) void normalCanvas(m).then((c) => { if (c) { t.image = c; t.needsUpdate = true } }).catch(() => undefined)
  return t
}

const texCache = new Map<string, THREE.Texture>()

/** Texture lặp của vật liệu (ảnh vân nạp bất đồng bộ, three.js tự cập nhật khi xong). */
export function textureFor(m: Material3): THREE.Texture {
  const k = keyOf(m)
  let t = texCache.get(k)
  if (!t) {
    t = m.texture ? new THREE.TextureLoader().load(m.texture) : new THREE.CanvasTexture(patternCanvas(m, 256))
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    texCache.set(k, t)
  }
  return t
}

const thumbCache = new Map<string, string>()

/** Ảnh nhỏ (data URL) để hiện trong bảng chọn vật liệu. */
export function thumbFor(m: Material3): string {
  if (m.texture) return m.texture
  const k = keyOf(m)
  let u = thumbCache.get(k)
  if (!u) { u = patternCanvas(m, 64).toDataURL('image/png'); thumbCache.set(k, u) }
  return u
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Không đọc được ảnh vân')); i.src = src })
}

/** Thu nhỏ ảnh vân về cạnh dài tối đa max px để mô hình không quá nặng. */
export async function shrinkImage(src: string, max = 1024): Promise<string> {
  const img = await loadImage(src)
  const k = Math.min(1, max / Math.max(img.width, img.height))
  if (k >= 1 && src.length < 1_500_000) return src
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.88)
}

function dataUrlBytes(u: string): Uint8Array {
  const b = atob(u.slice(u.indexOf(',') + 1))
  const out = new Uint8Array(b.length)
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i)
  return out
}

/** Ảnh vân của các vật liệu đang dùng, để nhúng vào GLB (PNG hoặc JPEG). */
export async function glbImages(materials: Record<string, Material3> | undefined): Promise<GlbImages> {
  const out: GlbImages = {}
  for (const m of Object.values(materials ?? {})) {
    if (m.texture?.startsWith('data:image/png')) out[m.id] = { mime: 'image/png', data: dataUrlBytes(m.texture) }
    else if (m.texture?.startsWith('data:image/jpeg')) out[m.id] = { mime: 'image/jpeg', data: dataUrlBytes(m.texture) }
    else {
      let c: HTMLCanvasElement
      if (m.texture) { const img = await loadImage(m.texture); c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d')!.drawImage(img, 0, 0) } else c = patternCanvas(m, 256)
      out[m.id] = { mime: 'image/png', data: dataUrlBytes(c.toDataURL('image/png')) }
    }
    const img = (u: string) => ({ mime: u.startsWith('data:image/png') ? 'image/png' as const : 'image/jpeg' as const, data: dataUrlBytes(u) })
    if (m.normalMap && /^data:image\/(png|jpeg)/.test(m.normalMap)) out[m.id]!.normal = img(m.normalMap)
    else {
      const n = await normalCanvas(m).catch(() => null)
      if (n) out[m.id]!.normal = { mime: 'image/png', data: dataUrlBytes(n.toDataURL('image/png')) }
    }
    if (m.roughnessMap && /^data:image\/(png|jpeg)/.test(m.roughnessMap)) out[m.id]!.rough = img(m.roughnessMap)
  }
  return out
}
