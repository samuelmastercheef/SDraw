/**
 * Chat thiết kế: trợ lý kiểu Claude ngay trong S Draw. Trò chuyện để quản lý dự án, tài liệu, plugin,
 * skill, màn hình và dựng mô hình 3D; mỗi lệnh trợ lý gọi hiện thành một khối mở ra xem được,
 * lệnh ghi file hoặc tốn phí luôn hỏi ngay trong khung chat.
 */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { buildBom, formatVnd } from '@core/bom'
import { slashMatches, SLASH_COMMANDS, type ABlock, type AMsg } from '@core/assistant'
import type { SdrawDoc, Sample } from '@core/types'
import type { AssistantToolDef } from '../preload/api'
import { LOCAL_MODELS, type LlmMode } from '@core/localLlm'
import {
  refreshLlm, watchLlmProgress,
  answerAsk, deleteChat, loadChats, MODE_LABEL, newChat, openChat, pinChat, renameChat, retry, send, setDock, setMode, stop, toolCatalog, useAssistant,
  type ChatMode
} from './assistantStore'
import { PlanThumb } from './chatParts'
import { WAREHOUSE_NOTE, WarehouseButton } from './Warehouse'

type Notify = (text: string, tone?: 'ok' | 'error') => void
type ToolUse = Extract<ABlock, { type: 'tool_use' }>
type ToolResult = Extract<ABlock, { type: 'tool_result' }>

export { requirementChips } from './chatParts'

const STARTERS: { group: string; items: string[] }[] = [
  { group: 'Dự án', items: ['Danh sách dự án của tôi', 'Tạo dự án Căn hộ chị Lan, phòng khách 5m5 x 4m5', 'Lưu bản vẽ đang mở vào dự án'] },
  { group: 'Tài liệu và plugin', items: ['Tài liệu gần đây của tôi', 'S Draw đang có những plugin nào?', 'Bật cổng MCP cho Claude Desktop'] },
  { group: 'Dựng 3D', items: ['Dựng tủ áo 3 cánh gỗ sồi rộng 1m8 rồi cho mình xem', 'Mô hình đang có gì?', 'Xuất mô hình ra GLB'] },
  { group: 'Gợi ý mẫu', items: ['Gợi ý sofa chữ L vải xám rộng 2m4 ngân sách 15 triệu', 'Kiểm tra bố trí phòng đang mở'] }
]

const ACCESS_LABEL: Record<string, string> = { read: 'Xem', edit: 'Dựng hình', files: 'Ghi file', paid: 'Tốn phí' }

// ---------- Hiển thị chữ (markdown nhẹ) ----------

function inline(s: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g
  let last = 0
  for (const m of s.matchAll(re)) {
    if (m.index! > last) out.push(s.slice(last, m.index))
    const t = m[0]
    out.push(t.startsWith('**') ? <strong key={m.index}>{t.slice(2, -2)}</strong> : t.startsWith('`') ? <code key={m.index}>{t.slice(1, -1)}</code> : <em key={m.index}>{t.slice(1, -1)}</em>)
    last = m.index! + t.length
  }
  if (last < s.length) out.push(s.slice(last))
  return out
}

export function RichText(props: { text: string }) {
  const blocks = props.text.split(/\n{2,}/)
  return (
    <>
      {blocks.map((b, i) => {
        const lines = b.split('\n')
        if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
          const ordered = /^\s*\d/.test(lines[0]!)
          const items = lines.map((l, k) => <li key={k}>{inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ''))}</li>)
          return ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>
        }
        if (/^#{1,3}\s/.test(b)) return <h4 key={i}>{inline(b.replace(/^#{1,3}\s/, ''))}</h4>
        return <p key={i}>{lines.map((l, k) => <Fragment key={k}>{k ? <br /> : null}{inline(l)}</Fragment>)}</p>
      })}
    </>
  )
}

// ---------- Khối lệnh ----------

