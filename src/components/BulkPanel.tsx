'use client'

import { useMemo, useRef, useState } from 'react'

import { api, type TrackedEmail } from '@/lib/client/api'
import { parseTable } from '@/lib/client/csv'
import { derivedVars, domainOf, guessEmails } from '@/lib/client/outreach'
import { ago } from '@/lib/client/tracking'

import { Dialog } from './Dialog'

export type BulkRow = {
  email: string
  name: string
  vars: Record<string, string>
  state: 'idle' | 'sending' | 'sent' | 'failed'
  error?: string
}

export function mergeVars(
  shared: Record<string, string>,
  row: Record<string, string>,
  derived: Record<string, string> = {},
) {
  const out = { ...derived }
  for (const [k, v] of Object.entries(shared)) if (v.trim()) out[k] = v
  for (const [k, v] of Object.entries(row)) if (v.trim()) out[k] = v
  return out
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
  variables: string[]
  used: { hour: number; day: number; perHour: number; perDay: number }
  onUsed: (hour: number, day: number) => void
  onReconnect: () => void
  scheduledAt?: string
  preview?: string
  history: TrackedEmail[]
}

export function BulkPanel(p: Props) {
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const [running, setRunning] = useState(false)
  const stop = useRef(false)
  const [past, setPast] = useState<TrackedEmail[]>()
  const [editing, setEditing] = useState(false)
  const [find, setFind] = useState({ first: '', last: '', domain: '' })

  const contacted = useMemo(() => {
    const m = new Map<string, string>()
    for (const d of p.history) {
      const e = (d.recipient_email || '').toLowerCase()
      if (e && !m.has(e)) m.set(e, d.created_at)
    }
    return m
  }, [p.history])
  const rowVars = (r: BulkRow) => mergeVars(p.shared, r.vars, derivedVars(r.email, r.name))
  const repeat = (r: BulkRow) => {
    const at = contacted.get(r.email.trim().toLowerCase())
    return at ? `Already emailed ${ago(at)}` : ''
  }
  const sameDomain = (r: BulkRow) => {
    const d = domainOf(r.email.trim())
    if (!d) return 0
    return [...contacted.keys()].filter(
      (e) => domainOf(e) === d && e !== r.email.trim().toLowerCase(),
    ).length
  }
  const guesses = guessEmails(find.first, find.last, find.domain)
  const addGuesses = () => {
    const have = new Set(p.rows.map((r) => r.email.toLowerCase()))
    const name = `${find.first.trim()} ${find.last.trim()}`.trim()
    const fresh = guesses.filter((g) => !have.has(g)).slice(0, MAX_ROWS - p.rows.length)
    if (!fresh.length) return setNote('Those addresses are already in the table.')
    p.setRows((rows) => [...rows, ...fresh.map((g) => blank(g, name))])
    setNote(
      `Added ${fresh.length} guessed address${fresh.length === 1 ? '' : 'es'}. Remove the ones you don't want: unknown addresses bounce, so keep to your best few.`,
    )
    setFind({ first: '', last: '', domain: find.domain })
  }

  const columns = [
    ...new Set(['name', ...p.variables, ...p.rows.flatMap((r) => Object.keys(r.vars))]),
  ].filter((c) => !EMAIL_COLUMNS.includes(c) && !p.shared[c]?.trim())

  const blank = (email = '', name = ''): BulkRow => ({
    email,
    name,
    vars: name ? { name } : {},
    state: 'idle',
  })

  const setCell = (i: number, col: string, value: string) =>
    p.setRows((rows) =>
      rows.map((r, j) => {
        if (j !== i) return r
        if (col === 'email') return { ...r, email: value, state: 'idle' }
        return {
          ...r,
          name: col === 'name' ? value : r.name,
          vars: { ...r.vars, [col]: value },
          state: 'idle',
        }
      }),
    )

  const pasteGrid = (e: React.ClipboardEvent, row: number, col: number) => {
    const raw = e.clipboardData.getData('text')
    if (!/[\t\n]/.test(raw.trim())) return
    e.preventDefault()
    const first = raw
      .split(/\r?\n/, 1)[0]
      .split(/\t|,/)
      .map((c) => c.trim().toLowerCase())
    if (first.some((c) => EMAIL_COLUMNS.includes(c))) return load(raw)
    const grid = raw
      .replace(/\r/g, '')
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => l.split('\t'))
    const keys = ['email', ...columns]
    p.setRows((rows) => {
      const next = rows.map((r) => ({ ...r, vars: { ...r.vars } }))
      grid.forEach((cells, gi) => {
        const i = row + gi
        if (i >= MAX_ROWS) return
        while (next.length <= i) next.push(blank())
        cells.forEach((v, gj) => {
          const key = keys[col + gj]
          if (!key) return
          const value = v.trim()
          if (key === 'email') next[i].email = value
          else {
            next[i].vars[key] = value
            if (key === 'name') next[i].name = value
          }
          next[i].state = 'idle'
        })
      })
      return next
    })
  }

  const showPast = async () => {
    if (past) return setPast(undefined)
    const r = await api.listTracked().catch(() => ({ docs: [] as TrackedEmail[] }))
    const seen = new Set<string>()
    setPast(
      r.docs.filter((d) => {
        const e = (d.recipient_email || '').toLowerCase()
        if (!e || seen.has(e)) return false
        seen.add(e)
        return true
      }),
    )
  }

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
    const vars = rowVars(row)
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
  const willSend = p.scheduledAt ? queue.length : Math.min(queue.length, remaining)

  const patch = (i: number, change: Partial<BulkRow>) =>
    p.setRows((rows) => rows.map((r, j) => (j === i ? { ...r, ...change } : r)))

  const run = async () => {
    stop.current = false
    setRunning(true)
    setNote('')
    let hour = p.used.hour
    let day = p.used.day
    let sentNow = 0
    for (const i of queue.slice(0, p.scheduledAt ? queue.length : remaining)) {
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
          vars: rowVars(row),
          savedFileIds: p.picked,
          scheduledAt: p.scheduledAt,
        })
        patch(i, { state: 'sent' })
        sentNow++
        if (!p.scheduledAt) {
          hour++
          day++
          p.onUsed(hour, day)
        }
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
    setNote(`${p.scheduledAt ? 'Scheduled' : 'Sent'} ${sentNow} emails.`)
  }

  const counts = {
    sent: p.rows.filter((r) => r.state === 'sent').length,
    failed: p.rows.filter((r) => r.state === 'failed').length,
  }

  return (
    <div className="field field--wide bulk">
      <span className="field__label">Recipients</span>
      <div className="bulk__summary">
        <strong>{p.rows.length}</strong> recipient{p.rows.length === 1 ? '' : 's'}
        <span className="hint">
          {p.rows.filter((r) => r.state !== 'sent' && !problem(r)).length} ready
          {counts.sent > 0 && ` · ${counts.sent} sent`}
          {counts.failed > 0 && ` · ${counts.failed} failed`}
        </span>
        <button type="button" className="btn btn--primary" onClick={() => setEditing(true)}>
          {p.rows.length ? 'Edit recipients' : 'Add recipients'}
        </button>
      </div>
      <Dialog open={editing} onClose={() => setEditing(false)} title="Recipients" wide>
        <details className="bulk__import">
          <summary>Import a CSV</summary>
          <label htmlFor="bulk-text">CSV or pasted list</label>
          <textarea
            id="bulk-text"
            className="input bulk__text"
            rows={5}
            placeholder={'email,name,company,role\nsam@acme.com,Sam,Acme,Engineer'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="compose__attach">
            <button
              type="button"
              className="btn"
              disabled={!text.trim()}
              onClick={() => load(text)}
            >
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
        </details>
        <details className="bulk__import" open={p.rows.length === 0}>
          <summary>Guess an email address</summary>
          <p className="hint">
            Know the person and company but not the address? Enter them and we add the usual
            patterns.
          </p>
          <div className="bulk__find">
            <input
              className="input"
              aria-label="First name"
              placeholder="First name"
              value={find.first}
              onChange={(e) => setFind({ ...find, first: e.target.value })}
            />
            <input
              className="input"
              aria-label="Last name"
              placeholder="Last name"
              value={find.last}
              onChange={(e) => setFind({ ...find, last: e.target.value })}
            />
            <input
              className="input"
              aria-label="Company domain"
              placeholder="company.com"
              value={find.domain}
              onChange={(e) => setFind({ ...find, domain: e.target.value })}
            />
            <button
              type="button"
              className="btn"
              disabled={!guesses.length || p.rows.length >= MAX_ROWS}
              onClick={addGuesses}
            >
              Add {guesses.length || ''} guess{guesses.length === 1 ? '' : 'es'}
            </button>
          </div>
          {guesses.length > 0 && <p className="hint">{guesses.join(', ')}</p>}
        </details>
        {note && <p className="hint">{note}</p>}
        {p.rows.some((r) => repeat(r)) && (
          <div className="compose__attach">
            <span className="hint hint--warn">
              {p.rows.filter((r) => repeat(r) && r.state !== 'sent').length} recipients were already
              emailed.
            </span>
            <button
              type="button"
              className="btn btn--sm"
              disabled={running}
              onClick={() =>
                p.setRows((rows) => rows.filter((r) => r.state === 'sent' || !repeat(r)))
              }
            >
              Remove them
            </button>
          </div>
        )}
        <div className="compose__attach">
          <button
            type="button"
            className="btn"
            disabled={running || p.rows.length >= MAX_ROWS}
            onClick={() => {
              p.setRows((rows) => [...rows, blank()])
              p.onSelect(p.rows.length)
            }}
          >
            + Add recipient
          </button>
          <button type="button" className="btn" onClick={showPast}>
            Past recipients
          </button>
          <span className="hint">
            Type in the table, or paste rows copied from a spreadsheet into any cell.
          </span>
        </div>
        {past && (
          <ul className="compose__files">
            {past.length === 0 && <li className="hint">No past recipients yet.</li>}
            {past.slice(0, 50).map((d) => {
              const already = p.rows.some(
                (r) => r.email.toLowerCase() === (d.recipient_email || '').toLowerCase(),
              )
              return (
                <li key={d.id}>
                  {d.recipient_name ? `${d.recipient_name} ` : ''}
                  <span className="hint">{d.recipient_email}</span>
                  <button
                    type="button"
                    className="btn btn--text"
                    disabled={already || p.rows.length >= MAX_ROWS}
                    onClick={() =>
                      p.setRows((rows) => [
                        ...rows,
                        blank(d.recipient_email!, d.recipient_name || ''),
                      ])
                    }
                  >
                    {already ? 'Added' : 'Add'}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {p.rows.length > 0 && (
          <>
            <p className="hint">
              Preview for {p.rows[p.selected]?.email || 'the selected row'}, updates as you type.
            </p>
            <iframe
              title="Email preview"
              sandbox=""
              srcDoc={`<body style="margin:20px;background:#fff">${p.preview ?? ''}</body>`}
              className="compose__frame compose__frame--inline"
            />
            <div className="bulk__scroll">
              <table className="bulk__table">
                <thead>
                  <tr>
                    <th>email</th>
                    {columns.map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                    <th>status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {p.rows.map((r, i) => {
                    const issue = problem(r)
                    return (
                      <tr
                        key={i}
                        className={i === p.selected ? 'bulk__row--on' : ''}
                        onFocusCapture={() => p.onSelect(i)}
                      >
                        {['email', ...columns].map((c, j) => (
                          <td key={c}>
                            <input
                              className="input"
                              aria-label={`${c} for row ${i + 1}`}
                              disabled={running || r.state === 'sent'}
                              placeholder={
                                c === 'email' ? '' : derivedVars(r.email, r.name)[c] || ''
                              }
                              value={c === 'email' ? r.email : r.vars[c] || ''}
                              onChange={(e) => setCell(i, c, e.target.value)}
                              onPaste={(e) => pasteGrid(e, i, j)}
                            />
                          </td>
                        ))}
                        <td className="hint">
                          {r.state === 'sent'
                            ? 'Sent'
                            : r.state === 'sending'
                              ? 'Sending…'
                              : r.state === 'failed'
                                ? `Failed: ${r.error}`
                                : issue ||
                                  [
                                    repeat(r) || 'Ready',
                                    !repeat(r) && sameDomain(r)
                                      ? `${sameDomain(r)} already emailed at this company`
                                      : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn--text"
                            disabled={running}
                            onClick={() => p.setRows((rows) => rows.filter((_, j) => j !== i))}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Dialog>
      {p.rows.length > 0 && (
        <>
          <p className="hint">
            The preview shows the row you last edited. You can send {remaining} more right now (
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
              {running
                ? p.scheduledAt
                  ? 'Scheduling…'
                  : 'Sending…'
                : `${p.scheduledAt ? 'Schedule' : 'Send'} ${willSend} email${willSend === 1 ? '' : 's'}`}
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
