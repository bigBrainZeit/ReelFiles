import React, { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { api, ErrorNote, Spin } from './common.jsx'

export function useCache(route, question) {
  const [stats, show] = useState()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')

  async function load(clear = false) {
    if (clear && !confirm(question)) return
    wait(true)
    fail('')
    try {
      show(await api(route, { clear }))
    } catch (e) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }

  function onToggle(e) {
    if (e.currentTarget.open) load()
  }

  return { onToggle, stats, busy, error, clear: () => load(true) }
}

export function CacheControls({ cache, unavailable, count, children }) {
  const { stats, busy, error, clear } = cache
  return (
    <>
      <ErrorNote message={error} />
      {stats?.available === false ? (
        <p className="notice">{unavailable}</p>
      ) : (
        <div className="between wrap">
          <span role="status">{busy ? <Spin /> : stats && count(stats.count)}</span>
          <button disabled={busy || !stats?.count} onClick={clear}>
            <Trash2 /> {children}
          </button>
        </div>
      )}
    </>
  )
}
