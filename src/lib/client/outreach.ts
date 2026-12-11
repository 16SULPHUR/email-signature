const FREE_MAIL = new Set([
  'gmail',
  'googlemail',
  'yahoo',
  'outlook',
  'hotmail',
  'live',
  'icloud',
  'proton',
  'protonmail',
  'aol',
  'me',
])

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

export const domainOf = (email: string) => email.split('@')[1]?.toLowerCase().trim() || ''

export const titleCase = (s: string) =>
  s.replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

export function companyOf(email: string) {
  const parts = domainOf(email).split('.')
  if (parts.length < 2) return ''
  const label =
    parts.length > 2 && parts[parts.length - 2].length <= 3 ? parts.at(-3)! : parts.at(-2)!
  return FREE_MAIL.has(label) ? '' : titleCase(label)
}

export function firstNameOf(name: string, email: string) {
  const fromName = name.trim().split(/\s+/)[0]
  if (fromName) return fromName
  const local = email.split('@')[0] || ''
  const word = local.split(/[._-]/)[0]
  return /^[a-z]{2,}$/i.test(word) && word.length > 2 ? titleCase(word) : ''
}

export function derivedVars(email: string, name: string) {
  const out: Record<string, string> = {}
  const first = firstNameOf(name, email)
  const company = companyOf(email)
  if (first) {
    out.first_name = first
    out['first name'] = first
  }
  if (name.trim()) out.name = name.trim()
  if (company) out.company = company
  return out
}

export function guessEmails(first: string, last: string, domain: string) {
  const f = clean(first)
  const l = clean(last)
  const d = domain
    .trim()
    .toLowerCase()
    .replace(/^.*@/, '')
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '')
  if (!f || !d.includes('.')) return []
  const locals = l
    ? [
        f,
        `${f}.${l}`,
        `${f}${l}`,
        `${f[0]}${l}`,
        `${f[0]}.${l}`,
        `${f}_${l}`,
        `${f}${l[0]}`,
        l,
        `${l}.${f}`,
      ]
    : [f]
  return [...new Set(locals)].map((x) => `${x}@${d}`)
}
