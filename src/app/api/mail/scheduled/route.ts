import { requireUser } from '@/lib/server/account'
import { getPool } from '@/lib/server/db'

export async function GET() {
  const { user, error } = await requireUser()
  if (error) return error
  const pool = await getPool()
  const { rows } = await pool.query(
    `select id, send_at, recipient_email, recipient_name, subject, status, error, tracked_id
     from scheduled_emails
     where user_id = $1 and (status = 'pending' or send_at > now() - interval '7 days')
     order by send_at asc limit 200`,
    [user.id],
  )
  return Response.json({ docs: rows })
}
