import type { Check } from '@/lib/signature/health'

export function HealthCheck({ checks }: { checks: Check[] }) {
  return (
    <ul className="health" aria-label="Signature health check">
      {checks.map((c) => (
        <li key={c.text} className={`hint${c.level === 'ok' ? '' : ' hint--warn'}`}>
          {c.level === 'ok' ? '✓ ' : c.level === 'bad' ? '✕ ' : '! '}
          {c.text}
        </li>
      ))}
    </ul>
  )
}
