import React, { useState, useRef, useEffect } from 'react'
import {
  Search as SearchIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Film,
  Tv,
  Files,
} from 'lucide-react'
import { api, Spin, ErrorNote, Modal } from './common.jsx'
import { Artwork, EpisodeSummary } from './TitleDetails.jsx'

function nativeId(title) {
  return title.provider === 'TVDB' || !title.tmdbId ? { tvdbId: title.tvdbId } : { tmdbId: title.tmdbId }
}

export function Search({ browse, snapshot = {}, cast = false }) {
  const [type, setType] = useState(snapshot.type || 'movie'),
    [text, setText] = useState(snapshot.text || ''),
    [opened, open] = useState(!!snapshot.opened)
  const [results, setResults] = useState(snapshot.results || null)
  const [busy, setBusy] = useState(false),
    [resolving, setResolving] = useState(null),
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
    function dismiss() {
      serial.current++
      setBusy(false)
      setResolving(null)
      open(false)
    }
    function key(e) {
      if (e.key === 'Escape' && (cast || !document.querySelector('dialog[open]'))) dismiss()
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
      if (!box.current.contains(e.target) && (cast || !e.target.closest('dialog'))) dismiss()
    }
    document.addEventListener('keydown', key)
    document.addEventListener('pointerdown', click)
    return () => {
      serial.current++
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
    setResolving(null)
  }
  async function choose(title) {
    const n = ++serial.current
    setError('')
    setResolving(null)
    if (type !== 'general' && !/^tt\d{5,12}$/.test(title.id)) {
      setResolving(title)
      try {
        const resolved = await api('title', { type, ...nativeId(title) })
        if (n !== serial.current) return
        if (!/^tt\d{5,12}$/.test(resolved?.id) || (resolved.type && resolved.type !== type))
          throw Error('This title has no matching IMDb ID. Try another result or search by IMDb ID.')
        title = { ...title, ...resolved }
      } catch (e) {
        if (n === serial.current) {
          setError(e.message)
          box.current.querySelector('.results').scrollTop = 0
        }
        return
      } finally {
        if (n === serial.current) setResolving(null)
      }
    }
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
          {results?.map((t) => {
            const { tmdbId, tvdbId } = nativeId(t)
            const identifier = t.id || (tmdbId ? 'TMDB ' + tmdbId : tvdbId && 'TVDB ' + tvdbId)
            return (
              <button
                type="button"
                className="pick"
                key={identifier}
                onClick={() => choose(t)}
                disabled={resolving === t}
              >
                <Artwork
                  src={
                    t.poster ||
                    (/^tt\d{5,12}$/.test(t.id) &&
                      'https://images.metahub.space/poster/small/' + t.id + '/img')
                  }
                />
                <span>
                  <b>{t.name}</b>
                  <small>{[t.year, identifier, t.provider].filter(Boolean).join(' · ')}</small>
                  {resolving === t && <small role="status">Finding IMDb match…</small>}
                </span>
                {resolving === t ? <Spin /> : <ArrowRight />}
              </button>
            )
          })}
          {results?.length === 0 && <p>No titles found. Try the IMDb ID.</p>}
        </div>
      )}
    </form>
  )
}

export function EpisodePicker({ series, choose, close, action = 'Find files' }) {
  const [episodes, setEpisodes] = useState(null)
  const [seasons, setSeasons] = useState(series.seasons)
  useEffect(() => {
    if (series.seasons) return
    let active = true
    api('title', { type: 'series', id: series.id })
      .then((t) => {
        if (active) setSeasons(t.seasons)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [series.id, series.seasons])
  const [season, setSeason] = useState(series.season ?? 1),
    [episode, setEpisode] = useState(series.episode ?? 1)
  const validSeason = Number.isInteger(season) && season >= 0 && season <= 9999
  const seasonLabel = (n) => (n === 0 ? 'Specials' : 'Season ' + n)
  const currentLabel = validSeason ? seasonLabel(season) : 'Choose season'
  useEffect(() => {
    if (!validSeason) return
    let active = true
    api('episodes', { id: series.id, season })
      .then((items) => {
        if (active)
          setEpisodes(items.filter((v) => v.season === season).sort((a, b) => a.episode - b.episode))
      })
      .catch(() => {
        if (active) setEpisodes([])
      })
    return () => {
      active = false
    }
  }, [series.id, season])
  function changeSeason(value) {
    if (value === season) return
    setEpisodes(null)
    setSeason(value)
    setEpisode(1)
  }
  function select(number) {
    choose({ ...series, season, episode: number, episodeInfo: episodes?.find((v) => v.episode === number) })
  }
  return (
    <Modal title={series.name} close={close}>
      <form
        className="episode"
        onSubmit={(e) => {
          e.preventDefault()
          select(episode)
        }}
      >
        <div className="wrap season-nav">
          <button
            type="button"
            aria-label="Previous season"
            disabled={!validSeason || season === 0}
            onClick={() => changeSeason(season - 1)}
          >
            <ChevronLeft />
          </button>
          {seasons?.length ? (
            <select aria-label="Choose season" value={season} onChange={(e) => changeSeason(+e.target.value)}>
              {!seasons.includes(season) && <option value={season}>{currentLabel}</option>}
              {seasons.map((s) => (
                <option key={s} value={s}>
                  {seasonLabel(s)}
                </option>
              ))}
            </select>
          ) : (
            <b>{currentLabel}</b>
          )}
          <button
            type="button"
            aria-label="Next season"
            disabled={!validSeason || season === 9999}
            onClick={() => changeSeason(season + 1)}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="line">
          <label>
            Season
            <input
              type="number"
              min="0"
              max="9999"
              required
              value={season}
              onChange={(e) => changeSeason(e.target.value === '' ? '' : +e.target.value)}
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
              onChange={(e) => setEpisode(e.target.value === '' ? '' : +e.target.value)}
            />
          </label>
          <button className="primary">{action}</button>
        </div>
        {validSeason && !episodes && (
          <div className="wait" role="status">
            <Spin /> Loading episodes…
          </div>
        )}
        {episodes?.length === 0 && <p>Episode names unavailable. Enter the season and episode numbers.</p>}
        {episodes?.map((v) => (
          <button
            key={v.episode}
            className="pick episode-pick"
            type="button"
            aria-label={v.episode + '. ' + (v.name || 'Episode ' + v.episode)}
            onClick={() => select(v.episode)}
          >
            <EpisodeSummary episode={v} />
          </button>
        ))}
      </form>
    </Modal>
  )
}
