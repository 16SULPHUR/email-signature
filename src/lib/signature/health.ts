import type { SignatureData } from './types'

export type Check = { level: 'ok' | 'warn' | 'bad'; text: string }

const GMAIL_LIMIT = 10000
const validUrl = (u: string) => {
  try {
    new URL(/^https?:/i.test(u) ? u : `https://${u}`)
    return /\./.test(u)
  } catch {
    return false
  }
}

export function healthChecks(data: SignatureData, html: string): Check[] {
  const f = data.fields
  const out: Check[] = []
  if (!f.name?.trim()) out.push({ level: 'bad', text: 'Add your name.' })
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) out.push({ level: 'bad', text: 'The email address looks invalid.' })
  if (!f.email && !f.phone && !f.mobile) out.push({ level: 'warn', text: 'Add an email or phone number so people can reach you.' })
  for (const k of ['website', 'ctaUrl', 'photoUrl', 'logoUrl'] as const) {
    if (f[k] && !validUrl(f[k]!)) out.push({ level: 'bad', text: `The ${k.replace('Url', '')} link looks invalid.` })
  }
  for (const s of data.socials) if (!validUrl(s.url)) out.push({ level: 'bad', text: `The ${s.network} link looks invalid.` })
  if (html.length > GMAIL_LIMIT)
    out.push({ level: 'bad', text: `Signature is ${html.length.toLocaleString()} characters; Gmail rejects signatures over ${GMAIL_LIMIT.toLocaleString()}. Remove fields or use the short version.` })
  else if (html.length > GMAIL_LIMIT * 0.8)
    out.push({ level: 'warn', text: `Signature is ${html.length.toLocaleString()} of Gmail's ${GMAIL_LIMIT.toLocaleString()}-character limit.` })
  if (data.socials.length > 6) out.push({ level: 'warn', text: 'More than 6 social icons gets crowded on phones.' })
  if (/^http:\/\//i.test(f.photoUrl || '') || /^http:\/\//i.test(f.logoUrl || ''))
    out.push({ level: 'warn', text: 'Images on http:// links are blocked by many mail apps. Use https or upload the image.' })
  if (!out.length) out.push({ level: 'ok', text: 'No problems found. Works in Gmail, Outlook and Apple Mail.' })
  return out
}
