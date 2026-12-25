import React, { useEffect, useEffectEvent, useState } from 'react'
import { LibraryBig, Plus, ChevronDown, Film, Tv, SlidersHorizontal } from 'lucide-react'
import { api, ErrorNote, Spin, Modal } from './common.jsx'

const typeNames = { movie: 'Movies', series: 'Series' }

export function Catalogs({ sources, choose, setup, selection, setSelection }) {
  const catalogs = sources.filter((s) => s.enabled && s.catalogs?.length)
  const source = catalogs.find((s) => s.id === selection.id) || catalogs[0]
  if (!source)
    return (
      <div className="page empty">
        <LibraryBig />
        <h2>Browse catalogs</h2>
        <p>Choose a catalog in Sources to explore movies and series here.</p>
        <button className="primary" onClick={setup}>
          <Plus />
          Add catalog
        </button>
      </div>
    )
  const index = source.id === selection.id ? selection.index : 0
  const list = source.catalogs[index]
  const genre = (selection.id === source.id && selection.genre) || (list.genreRequired ? list.genres[0] : '')
  return (
    <div className="contain catalogs">
      <div className="between">
        <h1>Catalogs</h1>
        <button onClick={setup}>
          <Plus />
          Add catalog
        </button>
      </div>
      <div className="catalog-selectors">
        <label className="sort">
          <LibraryBig />
          <select
            aria-label="Catalog source"
            value={source.id}
            onChange={(e) => setSelection({ id: e.target.value, index: 0 })}
          >
            {catalogs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <ChevronDown />
        </label>
        <label className="sort">
          {list.type === 'movie' ? <Film /> : list.type === 'series' ? <Tv /> : <LibraryBig />}
          <select
            aria-label="Catalog list"
            value={index}
            onChange={(e) => setSelection({ id: source.id, index: Number(e.target.value) })}
          >
            {source.catalogs.map((c, i) => (
              <option key={i} value={i}>
                {c.type === 'mixed' ? c.name : c.name + ' · ' + typeNames[c.type]}
              </option>
            ))}
          </select>
          <ChevronDown />
        </label>
        {list.genres?.length > 0 && (
          <label className="sort">
            <SlidersHorizontal />
            <select
              aria-label="Catalog filter"
              value={genre}
              onChange={(e) => setSelection({ id: source.id, index, genre: e.target.value })}
            >
              {!list.genreRequired && <option value="">Filter list</option>}
              {list.genres.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <ChevronDown />
          </label>
        )}
      </div>
      <TitleGrid
        key={source.id + ':' + index + ':' + genre}
        id={source.id}
        index={index}
        genre={genre}
        choose={choose}
        page={source.id === selection.id ? selection : {}}
        setSelection={setSelection}
        mixed={list.type === 'mixed'}
      />
    </div>
  )
}

function TitleGrid({ id, index, genre, choose, mixed, page, setSelection }) {
  const { titles = [], next = null } = page
  const [skip, setSkip] = useState(page.titles ? null : 0)
  const [busy, setBusy] = useState(skip !== null)
  const [error, setError] = useState('')
  const [resolving, setResolving] = useState(null)
  const [attempt, retry] = useState(0)
  const [lookupError, setLookupError] = useState('')
  const chooseResolved = useEffectEvent(choose)
  useEffect(() => {
    if (!resolving) return
    let active = true
    api('catalog-title', { id, titleId: resolving.id, type: resolving.type })
      .then(({ id }) => {
        if (active) chooseResolved({ ...resolving, id })
      })
      .catch((e) => {
        if (active) setLookupError(e.message)
      })
      .finally(() => {
        if (active) setResolving(null)
      })
    return () => {
      active = false
    }
  }, [resolving, id])
  const append = useEffectEvent(({ items, nextSkip, genre: appliedGenre = genre }) => {
    const key = (item) => item.type + '/' + item.id
    const seen = new Set(titles.map(key))
    const fresh = items.filter((item) => {
      const value = key(item)
      if (seen.has(value)) return false
      seen.add(value)
      return true
    })
    setSelection({
      id,
      index,
      genre: appliedGenre,
      titles: [...titles, ...fresh],
      next: fresh.length ? nextSkip : null,
    })
  })
  useEffect(() => {
    if (skip === null) return
    let active = true
    setBusy(true)
    setError('')
    api('catalog', { id, index, skip, genre })
      .then((result) => {
        if (active) append(result)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
    }
  }, [id, index, skip, genre, attempt])
  return (
    <>
      <div className="titles">
        {titles.map((title) => (
          <button
            className="title-card"
            key={title.type + '/' + title.id}
            disabled={!!resolving}
            onClick={() => (title.id.startsWith('tt') ? choose(title) : setResolving(title))}
          >
            <div className="catalog-poster">
              {(title.poster || title.id.startsWith('tt')) && (
                <img
                  loading="lazy"
                  src={title.poster || 'https://images.metahub.space/poster/small/' + title.id + '/img'}
                  alt=""
                  onError={(e) => (e.target.style.visibility = 'hidden')}
                />
              )}
              {resolving === title && <Spin />}
            </div>
            <strong>{title.name}</strong>
            <small>
              {[
                mixed && (title.type === 'movie' ? 'Movie' : 'Series'),
                title.year,
                title.rating && '★ ' + title.rating,
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </button>
        ))}
      </div>
      <ErrorNote message={error} />
      {error && !busy && <button onClick={() => retry(attempt + 1)}>Retry catalog</button>}
      {busy && (
        <div className="wait">
          <Spin /> Loading titles…
        </div>
      )}
      {!busy && !error && !titles.length && <p>This list has no supported movies or series.</p>}
      {lookupError && (
        <Modal title="Couldn’t open title" close={() => setLookupError('')}>
          <ErrorNote message={lookupError} />
        </Modal>
      )}
      {next !== null && !busy && !error && <button onClick={() => setSkip(next)}>Load more</button>}
    </>
  )
}
