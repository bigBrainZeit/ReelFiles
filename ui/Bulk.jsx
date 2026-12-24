import React, { useState } from 'react'
import { DownloadButton } from './Downloads.jsx'
import { size } from './common.jsx'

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
  const { ready, selected, set } = selection
  if (!ready.length) return null
  const all = ready.length === selected.length
  const bytes = selected.reduce((total, x) => total + x.bytes, 0)
  return (
    <div className="batch between wrap">
      <label className="check">
        <input type="checkbox" checked={all} onChange={() => set(all ? [] : ready.map((r) => r.id))} />
        Select visible playable files ({ready.length})
      </label>
      {!!selected.length && (
        <DownloadButton rows={selected} zip>
          Download ZIP ({selected.length}){bytes > 0 && ' · ~' + size(bytes)}
        </DownloadButton>
      )}
    </div>
  )
}
