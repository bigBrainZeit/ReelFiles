import React, { useState } from 'react'
import { Bookmark, History, Trash2, ArrowRight } from 'lucide-react'
import { Modal, CopyButton } from './common.jsx'

const storageKey = 'reelfiles.saved.v1'
const positions = 'reelfiles.positions'

export function readPositions() {
  try {
    return JSON.parse(localStorage.getItem(positions)) || {}
  } catch {
    return {}
  }
}

export function savePosition(key, seconds) {
  try {
    const current = readPositions()
    delete current[key]
    if (seconds > 0) current[key] = seconds
    localStorage.setItem(positions, JSON.stringify(Object.fromEntries(Object.entries(current).slice(-100))))
  } catch {}
}

const initial = { favorites: [], history: [], recording: true }
function load() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey))
    if (Array.isArray(data?.favorites) && Array.isArray(data.history)) return data
  } catch {}
  return initial
}

export function bookmark(title = {}, row) {
  const { type, id, name, season, episode, year } = title
  const search = row?.transferId ? undefined : { type, id, name, season, episode, year }
  const file = row && {
    file: row.file,
    source: row.source,
    sourceRef: row.sourceRef,
    fileIdx: row.fileIdx,
    hash: row.hash,
    transferId: row.transferId,
    fileId: row.fileId,
  }
  const key = JSON.stringify(
    row?.transferId
      ? ['rd', row.transferId, row.fileId]
      : [
          type,
          id || name,
          season,
          episode,
          row?.sourceRef || row?.source,
          row?.file,
          row?.hash,
          ...(row ? [row.fileIdx] : []),
        ],
  )
  return { key, search, file }
}

export function useSaved(fail) {
  const [data, set] = useState(load)
  function change(patch) {
    const next = { ...data, ...patch }
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      set(next)
    } catch {
      fail('Could not save on this device. Check app storage or remove older favorites.')
    }
  }
  function record(t) {
    if (!data.recording) return
    const item = bookmark(t)
    change({ history: [item, ...data.history.filter((x) => x.key !== item.key)].slice(0, 50) })
  }
  const has = (item) => data.favorites.some((x) => x.key === item.key)
  function toggle(item) {
    change({
      favorites: has(item) ? data.favorites.filter((x) => x.key !== item.key) : [item, ...data.favorites],
    })
  }
  function clearHistory() {
    if (!confirm('Clear your search history and playback positions on this device?')) return
    try {
      localStorage.removeItem(positions)
      change({ history: [] })
    } catch {
      fail('Could not clear playback positions. Check storage on this device.')
    }
  }
  return { ...data, change, record, has, toggle, clearHistory }
}

export function StarButton({ saved, item }) {
  const active = saved.has(item)
  return (
    <button aria-pressed={active} onClick={() => saved.toggle(item)} className={active ? 'favorited' : ''}>
      <Bookmark />
      {active ? 'Favorited' : 'Favorite'}
    </button>
  )
}

export function Saved({ saved, close, reopen }) {
  const [tab, set] = useState(saved.favorites.length ? 'favorites' : 'history')
  const history = tab === 'history'
  return (
    <Modal title="Favorites & history" close={close}>
      <div className="chips">
        <button aria-pressed={!history} onClick={() => set('favorites')}>
          <Bookmark /> Favorites · {saved.favorites.length}
        </button>
        <button aria-pressed={history} onClick={() => set('history')}>
          <History /> History · {saved.history.length}
        </button>
      </div>
      {history ? (
        <div className="between wrap">
          <label className="check">
            <input
              type="checkbox"
              checked={saved.recording}
              onChange={() => saved.change({ recording: !saved.recording })}
            />
            Save last 50 searches and up to 100 playback positions on this device
          </label>
          <button
            className="text"
            disabled={!saved.history.length && !Object.keys(readPositions()).length}
            onClick={saved.clearHistory}
          >
            Clear history
          </button>
        </div>
      ) : (
        <p>Reopen a transfer or repeat a search to get fresh links. Favorites stay on this device.</p>
      )}
      {!saved[tab].length && (
        <p>{history ? 'No recent searches.' : 'Use Favorite on a search or in file details.'}</p>
      )}
      {saved[tab].map((item) => {
        const t = item.search
        const title =
          t &&
          [t.name, t.type === 'series' ? 'S' + t.season + ' E' + t.episode : t.year]
            .filter(Boolean)
            .join(' · ')
        return (
          <div key={item.key} className="entry saved-entry">
            <div>
              <button className="text" onClick={() => reopen(item)}>
                {item.file?.file || title}
                <ArrowRight />
              </button>
              <small>
                {[
                  item.file?.source,
                  item.file?.fileIdx != null && 'File index ' + item.file.fileIdx,
                  title && item.file ? title : t?.type,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              {item.file?.hash && (
                <CopyButton text={'magnet:?xt=urn:btih:' + item.file.hash} label="Copy magnet" />
              )}
            </div>
            <button
              className="icon"
              aria-label={history ? 'Remove from history' : 'Remove favorite'}
              onClick={() => saved.change({ [tab]: saved[tab].filter((x) => x.key !== item.key) })}
            >
              <Trash2 />
            </button>
          </div>
        )
      })}
    </Modal>
  )
}
