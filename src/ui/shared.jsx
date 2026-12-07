import { useLayoutEffect, useRef } from 'react'
import { X } from 'lucide-react'

export const number = (value) => new Intl.NumberFormat().format(value)
export const decimal = (value) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)
export const percentage = (value) => `${decimal(value)}%`
export const score = (value) => value == null ? '—' : `${value}%`
export const fileSize = (bytes) => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${decimal(bytes / 1024)} KB` : `${decimal(bytes / 1024 / 1024)} MB`

export function Dialog({ title, onClose, children }) {
  const element = useRef(null)
  useLayoutEffect(() => {
    const trigger = document.activeElement
    const dialog = element.current
    dialog.showModal()
    return () => {
      dialog.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog ref={element} aria-labelledby="dialog-title" onCancel={(event) => { event.preventDefault(); onClose() }}>
      <div className="dialog-heading">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-button" type="button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button>
      </div>
      {children}
    </dialog>
  )
}