const parseJson = (t: string): Record<string, unknown> | null => {
  const j = /\{[\s\S]*\}$/.exec(t.trim())?.[0]
  if (!j) return null
  try { return JSON.parse(j) as Record<string, unknown> } catch { return null }
}
const resultText = (r: ToolResult) => r.content.filter((c): c is { type: 'text'; text: string } => c.type === 'text').map((c) => c.text).join('\n')

interface SampleRow { id: string; name: string; category: string; size_mm: number[]; price_vnd: number | null; reasons: string[] }

/** Kết quả có giao diện riêng: mẫu gợi ý, dự án, tài liệu. */
function ResultView(props: { use: ToolUse; result: ToolResult; act: Actions }) {
  const { use, result, act } = props
  const data = parseJson(resultText(result))
  if (result.is_error || !data) return null
  if (use.name === 'suggest_samples' && Array.isArray(data['samples'])) {
    const rows = data['samples'] as SampleRow[]
    const understood = (data['understood'] as string[] | undefined) ?? []
    if (!rows.length) return null
    return (
      <div className="tool-rich">
        {understood.length ? <div className="chips-row">{understood.map((c) => <span key={c} className="pill">{c}</span>)}</div> : null}
        <ul className="cards">
          {rows.map((r) => (
            <li key={r.id} className="card">
              <strong>{r.name}</strong>
              <span className="muted">{r.category} · {r.size_mm.join('×')} mm{r.price_vnd ? ` · ${formatVnd(r.price_vnd)}` : ''}</span>
              <ul className="reasons">{r.reasons.slice(0, 3).map((x) => <li key={x}>{x}</li>)}</ul>
              <button className="btn" onClick={() => act.run('add_sample_to_room', { sample_id: r.id })}>Đưa vào bản vẽ</button>
            </li>
          ))}
        </ul>
        <button className="chip" onClick={() => {
          const top = new Map<string, string>()
          for (const r of rows) if (!top.has(r.category)) top.set(r.category, r.id)
          act.run('auto_layout_room', { sample_ids: [...top.values()] })
        }}>Xếp mẫu đứng đầu mỗi loại vào phòng</button>
        <div className="store-hint"><span>Chưa ưng? Tìm thêm trên 3D Warehouse. <span className="hint">{WAREHOUSE_NOTE}</span></span><WarehouseButton query={String(use.input['text'] ?? '')} onNotice={act.notify} /></div>
      </div>
    )
  }
  if (use.name === 'list_projects' && Array.isArray(data['projects'])) {
    const rows = data['projects'] as { id: string; name: string; customer?: string; rooms: string[]; updated: string; open: boolean }[]
    if (!rows.length) return null
    return (
      <ul className="tool-list">
        {rows.slice(0, 12).map((p) => (
          <li key={p.id}>
            <span><b>{p.name}</b>{p.customer ? <span className="muted"> · {p.customer}</span> : null}<br /><span className="hint">{p.rooms.length} phòng · sửa {p.updated}{p.open ? ' · đang mở' : ''}</span></span>
            <button className="chip" onClick={() => act.run('open_project', { id: p.id })}>Mở</button>
          </li>
        ))}
      </ul>
    )
  }
  if (use.name === 'list_documents' && Array.isArray(data['documents'])) {
    const rows = data['documents'] as { name: string; kind: string; path: string; size_kb: number; modified: string }[]
    if (!rows.length) return null
    const KIND: Record<string, string> = { drawing: 'Bản vẽ', model: 'Mô hình 3D', sketch: 'Phác thảo', export: 'File xuất', image: 'Ảnh' }
    return (
      <ul className="tool-list">
        {rows.slice(0, 12).map((d) => (
          <li key={d.path}>
            <span><b>{d.name}</b><br /><span className="hint">{KIND[d.kind] ?? d.kind} · {d.size_kb} KB · {d.modified}</span></span>
            <span className="row-gap">
              <button className="chip" onClick={() => act.run('open_document', { path: d.path })}>Mở</button>
              <button className="chip" onClick={() => act.run('open_document', { path: d.path, reveal: true })}>Hiện</button>
            </span>
          </li>
        ))}
      </ul>
    )
  }
  return null
}

