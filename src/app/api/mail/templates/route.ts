import { requireUser } from '@/lib/server/account'
import { getPool } from '@/lib/server/db'
import { MAIL_LIMITS, sanitizeHtml } from '@/lib/server/mail'

export async function GET() {
  const { user, error } = await requireUser()
  if (error) return error
  const pool = await getPool()
  const { rows } = await pool.query(
    'select id, name, subject, html, file_ids from mail_templates where user_id = $1 order by updated_at desc',
    [user.id],
  )
  return Response.json({ docs: rows })
}

export async function POST(req: Request) {
  const { user, error } = await requireUser()
  if (error) return error
  const b = await req.json().catch(() => ({}))
  const name = String(b.name || '')
    .trim()
    .slice(0, 120)
  const subject = String(b.subject || '').slice(0, 300)
  const html = sanitizeHtml(String(b.html || '').slice(0, MAIL_LIMITS.htmlChars))
  const id = b.id ? Number(b.id) : null
  if (!name) return Response.json({ error: 'Give the template a name' }, { status: 400 })
  const pool = await getPool()
  const wanted = (Array.isArray(b.fileIds) ? b.fileIds : []).map(Number).filter(Number.isInteger)
  const owned = (
    await pool.query('select id from mail_files where user_id = $1 and id = any($2::int[])', [
      user.id,
      wanted,
    ])
  ).rows.map((r) => r.id as number)

  if (id) {
    const res = await pool.query(
      `update mail_templates set name=$3, subject=$4, html=$5, file_ids=$6, updated_at=now()
       where id=$1 and user_id=$2 returning id`,
      [id, user.id, name, subject, html, owned],
    )
    if (!res.rowCount) return Response.json({ error: 'Template not found' }, { status: 404 })
    return Response.json({ id })
  }
  const count = (
    await pool.query('select count(*)::int as n from mail_templates where user_id = $1', [user.id])
  ).rows[0].n
  if (count >= MAIL_LIMITS.templates)
    return Response.json(
      { error: `You can save up to ${MAIL_LIMITS.templates} templates` },
      { status: 429 },
    )
  const { rows } = await pool.query(
    'insert into mail_templates (user_id, name, subject, html, file_ids) values ($1,$2,$3,$4,$5) returning id',
    [user.id, name, subject, html, owned],
  )
  return Response.json({ id: rows[0].id })
}

export async function DELETE(req: Request) {
  const { user, error } = await requireUser()
  if (error) return error
  const id = Number(new URL(req.url).searchParams.get('id'))
  const pool = await getPool()
  await pool.query('delete from mail_templates where id = $1 and user_id = $2', [id, user.id])
  return Response.json({ ok: true })
}
