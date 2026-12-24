import React, { useEffect, useRef, useState } from 'react'
import { X, LoaderCircle, Check, Copy, AlertCircle } from 'lucide-react'

export async function api(route, body = {}) {
  const res = await fetch('/api/' + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-reelfiles': '1' },
    body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!res.ok) throw Error(data.error || 'The request failed.')
  return data
}
export function size(bytes, precision = 1) {
  if (!bytes) return '—'
  const unit = Math.max(0, Math.min(4, Math.floor(Math.log(bytes) / Math.log(1024))))
  return (bytes / 1024 ** unit).toFixed(unit ? precision : 0) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][unit]
}
const names = new Intl.DisplayNames(['en'], { type: 'language' })
export const lang = (code) => (code ? names.of(code) : 'Unlabelled')
export const quality = (value) => (value ? value + 'p' : 'Unknown')
export const variants = (values) => [...new Set(values.filter(Boolean))]
export function Modal({ title, children, close, wide = false, locked = false }) {
  const dialog = useRef(null)
  useEffect(() => {
    const d = dialog.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      ref={dialog}
      onCancel={(event) => (locked ? event.preventDefault() : close())}
      onClick={(e) => {
        if (!locked && e.target === dialog.current) close()
      }}
    >
      <div className="inside">
        <header>
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" disabled={locked} onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Spin() {
  return <LoaderCircle className="spin" />
}
export function ErrorNote({ message }) {
  return (
    message && (
      <p className="error" role="alert">
        <AlertCircle />
        {message}
      </p>
    )
  )
}
export function CopyButton({ text, label = 'Copy URL' }) {
  const [copy, setCopy] = useState(false)
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopy(true)
          setTimeout(() => setCopy(false), 2500)
        } catch {
          window.prompt('Copy this private link', text)
        }
      }}
    >
      {copy ? <Check /> : <Copy />}
      {copy ? 'Copied' : label}
    </button>
  )
}
