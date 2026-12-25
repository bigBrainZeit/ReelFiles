import React, { useState } from 'react'
import { Plus, Check, Layers3, ArrowRight, LayoutGrid, Search } from 'lucide-react'
import { Spin } from './common.jsx'

export function QuickAdd({ attempts, state, initialGroup, openCatalog, adding, busy, change }) {
  const [group, setGroup] = useState(initialGroup)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const matches = state.quickAdd.filter((p) =>
    (p.name + ' ' + p.description).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const inGroup = (name) => matches.filter((p) => name === 'All' || p.group === name || p.group === 'Both')
  const results = inGroup(group)
  const visible = expanded ? results : results.slice(0, 8)
  return (
    <>
      <h2>Quick Add</h2>
      <p>
        Indexers find files. Catalogs let you explore titles. ReelFiles keeps your Real-Debrid key separate
        from these add-ons.
      </p>
      <div className="preset-tools">
        <div className="chips">
          {['All', 'Indexers', 'Catalogs'].map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={name === group}
              onClick={() => {
                setGroup(name)
                setExpanded(false)
              }}
            >
              {name} · {inGroup(name).length}
            </button>
          ))}
        </div>
        <label className="quick">
          <Search />
          <input
            type="search"
            aria-label="Filter extensions"
            placeholder="Find an extension…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setExpanded(false)
            }}
          />
        </label>
      </div>
      <div className="presets">
        {visible.map((p) => {
          const source = state.sources.find((s) => s.id === p.sourceId)
          const browse = source?.enabled && source.catalogs?.length > 0
          const label = !source
            ? attempts[p.name]
              ? 'Retry'
              : 'Add'
            : !source.enabled
              ? 'Enable'
              : browse
                ? 'Browse'
                : 'Added'
          return (
            <button
              type="button"
              className="preset"
              key={p.name}
              aria-label={label + ' ' + p.name}
              disabled={busy || (source?.enabled && !browse)}
              onClick={() =>
                browse
                  ? openCatalog(source.id)
                  : source
                    ? change('toggle', { id: source.id })
                    : change('source', { preset: p.name })
              }
            >
              <span>
                <b>{p.name}</b>
                <small>{p.description}</small>
                <small className="preset-type">
                  {p.group === 'Indexers' ? <Layers3 /> : <LayoutGrid />}
                  {p.group === 'Both'
                    ? 'Indexer and catalog'
                    : p.group === 'Indexers'
                      ? 'Indexer'
                      : 'Catalog'}
                </small>
              </span>
              {!source && attempts[p.name] && <small className="error">{attempts[p.name]}</small>}
              <span className="good">
                {adding === p.name ? (
                  <Spin />
                ) : browse ? (
                  <ArrowRight />
                ) : source?.enabled ? (
                  <Check />
                ) : (
                  <Plus />
                )}
                {label}
              </span>
            </button>
          )
        })}
      </div>
      {!results.length && (
        <p>No matching extensions. Try another name or paste a manifest under Custom connection.</p>
      )}
      {results.length > 8 && (
        <button className="show-presets" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded
            ? 'Show fewer'
            : 'Show all ' + results.length + ' ' + (group === 'All' ? 'extensions' : group.toLowerCase())}
        </button>
      )}
    </>
  )
}
