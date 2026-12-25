import React, { useState } from 'react'
import { Plus, Trash2, Layers3, Radio, ArrowRight } from 'lucide-react'
import { Spin, CopyButton } from './common.jsx'
import { formatter } from './formatter.js'

export function SourceSettings({ state, busy, change, openCatalog }) {
  const [kind, select] = useState('addon')
  function submit(e) {
    e.preventDefault()
    const form = e.target
    const values = Object.fromEntries(new FormData(form))
    change('source', { kind: kind === 'prowlarr' ? 'prowlarr' : 'addon', ...values }, form)
  }
  const prowlarr = kind === 'prowlarr'

  return (
    <>
      {state.sources.length > 0 && <h2>Connected sources</h2>}
      {state.sources.map((s) => (
        <div key={s.id} className="entry wrap">
          <Layers3 />
          <div>
            <b>{s.label}</b>
            <small>
              {s.kind === 'prowlarr'
                ? 'Prowlarr'
                : s.kind === 'catalog'
                  ? 'Catalog'
                  : s.catalogs?.length
                    ? 'Indexer and catalog'
                    : 'Indexer'}
            </small>
            {s.health && (
              <small className={s.health.ok ? 'good' : 'error'}>
                {s.health.ok ? 'Connection verified' : s.health.error} ·{' '}
                {new Date(s.health.at).toLocaleTimeString()}
              </small>
            )}
          </div>
          <button type="button" disabled={busy} onClick={() => change('test-source', { id: s.id })}>
            {s.health?.ok === false ? 'Retry connection' : 'Test connection'}
          </button>
          {s.enabled && s.catalogs?.length > 0 && (
            <button className="text" disabled={busy} onClick={() => openCatalog(s.id)}>
              Browse {s.catalogs.length} {s.catalogs.length === 1 ? 'list' : 'lists'} <ArrowRight />
            </button>
          )}
          <span className="line">
            <label className="check">
              <input
                type="checkbox"
                checked={s.enabled}
                disabled={busy}
                onChange={() => change('toggle', { id: s.id })}
              />
              Enabled
            </label>
            <button
              className="icon"
              aria-label={'Remove ' + s.label}
              disabled={busy}
              onClick={() => {
                if (confirm('Remove ' + s.label + ' and its active casts?')) change('remove', { id: s.id })
              }}
            >
              <Trash2 />
            </button>
          </span>
        </div>
      ))}
      <form className="card" onSubmit={submit}>
        <h3>
          <Radio />
          Custom connection
        </h3>
        <div className="chips">
          {Object.entries({ addon: 'Direct add-on', aio: 'AIOStreams', prowlarr: 'Prowlarr' }).map(
            ([id, name]) => (
              <button key={id} type="button" aria-pressed={kind === id} onClick={() => select(id)}>
                {name}
              </button>
            ),
          )}
        </div>
        {kind === 'addon' && (
          <>
            <p>
              For a{' '}
              <a href="https://torrentio.strem.fun/configure" target="_blank" rel="noreferrer">
                custom Torrentio setup
              </a>{' '}
              or another Stremio indexer or catalog, paste its HTTPS or stremio:// install link below.
            </p>
          </>
        )}
        {prowlarr && (
          <p>
            Enter your Prowlarr server URL and API key. Choose All files in the search bar for non-movie
            searches.
          </p>
        )}
        {kind === 'aio' && (
          <>
            <p>
              Paste your configured AIOStreams manifest URL. Existing filters still apply. For broader
              searches, use a separate profile.
            </p>
            <details>
              <summary>Show more track data from AIOStreams</summary>
              <p>
                Optional · Append these lines to the custom description in a separate AIOStreams profile. They
                expose known tracks, video and audio formats, bitrate, duration, the torrent hash and reported
                service cache status when available. Leave your Nuvio profile as it is.
              </p>
              <pre>{formatter}</pre>
              <CopyButton text={formatter} label="Copy formatter lines" />
            </details>
          </>
        )}
        <div key={kind} className="formgrid">
          <label>
            {prowlarr ? 'Server URL' : 'Manifest URL'}
            <input
              type={prowlarr ? 'url' : 'password'}
              autoComplete="off"
              name="address"
              placeholder={prowlarr ? 'http://127.0.0.1:9696' : 'https://…/manifest.json'}
              required
            />
          </label>
          {prowlarr && (
            <label>
              API key
              <input name="key" type="password" autoComplete="off" required />
            </label>
          )}
          <label>
            Display name
            <input name="label" placeholder="Optional" maxLength={60} />
          </label>
        </div>
        <button className="primary" disabled={busy}>
          {busy ? <Spin /> : <Plus />}Add source
        </button>
      </form>
    </>
  )
}
