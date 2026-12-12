/** Bảng "AI và Skill" trong màn Dựng 3D: bật cổng MCP cho AI, câu lệnh kết nối, chạy và xoá skill. */
import { useCallback, useEffect, useState } from 'react'
import type { Skill } from '@core/skills'
import type { AiGatewayStatus } from '../preload/api'

export function AiPanel(props: { onRunSkill: (s: Skill, params: Record<string, unknown>) => Promise<void>; notify: (t: string, tone?: 'ok' | 'error') => void }) {
  const { notify } = props
  const [st, setSt] = useState<AiGatewayStatus | null>(null)
  const [skills, setSkills] = useState<Skill[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [vals, setVals] = useState<Record<string, string>>({})

  const loadSkills = useCallback(() => { window.sdraw.listSkills().then(setSkills).catch(() => setSkills([])) }, [])
  useEffect(() => {
    window.sdraw.aiStatus().then(setSt).catch(() => setSt(null))
    loadSkills()
    const off = window.sdraw.onSkillsChanged(loadSkills)
    // Cập nhật lần gọi gần nhất khi cổng đang bật
    const t = setInterval(() => { window.sdraw.aiStatus().then(setSt).catch(() => undefined) }, 4000)
    return () => { off(); clearInterval(t) }
  }, [loadSkills])

  const copy = (text: string, what: string) => {
    void navigator.clipboard?.writeText(text).then(() => notify(`Đã sao chép ${what}`)).catch(() => notify('Không sao chép được', 'error'))
  }
  const cli = st ? `claude mcp add --transport http sdraw ${st.url} --header "Authorization: Bearer ${st.token}"` : ''
  const json = st ? JSON.stringify({ mcpServers: { sdraw: { type: 'http', url: st.url, headers: { Authorization: `Bearer ${st.token}` } } } }, null, 2) : ''
  // Cho client chỉ nói stdio (Claude Desktop, ...): không chứa mã khoá, cầu nối tự đọc trên máy
  const stdio = st ? JSON.stringify({ mcpServers: { sdraw: st.stdio } }, null, 2) : ''
  const setMode = (mode: AiGatewayStatus['mode']) => { window.sdraw.aiSetMode(mode).then(setSt).catch((err: Error) => notify(err.message, 'error')) }
  const addClaudeDesktop = () => {
    window.sdraw.aiInstallClaudeDesktop().then((p) => notify(`Đã thêm S Draw vào Claude Desktop (${p}). Thoát hẳn Claude Desktop rồi mở lại.`)).catch((err: Error) => notify(err.message, 'error'))
  }

  const pick = (s: Skill) => {
    setOpen(open === s.id ? null : s.id)
    setVals(Object.fromEntries(s.params.map((p) => [p.name, String(p.default)])))
  }
  const run = async (s: Skill) => {
    const params = Object.fromEntries(s.params.map((p) => [p.name, typeof p.default === 'number' ? Number(vals[p.name]) : vals[p.name]]))
    await props.onRunSkill(s, params)
  }

  return (
    <>
      <h3>AI và Skill</h3>
      <label className="check ai-toggle">
        <input type="checkbox" checked={!!st?.enabled} onChange={(e) => { window.sdraw.aiSetEnabled(e.target.checked).then(setSt).catch((err: Error) => notify(err.message, 'error')) }} />
        Cho AI kết nối (MCP)
      </label>
      {st?.enabled && (
        <div className="ai-box">
          <p className="hint">{st.running ? `Đang mở ở ${st.url}, chỉ máy này kết nối được.` : `Chưa mở được cổng${st.error ? `: ${st.error}` : ''}.`}</p>
          <label className="skill-param"><span>AI được phép</span>
            <select value={st.mode} onChange={(e) => setMode(e.target.value as AiGatewayStatus['mode'])} aria-label="Mức quyền cho AI">
              <option value="read">Chỉ xem</option>
              <option value="edit">Xem và dựng hình</option>
              <option value="full">Đầy đủ</option>
            </select>
          </label>
          <p className="hint">{st.mode === 'read' ? 'AI chỉ xem và chụp ảnh mô hình.' : st.mode === 'edit' ? 'AI dựng và sửa mô hình (hoàn tác được), không ghi file.' : 'AI dựng hình, lưu, xuất file và điều khiển phần mềm hỗ trợ (Blender, Hunyuan3D, Draw Things...).'} Cài phần mềm và dịch vụ tốn phí (Tripo, Meshy) luôn hỏi bạn trước.</p>
          <div className="chips">
            <button className="chip" onClick={addClaudeDesktop}>Thêm vào Claude Desktop</button>
            <button className="chip" onClick={() => copy(cli, 'lệnh cho Claude Code')}>Chép lệnh Claude Code</button>
            <button className="chip" onClick={() => copy(stdio, 'cấu hình stdio (Cursor, Claude Desktop, ...)')}>Chép cấu hình stdio</button>
            <button className="chip" onClick={() => copy(json, 'cấu hình HTTP')}>Chép cấu hình HTTP</button>
            <button className="chip" onClick={() => { window.sdraw.aiNewToken().then((s) => { setSt(s); notify('Đã đổi mã khoá. AI cũ cần kết nối lại.') }).catch(() => undefined) }}>Đổi mã khoá</button>
          </div>
          {st.log.length > 0 && (
            <details className="ai-log">
              <summary>AI đã làm ({st.lastCall ?? ''})</summary>
              <ul>
                {st.log.map((l) => (
                  <li key={`${l.at}-${l.tool}`} className={l.ok ? '' : 'ai-log-error'} title={l.note}>
                    {new Date(l.at).toLocaleTimeString('vi-VN')} {l.tool} {l.ok ? '✓' : '✕'} {l.ms > 1000 ? `${Math.round(l.ms / 100) / 10}s` : ''}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      <h4 className="model3d-sub">Skill</h4>
      <ul className="skill-list">
        {skills.map((s) => (
          <li key={s.id}>
            <div className="skill-row">
              <button className="linkish skill-name" title={s.description} onClick={() => pick(s)}>{s.name}</button>
              {!s.builtin && <button className="linkish" aria-label={`Xoá skill ${s.name}`} onClick={() => { void window.sdraw.deleteSkill(s.id).then(loadSkills) }}>Xoá</button>}
            </div>
            {open === s.id && (
              <div className="skill-form">
                <p className="hint">{s.description}</p>
                {s.params.map((p) => (
                  <label key={p.name} className="skill-param"><span>{p.label ?? p.name}</span>
                    <input value={vals[p.name] ?? ''} inputMode={typeof p.default === 'number' ? 'decimal' : 'text'} onChange={(e) => setVals((v) => ({ ...v, [p.name]: e.target.value }))} />
                  </label>
                ))}
                <button className="chip" onClick={() => void run(s)}>Chạy</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
