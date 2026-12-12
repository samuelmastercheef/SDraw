/**
 * Render ảnh nội thất, hai cách:
 * - Nhanh trong app: dò tia trên GPU (three-gpu-pathtracer, MIT), bóng mềm, phản xạ, kính trong, khử nhiễu, không cần mạng.
 * - Chuẩn: Blender Cycles chạy ngầm trên máy (GPU Metal/OptiX/CUDA, khử nhiễu OpenImageDenoise), ảnh để in hoặc gửi khách.
 */
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { DenoiseMaterial, WebGLPathTracer } from 'three-gpu-pathtracer'
import { RENDER_LIGHTS, RENDER_QUALITY, RENDER_SIZES, renderSize, type RenderLight } from '@core/renderPresets'

export interface RenderView {
  model: THREE.Group
  camera: THREE.PerspectiveCamera
  /** Điểm camera nhìn vào (tâm xoay của khung 3D) */
  target: THREE.Vector3
  /** Kích thước khung nhìn hiện tại, px */
  width: number
  height: number
}

/**
 * Môi trường phòng trắng (RoomEnvironment như khung 3D) đổi sang ảnh toàn cảnh HDR cho bộ dò tia.
 * Chụp 6 hướng vào ảnh nổi rồi lấy mẫu trên CPU, dùng chính camera đã chụp để chiếu nên không lệch mặt.
 */
function roomEquirect(renderer: THREE.WebGLRenderer, W = 256, H = 128, S = 128): THREE.DataTexture {
  const room = new RoomEnvironment()
  const rt = new THREE.WebGLRenderTarget(S, S, { type: THREE.FloatType })
  const faces: { dir: THREE.Vector3; cam: THREE.PerspectiveCamera; px: Float32Array }[] = []
  for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
    const dir = new THREE.Vector3(...d)
    const cam = new THREE.PerspectiveCamera(90, 1, 0.05, 100)
    cam.up.set(0, Math.abs(d[1]) > 0.5 ? 0 : 1, Math.abs(d[1]) > 0.5 ? 1 : 0)
    cam.lookAt(dir)
    cam.updateMatrixWorld()
    renderer.setRenderTarget(rt)
    renderer.render(room, cam)
    const px = new Float32Array(S * S * 4)
    renderer.readRenderTargetPixels(rt, 0, 0, S, S, px)
    faces.push({ dir, cam, px })
  }
  renderer.setRenderTarget(null)
  rt.dispose()
  room.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.() })
  // Quy ước ảnh toàn cảnh của three-gpu-pathtracer: hàng 0 ở dưới, u theo atan(z, x)
  const data = new Float32Array(W * H * 4)
  const v = new THREE.Vector3()
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const theta = ((i + 0.5) / W - 0.5) * 2 * Math.PI, phi = (1 - (j + 0.5) / H) * Math.PI
    v.set(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta))
    let f = faces[0]!
    for (const x of faces) if (x.dir.dot(v) > f.dir.dot(v)) f = x
    const p = v.clone().applyMatrix4(f.cam.matrixWorldInverse).applyMatrix4(f.cam.projectionMatrix)
    const x = Math.min(S - 1, Math.max(0, Math.floor((p.x * 0.5 + 0.5) * S))), y = Math.min(S - 1, Math.max(0, Math.floor((p.y * 0.5 + 0.5) * S)))
    const k = (y * S + x) * 4, o = (j * W + i) * 4
    data[o] = f.px[k]!; data[o + 1] = f.px[k + 1]!; data[o + 2] = f.px[k + 2]!; data[o + 3] = 1
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.magFilter = tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

const toBytes = async (c: HTMLCanvasElement): Promise<Uint8Array | null> => {
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'))
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null
}

