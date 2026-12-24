import React, { useState } from 'react'
import { DownloadButton } from './Downloads.jsx'
import { size } from './common.jsx'

function selectionKey(row) {
  return row.hash && row.sourceRef && row.fileIdx != null
    ? JSON.stringify([row.sourceRef, row.hash, row.fileIdx, row.file])
    : row.id
}

export function useSelection(rows, preferences) {
  const [picked, set] = useState(preferences?.picked || [])
  React.useLayoutEffect(() => {
    if (preferences) preferences.picked = picked
  }, [picked, preferences])
  const ready = rows.filter((r) => r.playable && !r.sample)
  const unique = new Set(),
    duplicate = new Set()
  for (const row of ready) {
    const key = selectionKey(row)
    if (unique.has(key)) duplicate.add(key)
    unique.add(key)
  }
  const keyOf = (row) => (duplicate.has(selectionKey(row)) ? row.id : selectionKey(row))
  const chosen = new Set(picked)
  const selected = ready.filter((r) => chosen.has(keyOf(r)))
  function checkbox(row) {
    return (
      row.playable &&
      !row.sample && (
        <input
          type="checkbox"
          aria-label={'Select ' + row.file}
          checked={chosen.has(keyOf(row))}
          onChange={(e) =>
            set(e.target.checked ? [...picked, keyOf(row)] : picked.filter((id) => id !== keyOf(row)))
          }
        />
      )
    )
  }
  return { ready, selected, checkbox, set, keyOf }
}

export function Bulk({ selection }) {
  const { ready, selected, set, keyOf } = selection
  if (!ready.length) return null
  const all = ready.length === selected.length
  const bytes = selected.reduce((total, x) => total + x.bytes, 0)
  return (
    <div className="batch between wrap">
      <label className="check">
        <input type="checkbox" checked={all} onChange={() => set(all ? [] : ready.map(keyOf))} />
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