function ToolBlock(props: { use: ToolUse; result: ToolResult | undefined; title: string; act: Actions; running: boolean }) {
  const { use, result } = props
  const state = !result ? (props.running ? 'run' : 'wait') : result.is_error ? 'err' : 'ok'
  const images = result?.content.filter((c): c is Extract<ABlock, { type: 'image' }> => c.type === 'image') ?? []
  const text = result ? resultText(result) : ''
  const args = Object.keys(use.input).length ? JSON.stringify(use.input) : ''
  return (
    <div className={`tool-block ${state}`}>
      <details>
        <summary>
          <span className="tool-dot" aria-hidden="true" />
          <span className="tool-name">{props.title}</span>
          <span className="hint">{use.name}{args ? ` ${args.length > 60 ? `${args.slice(0, 60)}…` : args}` : ''}</span>
          <span className="tool-state">{state === 'ok' ? 'Xong' : state === 'err' ? 'Lỗi' : state === 'run' ? 'Đang chạy…' : 'Chờ'}</span>
        </summary>
        {args ? <pre className="tool-pre">{JSON.stringify(use.input, null, 2)}</pre> : null}
        {text ? <pre className="tool-pre out">{text.length > 4000 ? `${text.slice(0, 4000)}…` : text}</pre> : null}
      </details>
      {result?.is_error ? <p className="tool-err">{text.split('\n')[0]}</p> : null}
      {images.map((im, i) => <img key={i} className="tool-img" alt={`Ảnh từ ${props.title}`} src={`data:${im.source.media_type};base64,${im.source.data}`} />)}
      {result ? <ResultView use={use} result={result} act={props.act} /> : null}
    </div>
  )
}

interface Actions { run: (name: string, input: Record<string, unknown>) => void; notify: Notify }

function Messages(props: { messages: AMsg[]; titles: Map<string, string>; act: Actions; busy: boolean }) {
  const results = useMemo(() => {
    const m = new Map<string, ToolResult>()
    for (const msg of props.messages) for (const b of msg.content) if (b.type === 'tool_result') m.set(b.tool_use_id, b)
    return m
  }, [props.messages])
  return (
    <>
      {props.messages.map((m, i) => {
        if (m.role === 'user') {
          const vis = m.content.filter((b) => b.type === 'text' || b.type === 'image')
          if (!vis.length) return null
          return (
            <div key={i} className="msg-user">
              {vis.map((b, k) => (b.type === 'text' ? <span key={k}>{b.text}</span> : b.type === 'image' ? <img key={k} className="msg-img" alt="Ảnh gửi kèm" src={`data:${b.source.media_type};base64,${b.source.data}`} /> : null))}
            </div>
          )
        }
        return (
          <div key={i} className="msg-ai">
            {m.content.map((b, k) => (b.type === 'text' ? <RichText key={k} text={b.text} />
              : b.type === 'tool_use' ? <ToolBlock key={k} use={b} result={results.get(b.id)} title={props.titles.get(b.name) ?? b.name} act={props.act} running={props.busy} /> : null))}
          </div>
        )
      })}
    </>
  )
}


// ---------- Chọn model: AI Socin hoặc model trên máy (Ollama) ----------

const LLM_MODE_LABEL: Record<LlmMode, string> = { auto: 'Tự động', socin: 'AI Socin', local: 'Trên máy' }

