import crypto from 'node:crypto'

import { getPool } from '@/lib/server/db'
import { deliver } from '@/lib/server/deliver'

export const maxDuration = 60

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const given = Buffer.from(req.headers.get('authorization') || '')
  const want = Buffer.from(`Bearer ${secret}`)
  return given.length === want.length && crypto.timingSafeEqual(given, want)
}

async function run(req: Request) {
  if (!authorized(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const pool = await getPool()
  const started = Date.now()
  let sent = 0
  let failed = 0
  const blockedUsers = new Set<number>()

  while (Date.now() - started < 45_000) {
    const claimed = (
      await pool.query(
        `update scheduled_emails set status = 'sending', claimed_at = now()
         where id = (
           select id from scheduled_emails
           where status = 'pending' and send_at <= now() and user_id <> all($1::int[])
           order by send_at asc limit 1 for update skip locked
         )
         returning *`,
        [[...blockedUsers]],
      )
    ).rows[0]
    if (!claimed) break

    const files = (
      await pool.query(
        'select name, mime, data from scheduled_email_files where scheduled_id = $1',
        [claimed.id],
      )
    ).rows
    const result = await deliver({
      userId: claimed.user_id,
      to: claimed.recipient_email,
      toName: claimed.recipient_name || '',
      subject: claimed.subject,
      safeHtml: claimed.body_html,
      signatureId: claimed.signature_id,
      attachments: files.map((f) => ({ filename: f.name, type: f.mime, data: f.data as Buffer })),
    })
    if ('id' in result) {
      await pool.query(
        `update scheduled_emails set status = 'sent', tracked_id = $2 where id = $1`,
        [claimed.id, result.id],
      )
      await pool.query('delete from scheduled_email_files where scheduled_id = $1', [claimed.id])
      sent++
    } else if (result.status === 429) {
      await pool.query(`update scheduled_emails set status = 'pending' where id = $1`, [claimed.id])
      blockedUsers.add(claimed.user_id)
    } else {
      await pool.query(`update scheduled_emails set status = 'failed', error = $2 where id = $1`, [
        claimed.id,
        result.error.slice(0, 300),
      ])
      await pool.query('delete from scheduled_email_files where scheduled_id = $1', [claimed.id])
      failed++
    }
    await new Promise((r) => setTimeout(r, 500))
  }

  await pool.query(
    `update scheduled_emails set status = 'pending' where status = 'sending' and claimed_at < now() - interval '10 minutes'`,
  )
  return Response.json({ sent, failed })
}

export const GET = run
export const POST = run
