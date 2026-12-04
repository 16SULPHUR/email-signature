'use client'

import { useRef, useState } from 'react'

import { api } from '@/lib/client/api'
import { parseTable } from '@/lib/client/csv'

export type BulkRow = {
  email: string
  name: string
  vars: Record<string, string>
  state: 'idle' | 'sending' | 'sent' | 'failed'
  error?: string
}

const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/
const EMAIL_COLUMNS = ['email', 'e-mail', 'email address', 'recipient', 'to']
const MAX_ROWS = 100
const PLACEHOLDER = /\{\{\s*([a-zA-Z][\w ]{0,30}?)\s*\}\}/g

type Props = {
  rows: BulkRow[]
  setRows: (updater: (rows: BulkRow[]) => BulkRow[]) => void
  selected: number
  onSelect: (i: number) => void
  subject: string
  html: string
  sigId: string
  picked: number[]
  shared: Record<string, string>
  used: { hour: number; day: number; perHour: number; perDay: number }
  onUsed: (hour: number, day: number) => void
  onReconnect: () => void
}

export function BulkPanel(p: Props) {
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const [running, setRunning] = useState(false)
  const stop = useRef(false)

  const load = (raw: string) => {
    const { columns, records } = parseTable(raw)
    const emailCol = columns.find((c) => EMAIL_COLUMNS.includes(c))
    if (!emailCol)
      return setNote('Add a header row with an "email" column, e.g. email,name,company,role')
    const nameCol = columns.find((c) => ['name', 'first name', 'recipient name'].includes(c))
    const rows: BulkRow[] = records.slice(0, MAX_ROWS).map((r) => ({
      email: r[emailCol],
      name: nameCol ? r[nameCol] : '',
      vars: r,
      state: 'idle',
    }))
    setNote(
      `${rows.length} recipients loaded${records.length > MAX_ROWS ? `, extra rows beyond ${MAX_ROWS} ignored` : ''}.`,
    )
    p.setRows(() => rows)
    p.onSelect(0)
  }

  const missing = (row: BulkRow) => {
    const vars = { ...p.shared, ...row.vars }
    const names = new Set(
      [...`${p.subject} ${p.html.replace(/<[^>]+>/g, ' ')}`.matchAll(PLACEHOLDER)].map((m) =>
        m[1].trim().toLowerCase(),
      ),
    )
    return [...names].filter((n) => !vars[n])
  }

  const problem = (row: BulkRow) => {
    if (!EMAIL.test(row.email)) return 'Invalid email'
    const m = missing(row)
    return m.length ? `Missing ${m.join(', ')}` : ''
  }

  const remaining = Math.max(0, Math.min(p.used.perHour - p.used.hour, p.used.perDay - p.used.day))
  const queue = p.rows
    .map((r, i) => i)
    .filter((i) => p.rows[i].state !== 'sent' && !problem(p.rows[i]))
  const willSend = Math.min(queue.length, remaining)

  const patch = (i: number, change: Partial<BulkRow>) =>
    p.setRows((rows) => rows.map((r, j) => (j === i ? { ...r, ...change } : r)))

  const run = async () => {
    stop.current = false
    setRunning(true)
    setNote('')
    let hour = p.used.hour
    let day = p.used.day
    let sentNow = 0
    for (const i of queue.slice(0, remaining)) {
      if (stop.current) break
      const row = p.rows[i]
      patch(i, { state: 'sending', error: undefined })
      try {
        await api.mailSend({
          to: row.email,
          toName: row.name,
          subject: p.subject,
          html: p.html,
          signatureId: p.sigId,
          files: [],
          vars: { ...p.shared, ...row.vars },
          savedFileIds: p.picked,
        })
        patch(i, { state: 'sent' })
        hour++
        day++
        sentNow++
        p.onUsed(hour, day)
      } catch (err) {
        patch(i, { state: 'failed', error: (err as Error).message })
        if ((err as { reconnect?: boolean }).reconnect) {
          p.onReconnect()
          break
        }
        if (/limit reached/i.test((err as Error).message)) break
      }
      await new Promise((r) => setTimeout(r, 700))
    }
    setRunning(false)
    setNote(`Sent ${sentNow} emails.`)
  }

  const counts = {
    sent: p.rows.filter((r) => r.state === 'sent').length,
    failed: p.rows.filter((r) => r.state === 'failed').length,
  }

  return (
    <div className="field field--wide bulk">
      <label htmlFor="bulk-text">Recipients</label>
      <textarea
        id="bulk-text"
        className="input bulk__text"
        rows={5}
        placeholder={'email,name,company,role\nsam@acme.com,Sam,Acme,Engineer'}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="compose__attach">
        <button type="button" className="btn" disabled={!text.trim()} onClick={() => load(text)}>
          Load recipients
        </button>
        <label className="btn" htmlFor="bulk-file">
          Upload CSV
        </label>
        <input
          id="bulk-file"
          type="file"
          accept=".csv,.tsv,.txt,text/csv"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f || f.size > 500 * 1024) return setNote('Choose a CSV under 500 KB')
            const raw = await f.text()
            setText(raw)
            load(raw)
          }}
        />
        <span className="hint">
          Each column becomes a variable, e.g. {'{{company}}'}. Up to {MAX_ROWS} rows.
        </span>
      </div>
      {note && <p className="hint">{note}</p>}
      {p.rows.length > 0 && (
        <>
          <ul className="compose__files bulk__rows">
            {p.rows.map((r, i) => {
              const issue = problem(r)
              return (
                <li key={`${r.email}-${i}`} className={i === p.selected ? 'bulk__row--on' : ''}>
                  <button type="button" className="btn btn--text" onClick={() => p.onSelect(i)}>
                    {r.email || '(no email)'}
                  </button>
                  <span className="hint">
                    {r.state === 'sent'
                      ? 'Sent'
                      : r.state === 'sending'
                        ? 'Sending…'
                        : r.state === 'failed'
                          ? `Failed: ${r.error}`
                          : issue || 'Ready'}
                  </span>
                  <button
                    type="button"
                    className="btn btn--text"
                    disabled={running}
                    onClick={() => p.setRows((rows) => rows.filter((_, j) => j !== i))}
                  >
                    Remove
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="hint">
            Click a recipient to preview their email. You can send {remaining} more right now (
            {p.used.perHour} an hour, {p.used.perDay} a day).
            {queue.length > remaining &&
              ` ${queue.length - remaining} will wait: come back later and send again to continue.`}
            {counts.sent > 0 && ` ${counts.sent} sent.`}
            {counts.failed > 0 && ` ${counts.failed} failed.`}
          </p>
          <div className="tracker__actions">
            <button
              type="button"
              className="btn btn--primary"
              disabled={running || !willSend || !p.subject.trim() || !p.html}
              onClick={run}
            >
              {running ? 'Sending…' : `Send ${willSend} email${willSend === 1 ? '' : 's'}`}
            </button>
            {running && (
              <button type="button" className="btn" onClick={() => (stop.current = true)}>
                Stop
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
