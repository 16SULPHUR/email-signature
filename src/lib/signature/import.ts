import { NETWORKS } from './networks'
import type { Fields, SocialLink } from './types'

export type Imported = { fields: Fields; socials: SocialLink[] }

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
const PHONE = /(\+?\d[\d\s().-]{6,}\d)/
const URL_RE = /(?:https?:\/\/|www\.|(?<![@\w.-])[a-z0-9-]+\.(?:com|org|net|io|co|dev|in|me|app|ai|design|law|xyz)(?![\w@]))[^\s<>"'),|]*/gi

function hostOf(url: string) {
  try {
    return new URL(/^https?:/i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function networkFor(url: string) {
  const host = hostOf(url)
  if (!host) return null
  const aliases: Record<string, string> = { 'twitter.com': 'x', 'linkedin.com': 'linkedin', 'youtu.be': 'youtube', 'wa.me': 'whatsapp', 't.me': 'telegram', 'bsky.app': 'bluesky', 'linktr.ee': 'linktree' }
  if (aliases[host]) return aliases[host]
  return NETWORKS.find((n) => host === `${n.id}.com` || host.endsWith(`.${n.id}.com`))?.id || null
}

function htmlToParts(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script,style').forEach((n) => n.remove())
  const links = [...doc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') || '')
  const images = [...doc.querySelectorAll('img[src]')]
    .filter((i) => {
      const w = Number(i.getAttribute('width') || 0)
      return /^https?:/i.test(i.getAttribute('src') || '') && (w === 0 || w > 24)
    })
    .map((i) => i.getAttribute('src') || '')
  doc.querySelectorAll('br,tr,p,div,li,table').forEach((n) => n.append('\n'))
  doc.querySelectorAll('td,th').forEach((n) => n.append('  '))
  return { text: doc.body.textContent || '', links, images }
}

export function importSignature(input: string): Imported {
  const isHtml = /<[a-z][\s\S]*>/i.test(input)
  const { text, links, images } = isHtml ? htmlToParts(input) : { text: input, links: [], images: [] as string[] }
  const fields: Fields = {}
  const socials: SocialLink[] = []
  const seen = new Set<string>()

  const urls = [...links.filter((l) => /^(https?:|www\.)/i.test(l)), ...(text.match(URL_RE) || [])]
  for (const u of urls) {
    const url = u.replace(/[.,;]+$/, '')
    const net = networkFor(url)
    if (net) {
      if (!seen.has(net)) {
        seen.add(net)
        socials.push({ network: net, url: /^https?:/i.test(url) ? url : `https://${url}` })
      }
    } else if (!fields.website) {
      fields.website = hostOf(url) ? url : ''
    }
  }

  const mailto = links.find((l) => /^mailto:/i.test(l))
  fields.email = mailto ? mailto.replace(/^mailto:/i, '').split('?')[0] : text.match(EMAIL)?.[0]
  const tel = links.find((l) => /^tel:/i.test(l))
  const labelled = [...text.matchAll(/(?:^|\s)(?:m|mobile|cell)\s*[:.]?\s*(\+?\d[\d\s().-]{6,}\d)/gi)][0]?.[1]
  const phones = [...new Set(text.split('\n').flatMap((l) => (l.match(new RegExp(PHONE, 'g')) || []).map((p) => p.trim())))]
  const main = tel ? tel.replace(/^tel:/i, '') : phones[0]
  if (main) fields.phone = main
  const second = labelled || phones.find((p) => p !== main)
  if (second && second !== main) fields.mobile = second
  if (images[0]) fields.photoUrl = images[0]

  const lines = text
    .split(/\n|\s{3,}|\s\|\s|•|·/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const plain = lines.filter(
    (l) => !EMAIL.test(l) && !PHONE.test(l) && !/(https?:\/\/|www\.)|\.(com|org|net|io|co|dev|in)\b/i.test(l) && !/^(best|regards|thanks|cheers|sincerely)\b/i.test(l),
  )
  const nameIdx = plain.findIndex((l) => /^[\p{L}][\p{L}.'’ -]{2,40}$/u.test(l) && l.split(' ').length >= 2 && l.split(' ').length <= 5)
  if (nameIdx >= 0) {
    fields.name = plain[nameIdx]
    const rest = plain.slice(nameIdx + 1)
    const t = rest[0]
    if (t) {
      const m = t.match(/^(.+?)(?:\s+(?:at|@)\s+|,\s+)(.+)$/i)
      if (m) {
        fields.title = m[1]
        fields.company = m[2]
      } else {
        fields.title = t
        if (rest[1] && rest[1].length < 60) fields.company = rest[1]
      }
    }
    const addr = rest.find((l) => /\d/.test(l) && /,/.test(l) && l.length > 12)
    if (addr) fields.address = addr
  }

  for (const k of Object.keys(fields) as (keyof Fields)[]) if (!fields[k]) delete fields[k]
  return { fields, socials }
}
