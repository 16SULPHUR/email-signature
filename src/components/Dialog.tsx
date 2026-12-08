'use client'

import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

type Props = {
  open: boolean
  onClose: () => void
  title: string
  wide?: boolean
  children: ReactNode
}

export function Dialog({ open, onClose, title, wide, children }: Props) {
  if (!open) return null

  return createPortal(
    <dialog
      ref={(d) => {
        if (d && !d.open) d.showModal()
      }}
      className={`dialog${wide ? ' dialog--wide' : ''}`}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="dialog__head">
        <h2>{title}</h2>
        <button type="button" className="btn btn--sm" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="dialog__body">{children}</div>
    </dialog>,
    document.body,
  )
}
