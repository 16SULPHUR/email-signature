import { getPool } from '@/lib/server/db'
import { requireUser } from '@/lib/server/account'
import { MAIL_LIMITS, googleMailEnabled } from '@/lib/server/mail'

export async function GET() {
  const { user, error } = await requireUser()
  if (error) return error
  const pool = await getPool()
  const { rows } = await pool.query('select email from mail_connections where user_id = $1', [
    user.id,
  ])
  const used = (
    await pool.query(
      `select count(*) filter (where sent_at > now() - interval '1 hour')::int as hour,
              count(*) filter (where sent_at > now() - interval '1 day')::int as day
       from tracked_emails where user_id = $1`,
      [user.id],
    )
  ).rows[0]
  return Response.json({
    usedHour: used.hour,
    usedDay: used.day,
    available: googleMailEnabled(),
    email: rows[0]?.email ?? null,
    limits: MAIL_LIMITS,
  })
}
