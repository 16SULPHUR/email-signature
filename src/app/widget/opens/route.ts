import crypto from 'node:crypto'

import { getPool } from '@/lib/server/db'

// Public feed for the owner's phone widget: shows the recipient's domain, never the address.
export const dynamic = 'force-dynamic'

const owner = () => (process.env.ADMIN_EMAILS || '').split(',')[0].trim().toLowerCase()

export async function GET() {
  const email = owner()
  if (!email) return Response.json({ error: 'Not set up' }, { status: 404 })
  const pool = await getPool()
  const { rows } = await pool.query(
    `select t.id, t.subject, t.recipient_email, t.open_count, t.last_opened_at
     from tracked_emails t join users u on u.id = t.user_id
     where lower(u.email) = $1 and t.last_opened_at is not null
     order by t.last_opened_at desc limit 30`,
    [email],
  )
  const opens = rows.map((r) => ({
    key: crypto.createHash('sha256').update(String(r.id)).digest('hex').slice(0, 12),
    subject: r.subject || '',
    company:
      String(r.recipient_email || '')
        .split('@')[1]
        ?.toLowerCase() || '',
    opens: Number(r.open_count) || 1,
    at: r.last_opened_at,
  }))
  return Response.json(
    { opens },
    { headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=30' } },
  )
}
