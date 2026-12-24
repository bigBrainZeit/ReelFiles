import React, { useState, useRef, useEffect } from 'react'
import { Search as SearchIcon, ChevronDown, ArrowRight, Film, Tv, Files } from 'lucide-react'
import { api, Spin, ErrorNote, Modal } from './common.jsx'

export function Search({ browse, snapshot = {}, cast = false }) {
  const [type, setType] = useState(snapshot.type || 'movie'),
    [text, setText] = useState(snapshot.text || ''),
    [opened, open] = useState(!!snapshot.opened)
  const [results, setResults] = useState(snapshot.results || null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const field = useRef(),
    box = useRef(),
    serial = useRef(0)
  React.useLayoutEffect(() => {
    Object.assign(snapshot, { text, type, results, opened })
    const list = box.current.querySelector('.results')
    if (list) list.scrollTop = snapshot.scroll || 0
  }, [text, type, results, opened])
  useEffect(() => {
    function key(e) {
      if (e.key === 'Escape' && (cast || !document.querySelector('dialog[open]'))) open(false)
      if (
        e.key === '/' &&
        !cast &&
        !document.querySelector('dialog[open]') &&
        !['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)
      ) {
        e.preventDefault()
        field.current.focus()
      }
    }
    function click(e) {
      if (!box.current.contains(e.target) && !e.target.closest('dialog')) open(false)
    }
    document.addEventListener('keydown', key)
    document.addEventListener('pointerdown', click)
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('pointerdown', click)
    }
  }, [])
  function reset() {
    snapshot.scroll = 0
    serial.current++
    setError('')
    setResults(null)
    setBusy(false)
  }
  function choose(title) {
    if (cast || type === 'general') open(false)
    field.current.blur()
    browse(title)
  }
  async function find(e) {
    e.preventDefault()
    if (!text.trim()) return
    if (type === 'general') return choose({ type, name: text.trim() })
    reset()
    open(true)
    setBusy(true)
    const n = serial.current
    try {
      const data = await api('titles', { type, query: text })
      if (n === serial.current) setResults(data)
    } catch (e) {
      if (n === serial.current) setError(e.message)
    } finally {
      if (n === serial.current) setBusy(false)
    }
  }
  return (
    <form className="search" onSubmit={find} ref={box} onFocus={() => open(true)}>
      <SearchIcon />
      <input
        ref={field}
        aria-label="Search"
        value={text}
        onChange={(e) => {
          reset()
          open(true)
          setText(e.target.value)
        }}
        placeholder={type === 'general' ? 'Search Prowlarr…' : 'Search by title or IMDb ID…'}
      />
      <div className="type">
        <select
          aria-label="Search type"
          value={type}
          onChange={(e) => {
            reset()
            setType(e.target.value)
            field.current.focus()
          }}
        >
          <option value="movie">Movies</option>
          <option value="series">Series</option>
          {!cast && <option value="general">All files</option>}
        </select>
        <ChevronDown />
      </div>
      {text ? (
        <button aria-label="Submit search" className="icon">
          <ArrowRight />
        </button>
      ) : (
        <kbd>/</kbd>
      )}
      {opened && (
        <div
          className="results"
          onScroll={(e) => {
            snapshot.scroll = e.currentTarget.scrollTop
          }}
        >
          {busy && (
            <div className="wait">
              <Spin /> Searching…
            </div>
          )}
          <ErrorNote message={error} />
          {!busy && !results && !error && (
            <div className="hint">
              {type === 'general' ? <Files /> : type === 'series' ? <Tv /> : <Film />}
              {type === 'general'
                ? 'Search all categories on Prowlarr.'
                : 'Enter a ' + (type === 'movie' ? 'movie' : 'series') + ' title or IMDb ID and press Enter.'}
            </div>
          )}
          {results?.map((t) => (
            <button type="button" className="pick" key={t.id} onClick={() => choose(t)}>
              <img src={'https://images.metahub.space/poster/small/' + t.id + '/img'} alt="" loading="lazy" />
              <div>
                <b>{t.name}</b>
                <small>
                  {t.year} · {t.id}
                </small>
              </div>
              <ArrowRight />
            </button>
          ))}
          {results?.length === 0 && <p>No titles found. Try the IMDb ID.</p>}
        </div>
      )}
    </form>
  )
}

export function EpisodePicker({ series, choose, close, action = 'Find files' }) {
  const [episodes, setEpisodes] = useState(null)
  const [season, setSeason] = useState(series.season ?? 1),
    [episode, setEpisode] = useState(series.episode ?? 1)
  useEffect(() => {
    let active = true
    api('episodes', { id: series.id })
      .then((items) => {
        if (active) setEpisodes(items)
      })
      .catch(() => {
        if (active) setEpisodes([])
      })
    return () => {
      active = false
    }
  }, [series.id])
  const offered = (episodes || []).filter((v) => v.season === season)
  return (
    <Modal title={series.name} close={close}>
      <form
        className="episode"
        onSubmit={(e) => {
          e.preventDefault()
          choose({ ...series, season, episode })
        }}
      >
        {!episodes ? (
          <Spin />
        ) : (
          !episodes.length && <p>Episode names unavailable. Enter the season and episode numbers.</p>
        )}
        <div className="line">
          <label>
            Season
            <input
              type="number"
              min="0"
              max="9999"
              required
              value={season}
              onChange={(e) => {
                setSeason(+e.target.value)
                setEpisode(1)
              }}
            />
          </label>
          <label>
            Episode
            <input
              type="number"
              min="1"
              max="99999"
              required
              value={episode}
              onChange={(e) => setEpisode(+e.target.value)}
            />
          </label>
          <button className="primary">{action}</button>
        </div>
        {offered
          .sort((a, b) => a.episode - b.episode)
          .map((v) => (
            <button
              key={v.episode}
              className="pick"
              type="button"
              onClick={() => choose({ ...series, season, episode: v.episode })}
            >
              {v.episode}. {v.name}
            </button>
          ))}
      </form>
    </Modal>
  )
}
