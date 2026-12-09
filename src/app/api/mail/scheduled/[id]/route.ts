import { requireUser } from '@/lib/server/account'
import { getPool } from '@/lib/server/db'

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser()
  if (error) return error
  const id = Number((await params).id)
  if (!Number.isInteger(id)) return Response.json({ error: 'Not found' }, { status: 404 })
  const pool = await getPool()
  await pool.query(
    `delete from scheduled_emails where id = $1 and user_id = $2 and status <> 'sending'`,
    [id, user.id],
  )
  return Response.json({ ok: true })
}
