import crypto from 'node:crypto'

import { requireUser } from '@/lib/server/account'
import { getPool } from '@/lib/server/db'
import {
  MAIL_LIMITS,
  ReconnectError,
  BLOCKED_ATTACHMENT,
  type MailAttachment,
  PLACEHOLDER,
  buildMime,
  fillPlaceholders,
  gmailSend,
  htmlToText,
  isEmail,
  loadSignatureHtml,
  sanitizeHtml,
  siteOrigin,
  wrapBody,
  unseal,
} from '@/lib/server/mail'
import { TRACKING_LIMITS } from '@/lib/server/tracking'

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

  const conn = (
    await pool.query('select email, refresh_token from mail_connections where user_id = $1', [
      user.id,
    ])
  ).rows[0]
  if (!conn) return fail('Connect your Gmail first', 409, { reconnect: true })

  const counts = (
    await pool.query(
      `select count(*)::int as total,
        count(*) filter (where sent_at > now() - interval '1 hour')::int as hour,
        count(*) filter (where sent_at > now() - interval '1 day')::int as day
       from tracked_emails where user_id = $1`,
      [user.id],
    )
  ).rows[0]
  if (counts.hour >= MAIL_LIMITS.perHour)
    return fail('Hourly sending limit reached, try again later', 429)
  if (counts.day >= MAIL_LIMITS.perDay)
    return fail('Daily sending limit reached, try again tomorrow', 429)
  if (counts.total >= TRACKING_LIMITS.perUser)
    return fail(
      `You can track up to ${TRACKING_LIMITS.perUser} emails. Delete old ones first.`,
      429,
    )

  let signature = ''
  if (signatureId) {
    const html = await loadSignatureHtml(user.id, signatureId)
    if (html === null) return fail('That signature is no longer available', 400)
    signature = html
  }

  const id = crypto.randomBytes(9).toString('base64url')
  await pool.query(
    'insert into tracked_emails (id, user_id, subject, recipient_name, recipient_email) values ($1,$2,$3,$4,$5)',
    [id, user.id, subject, toName || null, to],
  )
  const pixel = `<img src="${siteOrigin()}/t/${id}.gif" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">`
  const html = `${wrapBody(safe)}${signature ? `<br>${signature}` : ''}${pixel}`
  const plain = `${text}${signature ? `\n\n-- \n${htmlToText(signature)}` : ''}`

  try {
    await gmailSend(
      unseal(conn.refresh_token),
      buildMime({ from: conn.email, to, toName, subject, html, text: plain, attachments }),
    )
  } catch (e) {
    await pool.query('delete from tracked_emails where id = $1', [id])
    if (e instanceof ReconnectError) {
      await pool.query('delete from mail_connections where user_id = $1', [user.id])
      return fail('Gmail access expired. Connect it again.', 409, { reconnect: true })
    }
    return fail((e as Error).message, 502)
  }
  await pool.query(
    'update tracked_emails set sent_at = now(), body_html = $2, attachments = $3 where id = $1',
    [
      id,
      `${wrapBody(safe)}${signature ? `<br>${signature}` : ''}`,
      JSON.stringify(attachments.map((a) => ({ name: a.filename, size: a.data.length }))),
    ],
  )
  return Response.json({ id })
}
