'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { TrackerNotice } from '@/components/TrackerNotice'
import {
  api,
  type ScheduledEmail,
  type Stage,
  type TrackedEmail,
  useSession,
} from '@/lib/client/api'
import { copyRich } from '@/lib/client/copy'
import {
  STAGES,
  ago,
  isResponse,
  openInsights,
  pixelHtml,
  recipientOf,
} from '@/lib/client/tracking'

type Filter = 'all' | 'opened' | 'waiting' | 'followup' | 'responses'

const FOLLOWUP_DAYS = 3
type Sort = 'sent' | 'sent_old' | 'last_opened' | 'first_opened' | 'opens'

const SORTS: { id: Sort; label: string }[] = [
  { id: 'last_opened', label: 'Last opened' },
  { id: 'sent', label: 'Newest sent' },
  { id: 'sent_old', label: 'Oldest sent' },
  { id: 'first_opened', label: 'First opened' },
  { id: 'opens', label: 'Most opens' },
]

const time = (iso: string | null) => (iso ? new Date(iso).getTime() : 0)

const COMPARE: Record<Sort, (a: TrackedEmail, b: TrackedEmail) => number> = {
  sent: (a, b) => time(b.created_at) - time(a.created_at),
  sent_old: (a, b) => time(a.created_at) - time(b.created_at),
  last_opened: (a, b) =>
    time(b.last_opened_at) - time(a.last_opened_at) || time(b.created_at) - time(a.created_at),
  first_opened: (a, b) =>
    time(b.first_opened_at) - time(a.first_opened_at) || time(b.created_at) - time(a.created_at),
  opens: (a, b) => b.open_count - a.open_count || time(b.last_opened_at) - time(a.last_opened_at),
}

