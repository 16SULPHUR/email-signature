import { getPool } from '@/lib/server/db'
import { currentUser } from '@/lib/server/tracking'

export async function GET() {
  const user = await currentUser()
  if (!user) return Response.json({ error: 'Log in first' }, { status: 401 })
  const pool = await getPool()
  const { rows } = await pool.query(
    `select distinct on (o.tracked_id) coalesce(t.sent_at, t.created_at) as sent, o.opened_at as opened
     from email_opens o join tracked_emails t on t.id = o.tracked_id
     where t.user_id = $1 and o.kind in ('open', 'proxy')
     order by o.tracked_id, o.opened_at
     limit 500`,
    [user.id],
  )
  return Response.json({ docs: rows })
}
