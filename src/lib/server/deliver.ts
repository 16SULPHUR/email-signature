import crypto from 'node:crypto'

import { getPool } from '@/lib/server/db'
import {
  MAIL_LIMITS,
  ReconnectError,
  TransientError,
  type MailAttachment,
  buildMime,
  gmailSend,
  htmlToText,
  loadSignatureHtml,
  siteOrigin,
  unseal,
  wrapBody,
} from '@/lib/server/mail'
import { TRACKING_LIMITS } from '@/lib/server/tracking'

export type Delivery = {
  userId: number | string
  to: string
  toName: string
  subject: string
  safeHtml: string
  signatureId: number | null
  attachments: MailAttachment[]
  senderIp?: string
}

export type DeliveryResult = { id: string } | { error: string; status: number; reconnect?: boolean; transient?: boolean }

const failure = (error: string, status: number, reconnect?: boolean): DeliveryResult => ({
  error,
  status,
  ...(reconnect ? { reconnect } : {}),
})

export async function deliver(d: Delivery): Promise<DeliveryResult> {
  const pool = await getPool()
  const conn = (
    await pool.query('select email, refresh_token from mail_connections where user_id = $1', [
      d.userId,
    ])
  ).rows[0]
  if (!conn) return failure('Connect your Gmail first', 409, true)

  const counts = (
    await pool.query(
      `select count(*)::int as total,
        count(*) filter (where sent_at > now() - interval '1 hour')::int as hour,
        count(*) filter (where sent_at > now() - interval '1 day')::int as day
       from tracked_emails where user_id = $1`,
      [d.userId],
    )
  ).rows[0]
  if (counts.hour >= MAIL_LIMITS.perHour)
    return failure('Hourly sending limit reached, try again later', 429)
  if (counts.day >= MAIL_LIMITS.perDay)
    return failure('Daily sending limit reached, try again tomorrow', 429)
  if (counts.total >= TRACKING_LIMITS.perUser)
    return failure(
      `You can track up to ${TRACKING_LIMITS.perUser} emails. Delete old ones first.`,
      429,
    )

  let signature = ''
  if (d.signatureId) {
    const html = await loadSignatureHtml(d.userId, d.signatureId)
    if (html === null) return failure('That signature is no longer available', 400)
    signature = html
  }

  const id = crypto.randomBytes(9).toString('base64url')
  await pool.query(
    'insert into tracked_emails (id, user_id, subject, recipient_name, recipient_email, sender_ip) values ($1,$2,$3,$4,$5,$6)',
    [id, d.userId, d.subject, d.toName || null, d.to, d.senderIp || null],
  )
  const bodyHtml = `${wrapBody(d.safeHtml)}${signature ? `<br>${signature}` : ''}`
  const pixel = `<img src="${siteOrigin()}/t/${id}.gif" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">`
  const text = htmlToText(d.safeHtml)
  const plain = `${text}${signature ? `\n\n-- \n${htmlToText(signature)}` : ''}`

  try {
    await gmailSend(
      unseal(conn.refresh_token),
      buildMime({
        from: conn.email,
        to: d.to,
        toName: d.toName,
        subject: d.subject,
        html: `${bodyHtml}${pixel}`,
        text: plain,
        attachments: d.attachments,
      }),
    )
  } catch (e) {
    await pool.query('delete from tracked_emails where id = $1', [id])
    if (e instanceof ReconnectError) {
      await pool.query('delete from mail_connections where user_id = $1', [d.userId])
      return failure('Gmail access expired. Connect it again.', 409, true)
    }
    if (e instanceof TransientError) return { ...failure(e.message, 503), transient: true }
    return failure((e as Error).message, 502)
  }
  await pool.query(
    'update tracked_emails set sent_at = now(), body_html = $2, attachments = $3 where id = $1',
    [
      id,
      bodyHtml,
      JSON.stringify(d.attachments.map((a) => ({ name: a.filename, size: a.data.length }))),
    ],
  )
  return { id }
}
