import React, { useState } from 'react'
import { Download } from 'lucide-react'
import { api, ErrorNote, Spin, size } from './common.jsx'

export function useSelection(rows) {
  const [picked, set] = useState([])
  const ready = rows.filter((r) => r.playable && !r.sample)
  const chosen = new Set(picked)
  const selected = ready.filter((r) => chosen.has(r.id))
  function checkbox(row) {
    return (
      row.playable &&
      !row.sample && (
        <input
          type="checkbox"
          aria-label={'Select ' + row.file}
          checked={chosen.has(row.id)}
          onChange={(e) => set(e.target.checked ? [...picked, row.id] : picked.filter((id) => id !== row.id))}
        />
      )
    )
  }
  return { ready, selected, checkbox, set }
}

export function Bulk({ selection }) {
  const [busy, wait] = useState(false)
  const [error, setError] = useState('')
  const { ready, selected, set } = selection
  if (!ready.length) return null
  const all = ready.length === selected.length
  const bytes = selected.reduce((total, x) => total + x.bytes, 0)
  async function download() {
    if (
      !confirm(
        'Download ' +
          selected.length +
          ' visible files together in one ZIP? Opening the links can start provider transfers. Keep ReelFiles running until the download finishes.',
      )
    )
      return
    wait(true)
    setError('')
    try {
      const data = await api('archive', { ids: selected.map((r) => r.id) })
      const a = document.createElement('a')
      a.href = data.url
      a.download = 'ReelFiles.zip'
      a.click()
    } catch (e) {
      setError(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="batch between wrap">
        <label className="check">
          <input type="checkbox" checked={all} onChange={() => set(all ? [] : ready.map((r) => r.id))} />
          Select visible playable files ({ready.length})
        </label>
        {!!selected.length && (
          <button className="text" disabled={busy} onClick={download}>
            {busy ? <Spin /> : <Download />}Download ZIP ({selected.length})
            {bytes > 0 && ' · ~' + size(bytes)}
          </button>
        )}
      </div>
      <ErrorNote message={error} />
    </>
  )
}
