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
export function size(bytes) {
  if (!bytes) return '—'
  const unit = Math.max(0, Math.min(4, Math.floor(Math.log(bytes) / Math.log(1024))))
  return (bytes / 1024 ** unit).toFixed(unit ? 1 : 0) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][unit]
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

export const example = {
  type: 'movie',
  name: 'The Lord of the Rings: The Fellowship of the Ring',
  id: 'tt0120737',
  year: '2001',
  genres: ['Adventure', 'Fantasy'],
  runtime: '2h 59m',
  rating: '8.9',
}
const sampleData = [
  [2160, 'Remux', 'Extended', 112.6, 'en de', 'sk cs en de es', 'AIOStreams', 'HEVC', 'Dolby Vision'],
  [2160, 'BluRay', 'Theatrical', 72.4, 'en', '', 'Torrentio', 'HEVC', 'HDR10'],
  [2160, 'WEB-DL', 'Extended', 38.2, 'en cs', 'cs en fr', 'MediaFusion', 'HEVC', 'HDR10'],
  [1080, 'Remux', 'Extended', 59.8, 'en sk cs', 'sk en cs fr', 'AIOStreams', 'AVC', ''],
  [1080, 'BluRay', 'Theatrical', 22.5, 'en', 'en de', 'Comet', 'AVC', ''],
  [1080, 'WEB-DL', 'Extended', 18.3, 'en', '', 'Torrentio', 'HEVC', ''],
  [2160, 'BluRay', 'Extended', 52.1, 'en pl', 'en pl sk', 'AIOStreams', 'HEVC', 'HDR10'],
  [1080, 'BluRay', 'Extended', 13.9, 'en cs', 'sk cs en', 'MediaFusion', 'HEVC', ''],
  [720, 'WEB-DL', 'Theatrical', 5.3, 'en', 'en', 'Comet', 'AVC', ''],
  [1080, 'WEBRip', 'Theatrical', 4.2, 'en', '', 'Torrentio', 'AV1', ''],
  [720, 'BluRay', 'Extended', 8.6, 'en', 'en es', 'AIOStreams', 'AVC', ''],
  [720, 'BluRay', 'Theatrical', 3.8, 'en sk', 'sk en', 'MediaFusion', 'AVC', ''],
]
export const samples = sampleData.map(([resolution, format, edition, gib, a, s, source, codec, hdr], i) => {
  const file = [
    'The.Lord.of.the.Rings.The.Fellowship.of.the.Ring.2001',
    edition,
    resolution + 'p',
    format,
    hdr,
    codec,
    'mkv',
  ]
    .filter(Boolean)
    .join('.')
  return {
    id: i,
    sample: true,
    file,
    resolution,
    format,
    edition: edition.toLowerCase(),
    bytes: gib * 1024 ** 3,
    codec,
    hdr,
    source,
    playable: true,
    audio: a.split(' ').map((lang) => ({ lang })),
    subs: s ? s.split(' ').map((lang) => ({ lang, forced: i === 6 && lang === 'sk' })) : [],
    evidence: s ? 'reported' : 'unknown',
  }
})
