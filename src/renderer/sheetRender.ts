/**
 * Đổi tờ bản vẽ SVG (mm) thành ảnh PNG trong cửa sổ S Draw: dựng ảnh từ SVG rồi vẽ lên canvas theo dpi.
 * Dùng cho nút Xuất ảnh ở thẻ Xuất và lệnh AI drawing_set format png.
 */
export async function svgToPng(svg: string, dpi = 150): Promise<Uint8Array> {
  const wm = /width="([\d.]+)mm"/.exec(svg), hm = /height="([\d.]+)mm"/.exec(svg)
  const wmm = wm ? Number(wm[1]) : 420, hmm = hm ? Number(hm[1]) : 297
  const w = Math.round((wmm / 25.4) * dpi), h = Math.round((hmm / 25.4) * dpi)
  const sized = svg.replace(/width="[\d.]+mm" height="[\d.]+mm"/, `width="${w}" height="${h}"`)
  const img = new Image()
  img.decoding = 'async'
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`
  await img.decode()
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)
  g.drawImage(img, 0, 0, w, h)
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'))
  if (!blob) throw new Error('Không tạo được ảnh')
  return new Uint8Array(await blob.arrayBuffer())
}

/** Tỉ lệ khung ảnh data URL (rộng / cao). */
export async function imageAspect(src: string): Promise<number> {
  const img = new Image()
  img.src = src
  await img.decode()
  return img.naturalWidth / Math.max(1, img.naturalHeight)
}
