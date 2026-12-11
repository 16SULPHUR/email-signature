import { siteUrl } from '@/lib/site'

export const pixelHtml = (id: string) =>
  `<img src="${siteUrl()}/t/${id}.gif" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">`

export const ago = (iso: string) => {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

export const recipientOf = (t: { recipient_name: string | null; recipient_email: string | null }) =>
  t.recipient_name || t.recipient_email || ''

export const STAGES = [
  { id: 'replied', label: 'Replied' },
  { id: 'interview', label: 'Interview' },
  { id: 'offer', label: 'Offer' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'closed', label: 'Closed' },
] as const

export const isResponse = (stage: string | null) =>
  stage === 'replied' || stage === 'interview' || stage === 'offer'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const hourLabel = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })

export function openInsights(docs: { sent: string; opened: string }[]) {
  if (docs.length < 8) return null
  const byDay = Array(7).fill(0)
  const byHour = Array(24).fill(0)
  const delays: number[] = []
  for (const d of docs) {
    const o = new Date(d.opened)
    byDay[o.getDay()]++
    byHour[o.getHours()]++
    const ms = o.getTime() - new Date(d.sent).getTime()
    if (ms >= 0) delays.push(ms)
  }
  let start = 0
  for (let h = 0; h < 24; h++)
    if (byHour[h] + byHour[(h + 1) % 24] > byHour[start] + byHour[(start + 1) % 24]) start = h
  const days = byDay
    .map((n, i) => ({ n, i }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 2)
    .map((d) => DAYS[d.i])
  delays.sort((a, b) => a - b)
  const median = delays[Math.floor(delays.length / 2)] ?? 0
  const sameDay = delays.filter((ms) => ms < 86400000).length
  return {
    count: docs.length,
    days,
    window: `${hourLabel(start)} to ${hourLabel((start + 2) % 24)}`,
    median:
      median < 3600000
        ? `${Math.max(1, Math.round(median / 60000))} min`
        : median < 86400000
          ? `${Math.round(median / 3600000)} h`
          : `${Math.round(median / 86400000)} d`,
    sameDay: delays.length ? Math.round((sameDay / delays.length) * 100) : 0,
    byHour,
  }
}
