import { requireUser } from '@/lib/server/account'
import { getPool } from '@/lib/server/db'
import { BLOCKED_ATTACHMENT, MAIL_LIMITS } from '@/lib/server/mail'

const fail = (error: string, status = 400) => Response.json({ error }, { status })

export async function GET() {
  const { user, error } = await requireUser()
  if (error) return error
  const pool = await getPool()
  const { rows } = await pool.query(
    'select id, name, mime, size from mail_files where user_id = $1 order by created_at desc',
    [user.id],
  )
  return Response.json({ docs: rows })
}

export async function POST(req: Request) {
  const { user, error } = await requireUser()
  if (error) return error
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File) || !file.size) return fail('No file received')
  if (file.size > MAIL_LIMITS.savedFileBytes)
    return fail(`Saved files can be up to ${MAIL_LIMITS.savedFileBytes / 1024 / 1024} MB`)
  if (BLOCKED_ATTACHMENT.test(file.name))
    return fail(`${file.name} is a file type Gmail does not allow`)

  const pool = await getPool()
  const use = (
    await pool.query(
      `select (select count(*) from mail_files where user_id = $1)::int as n,
              (select coalesce(sum(size),0) from mail_files where user_id = $1)::bigint as mine,
              (select coalesce(sum(size),0) from mail_files)::bigint as total`,
      [user.id],
    )
  ).rows[0]
  if (use.n >= MAIL_LIMITS.savedFiles)
    return fail(`You can keep up to ${MAIL_LIMITS.savedFiles} saved files. Delete one first.`, 429)
  if (Number(use.mine) + file.size > MAIL_LIMITS.savedTotalBytes)
    return fail('Saved files are limited to 8 MB in total. Delete one first.', 429)
  if (Number(use.total) + file.size > MAIL_LIMITS.storeBytes)
    return fail('File storage is full right now, try again later', 507)

  const name = (file.name || 'attachment').slice(0, 200)
  const mime = /^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type : 'application/octet-stream'
  const { rows } = await pool.query(
    'insert into mail_files (user_id, name, mime, size, data) values ($1,$2,$3,$4,$5) returning id',
    [user.id, name, mime, file.size, Buffer.from(await file.arrayBuffer())],
  )
  return Response.json({ id: rows[0].id, name, mime, size: file.size })
}

export async function DELETE(req: Request) {
  const { user, error } = await requireUser()
  if (error) return error
  const id = Number(new URL(req.url).searchParams.get('id'))
  const pool = await getPool()
  await pool.query('delete from mail_files where id = $1 and user_id = $2', [id, user.id])
  await pool.query(
    'update mail_templates set file_ids = array_remove(file_ids, $1::int) where user_id = $2',
    [id, user.id],
  )
  return Response.json({ ok: true })
}
