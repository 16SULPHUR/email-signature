import { getPool } from '@/lib/server/db'
import { currentUser } from '@/lib/server/tracking'

type Ctx = { params: Promise<{ id: string }> }

async function owned(id: string) {
  const user = await currentUser()
  if (!user) return { error: Response.json({ error: 'Log in first' }, { status: 401 }) }
  if (!/^[\w-]{8,16}$/.test(id))
    return { error: Response.json({ error: 'Not found' }, { status: 404 }) }
  return { user, pool: await getPool() }
}

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params
  const ctx = await owned(id)
  if (ctx.error) return ctx.error
  const { rows } = await ctx.pool.query(
    `select id, subject, recipient_name, recipient_email, open_count, first_opened_at, last_opened_at, created_at,
       sent_at, body_html, attachments, stage, note, stage_at
     from tracked_emails where id = $1 and user_id = $2`,
    [id, ctx.user.id],
  )
  if (!rows[0]) return Response.json({ error: 'Not found' }, { status: 404 })
  const opens = await ctx.pool.query(
    `select opened_at, kind, device, country, city from email_opens
     where tracked_id = $1 order by opened_at desc limit 200`,
    [id],
  )
  return Response.json({ ...rows[0], opens: opens.rows })
}

const STAGES = ['replied', 'interview', 'offer', 'rejected', 'closed']

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params
  const ctx = await owned(id)
  if (ctx.error) return ctx.error
  const body = await req.json().catch(() => ({}))
  const sets: string[] = []
  const values: unknown[] = [id, ctx.user.id]
  if ('stage' in body) {
    const stage = body.stage ? String(body.stage) : null
    if (stage && !STAGES.includes(stage))
      return Response.json({ error: 'Unknown status' }, { status: 400 })
    values.push(stage)
    sets.push(`stage = $${values.length}`, 'stage_at = now()')
  }
  if ('note' in body) {
    values.push(String(body.note || '').slice(0, 2000) || null)
    sets.push(`note = $${values.length}`)
  }
  if (!sets.length) return Response.json({ error: 'Nothing to update' }, { status: 400 })
  const { rowCount } = await ctx.pool.query(
    `update tracked_emails set ${sets.join(', ')} where id = $1 and user_id = $2`,
    values,
  )
  if (!rowCount) return Response.json({ error: 'Not found' }, { status: 404 })
  return Response.json({ ok: true })
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params
  const ctx = await owned(id)
  if (ctx.error) return ctx.error
  await ctx.pool.query('delete from tracked_emails where id = $1 and user_id = $2', [
    id,
    ctx.user.id,
  ])
  return Response.json({ ok: true })
}
