import React, { useState, useEffect } from 'react'
import { Bookmark, ChevronRight, RefreshCw, FolderOpen, ArrowLeft, ArrowRight } from 'lucide-react'
import { api, ErrorNote, Spin, size } from './common.jsx'

export function Library({ connected, active, scroll, setup, open, revision, savedList }) {
  const [page, setPage] = useState(1),
    [rows, setRows] = useState([]),
    [error, setError] = useState(''),
    [busy, wait] = useState(false)
  const [sort, order] = useState('recent')
  const [search, filter] = useState(''),
    [refresh, reload] = useState(0)
  const restoreScroll = React.useRef(true)
  React.useLayoutEffect(() => {
    if (!active) restoreScroll.current = true
    else if (restoreScroll.current && !busy && rows.length) {
      restoreScroll.current = false
      window.scrollTo(0, scroll)
    }
  }, [active, busy, rows, scroll])
  useEffect(() => {
    setRows([])
    if (!connected || !active) return
    let cancelled = false
    wait(true)
    setError('')
    api('library')
      .then((data) => {
        if (!cancelled) setRows(data)
      })
      .catch((e) => {
        if (!cancelled) setError(e.message)
      })
      .finally(() => {
        if (!cancelled) wait(false)
      })
    return () => {
      cancelled = true
    }
  }, [connected, active, refresh, revision])
  const matches = rows.filter((t) =>
    [t.name, t.status.replaceAll('_', ' '), t.hash]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  )
  if (sort !== 'recent')
    matches.sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, undefined, { numeric: true })
        : sort === 'status'
          ? a.status.localeCompare(b.status)
          : b[sort] - a[sort],
    )
  const pages = Math.max(1, Math.ceil(matches.length / 100))
  const current = Math.min(pages, page)
  return (
    <div className="page">
      <div className="between">
        <h1>Real-Debrid library</h1>
        {connected && (
          <button aria-label="Refresh library" onClick={() => reload(refresh + 1)}>
            <RefreshCw />
          </button>
        )}
      </div>
      <div className="wrap">
        <button onClick={savedList}>
          <Bookmark />
          Favorites &amp; history
        </button>
        {!connected && (
          <button className="primary" onClick={setup}>
            Connect Real-Debrid
          </button>
        )}
      </div>
      {connected && (
        <>
          <div className="line wrap">
            <input
              placeholder="Search all transfers…"
              value={search}
              onChange={(e) => {
                filter(e.target.value)
                setPage(1)
              }}
            />
            <select
              aria-label="Sort library"
              value={sort}
              onChange={(e) => {
                order(e.target.value)
                setPage(1)
              }}
            >
              <option value="recent">Library order</option>
              <option value="name">Name A–Z</option>
              <option value="bytes">Largest first</option>
              <option value="progress">Progress ↓</option>
              <option value="status">Status</option>
            </select>
          </div>
          {error && <button onClick={() => reload(refresh + 1)}>Retry library</button>}
          <ErrorNote message={error} />
          {busy ? (
            <Spin />
          ) : (
            matches.slice((current - 1) * 100, current * 100).map((t) => (
              <button key={t.id} className="entry" onClick={() => open(t.id)}>
                <FolderOpen />
                <div>
                  <b>{t.name}</b>
                  <small>
                    {size(t.bytes)} · {t.status.replaceAll('_', ' ')} · {t.progress}%
                  </small>
                </div>
                <ChevronRight />
              </button>
            ))
          )}
          {!busy && !matches.length && !error && (
            <p>{search ? 'No matching transfers.' : 'No transfers yet.'}</p>
          )}
          <div className="between pagination">
            <button disabled={busy || current === 1} onClick={() => setPage(current - 1)}>
              <ArrowLeft />
              Previous
            </button>
            <span>
              Page {current} of {pages} · {matches.length} transfers
            </span>
            <button disabled={busy || current >= pages} onClick={() => setPage(current + 1)}>
              Next
              <ArrowRight />
            </button>
          </div>
        </>
      )}
    </div>
  )
}