function LlmPanel(props: { onClose: () => void }) {
  const { llm } = useAssistant()
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  useEffect(() => { void refreshLlm(); watchLlmProgress() }, [])
  if (!llm) return <div className="tool-pop"><p className="hint">Đang kiểm tra model trên máy…</p></div>
  const model = LOCAL_MODELS.find((m) => m.id === llm.config.model)
  const run = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(what); setErr(null)
    try { await fn() } catch (e) { setErr((e as Error).message) } finally { setBusy(null); void refreshLlm() }
  }
  const installOllama = () => run('install', async () => {
    await window.sdraw.toolsInstall(['ollama'])
    // Cài chạy nền: hỏi lại vài lần cho tới khi xong
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => setTimeout(r, 3000))
      const st = await refreshLlm()
      if (st?.installed) { await window.sdraw.llmStart().catch(() => undefined); return }
    }
  })
  return (
    <div className="tool-pop llm-pop">
      <div className="llm-row">
        <b>Model trả lời</b>
        <button className="linkish" onClick={props.onClose} aria-label="Đóng">✕</button>
      </div>
      <div className="llm-seg" role="radiogroup" aria-label="Chế độ model">
        {(['auto', 'socin', 'local'] as LlmMode[]).map((m) => (
          <button key={m} role="radio" aria-checked={llm.config.mode === m} className={llm.config.mode === m ? 'on' : ''} onClick={() => void window.sdraw.llmSetConfig({ mode: m }).then(() => refreshLlm())}>{LLM_MODE_LABEL[m]}</button>
        ))}
      </div>
      <p className="hint">{llm.config.mode === 'auto' ? 'Có mạng dùng AI Socin; mất mạng tự chuyển sang model trên máy.' : llm.config.mode === 'socin' ? 'Chỉ dùng AI Socin (cần đăng nhập và có mạng).' : 'Chỉ dùng model trên máy: không gửi gì ra ngoài.'}</p>
      <div className="llm-row"><b>Model trên máy</b><span className={llm.ready ? 'pill' : 'pill warn'}>{llm.ready ? 'Sẵn sàng' : !llm.installed ? 'Chưa cài Ollama' : !llm.running ? 'Ollama chưa chạy' : 'Chưa tải model'}</span></div>
      {llm.pulling ? (
        <div className="llm-progress"><div className="bar"><i style={{ width: `${llm.pulling.percent}%` }} /></div><span className="hint">Đang tải {llm.pulling.model}: {llm.pulling.percent}% · {llm.pulling.text}</span></div>
      ) : confirm ? (
        <div className="ask-card">
          <b>{confirm === 'install' ? 'Cài Ollama bằng Homebrew (Mac) hoặc winget (Windows)?' : `Tải ${model?.label ?? llm.config.model} (khoảng ${model?.sizeGb.toLocaleString('vi-VN') ?? '?'} GB) về máy?`}</b>
          <span className="hint">{confirm === 'install' ? 'Ollama là phần mềm miễn phí chạy model AI trên máy. Cài một lần.' : 'Tải một lần từ thư viện Ollama, sau đó chạy không cần mạng.'}</span>
          <div className="row-gap">
            <button className="btn-cta" onClick={() => { const c = confirm; setConfirm(null); void (c === 'install' ? installOllama() : run('pull', () => window.sdraw.llmPull(llm.config.model))) }}>Đồng ý</button>
            <button className="btn" onClick={() => setConfirm(null)}>Thôi</button>
          </div>
        </div>
      ) : (
        <div className="row-gap">
          {!llm.installed ? <button className="btn-cta" disabled={!!busy} onClick={() => setConfirm('install')}>{busy === 'install' ? 'Đang cài Ollama…' : 'Cài Ollama'}</button> : null}
          {llm.installed && !llm.running ? <button className="btn" disabled={!!busy} onClick={() => void run('start', () => window.sdraw.llmStart())}>{busy === 'start' ? 'Đang bật…' : 'Bật Ollama'}</button> : null}
          {llm.installed && !llm.ready ? <button className="btn-cta" disabled={!!busy} onClick={() => setConfirm('pull')}>Tải {model?.label ?? llm.config.model}</button> : null}
        </div>
      )}
      <div className="llm-models" role="radiogroup" aria-label="Model trên máy">
        {LOCAL_MODELS.map((m) => (
          <label key={m.id} className={llm.config.model === m.id ? 'llm-model on' : 'llm-model'}>
            <input type="radio" name="llm-model" checked={llm.config.model === m.id} onChange={() => void window.sdraw.llmSetConfig({ model: m.id }).then(() => refreshLlm())} />
            <span><b>{m.label}</b>{m.recommended ? <span className="pill">Đề xuất</span> : null} <span className="hint">{m.sizeGb.toLocaleString('vi-VN')} GB tải · cần khoảng {m.ramGb} GB RAM{llm.models.some((x) => x.startsWith(m.id)) ? ' · đã có' : ''}</span><span className="hint llm-note">{m.note}</span></span>
          </label>
        ))}
      </div>
      {err ? <p className="tool-err">{err}</p> : null}
    </div>
  )
}