export function QuickRender(props: {
  getView: () => RenderView | null
  /** GLB chuẩn SDraw Asset của mô hình (có ảnh vân) cho Blender */
  getGlb: () => Promise<Uint8Array>
  name: string
  onClose: () => void
  onNotice: (t: string, tone?: 'ok' | 'error') => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState(RENDER_SIZES[0]!.id)
  const [quality, setQuality] = useState(RENDER_QUALITY[1]!.id)
  const [light, setLight] = useState<RenderLight['id']>(RENDER_LIGHTS[0]!.id)
  const [run, setRun] = useState(0)
  const [mode, setMode] = useState<'gpu' | 'blender'>('gpu')
  const [blender, setBlender] = useState<{ path: string } | null>(null)
  const [cy, setCy] = useState<{ phase: 'idle' | 'run' | 'done' | 'error'; stage: string; samples?: [number, number]; png?: Uint8Array; url?: string; ms: number }>({ phase: 'idle', stage: '', ms: 0 })
  useEffect(() => { void window.sdraw.blenderStatus?.().then(setBlender).catch(() => setBlender({ path: '' })) }, [])
  useEffect(() => window.sdraw.onRenderProgress?.((p) => setCy((s) => (s.phase === 'run' ? { ...s, ...(p.stage ? { stage: p.stage } : {}), ...(p.samples ? { samples: p.samples } : {}) } : s))), [])
  useEffect(() => () => { if (cy.url) URL.revokeObjectURL(cy.url) }, [cy.url])
  const [state, setState] = useState<{ phase: 'prep' | 'trace' | 'done'; samples: number; target: number; ms: number }>({ phase: 'prep', samples: 0, target: 0, ms: 0 })

  useEffect(() => {
    const canvas = canvasRef.current
    const view = props.getView()
    if (mode !== 'gpu' || !canvas || !view) return
    let alive = true, raf = 0
    const q = RENDER_QUALITY.find((x) => x.id === quality)!
    const preset = RENDER_LIGHTS.find((x) => x.id === light)!
    const [w, h] = renderSize(size, view.width, view.height)
    const renderer = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true, antialias: false })
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    renderer.toneMapping = THREE.NeutralToneMapping
    renderer.toneMappingExposure = preset.exposure
    renderer.outputColorSpace = THREE.SRGBColorSpace

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(preset.background)
    const env = roomEquirect(renderer)
    scene.environment = env
    scene.environmentIntensity = preset.env
    // RoomEnvironment dùng trục Y lên, mô hình dùng Z lên
    scene.environmentRotation.set(Math.PI / 2, 0, 0)
    scene.backgroundRotation.set(Math.PI / 2, 0, 0)

    // Chỉ lấy lưới mặt (bỏ cạnh, nhãn kích thước)
    const model = view.model.clone(true)
    const drop: THREE.Object3D[] = []
    model.traverse((o) => { if (o !== model && !(o as THREE.Mesh).isMesh) drop.push(o) })
    drop.forEach((o) => o.removeFromParent())
    scene.add(model)
    model.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(model)
    const c = box.getCenter(new THREE.Vector3())
    const r = Math.max(0.5, box.getSize(new THREE.Vector3()).length() / 2)
    // Sàn studio mờ, rộng gấp nhiều lần model
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(r * 40, r * 40), new THREE.MeshStandardMaterial({ color: preset.floor, roughness: 0.92 }))
    floor.position.set(c.x, c.y, box.min.z - 0.0005)
    scene.add(floor)
    const sun = new THREE.DirectionalLight(preset.sunColor, preset.sun)
    sun.position.copy(c).add(new THREE.Vector3(...preset.sunDir).normalize().multiplyScalar(r * 4))
    sun.target.position.copy(c)
    scene.add(sun, sun.target)

    const camera = view.camera.clone()
    camera.aspect = w / h
    camera.updateProjectionMatrix()

    const pt = new WebGLPathTracer(renderer)
    pt.tiles.set(2, 2)
    pt.renderDelay = 0
    pt.minSamples = 1
    pt.fadeDuration = 0
    pt.bounces = q.bounces
    pt.transmissiveBounces = 10
    pt.filterGlossyFactor = 0.5
    const denoise = new FullScreenQuad(new DenoiseMaterial({ map: pt.target.texture, blending: THREE.NoBlending, premultipliedAlpha: renderer.getContextAttributes().premultipliedAlpha }))
    const t0 = performance.now()
    setState({ phase: 'prep', samples: 0, target: q.samples, ms: 0 })

    const frame = () => {
      if (!alive) return
      pt.renderSample()
      const n = Math.floor(pt.samples)
      if (n >= q.samples) {
        // Khử nhiễu một lần trên ảnh đã đủ mẫu
        ;(denoise.material as THREE.ShaderMaterial).uniforms['map']!.value = pt.target.texture
        renderer.setRenderTarget(null)
        denoise.render(renderer)
        setState({ phase: 'done', samples: n, target: q.samples, ms: performance.now() - t0 })
        return
      }
      setState((s) => (s.samples === n && s.phase === 'trace' ? s : { phase: 'trace', samples: n, target: q.samples, ms: performance.now() - t0 }))
      raf = requestAnimationFrame(frame)
    }
    // Dựng cây BVH đồng bộ (vài trăm ms với model nội thất); để khung "đang chuẩn bị" kịp hiện trước
    const prep = window.setTimeout(() => {
      if (!alive) return
      try { pt.setScene(scene, camera); raf = requestAnimationFrame(frame) } catch (e) { setState((s) => ({ ...s, phase: 'done' })); props.onNotice(`Không render được: ${(e as Error).message}`, 'error') }
    }, 50)

    return () => {
      alive = false
      window.clearTimeout(prep)
      cancelAnimationFrame(raf)
      pt.dispose(); denoise.dispose(); env.dispose()
      floor.geometry.dispose(); (floor.material as THREE.Material).dispose()
      renderer.dispose()
    }
  }, [size, quality, light, run, mode]) // eslint-disable-line react-hooks/exhaustive-deps

  const startBlender = async () => {
    const view = props.getView()
    if (!view) return
    const q = RENDER_QUALITY.find((x) => x.id === quality)!
    const [w, h] = renderSize(size, view.width, view.height)
    const t0 = performance.now()
    setCy({ phase: 'run', stage: 'Xuất mô hình', ms: 0 })
    try {
      const glb = await props.getGlb()
      const c = view.camera
      const r = await window.sdraw.blenderRender({
        glb, width: w, height: h, samples: q.cycles, light,
        camera: { position: [c.position.x, c.position.y, c.position.z], target: [view.target.x, view.target.y, view.target.z], fovDeg: c.fov }
      })
      setCy({ phase: 'done', stage: 'Xong', png: r.png, url: URL.createObjectURL(new Blob([new Uint8Array(r.png)], { type: 'image/png' })), ms: performance.now() - t0 })
    } catch (e) {
      setCy({ phase: 'error', stage: (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), ms: performance.now() - t0 })
    }
  }

  const save = async () => {
    const png = mode === 'blender' ? cy.png : canvasRef.current ? await toBytes(canvasRef.current) : null
    if (!png) { props.onNotice('Không lấy được ảnh', 'error'); return }
    try {
      const p = await window.sdraw.exportModel3d('png', png, `${props.name || 'render'} - render`)
      if (p) props.onNotice(`Đã lưu ảnh render: ${p}`)
    } catch (e) { props.onNotice(`Không lưu được: ${(e as Error).message}`, 'error') }
  }

  const pct = state.target ? Math.min(100, Math.round((state.samples / state.target) * 100)) : 0
  const secs = (state.ms / 1000).toFixed(state.ms < 10000 ? 1 : 0)
  return (
    <div className="sheet-modal" role="dialog" aria-label="Render" onClick={cy.phase === 'run' ? undefined : props.onClose}>
      <div className="sheet-box render-box" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h3 className="grow">Render</h3><button className="btn" disabled={cy.phase === 'run'} onClick={props.onClose}>Đóng</button></div>
        <div className="chips" role="tablist" aria-label="Cách render">
          <button role="tab" aria-selected={mode === 'gpu'} className={mode === 'gpu' ? 'chip on' : 'chip'} disabled={cy.phase === 'run'} onClick={() => setMode('gpu')}>Nhanh trong app</button>
          <button role="tab" aria-selected={mode === 'blender'} className={mode === 'blender' ? 'chip on' : 'chip'} onClick={() => setMode('blender')}>Chuẩn (Blender Cycles)</button>
        </div>
        <div className="row render-opts">
          <label>Cỡ ảnh <select value={size} onChange={(e) => setSize(e.target.value)}>{RENDER_SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
          <label>Chất lượng <select value={quality} onChange={(e) => setQuality(e.target.value)}>{RENDER_QUALITY.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
          <label>Ánh sáng <select value={light} onChange={(e) => setLight(e.target.value as RenderLight['id'])}>{RENDER_LIGHTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        </div>
        {mode === 'gpu' ? (
          <>
            <div className="render-stage"><canvas ref={canvasRef} aria-label="Ảnh render" /></div>
            <div className="row render-status">
              <progress max={100} value={pct} />
              <span className="grow">{state.phase === 'prep' ? 'Đang chuẩn bị cảnh…' : state.phase === 'trace' ? `Đang dò tia: ${state.samples}/${state.target} mẫu, ${secs} giây` : `Xong ${state.samples} mẫu trong ${secs} giây, đã khử nhiễu`}</span>
              <button className="btn" onClick={() => setRun((n) => n + 1)}>Render lại</button>
              <button className="btn-cta" disabled={state.phase !== 'done'} onClick={() => void save()}>Lưu PNG</button>
            </div>
            <p className="hint">Góc nhìn lấy theo khung 3D. Cần ảnh đẹp nhất để in hoặc gửi khách thì chọn "Chuẩn (Blender Cycles)".</p>
          </>
        ) : (
          <>
            <div className="render-stage">
              {cy.url ? <img src={cy.url} alt="Ảnh render Blender" /> : <p className="hint">{blender === null ? 'Đang tìm Blender…' : blender.path ? `Blender: ${blender.path}` : 'Chưa cài Blender trên máy này.'}</p>}
            </div>
            <div className="row render-status">
              {cy.phase === 'run' && <progress max={cy.samples?.[1] ?? 100} value={cy.samples?.[0]} />}
              <span className="grow">{cy.phase === 'run' ? `${cy.stage}${cy.samples ? `: ${cy.samples[0]}/${cy.samples[1]} mẫu` : '…'}` : cy.phase === 'done' ? `Xong trong ${(cy.ms / 1000).toFixed(0)} giây, đã khử nhiễu OpenImageDenoise` : cy.phase === 'error' ? `Lỗi: ${cy.stage}` : ''}</span>
              {cy.phase === 'run'
                ? <button className="btn" onClick={() => void window.sdraw.cancelRender()}>Huỷ</button>
                : <button className="btn" disabled={!blender?.path} onClick={() => void startBlender()}>{cy.phase === 'idle' ? 'Bắt đầu render' : 'Render lại'}</button>}
              <button className="btn-cta" disabled={cy.phase !== 'done'} onClick={() => void save()}>Lưu PNG</button>
            </div>
            {blender && !blender.path
              ? (<div className="row"><p className="hint grow">Blender miễn phí (blender.org), S Draw gọi nó như chương trình riêng. Cài xong mở lại hộp này.</p><button className="btn" onClick={() => { void window.sdraw.toolsInstall(['blender']); props.onNotice('Đang cài Blender, xem tiến độ ở Công cụ trên máy.') }}>Cài Blender</button></div>)
              : <p className="hint">Chạy ngầm trên máy bằng GPU (Metal trên Mac M, OptiX/CUDA trên Windows), không cần mạng. Lần đầu mất thêm vài giây để Blender khởi động.</p>}
          </>
        )}
      </div>
    </div>
  )
}
