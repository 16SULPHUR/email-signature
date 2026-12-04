'use client'

import { useState } from 'react'

import { importSignature, type Imported } from '@/lib/signature/import'

export function ImportPanel({ onApply }: { onApply: (r: Imported) => void }) {
  const [text, setText] = useState('')
  const [msg, setMsg] = useState('')

  const run = () => {
    const r = importSignature(text)
    const n = Object.keys(r.fields).length + r.socials.length
    if (!n) {
      setMsg('Nothing recognisable found. Paste the full signature text or HTML.')
      return
    }
    onApply(r)
    setMsg(`Filled ${n} items. Check them below.`)
    setText('')
  }

  const onPaste = (e: React.ClipboardEvent) => {
    const html = e.clipboardData.getData('text/html')
    if (!html) return
    e.preventDefault()
    setText(html)
  }

  return (
    <details className="advanced">
      <summary>Import your current signature</summary>
      <fieldset className="panel">
        <legend>Paste to fill the form</legend>
        <textarea
          className="input"
          rows={5}
          placeholder="Paste your existing signature here (copied from your email, or HTML)"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={onPaste}
        />
        <div className="actions">
          <button type="button" className="btn" onClick={run} disabled={!text.trim()}>
            Fill from signature
          </button>
        </div>
        {msg && <p className="hint">{msg}</p>}
      </fieldset>
    </details>
  )
}
