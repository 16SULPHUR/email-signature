'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'

import { TrackerNotice } from '@/components/TrackerNotice'
import { api, type TrackedDetail, useSession } from '@/lib/client/api'
import { copyRich } from '@/lib/client/copy'
import { ago, pixelHtml } from '@/lib/client/tracking'

export function TrackerDetail({ id }: { id: string }) {
  const router = useRouter()
  const user = useSession()
  const [detail, setDetail] = useState<TrackedDetail>()
  const [missing, setMissing] = useState(false)
  const [flash, setFlash] = useState('')

  const load = useCallback(
    () =>
      api
        .getTracked(id)
        .then(setDetail)
        .catch(() => setDetail((d) => d || (setMissing(true) as never))),
    [id],
  )

  useEffect(() => {
    if (user === null) router.replace('/login')
    if (!user) return
    load()
    const timer = setInterval(load, 15000)
    return () => clearInterval(timer)
  }, [user, router, load])

  if (!user) return null
  if (missing)
    return (
      <div className="tracker tracker--narrow">
        <p className="empty">
          This tracked email was not found. <Link href="/track">Back to tracked emails</Link>
        </p>
      </div>
    )
  if (!detail) return <div className="tracker" />

  const counted = detail.opens.filter((o) => o.kind !== 'bot')
  const to = [detail.recipient_name, detail.recipient_email && `<${detail.recipient_email}>`]
    .filter(Boolean)
    .join(' ')

  return (
    <div className="tracker">
      <div className="account__head">
        <div>
          <h1>{detail.subject}</h1>
          <p className="hint">
            <Link href="/track">Tracked emails</Link> / {to || 'No recipient set'} · created{' '}
            {ago(detail.created_at)}
          </p>
        </div>
        <div className="tracker__actions">
          <button
            type="button"
            className="btn"
            onClick={async () => {
              await copyRich(pixelHtml(detail.id))
              setFlash('Tracking pixel copied')
              setTimeout(() => setFlash(''), 2500)
            }}
          >
            Copy pixel
          </button>
          <button
            type="button"
            className="btn btn--text"
            onClick={async () => {
              if (!window.confirm('Delete this tracked email and its open history?')) return
              await api.deleteTracked(detail.id)
              router.push('/track')
            }}
          >
            Delete
          </button>
        </div>
      </div>
      {flash && <p className="hint">{flash}</p>}

      <div className="tracker__stats">
        <div className="panel">
          <span className={`tracker__stat${detail.open_count ? ' tracker__stat--on' : ''}`}>
            {detail.open_count ? 'Opened' : 'Not opened'}
          </span>
          <span className="hint">Status</span>
        </div>
        <div className="panel">
          <span className="tracker__stat">{detail.open_count}</span>
          <span className="hint">Opens</span>
        </div>
        <div className="panel">
          <span className="tracker__stat">
            {detail.first_opened_at ? ago(detail.first_opened_at) : '·'}
          </span>
          <span className="hint">First opened</span>
        </div>
        <div className="panel">
          <span className="tracker__stat">
            {detail.last_opened_at ? ago(detail.last_opened_at) : '·'}
          </span>
          <span className="hint">Last opened</span>
        </div>
      </div>

      {detail.body_html && (
        <>
          <h2 className="tracker__heading">Message sent</h2>
          <div className="panel compose__preview compose__preview--static">
            <p className="hint">
              To {to} · {detail.subject}
              {detail.sent_at ? ` · sent ${new Date(detail.sent_at).toLocaleString()}` : ''}
            </p>
            <iframe
              title="Sent message"
              sandbox=""
              srcDoc={`<body style="margin:20px;background:#fff">${detail.body_html}</body>`}
              className="compose__frame compose__frame--inline"
            />
            {!!detail.attachments?.length && (
              <ul className="compose__files">
                {detail.attachments.map((a, i) => (
                  <li key={i}>
                    {a.name}{' '}
                    <span className="hint">{Math.max(1, Math.round(a.size / 1024))} KB</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {counted.length > 0 && <OpensChart opens={counted} />}

      <h2 className="tracker__heading">Opens log</h2>
      {detail.opens.length === 0 ? (
        <p className="empty">No opens recorded yet. This page refreshes on its own.</p>
      ) : (
        <div className="tracker__tablewrap">
          <table className="tracker__table">
            <thead>
              <tr>
                <th>When</th>
                <th>Device</th>
                <th>Where</th>
                <th>Type</th>
              </tr>
            </thead>
            <tbody>
              {detail.opens.map((o, i) => (
                <tr key={i} className={o.kind === 'bot' ? 'tracker__muted' : undefined}>
                  <td data-label="When">{new Date(o.opened_at).toLocaleString()}</td>
                  <td data-label="Device">{o.device || 'Unknown'}</td>
                  <td data-label="Where">
                    {[o.city, o.country].filter(Boolean).join(', ') || 'Hidden'}
                  </td>
                  <td data-label="Type">
                    {o.kind === 'bot'
                      ? 'Scanner (not counted)'
                      : o.kind === 'proxy'
                        ? 'Via Gmail proxy'
                        : 'Direct'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {counted.length < detail.opens.length && (
        <p className="hint">
          Greyed rows are automated link scanners and are not counted as opens.
        </p>
      )}
      <TrackerNotice />
    </div>
  )
}

function OpensChart({ opens }: { opens: { opened_at: string }[] }) {
  const [now] = useState(() => Date.now())
  const times = opens.map((o) => new Date(o.opened_at).getTime())
  const start = Math.min(...times)
  const end = Math.max(now, ...times)
  const hourly = end - start < 3 * 86400000
  const step = hourly ? 3600000 : 86400000
  const first = hourly
    ? Math.floor(start / step) * step
    : new Date(new Date(start).setHours(0, 0, 0, 0)).getTime()
  const count = Math.min(60, Math.floor((end - first) / step) + 1)
  const from = end - (count - 1) * step
  const base = hourly
    ? Math.floor(from / step) * step
    : new Date(new Date(from).setHours(0, 0, 0, 0)).getTime()
  const buckets = Array.from({ length: count }, () => 0)
  for (const t of times) {
    const i = Math.floor((t - base) / step)
    if (i >= 0 && i < count) buckets[i]++
  }
  const max = Math.max(...buckets)
  const label = (i: number) =>
    new Date(base + i * step).toLocaleString(
      [],
      hourly ? { weekday: 'short', hour: 'numeric' } : { month: 'short', day: 'numeric' },
    )
  return (
    <>
      <h2 className="tracker__heading">Views history</h2>
      <div className="panel">
        <div className="tracker__spark" role="img" aria-label="Opens over time">
          {buckets.map((n, i) => (
            <span
              key={i}
              data-empty={n ? undefined : ''}
              style={{ height: `${n ? Math.max(6, (n / max) * 100) : 2}%` }}
              title={`${label(i)}: ${n} open${n === 1 ? '' : 's'}`}
            />
          ))}
        </div>
        <p className="hint tracker__axis">
          <span>{label(0)}</span>
          <span>{label(count - 1)}</span>
        </p>
      </div>
    </>
  )
}
