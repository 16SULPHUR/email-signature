import { requireUser } from '@/lib/server/account'
import { getPool } from '@/lib/server/db'
import {
  MAIL_LIMITS,
  BLOCKED_ATTACHMENT,
  type MailAttachment,
  PLACEHOLDER,
  fillPlaceholders,
  htmlToText,
  isEmail,
  sanitizeHtml,
} from '@/lib/server/mail'
import { deliver } from '@/lib/server/deliver'
import { SCHEDULE_LIMITS } from '@/lib/server/schedule'
import { ipHashOf } from '@/lib/server/tracking'

function parseVars(raw: string) {
  const out: Record<string, string> = {}
  try {
    for (const [k, v] of Object.entries(JSON.parse(raw || '{}')))
      if (typeof v === 'string') out[k.trim().toLowerCase()] = v.slice(0, 300)
  } catch {}
  return out
}

const fail = (error: string, status: number, extra: object = {}) =>
  Response.json({ error, ...extra }, { status })

export async function POST(req: Request) {
  const { user, error } = await requireUser()
  if (error) return error
  const form = await req.formData().catch(() => null)
  if (!form) return fail('Invalid request', 400)
  const field = (k: string) => String(form.get(k) ?? '')
  const to = field('to').trim()
  const toName = field('toName').trim().slice(0, 200)
  const vars = parseVars(field('vars'))
  const subject = fillPlaceholders(field('subject').trim().slice(0, 300), vars)
  const rawHtml = field('html')
  const signatureId = field('signatureId') ? Number(field('signatureId')) : null

  if (!isEmail(to)) return fail('Enter a valid recipient email', 400)
  if (!subject) return fail('Add a subject', 400)
  if (rawHtml.length > MAIL_LIMITS.htmlChars) return fail('Message is too long', 400)
  const safe = fillPlaceholders(sanitizeHtml(rawHtml), vars, true)
  const left = [...new Set([...(subject + safe).matchAll(PLACEHOLDER)].map((m) => m[0]))]
  if (left.length) return fail(`Fill in ${left.join(', ')} before sending`, 400)
  const text = htmlToText(safe)
  if (!text) return fail('Write a message', 400)
  if (text.length > MAIL_LIMITS.bodyChars)
    return fail(`Message is too long (max ${MAIL_LIMITS.bodyChars} characters)`, 400)

  const files = form
    .getAll('attachments')
    .filter((f): f is File => typeof f !== 'string' && f.size > 0)
  if (files.length > MAIL_LIMITS.attachments)
    return fail(`Attach up to ${MAIL_LIMITS.attachments} files`, 400)
  if (files.reduce((n, f) => n + f.size, 0) > MAIL_LIMITS.attachmentBytes)
    return fail(`Attachments must total under ${MAIL_LIMITS.attachmentBytes / 1024 / 1024} MB`, 400)
  const savedIds = form.getAll('savedFileIds').map(Number).filter(Number.isInteger)
  if (files.length + savedIds.length > MAIL_LIMITS.attachments)
    return fail(`Attach up to ${MAIL_LIMITS.attachments} files`, 400)
  const blocked = files.find((f) => BLOCKED_ATTACHMENT.test(f.name))
  if (blocked) return fail(`${blocked.name} is a file type Gmail does not allow`, 400)
  const attachments: MailAttachment[] = await Promise.all(
    files.map(async (f) => ({
      filename: f.name || 'attachment',
      type: /^[\w.+-]+\/[\w.+-]+$/.test(f.type) ? f.type : 'application/octet-stream',
      data: Buffer.from(await f.arrayBuffer()),
    })),
  )

  const pool = await getPool()
  const saved = savedIds.length
    ? (
        await pool.query(
          'select id, name, mime, data from mail_files where user_id = $1 and id = any($2::int[])',
          [user.id, savedIds],
        )
      ).rows
    : []
  if (saved.length !== new Set(savedIds).size)
    return fail('A saved attachment is no longer available', 400)
  const sendBytes =
    files.reduce((n, f) => n + f.size, 0) + saved.reduce((n, f) => n + f.data.length, 0)
  if (sendBytes > MAIL_LIMITS.sendTotalBytes)
    return fail(`Attachments must total under ${MAIL_LIMITS.sendTotalBytes / 1024 / 1024} MB`, 400)
  attachments.push(
    ...saved.map((f) => ({ filename: f.name, type: f.mime, data: f.data as Buffer })),
  )

  const scheduledRaw = field('scheduledAt')
  if (scheduledRaw) {
    const connected = (
      await pool.query('select 1 from mail_connections where user_id = $1', [user.id])
    ).rowCount
    if (!connected) return fail('Connect your Gmail first', 409, { reconnect: true })
    const when = new Date(scheduledRaw)
    const now = Date.now()
    if (Number.isNaN(when.getTime()) || when.getTime() < now + 60_000)
      return fail('Pick a send time at least a minute from now', 400)
    if (when.getTime() > now + SCHEDULE_LIMITS.maxDays * 86400_000)
      return fail(`Schedule up to ${SCHEDULE_LIMITS.maxDays} days ahead`, 400)
    const pending = (
      await pool.query(
        `select count(*)::int as n,
           coalesce((select sum(length(f.data)) from scheduled_email_files f
             join scheduled_emails s on s.id = f.scheduled_id
             where s.user_id = $1 and s.status = 'pending'), 0)::bigint as bytes
         from scheduled_emails where user_id = $1 and status = 'pending'`,
        [user.id],
      )
    ).rows[0]
    if (pending.n >= SCHEDULE_LIMITS.perUser)
      return fail(`You can have ${SCHEDULE_LIMITS.perUser} scheduled emails at a time`, 429)
    if (Number(pending.bytes) + sendBytes > SCHEDULE_LIMITS.bytesPerUser)
      return fail('Scheduled attachments are over your storage limit', 429)
    const row = (
      await pool.query(
        `insert into scheduled_emails (user_id, send_at, recipient_email, recipient_name, subject, body_html, signature_id)
         values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [user.id, when.toISOString(), to, toName || null, subject, safe, signatureId],
      )
    ).rows[0]
    for (const a of attachments)
      await pool.query(
        'insert into scheduled_email_files (scheduled_id, name, mime, data) values ($1,$2,$3,$4)',
        [row.id, a.filename, a.type, a.data],
      )
    return Response.json({ scheduled: true, id: row.id, sendAt: when.toISOString() })
  }

  const result = await deliver({
    userId: user.id,
    to,
    toName,
    subject,
    safeHtml: safe,
    signatureId,
    attachments,
    senderIp: ipHashOf(req),
  })
  if ('error' in result)
    return fail(result.error, result.status, result.reconnect ? { reconnect: true } : {})
  const { id } = result
  return Response.json({ id })
}