// ---------- Ô soạn tin ----------

function Composer(props: { compact?: boolean; tools: AssistantToolDef[] }) {
  const st = useAssistant()
  const [text, setText] = useState('')
  const [images, setImages] = useState<string[]>([])
  const [pick, setPick] = useState(0)
  const [showTools, setShowTools] = useState(false)
  const [showLlm, setShowLlm] = useState(false)
  const [toolQ, setToolQ] = useState('')
  const ta = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const slash = slashMatches(text)

  useEffect(() => { const el = ta.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(200, el.scrollHeight)}px` } }, [text])
  useEffect(() => { setPick(0) }, [text])

  const submit = () => {
    if (st.busy || (!text.trim() && !images.length)) return
    void send(text, images)
    setText(''); setImages([])
  }
  const choose = (t: string) => { setText(t); ta.current?.focus() }
  const addImage = (f: File | undefined) => {
    if (!f || !/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 1_500_000) return
    const r = new FileReader()
    r.onload = () => setImages((v) => [...v, String(r.result)].slice(0, 3))
    r.readAsDataURL(f)
  }
  const groups = ['read', 'edit', 'files', 'paid'] as const
  const q = toolQ.trim().toLowerCase()

  return (
    <div className={props.compact ? 'composer compact' : 'composer'}>
      {slash.length ? (
        <ul className="slash-menu" role="listbox" aria-label="Lệnh gạch chéo">
          {slash.map((c, i) => (
            <li key={c.cmd} role="option" aria-selected={i === pick} className={i === pick ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); choose(c.text) }}>
              <b>{c.cmd}</b> <span>{c.label}</span> <span className="hint">{c.hint}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {showLlm ? <LlmPanel onClose={() => setShowLlm(false)} /> : null}
      {showTools ? (
        <div className="tool-pop">
          <input placeholder={`Tìm trong ${props.tools.length} lệnh`} value={toolQ} onChange={(e) => setToolQ(e.target.value)} aria-label="Tìm lệnh" autoFocus />
          <div className="tool-pop-list">
            {groups.map((g) => {
              const list = props.tools.filter((t) => t.access === g && (!q || t.name.includes(q) || (t.title ?? '').toLowerCase().includes(q) || t.description.toLowerCase().includes(q)))
              if (!list.length) return null
              return (
                <div key={g}>
                  <div className="rail-title">{ACCESS_LABEL[g]} ({list.length})</div>
                  {list.map((t) => (
                    <button key={t.name} className="tool-pop-item" title={t.description} onClick={() => { choose(`/lenh ${t.name} {}`); setShowTools(false) }}>
                      <b>{t.title ?? t.name}</b> <span className="hint">{t.name}</span>
                    </button>
                  ))}
                </div>
              )
            })}
          </div>
        </div>
      ) : null}
      {images.length ? (
        <div className="attach-row">
          {images.map((u, i) => <button key={i} className="attach" title="Bỏ ảnh" onClick={() => setImages((v) => v.filter((_, k) => k !== i))}><img src={u} alt="Ảnh đính kèm" /></button>)}
        </div>
      ) : null}
      <label className="sr-only" htmlFor={props.compact ? 'msg-dock' : 'msg'}>Nhắn cho Trợ lý S Draw</label>
      <textarea
        id={props.compact ? 'msg-dock' : 'msg'} ref={ta} rows={1} value={text}
        placeholder={props.compact ? 'Nhắn cho trợ lý…' : 'Nhắn cho Trợ lý S Draw, hoặc gõ / để chọn lệnh'}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); addImage(f) } }}
        onKeyDown={(e) => {
          if (slash.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setPick((p) => (p + (e.key === 'ArrowDown' ? 1 : slash.length - 1)) % slash.length); return }
          if (slash.length && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && slash[pick]!.text !== text))) { e.preventDefault(); choose(slash[pick]!.text); return }
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() }
          if (e.key === 'Escape') { setShowTools(false); if (st.busy) stop() }
        }}
      />
      <div className="composer-bar">
        <button className="icon-btn" title="Gửi kèm ảnh (PNG, JPG, WebP dưới 1,5 MB)" aria-label="Gửi kèm ảnh" onClick={() => file.current?.click()}>＋</button>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { addImage(e.target.files?.[0]); e.target.value = '' }} />
        <button className={showTools ? 'chip on' : 'chip'} onClick={() => { setShowTools((v) => !v); setShowLlm(false) }} title="Xem và chọn lệnh của S Draw">Lệnh</button>
        <button className={showLlm ? 'chip on' : 'chip'} onClick={() => { setShowLlm((v) => !v); setShowTools(false) }} title="Chọn AI Socin hoặc model chạy trên máy">
          {st.llm ? `${LLM_MODE_LABEL[st.llm.config.mode]}${st.llm.config.mode !== 'socin' && st.llm.ready ? ` · ${LOCAL_MODELS.find((m) => m.id === st.llm!.config.model)?.label ?? st.llm.config.model}` : ''}` : 'Model'}
        </button>
        {!props.compact ? (
          <label className="mode-select" title="Trợ lý được phép làm gì. Ghi file và dịch vụ tốn phí luôn hỏi bạn trước.">
            <span>Quyền</span>
            <select value={st.mode} onChange={(e) => setMode(e.target.value as ChatMode)} aria-label="Quyền của trợ lý">
              {(['read', 'edit', 'full'] as ChatMode[]).map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
            </select>
          </label>
        ) : null}
        <span className="grow" />
        {st.busy
          ? <button className="btn" onClick={stop} aria-label="Dừng">Dừng</button>
          : <button className="btn-cta" disabled={!text.trim() && !images.length} onClick={submit} aria-label="Gửi">Gửi</button>}
      </div>
    </div>
  )
}

// ---------- Thẻ xin phép ----------

function AskCard() {
  const { ask } = useAssistant()
  if (!ask) return null
  const args = JSON.stringify(ask.input)
  return (
    <div className="ask-card" role="alertdialog" aria-label="Trợ lý xin phép">
      <b>Trợ lý muốn {ask.access === 'paid' ? 'dùng dịch vụ có thể tốn phí' : 'ghi file hoặc thay đổi trên máy'}: {ask.title}</b>
      <code>{ask.tool}{args !== '{}' ? ` ${args.length > 200 ? `${args.slice(0, 200)}…` : args}` : ''}</code>
      <div className="row-gap">
        <button className="btn-cta" onClick={() => answerAsk('once')}>Cho phép</button>
        {ask.access === 'files' ? <button className="btn" onClick={() => answerAsk('always')}>Luôn cho phép trong cuộc này</button> : null}
        <button className="btn" onClick={() => answerAsk('deny')}>Từ chối</button>
      </div>
    </div>
  )
}

// ---------- Cuộc trò chuyện ----------

function useTools(): AssistantToolDef[] {
  const [tools, setTools] = useState<AssistantToolDef[]>([])
  useEffect(() => { void toolCatalog().then(setTools); void refreshLlm() }, [])
  return tools
}

function Conversation(props: { compact?: boolean; notify: Notify; tools: AssistantToolDef[]; runQuick: Actions['run'] }) {
  const st = useAssistant()
  const chat = st.chats.find((c) => c.id === st.currentId) ?? null
  const end = useRef<HTMLDivElement>(null)
  const titles = useMemo(() => new Map(props.tools.map((t) => [t.name, t.title ?? t.name])), [props.tools])
  const msgs = chat?.messages ?? []
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [msgs.length, st.ask, st.running])
  const lastAi = [...msgs].reverse().find((m) => m.role === 'assistant')
  const copyLast = () => {
    const t = lastAi?.content.filter((b): b is { type: 'text'; text: string } => b.type === 'text').map((b) => b.text).join('\n\n') ?? ''
    void navigator.clipboard?.writeText(t).then(() => props.notify('Đã sao chép câu trả lời')).catch(() => undefined)
  }

  return (
    <section className="chat-main">
      <div className="chat-scroll" aria-live="polite">
        {!chat ? (
          <div className="chat-hello">
            <h2>{props.compact ? 'Trợ lý S Draw' : 'Hôm nay mình giúp gì cho dự án của bạn?'}</h2>
            <p className="hint">Nói tự nhiên để quản lý dự án, tài liệu, plugin, skill và dựng mô hình. Gõ / để xem lệnh nhanh.</p>
            <div className={props.compact ? 'starters compact' : 'starters'}>
              {STARTERS.map((g) => (
                <div key={g.group} className="starter-group">
                  <div className="rail-title">{g.group}</div>
                  {g.items.slice(0, props.compact ? 1 : 3).map((s) => <button key={s} className="starter" onClick={() => void send(s)}>{s}</button>)}
                </div>
              ))}
            </div>
            {!props.compact ? <p className="hint">Lệnh nhanh: {SLASH_COMMANDS.slice(0, 8).map((c) => c.cmd).join('  ')}</p> : null}
          </div>
        ) : <Messages messages={msgs} titles={titles} act={{ run: props.runQuick, notify: props.notify }} busy={st.busy} />}
        {st.busy && !st.ask ? <div className="thinking"><span className="dots" aria-hidden="true"><i /><i /><i /></span>{st.running ? `Đang chạy: ${st.running}` : 'Đang suy nghĩ…'}</div> : null}
        <AskCard />
        {chat && !st.busy && lastAi ? (
          <div className="msg-actions">
            <button className="linkish" onClick={copyLast}>Sao chép</button>
            <button className="linkish" onClick={() => void retry()}>Hỏi lại</button>
          </div>
        ) : null}
        <div ref={end} />
      </div>
      <Composer compact={props.compact} tools={props.tools} />
      <p className="chat-foot hint">
        {st.engine === 'rules' ? 'Đang dùng bộ hiểu lệnh ngắn (chưa có AI Socin hay model trên máy). Bấm nút Model để cài model chạy offline.' : st.engine === 'device' ? 'Model trên máy trả lời, không cần mạng.' : st.engine === 'socin' ? 'AI Socin trả lời; lệnh chạy ngay trên máy bạn.' : 'Lệnh luôn chạy trên máy bạn.'} Enter gửi, Shift+Enter xuống dòng.
      </p>
    </section>
  )
}

function ChatList() {
  const st = useAssistant()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const list = st.chats.filter((c) => !q || c.title.toLowerCase().includes(q.toLowerCase()))
  const pinned = list.filter((c) => c.pinned)
  const rest = list.filter((c) => !c.pinned)
  const row = (c: (typeof list)[number]) => (
    <li key={c.id} className={c.id === st.currentId ? 'on' : ''}>
      {editing === c.id ? (
        <input autoFocus defaultValue={c.title} aria-label="Tên cuộc trò chuyện" onBlur={(e) => { renameChat(c.id, e.target.value); setEditing(null) }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(null) }} />
      ) : (
        <button className="chat-item" onClick={() => openChat(c.id)} onDoubleClick={() => setEditing(c.id)} title={c.title}>{c.title}</button>
      )}
      <span className="chat-item-act">
        <button className="linkish" title={c.pinned ? 'Bỏ ghim' : 'Ghim'} aria-label={c.pinned ? 'Bỏ ghim' : 'Ghim'} onClick={() => pinChat(c.id)}>{c.pinned ? '★' : '☆'}</button>
        <button className="linkish" title="Đổi tên" aria-label="Đổi tên" onClick={() => setEditing(c.id)}>✎</button>
        <button className="linkish" title="Xoá" aria-label="Xoá cuộc trò chuyện" onClick={() => deleteChat(c.id)}>✕</button>
      </span>
    </li>
  )
  return (
    <aside className="chat-list">
      <button className="btn-cta new-chat" disabled={st.busy} onClick={newChat}>＋ Cuộc trò chuyện mới</button>
      <input className="chat-search" placeholder="Tìm cuộc trò chuyện" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm cuộc trò chuyện" />
      {pinned.length ? <><div className="rail-title">Đã ghim</div><ul>{pinned.map(row)}</ul></> : null}
      <div className="rail-title">Gần đây</div>
      {rest.length ? <ul>{rest.map(row)}</ul> : <p className="hint">Chưa có cuộc trò chuyện nào.</p>}
    </aside>
  )
}

export function ChatView(props: { doc: SdrawDoc; catalog: Sample[]; onOpenLayout: () => void; onNotice: Notify; runQuick: Actions['run'] }) {
  const tools = useTools()
  useEffect(() => { void loadChats(); setDock(false) }, [])
  const bom = useMemo(() => buildBom(props.doc, props.catalog), [props.doc, props.catalog])
  return (
    <div className="chat-page">
      <div className="chat-body">
        <ChatList />
        <Conversation notify={props.onNotice} tools={tools} runQuick={props.runQuick} />
        <aside className="chat-side">
          <h3>Bản vẽ phòng đang mở</h3>
          <p className="muted">{props.doc.name}</p>
          {props.doc.items.length === 0 ? <p className="hint">Chưa có món nào. Nhờ trợ lý gợi ý mẫu hoặc tự xếp phòng.</p> : (
            <>
              <PlanThumb doc={props.doc} label="Mặt bằng hiện tại" />
              <ul className="side-list">
                {bom.rows.slice(0, 10).map((r) => <li key={r.itemId}><span>{r.name}</span><span className="muted">{r.unitPrice === null ? 'Chưa báo giá' : formatVnd(r.unitPrice)}</span></li>)}
              </ul>
              <div className="side-total"><span>Tạm tính</span><span>{formatVnd(bom.total)}</span></div>
            </>
          )}
          <div className="grow" />
          <button className="btn" onClick={props.onOpenLayout}>Mở trong Bố cục</button>
        </aside>
      </div>
    </div>
  )
}

/** Khung chat thu gọn bên phải ở các màn khác: lượt chat vẫn chạy khi lệnh chuyển sang Dựng 3D. */
export function ChatDock(props: { onExpand: () => void; onNotice: Notify; runQuick: Actions['run'] }) {
  const st = useAssistant()
  const tools = useTools()
  useEffect(() => { void loadChats() }, [])
  // Lệnh đưa người dùng sang màn khác giữa lượt chat: mở khung thu gọn để thấy tiếp
  useEffect(() => { if (st.busy) setDock(true) }, [st.busy])
  if (!st.dockOpen) {
    return (
      <button className={st.busy ? 'chat-fab busy' : 'chat-fab'} onClick={() => setDock(true)} title="Mở Chat thiết kế (Ctrl+J)" aria-label="Mở Chat thiết kế">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" /></svg>
        Chat
      </button>
    )
  }
  const chat = st.chats.find((c) => c.id === st.currentId)
  return (
    <aside className="chat-dock" aria-label="Chat thiết kế">
      <header>
        <b title={chat?.title}>{chat?.title ?? 'Chat thiết kế'}</b>
        <span className="row-gap">
          <button className="linkish" disabled={st.busy} onClick={newChat} title="Cuộc trò chuyện mới">Mới</button>
          <button className="linkish" onClick={props.onExpand} title="Mở toàn màn">Mở rộng</button>
          <button className="linkish" onClick={() => setDock(false)} aria-label="Thu gọn">✕</button>
        </span>
      </header>
      <Conversation compact notify={props.onNotice} tools={tools} runQuick={props.runQuick} />
    </aside>
  )
}
