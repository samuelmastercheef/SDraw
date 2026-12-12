// SPDX-License-Identifier: MIT
/**
 * Zip tối giản, chỉ kiểu lưu (không nén), đủ cho gói .sdrawpack: GLB và PNG đã nén sẵn nên không cần deflate.
 * Đọc được zip lưu hoặc zip do công cụ khác tạo nếu các mục dùng kiểu lưu.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const name = enc.encode(f.name)
    const crc = crc32(f.data)
    const head = new Uint8Array(30 + name.length)
    const h = new DataView(head.buffer)
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true) // tên UTF-8
    h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true)
    h.setUint16(26, name.length, true); head.set(name, 30)
    const cen = new Uint8Array(46 + name.length)
    const c = new DataView(cen.buffer)
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true)
    c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true)
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true); cen.set(name, 46)
    locals.push(head, f.data); centrals.push(cen)
    offset += head.length + f.data.length
  }
  const cenSize = centrals.reduce((s, c) => s + c.length, 0)
  const end = new Uint8Array(22)
  const e = new DataView(end.buffer)
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true)
  e.setUint32(12, cenSize, true); e.setUint32(16, offset, true)
  const out = new Uint8Array(offset + cenSize + 22)
  let o = 0
  for (const part of [...locals, ...centrals, end]) { out.set(part, o); o += part.length }
  return out
}

/** inflate: hàm giải nén deflate thô (main dùng zlib.inflateRawSync) để đọc zip nén như gói ambientCG. */
export function unzipStore(bytes: Uint8Array, inflate?: (d: Uint8Array) => Uint8Array): Map<string, Uint8Array> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('Không phải tệp zip')
  const count = dv.getUint16(eocd + 10, true)
  let p = dv.getUint32(eocd + 16, true)
  const dec = new TextDecoder()
  const out = new Map<string, Uint8Array>()
  for (let k = 0; k < count; k++) {
    if (p + 46 > bytes.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('Zip hỏng')
    const method = dv.getUint16(p + 10, true)
    const crc = dv.getUint32(p + 16, true)
    const size = dv.getUint32(p + 20, true)
    const rawSize = dv.getUint32(p + 24, true)
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true)
    const local = dv.getUint32(p + 42, true)
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + extraLen + commentLen
    if (method !== 0 && !(method === 8 && inflate)) throw new Error(`Mục "${name}" bị nén, gói .sdrawpack chỉ dùng kiểu lưu`)
    if (local + 30 > bytes.length) throw new Error('Zip hỏng')
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true)
    if (start + size > bytes.length) throw new Error('Zip bị cắt cụt')
    if (name.endsWith('/')) continue
    if (rawSize > 128 * 1024 * 1024) throw new Error(`Mục "${name}" lớn hơn 128 MB`)
    const raw = bytes.subarray(start, start + size)
    const data = method === 8 ? inflate!(raw) : raw.slice()
    if (data.length !== rawSize) throw new Error(`Mục "${name}" sai kích thước`)
    if (crc32(data) !== crc) throw new Error(`Mục "${name}" sai mã kiểm tra`)
    out.set(name, data)
  }
  return out
}