export function TrackerList() {
  const router = useRouter()
  const user = useSession()
  const [items, setItems] = useState<TrackedEmail[]>()
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('last_opened')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [scheduled, setScheduled] = useState<ScheduledEmail[]>([])
  const [flash, setFlash] = useState('')
  const [now] = useState(() => Date.now())
  const [times, setTimes] = useState<{ sent: string; opened: string }[]>([])

  const load = useCallback(() => {
    api
      .listTracked()
      .then((r) => setItems(r.docs))
      .catch(() => {})
    api
      .openTimes()
      .then((r) => setTimes(r.docs))
      .catch(() => {})
    api
      .listScheduled()
      .then((r) => setScheduled(r.docs))
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (user === null) router.replace('/login')
    if (!user) return
    load()
    const timer = setInterval(load, 30000)
    return () => clearInterval(timer)
  }, [user, router, load])

  const due = useMemo(() => {
    const latest = new Map<string, TrackedEmail>()
    for (const t of items || []) {
      const e = (t.recipient_email || '').toLowerCase()
      const prev = latest.get(e)
      if (e && (!prev || time(t.created_at) > time(prev.created_at))) latest.set(e, t)
    }
    const cutoff = now - FOLLOWUP_DAYS * 86400000
    return new Set(
      (items || [])
        .filter(
          (t) =>
            t.recipient_email &&
            latest.get(t.recipient_email.toLowerCase())?.id === t.id &&
            time(t.created_at) < cutoff &&
            !t.stage &&
            !/^re:/i.test(t.subject),
        )
        .map((t) => t.id),
    )
  }, [items, now])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (items || [])
      .filter(
        (t) =>
          (filter === 'all' ||
            (filter === 'followup'
              ? due.has(t.id)
              : filter === 'responses'
                ? isResponse(t.stage)
                : filter === 'opened'
                  ? t.open_count > 0
                  : t.open_count === 0)) &&
          (!q || `${t.subject} ${t.recipient_name} ${t.recipient_email}`.toLowerCase().includes(q)),
      )
      .sort(COMPARE[sort])
  }, [items, filter, query, sort, due])

  const pages = Math.max(1, Math.ceil(shown.length / pageSize))
  const current = Math.min(page, pages)
  const visible = shown.slice((current - 1) * pageSize, current * pageSize)

  if (!user) return null

  const opened = items?.filter((t) => t.open_count > 0).length ?? 0
  const total = items?.length ?? 0
  const responses = items?.filter((t) => isResponse(t.stage)).length ?? 0
  const insights = openInsights(times)

  const setStage = async (id: string, stage: Stage | null) => {
    setItems((list) => list?.map((t) => (t.id === id ? { ...t, stage } : t)))
    await api.updateTracked(id, { stage }).catch(() => load())
  }

  const copy = async (id: string) => {
    await copyRich(pixelHtml(id))
    setFlash('Tracking pixel copied')
    setTimeout(() => setFlash(''), 2500)
  }

  const remove = async (id: string) => {
    if (!window.confirm('Delete this tracked email and its open history?')) return
    await api.deleteTracked(id)
    setItems((list) => list?.filter((t) => t.id !== id))
  }

  return (
    <div className="tracker">
      <div className="account__head">
        <div>
          <h1>Tracked emails</h1>
          <p className="hint">See which emails were opened and when.</p>
        </div>
        <div className="tracker__actions">
          <Link href="/compose" className="btn btn--primary">
            Compose
          </Link>
          <Link href="/track/new" className="btn">
            Track an email
          </Link>
        </div>
      </div>

      <div className="tracker__stats">
        <div className="panel">
          <span className="tracker__stat">{total}</span>
          <span className="hint">Tracked</span>
        </div>
        <div className="panel">
          <span className="tracker__stat">{opened}</span>
          <span className="hint">Opened</span>
        </div>
        <div className="panel">
          <span className="tracker__stat">{total - opened}</span>
          <span className="hint">Not opened</span>
        </div>
        <div className="panel">
          <span className="tracker__stat">{due.size}</span>
          <span className="hint">Due a follow-up</span>
        </div>
        <div className="panel">
          <span className="tracker__stat">
            {responses}
            {total > 0 && <small className="hint"> {Math.round((responses / total) * 100)}%</small>}
          </span>
          <span className="hint">Replies</span>
        </div>
      </div>

      {insights && (
        <div className="panel tracker__insight">
          <div>
            <span className="field__label">Best time to send</span>
            <p>
              Your emails are opened most on <strong>{insights.days.join(' and ')}</strong>, between{' '}
              <strong>{insights.window}</strong>. Half are opened within{' '}
              <strong>{insights.median}</strong> of sending, and {insights.sameDay}% on the same
              day.
            </p>
            <p className="hint">
              Based on the first open of {insights.count} emails, in your time zone. Use Send later
              in Compose to land in that window.
            </p>
          </div>
          <div className="tracker__hours" aria-hidden>
            {insights.byHour.map((n, h) => (
              <span
                key={h}
                style={{ height: `${(n / Math.max(...insights.byHour)) * 100}%` }}
                title={`${h}:00 · ${n}`}
              />
            ))}
          </div>
        </div>
      )}

      <TrackerNotice />

      {items && total > 0 && (
        <div className="tracker__toolbar">
          <div className="chips chips--sm">
            {(['all', 'opened', 'waiting', 'followup', 'responses'] as Filter[]).map((f) => (
              <button
                key={f}
                type="button"
                className={`chip${filter === f ? ' chip--on' : ''}`}
                onClick={() => {
                  setFilter(f)
                  setPage(1)
                }}
              >
                {f === 'all'
                  ? 'All'
                  : f === 'opened'
                    ? 'Opened'
                    : f === 'waiting'
                      ? 'Not opened'
                      : f === 'followup'
                        ? `Follow up (${due.size})`
                        : `Replies (${responses})`}
              </button>
            ))}
          </div>
          <select
            className="input"
            aria-label="Sort by"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as Sort)
              setPage(1)
            }}
          >
            {SORTS.map((o) => (
              <option key={o.id} value={o.id}>
                Sort: {o.label}
              </option>
            ))}
          </select>
          <input
            className="input tracker__search"
            type="search"
            placeholder="Search subject or recipient"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(1)
            }}
          />
        </div>
      )}
      {flash && <p className="hint">{flash}</p>}
      {filter === 'followup' && (
        <div className="tracker__followup">
          <p className="hint">
            Emails sent {FOLLOWUP_DAYS}+ days ago with no status set, where you have not written to
            that person since. Sigrio cannot see replies: set a status on anyone who answered and
            they drop off this list.
          </p>
          {shown.length > 0 && (
            <Link
              href={`/compose?followup=${shown
                .slice(0, 50)
                .map((t) => t.id)
                .join(',')}`}
              className="btn btn--primary btn--sm"
            >
              Follow up with {Math.min(shown.length, 50)}
            </Link>
          )}
        </div>
      )}

      {scheduled.length > 0 && (
        <>
          <h2 className="tracker__heading">Scheduled</h2>
          <div className="tracker__tablewrap">
            <table className="tracker__table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Recipient</th>
                  <th>Status</th>
                  <th>Send at</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {scheduled.map((s) => (
                  <tr key={s.id}>
                    <td data-label="Email">
                      {s.tracked_id ? (
                        <Link href={`/track/${s.tracked_id}`} className="tracker__subject">
                          {s.subject}
                        </Link>
                      ) : (
                        s.subject
                      )}
                    </td>
                    <td data-label="Recipient">{s.recipient_name || s.recipient_email}</td>
                    <td data-label="Status">
                      <span
                        className={`tracker__status${s.status === 'sent' ? ' tracker__status--on' : ''}`}
                      >
                        {s.status === 'failed'
                          ? `Failed${s.error ? `: ${s.error}` : ''}`
                          : s.status === 'sent'
                            ? 'Sent'
                            : 'Scheduled'}
                      </span>
                    </td>
                    <td data-label="Send at">{new Date(s.send_at).toLocaleString()}</td>
                    <td className="tracker__actions">
                      <button
                        type="button"
                        className="btn btn--text btn--sm"
                        onClick={async () => {
                          if (
                            s.status === 'pending' &&
                            !window.confirm('Cancel this scheduled email?')
                          )
                            return
                          await api.cancelScheduled(s.id)
                          setScheduled((l) => l.filter((x) => x.id !== s.id))
                        }}
                      >
                        {s.status === 'pending' ? 'Cancel' : 'Dismiss'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {items && total === 0 && (
        <div className="panel tracker__empty">
          <h2>No tracked emails yet</h2>
          <p className="hint">
            Create one, paste its pixel into an email, and its opens will show up here.
          </p>
          <Link href="/track/new" className="btn btn--primary">
            Track your first email
          </Link>
        </div>
      )}

      {total > 0 && (
        <div className="tracker__tablewrap">
          <table className="tracker__table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Recipient</th>
                <th>Status</th>
                <th>Outcome</th>
                <th>Last opened</th>
                <th>Sent</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {visible.map((t) => (
                <tr key={t.id}>
                  <td data-label="Email">
                    <Link href={`/track/${t.id}`} className="tracker__subject">
                      {t.subject}
                    </Link>
                  </td>
                  <td data-label="Recipient">
                    {recipientOf(t) || <span className="hint">None</span>}
                  </td>
                  <td data-label="Status">
                    <span
                      className={`tracker__status${t.open_count ? ' tracker__status--on' : ''}`}
                    >
                      {t.open_count ? `Opened ×${t.open_count}` : 'Not opened'}
                    </span>
                  </td>
                  <td data-label="Outcome">
                    <select
                      className={`input input--sm tracker__stage${t.stage ? ` tracker__stage--${t.stage}` : ''}`}
                      aria-label={`Outcome for ${t.subject}`}
                      value={t.stage || ''}
                      onChange={(e) => setStage(t.id, (e.target.value || null) as Stage | null)}
                    >
                      <option value="">No reply yet</option>
                      {STAGES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td data-label="Last opened">{t.last_opened_at ? ago(t.last_opened_at) : '·'}</td>
                  <td data-label="Sent">{ago(t.created_at)}</td>
                  <td className="tracker__actions">
                    <Link href={`/track/${t.id}`} className="btn btn--sm">
                      Details
                    </Link>
                    {t.recipient_email && (
                      <Link
                        href={`/compose?followup=${t.id}`}
                        className={`btn btn--sm${due.has(t.id) ? ' btn--primary' : ''}`}
                      >
                        Follow up
                      </Link>
                    )}
                    <button type="button" className="btn btn--sm" onClick={() => copy(t.id)}>
                      Copy pixel
                    </button>
                    <button
                      type="button"
                      className="btn btn--text btn--sm"
                      onClick={() => remove(t.id)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p className="empty">Nothing matches.</p>}
          {shown.length > 0 && (
            <div className="tracker__pager">
              <span className="hint">
                {(current - 1) * pageSize + 1}-{Math.min(current * pageSize, shown.length)} of{' '}
                {shown.length}
              </span>
              <select
                className="input"
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value))
                  setPage(1)
                }}
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n} per page
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn--sm"
                disabled={current <= 1}
                onClick={() => setPage(current - 1)}
              >
                Previous
              </button>
              <span className="hint">
                Page {current} of {pages}
              </span>
              <button
                type="button"
                className="btn btn--sm"
                disabled={current >= pages}
                onClick={() => setPage(current + 1)}
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
