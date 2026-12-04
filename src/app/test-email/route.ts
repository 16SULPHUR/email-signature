import { getPayloadClient } from '@/lib/server/db'
import { currentUser } from '@/lib/server/tracking'

const MAX_HTML = 60_000
const PER_HOUR = 5
const sent = new Map<string, number[]>()

export async function POST(req: Request) {
  const user = await currentUser()
  if (!user) return Response.json({ error: 'Log in to send a test email' }, { status: 401 })
  if (!process.env.RESEND_API_KEY) return Response.json({ error: 'Email is not set up' }, { status: 503 })
  const body = await req.json().catch(() => ({}))
  const html = String(body.html || '')
  if (!html || html.length > MAX_HTML) return Response.json({ error: 'Bad request' }, { status: 400 })

  const now = Date.now()
  const recent = (sent.get(String(user.id)) || []).filter((t) => now - t < 3600_000)
  if (recent.length >= PER_HOUR) return Response.json({ error: 'Test emails are limited to 5 per hour' }, { status: 429 })
  sent.set(String(user.id), [...recent, now])

  const payload = await getPayloadClient()
  await payload.sendEmail({
    to: user.email,
    subject: 'Your Sigrio signature test',
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;">Hi,<br><br>This is how your signature looks in a real email.<br><br>${html}</div>`,
  })
  return Response.json({ ok: true })
}
