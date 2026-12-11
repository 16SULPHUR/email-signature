'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'

import { BulkPanel, type BulkRow, mergeVars } from '@/components/BulkPanel'
import { Dialog } from '@/components/Dialog'
import { RichEditor } from '@/components/RichEditor'
import { TrackerNotice } from '@/components/TrackerNotice'
import { derivedVars, mentionsAttachment } from '@/lib/client/outreach'
import { ago } from '@/lib/client/tracking'
import {
  api,
  type MailFile,
  type MailTemplate,
  type SavedSignature,
  type TrackedEmail,
  useSession,
} from '@/lib/client/api'

type Status = Awaited<ReturnType<typeof api.mailStatus>>

const PLACEHOLDER = /\{\{\s*([a-zA-Z][\w ]{0,30}?)\s*\}\}/g

const NOTES: Record<string, string> = {
  connected: 'Gmail connected.',
  denied: 'Gmail was not connected. Allow the "send email" permission and try again.',
  unavailable: 'Sending is not set up on this site yet.',
}

function ComposeInner() {
  const router = useRouter()
  const params = useSearchParams()
  const user = useSession()
  const [status, setStatus] = useState<Status>()
  const [saved, setSaved] = useState<SavedSignature[]>([])
  const [to, setTo] = useState('')
  const [toName, setToName] = useState('')
  const [subject, setSubject] = useState('')
  const [html, setHtml] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [editorKey, setEditorKey] = useState(0)
  const [sigId, setSigId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<string>()
  const [templates, setTemplates] = useState<MailTemplate[]>([])
  const [library, setLibrary] = useState<MailFile[]>([])
  const [tplId, setTplId] = useState('')
  const [tplName, setTplName] = useState('')
  const [tplOpen, setTplOpen] = useState(false)
  const [filesOpen, setFilesOpen] = useState(false)
  const [picked, setPicked] = useState<number[]>([])
  const [vars, setVars] = useState<Record<string, string>>({})
  const [mode, setMode] = useState<'single' | 'bulk'>('single')
  const [rows, setRows] = useState<BulkRow[]>([])
  const [selected, setSelected] = useState(0)
  const [sent, setSent] = useState<{ id: string; to: string; sendAt?: string }>()
  const [when, setWhen] = useState('')
  const [history, setHistory] = useState<TrackedEmail[]>([])
  const subjectRef = useRef<HTMLInputElement>(null)
  const scheduledAt =
    when && !Number.isNaN(new Date(when).getTime()) ? new Date(when).toISOString() : undefined

  useEffect(() => {
    if (user === null) router.replace('/login')
    if (!user) return
    api
      .mailStatus()
      .then(setStatus)
      .catch(() => {})
    api
      .listSignatures()
      .then((r) => {
        setSaved(r.docs)
        if (r.docs[0]) setSigId(String(r.docs[0].id))
      })
      .catch(() => {})
    api
      .listMailTemplates()
      .then((r) => setTemplates(r.docs))
      .catch(() => {})
    api
      .listMailFiles()
      .then((r) => setLibrary(r.docs))
      .catch(() => {})
    api
      .listTracked()
      .then((r) => setHistory(r.docs))
      .catch(() => {})
  }, [user, router])

  const followed = useRef(false)
  const followup = params.get('followup')
  useEffect(() => {
    if (!followup || followed.current || !history.length) return
    followed.current = true
    /* eslint-disable react-hooks/set-state-in-effect */
    const ids = new Set(followup.split(',').slice(0, 50))
    const picks = history.filter((h) => ids.has(h.id) && h.recipient_email)
    if (!picks.length) return
    setSubject(`Re: ${picks[0].subject.replace(/^(re:\s*)+/i, '')}`.slice(0, 300))
    setHtml(
      '<p>Hi {{first_name}},</p><p>I wanted to follow up on my earlier email in case it got buried. I would love to hear whether there is a fit, and I am happy to share anything else that helps.</p><p>Thank you for your time.</p>',
    )
    setEditorKey((k) => k + 1)
    if (picks.length === 1) {
      setTo(picks[0].recipient_email!)
      setToName(picks[0].recipient_name || '')
    } else {
      setMode('bulk')
      setRows(
        picks.map((h) => ({
          email: h.recipient_email!,
          name: h.recipient_name || '',
          vars: (h.recipient_name ? { name: h.recipient_name } : {}) as Record<string, string>,
          state: 'idle' as const,
        })),
      )
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [followup, history])

  const columns = useMemo(() => Object.keys(rows[0]?.vars || {}), [rows])
  const names = useMemo(() => {
    const text = `${subject} ${html.replace(/<[^>]+>/g, ' ')}`
    return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1].trim().toLowerCase()))]
  }, [subject, html])
  const bulk = mode === 'bulk'
  const previewRow = bulk ? rows[selected] : undefined
  const previewVars = useMemo(
    () =>
      previewRow
        ? mergeVars(vars, previewRow.vars, derivedVars(previewRow.email, previewRow.name))
        : mergeVars(vars, {}, derivedVars(to, toName)),
    [vars, previewRow, to, toName],
  )
  const earlier = useMemo(() => {
    const e = to.trim().toLowerCase()
    return e ? history.find((h) => (h.recipient_email || '').toLowerCase() === e) : undefined
  }, [to, history])
  const pickerVars = useMemo(
    () => [
      ...new Set([
        ...columns.filter((c) => !['email'].includes(c)),
        'name',
        'first_name',
        'company',
        'role',
      ]),
    ],
    [columns],
  )

  useEffect(() => {
    if (!status?.email) return
    const timer = setTimeout(() => {
      api
        .mailPreview(html, sigId, previewVars)
        .then((r) => setPreview(r.html))
        .catch(() => {})
    }, 350)
    return () => clearTimeout(timer)
  }, [status?.email, html, sigId, previewVars])

  if (!user) return null

  const attachedCount =
    picked.filter((id) => library.some((f) => f.id === id)).length + (bulk ? 0 : files.length)
  const noAttachment = attachedCount === 0 && mentionsAttachment(subject, html)
  const ATTACH_WARNING =
    'Your message mentions an attachment, but nothing is attached. Attach a file under "Saved attachments" or edit the message.'

  const note = NOTES[params.get('mail') || '']

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    if (noAttachment && !window.confirm(`${ATTACH_WARNING}\n\nSend anyway?`)) return
    setBusy(true)
    setError('')
    try {
      if (when && !scheduledAt) throw new Error('Pick a valid send time')
      if (scheduledAt && new Date(scheduledAt).getTime() < Date.now() + 60_000)
        throw new Error('Pick a send time at least a minute from now')
      const { id, sendAt } = await api.mailSend({
        to,
        toName,
        subject,
        html,
        signatureId: sigId,
        files,
        vars: previewVars,
        savedFileIds: picked,
        scheduledAt,
      })
      setSent({ id, to, sendAt })
    } catch (err) {
      setError((err as Error).message)
      if ((err as { reconnect?: boolean }).reconnect) setStatus((s) => s && { ...s, email: null })
    } finally {
      setBusy(false)
    }
  }

  const reset = () => {
    setSent(undefined)
    setTo('')
    setToName('')
    setSubject('')
    setHtml('')
    setFiles([])
    setEditorKey((k) => k + 1)
  }

  const addFiles = (list: FileList | null) => {
    if (!list || !status) return
    const next = [...files, ...Array.from(list)]
    const { attachments, attachmentBytes } = status.limits
    if (next.length > attachments) return setError(`Attach up to ${attachments} files`)
    if (next.reduce((n, f) => n + f.size, 0) > attachmentBytes)
      return setError(`Attachments must total under ${attachmentBytes / 1024 / 1024} MB`)
    setError('')
    setFiles(next)
  }

  const applyTemplate = (id: string) => {
    setTplId(id)
    const t = templates.find((x) => String(x.id) === id)
    if (!t) return setTplName('')
    setTplName(t.name)
    setSubject(t.subject)
    setHtml(t.html)
    setPicked(t.file_ids.filter((f) => library.some((l) => l.id === f)))
    setEditorKey((k) => k + 1)
  }

  const saveTemplate = async (asNew: boolean) => {
    setError('')
    try {
      const body = { name: tplName, subject, html, fileIds: picked }
      const { id } = await api.saveMailTemplate(
        asNew || !tplId ? body : { ...body, id: Number(tplId) },
      )
      const r = await api.listMailTemplates()
      setTemplates(r.docs)
      setTplId(String(id))
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const removeTemplate = async () => {
    await api.deleteMailTemplate(Number(tplId))
    setTemplates(templates.filter((t) => String(t.id) !== tplId))
    setTplId('')
    setTplName('')
  }

  const addToLibrary = async (list: FileList | null) => {
    const f = list?.[0]
    if (!f) return
    setError('')
    try {
      const doc = await api.uploadMailFile(f)
      setLibrary([doc, ...library])
      setPicked([...picked, doc.id])
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const removeFromLibrary = async (id: number) => {
    await api.deleteMailFile(id)
    setLibrary(library.filter((f) => f.id !== id))
    setPicked(picked.filter((p) => p !== id))
  }

  const disconnect = async () => {
    await api.mailDisconnect()
    setStatus((s) => s && { ...s, email: null })
  }

  if (sent) {
    return (
      <div className="tracker tracker--narrow">
        <div className="account__head">
          <div>
            <h1>{sent.sendAt ? 'Scheduled' : 'Sent'}</h1>
            <p className="hint">
              {sent.sendAt
                ? `Your email to ${sent.to} will be sent from ${status?.email} on ${new Date(sent.sendAt).toLocaleString()}. You can cancel it from Tracked emails until then.`
                : `Your email to ${sent.to} was sent from ${status?.email}. Opens will show up on its detail page.`}
            </p>
          </div>
        </div>
        <div className="tracker__actions">
          {sent.sendAt ? (
            <Link href="/track" className="btn btn--primary">
              View scheduled
            </Link>
          ) : (
            <Link href={`/track/${sent.id}`} className="btn btn--primary">
              Open details
            </Link>
          )}
          <button type="button" className="btn" onClick={reset}>
            Compose another
          </button>
          <Link href="/track" className="btn btn--text">
            All tracked emails
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="tracker compose">
      <div className="account__head">
        <div>
          <h1>Compose</h1>
          <p className="hint">
            <Link href="/track">Tracked emails</Link> / Compose
          </p>
        </div>
      </div>

      {note && <p className="hint hint--warn">{note}</p>}

      {!status ? null : !status.email ? (
        <div className="panel tracker__form">
          <h2>Connect Gmail</h2>
          <p className="hint">
            Emails are sent from your own Gmail address and show up in your Sent folder. Sigrio only
            asks for permission to send, it cannot read your inbox. You can disconnect any time.
          </p>
          <div className="tracker__actions">
            {status.available ? (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  window.location.href = '/api/mail/google/start'
                }}
              >
                Connect Gmail
              </button>
            ) : (
              <p className="hint hint--warn">Sending is not set up on this site yet.</p>
            )}
          </div>
        </div>
      ) : (
        <div className="compose__grid">
          <form className="panel tracker__form" onSubmit={send}>
            <p className="compose__from">
              <span>
                From <strong>{status.email}</strong>
              </span>
              <button type="button" className="btn btn--text" onClick={disconnect}>
                Disconnect
              </button>
            </p>
            <div className="compose__modes" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={!bulk}
                className={`btn${bulk ? '' : ' btn--primary'}`}
                onClick={() => setMode('single')}
              >
                One email
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={bulk}
                className={`btn${bulk ? ' btn--primary' : ''}`}
                onClick={() => setMode('bulk')}
              >
                Bulk send
              </button>
            </div>
            <div className="fields">
              <div className="field field--wide">
                <label htmlFor="cp-tpl">Template</label>
                <select
                  id="cp-tpl"
                  className="input"
                  value={tplId}
                  onChange={(e) => applyTemplate(e.target.value)}
                >
                  <option value="">No template</option>
                  {templates.map((t) => (
                    <option key={t.id} value={String(t.id)}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <div className="compose__attach">
                  <button type="button" className="btn" onClick={() => setTplOpen(true)}>
                    {tplId ? 'Update or delete template' : 'Save as template'}
                  </button>
                </div>
              </div>
              {bulk && names.length > 0 && (
                <p className="field field--wide hint">
                  Common values: fill one in to use it for every recipient and it leaves the table.
                  Leave it blank to fill it per row.
                </p>
              )}
              {names.length > 0 &&
                names.map((n) => (
                  <div className="field" key={n}>
                    <label htmlFor={`cp-var-${n}`}>
                      {n}
                      {bulk ? ' (same for all)' : ''}
                    </label>
                    <input
                      id={`cp-var-${n}`}
                      className="input"
                      maxLength={300}
                      value={vars[n] || ''}
                      onChange={(e) => setVars({ ...vars, [n]: e.target.value })}
                    />
                  </div>
                ))}
              {!bulk && (
                <>
                  <div className="field">
                    <label htmlFor="cp-to">To</label>
                    <input
                      id="cp-to"
                      type="email"
                      className="input"
                      required
                      maxLength={200}
                      autoFocus
                      autoComplete="off"
                      value={to}
                      onChange={(e) => setTo(e.target.value)}
                    />
                    {earlier && (
                      <p className="hint hint--warn">
                        You emailed this address {ago(earlier.created_at)}: &ldquo;{earlier.subject}
                        &rdquo;. <Link href={`/track/${earlier.id}`}>View</Link>
                      </p>
                    )}
                  </div>
                  <div className="field">
                    <label htmlFor="cp-name">Recipient name (optional)</label>
                    <input
                      id="cp-name"
                      className="input"
                      maxLength={200}
                      autoComplete="off"
                      value={toName}
                      onChange={(e) => setToName(e.target.value)}
                    />
                  </div>
                </>
              )}
              <div className="field field--wide">
                <label htmlFor="cp-subject">Subject</label>
                <div className="compose__subject">
                  <input
                    id="cp-subject"
                    ref={subjectRef}
                    className="input"
                    required
                    maxLength={300}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                  />
                  <select
                    className="input"
                    aria-label="Insert variable into subject"
                    value=""
                    onChange={(e) => {
                      let name = e.target.value
                      if (name === '__custom')
                        name = (
                          window.prompt('Variable name (letters, numbers, spaces)') || ''
                        ).trim()
                      if (!name) return
                      const el = subjectRef.current
                      const at = el?.selectionStart ?? subject.length
                      const end = el?.selectionEnd ?? at
                      const next = `${subject.slice(0, at)}{{${name}}}${subject.slice(end)}`.slice(
                        0,
                        300,
                      )
                      setSubject(next)
                      const pos = at + name.length + 4
                      requestAnimationFrame(() => {
                        el?.focus()
                        el?.setSelectionRange(pos, pos)
                      })
                    }}
                  >
                    <option value="">{'{{ }}'} Variable</option>
                    {pickerVars.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                    <option value="__custom">New variable…</option>
                  </select>
                </div>
              </div>
              <div className="field field--wide">
                <label htmlFor="cp-body">Message</label>
                <RichEditor
                  id="cp-body"
                  value={html}
                  onChange={setHtml}
                  resetKey={editorKey}
                  variables={pickerVars}
                />
              </div>
              <div className="field field--wide">
                <span className="field__label">Saved attachments</span>
                <div className="compose__attach">
                  <span>
                    <strong>
                      {picked.filter((id) => library.some((f) => f.id === id)).length}
                    </strong>{' '}
                    of {library.length} attached
                  </span>
                  <button type="button" className="btn" onClick={() => setFilesOpen(true)}>
                    Manage files
                  </button>
                </div>
              </div>
              {!bulk && (
                <>
                  <div className="field field--wide">
                    <span className="field__label">Attachments for this email only</span>
                    <div className="compose__attach">
                      <label className="btn" htmlFor="cp-files">
                        + Attach files
                      </label>
                      <input
                        id="cp-files"
                        type="file"
                        multiple
                        hidden
                        onChange={(e) => {
                          addFiles(e.target.files)
                          e.target.value = ''
                        }}
                      />
                      <span className="hint">
                        Up to {status.limits.attachments} files,{' '}
                        {status.limits.attachmentBytes / 1024 / 1024} MB total
                      </span>
                    </div>
                    {files.length > 0 && (
                      <ul className="compose__files">
                        {files.map((f, i) => (
                          <li key={`${f.name}-${i}`}>
                            {f.name}{' '}
                            <span className="hint">
                              {Math.max(1, Math.round(f.size / 1024))} KB
                            </span>{' '}
                            <button
                              type="button"
                              className="btn btn--text"
                              onClick={() => setFiles(files.filter((_, j) => j !== i))}
                            >
                              Remove
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
              {bulk && status && (
                <BulkPanel
                  rows={rows}
                  setRows={(fn) => setRows(fn)}
                  selected={selected}
                  onSelect={setSelected}
                  subject={subject}
                  html={html}
                  sigId={sigId}
                  picked={picked}
                  shared={vars}
                  variables={names.filter((n) => n !== 'email')}
                  used={{
                    hour: status.usedHour,
                    day: status.usedDay,
                    perHour: status.limits.perHour,
                    perDay: status.limits.perDay,
                  }}
                  onUsed={(usedHour, usedDay) =>
                    setStatus((st) => st && { ...st, usedHour, usedDay })
                  }
                  onReconnect={() => setStatus((st) => st && { ...st, email: null })}
                  scheduledAt={scheduledAt}
                  preview={preview}
                  history={history}
                  attachWarning={noAttachment ? ATTACH_WARNING : ''}
                />
              )}
              <div className="field field--wide">
                <label htmlFor="cp-sig">Signature</label>
                <select
                  id="cp-sig"
                  className="input"
                  value={sigId}
                  onChange={(e) => setSigId(e.target.value)}
                >
                  <option value="">No signature</option>
                  {saved.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.name}
                    </option>
                  ))}
                </select>
                {!saved.length && (
                  <p className="hint">
                    No saved signatures yet. <Link href="/templates">Create one</Link>.
                  </p>
                )}
              </div>
            </div>
            <div className="field field--wide">
              <label htmlFor="cp-when">Send later (optional)</label>
              <div className="compose__subject">
                <input
                  id="cp-when"
                  type="datetime-local"
                  className="input"
                  value={when}
                  onChange={(e) => setWhen(e.target.value)}
                />
                {when && (
                  <button type="button" className="btn btn--text" onClick={() => setWhen('')}>
                    Send now instead
                  </button>
                )}
              </div>
              <p className="hint">
                Leave empty to send right away. Scheduled emails go out within about 5 minutes of
                the chosen time, up to 30 days ahead. We keep the message and attachments until
                then.
              </p>
            </div>
            <p className="hint">
              A tracking pixel is added automatically. Limits: {status.limits.perHour} emails an
              hour, {status.limits.perDay} a day. The recipient, subject and message are sent
              through Gmail; we keep a copy of each sent email (recipient, subject, message and
              attachment names) with its open history so you can see it later. Templates and saved
              files stay on your account until you delete them.
            </p>
            {noAttachment && <p className="hint hint--warn">{ATTACH_WARNING}</p>}
            {error && <p className="error">{error}</p>}
            <div className="tracker__actions">
              {!bulk && (
                <button className="btn btn--primary" disabled={busy || !html}>
                  {busy
                    ? scheduledAt
                      ? 'Scheduling…'
                      : 'Sending…'
                    : scheduledAt
                      ? 'Schedule'
                      : 'Send'}
                </button>
              )}
              <Link href="/track" className="btn btn--text">
                Cancel
              </Link>
            </div>
          </form>
          <aside className="panel compose__preview">
            <p className="hint">
              Preview · to {(bulk ? previewRow?.email : to) || '…'} · {subject || 'no subject'}
            </p>
            <iframe
              title="Email preview"
              sandbox=""
              srcDoc={`<body style="margin:20px;background:#fff">${preview ?? ''}</body>`}
              className="compose__frame"
            />
          </aside>
        </div>
      )}

      <Dialog open={tplOpen} onClose={() => setTplOpen(false)} title="Message template">
        <div className="dialog__row">
          <input
            className="input"
            aria-label="Template name"
            placeholder="Template name"
            maxLength={120}
            value={tplName}
            onChange={(e) => setTplName(e.target.value)}
          />
          <button
            type="button"
            className="btn"
            disabled={!tplName.trim()}
            onClick={() => saveTemplate(false)}
          >
            {tplId ? 'Update template' : 'Save as template'}
          </button>
          {tplId && (
            <>
              <button type="button" className="btn" onClick={() => saveTemplate(true)}>
                Save as new
              </button>
              <button type="button" className="btn btn--text" onClick={removeTemplate}>
                Delete
              </button>
            </>
          )}
        </div>
        <p className="hint">
          Saves the subject, formatted message and ticked attachments. Use placeholders like{' '}
          {'{{company}}'} or {'{{role}}'} and fill them in for each email.
        </p>
      </Dialog>
      <Dialog open={filesOpen} onClose={() => setFilesOpen(false)} title="Saved attachments">
        {library.length > 0 ? (
          <div className="tracker__tablewrap">
            <table className="tracker__table">
              <thead>
                <tr>
                  <th>Attach</th>
                  <th>File</th>
                  <th>Size</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {library.map((f) => (
                  <tr key={f.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Attach ${f.name}`}
                        checked={picked.includes(f.id)}
                        onChange={(e) =>
                          setPicked(
                            e.target.checked ? [...picked, f.id] : picked.filter((p) => p !== f.id),
                          )
                        }
                      />
                    </td>
                    <td>{f.name}</td>
                    <td>{Math.max(1, Math.round(f.size / 1024))} KB</td>
                    <td className="tracker__actions">
                      <button
                        type="button"
                        className="btn btn--text btn--sm"
                        onClick={() => removeFromLibrary(f.id)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="hint">No saved files yet.</p>
        )}
        <div className="dialog__row">
          <label className="btn" htmlFor="cp-lib">
            + Save a file (resume, portfolio)
          </label>
          <input
            id="cp-lib"
            type="file"
            hidden
            onChange={(e) => {
              addToLibrary(e.target.files)
              e.target.value = ''
            }}
          />
          <span className="hint">
            Kept on your account, up to {status?.limits.savedFiles} files, 2 MB each
          </span>
        </div>
      </Dialog>

      <TrackerNotice />
    </div>
  )
}

export function Compose() {
  return (
    <Suspense>
      <ComposeInner />
    </Suspense>
  )
}
