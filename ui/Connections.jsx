import React, { useState } from 'react'
import {
  Cloud,
  Cast,
  Plus,
  Trash2,
  Check,
  Layers3,
  Radio,
  ArrowRight,
  Monitor,
  RefreshCw,
  LayoutGrid,
  Search,
} from 'lucide-react'
import { api, ErrorNote, Spin, CopyButton, Modal } from './common.jsx'
import { Search as TitleSearch, EpisodePicker } from './Search.jsx'
import { formatter } from './formatter.js'
import { MetadataSettings } from './MetadataSettings.jsx'

function QuickAdd({ attempts, state, initialGroup, openCatalog, adding, busy, change }) {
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

function SavedInspections() {
  const [stats, show] = useState()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  async function load(clear = false) {
    if (
      clear &&
      !confirm(
        'Clear all saved inspections on this device? Current results stay visible. A new search may inspect playable files again if auto-inspect is on.',
      )
    )
      return
    wait(true)
    fail('')
    try {
      show(await api('inspections', { clear }))
    } catch (e) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <details
      className="card checker"
      onToggle={(e) => {
        if (e.currentTarget.open) load()
      }}
    >
      <summary>Saved file inspections</summary>
      <p>
        ReelFiles reuses matching MediaInfo results on this device, even when Remember connections is off.
        Choose Reinspect tracks on a file to refresh it.
      </p>
      <ErrorNote message={error} />
      {stats?.available === false ? (
        <p className="notice">
          Local storage is unavailable. Inspections still work for the current results.
        </p>
      ) : (
        <div className="between wrap">
          <span>
            {busy ? (
              <Spin />
            ) : (
              stats && stats.count + (stats.count === 1 ? ' saved inspection' : ' saved inspections')
            )}
          </span>
          <button disabled={busy || !stats?.count} onClick={() => load(true)}>
            <Trash2 /> Clear saved inspections
          </button>
        </div>
      )}
    </details>
  )
}

export function Connections({ state, setState, back, casts = false, initialGroup, openCatalog }) {
  const [attempts, setAttempts] = useState({})
  const [adding, setAdding] = useState('')
  const [kind, select] = useState('addon'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function change(route, body = {}, form) {
    setAdding(body.preset || '')
    setBusy(true)
    setError('')
    try {
      setState(await api(route, body))
      form?.reset()
      if (body.preset) setAttempts({ ...attempts, [body.preset]: null })
      return true
    } catch (e) {
      if (body.preset) setAttempts({ ...attempts, [body.preset]: e.message })
      else setError(e.message)
    } finally {
      setBusy(false)
      setAdding('')
    }
  }
  function submit(e) {
    e.preventDefault()
    const form = e.target
    const values = Object.fromEntries(new FormData(form))
    if (values.token) change('account', values, form)
    else change('source', { kind: kind === 'prowlarr' ? 'prowlarr' : 'addon', ...values }, form)
  }
  const saving = (
    <div className="saving">
      <label className="check">
        <input
          type="checkbox"
          checked={state.remember}
          disabled={busy || state.settingsLocked}
          onChange={() => change('remember', { enabled: !state.remember })}
        />
        Remember connections on this computer
      </label>
      <p>
        {state.settingsWarning ||
          (state.protectedSettings
            ? state.remember
              ? 'Connections are encrypted with OS storage. Uncheck to remove the saved copy.'
              : 'Remember encrypts keys and URLs with OS storage. Otherwise they last until you quit.'
            : state.remember
              ? 'Browser server connections are unencrypted. Uncheck to remove the saved copy.'
              : 'Use the desktop app for encrypted storage. This browser server saves keys and URLs unencrypted on this computer.')}
      </p>
    </div>
  )
  if (casts)
    return (
      <div className="page">
        <h1>Stremio Cast</h1>
        <div className="card">
          <h3>
            <Cast />
            ReelFiles Cast
          </h3>
          <p>
            Copy this private manifest URL into Stremio’s add-on search and install it. Cast a file here, then
            open the same movie or episode in Stremio and select ReelFiles Cast.
          </p>
          <div className="line">
            <code>{new URL(state.manifest).origin}/cast/••••/manifest.json</code>
            <CopyButton text={state.manifest} />
          </div>
          <p>
            {state.manifest.startsWith('http:')
              ? 'This URL works on the same computer. Another device needs a reachable HTTPS endpoint configured with CAST_ORIGIN.'
              : 'This URL requires an HTTPS proxy serving only the /cast/ path.'}{' '}
            Anyone with this URL can access your casts. Keep ReelFiles running.
          </p>
          <button
            className="text"
            disabled={busy}
            onClick={() => {
              if (confirm('Clear your casts and invalidate the current add-on URL?')) change('rotate')
            }}
          >
            <RefreshCw />
            Replace private URL
          </button>
        </div>
        {saving}
        <ErrorNote message={error} />
        <h2>Active casts</h2>
        {!state.casts.length && <p>No files cast yet. Open a playable file and choose Cast.</p>}
        {state.casts.map((c) => (
          <div className="entry" key={c.video}>
            <Monitor />
            <div>
              <b>{c.file}</b>
              <small>{c.video}</small>
            </div>
            <button disabled={busy} onClick={() => change('uncast', c)}>
              Remove
            </button>
          </div>
        ))}
        <button className="primary" onClick={back}>
          Browse files <ArrowRight />
        </button>
      </div>
    )
  const prowlarr = kind === 'prowlarr'
  return (
    <div className="page">
      <div className="between">
        <h1>Sources</h1>
        <button className="primary" onClick={back}>
          Browse files <ArrowRight />
        </button>
      </div>
      <div className="card">
        <h3>
          <Cloud />
          Real-Debrid
        </h3>
        {state.connected ? (
          <div className="between">
            <span className="good">
              <Check />
              Connected
            </span>
            <button disabled={busy} onClick={() => change('account', { token: '' })}>
              Disconnect
            </button>
          </div>
        ) : (
          <>
            <p>
              Connect with your{' '}
              <a href="https://real-debrid.com/apitoken" target="_blank" rel="noreferrer">
                personal API token
              </a>{' '}
              to add torrents, browse transfers and unlock selected files.
            </p>
            <form className="line" onSubmit={submit}>
              <input
                type="password"
                autoComplete="off"
                name="token"
                aria-label="Real-Debrid API token"
                placeholder="Real-Debrid API token"
                required
              />
              <button disabled={busy}>Connect</button>
            </form>
          </>
        )}
      </div>
      <details className="card checker">
        <summary>
          Real-Debrid cache checks · {state.checker ? 'StremThru connected' : 'Optional StremThru setup'}
        </summary>
        <p>
          Source reports and library matches work without StremThru. For an extra check, use a trusted
          StremThru server with the Real-Debrid store configured for your proxy user. Choose a one-time check
          or enable automatic checks for this session above the results. Both send torrent hashes to that
          server. Use your proxy login and keep your Real-Debrid key separate.
        </p>
        {state.checker ? (
          <button disabled={busy} onClick={() => change('checker', { remove: true })}>
            Disconnect StremThru
          </button>
        ) : (
          <form
            className="wrap"
            onSubmit={(e) => {
              e.preventDefault()
              change('checker', Object.fromEntries(new FormData(e.target)), e.target)
            }}
          >
            <input
              required
              name="address"
              type="url"
              aria-label="StremThru server"
              placeholder="https://your-stremthru-server"
            />
            <input
              required
              name="username"
              aria-label="Proxy username"
              placeholder="Proxy username"
              autoComplete="off"
            />
            <input
              required
              name="password"
              aria-label="Proxy password"
              type="password"
              placeholder="Proxy password"
              autoComplete="off"
            />
            <button disabled={busy}>Connect StremThru</button>
          </form>
        )}
      </details>
      <MetadataSettings {...{ state, busy, change }} />
      <SavedInspections />
      <QuickAdd {...{ attempts, state, initialGroup, openCatalog, adding, busy, change }} />
      {error && (
        <Modal title="Couldn’t update sources" close={() => setError('')}>
          <ErrorNote message={error} />
        </Modal>
      )}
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
              <button
                key={id}
                type="button"
                aria-pressed={kind === id}
                onClick={() => {
                  select(id)
                  setError('')
                }}
              >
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
      {saving}
    </div>
  )
}

export function CastForm({ row, close, submit }) {
  const [id, setId] = useState(row.video || '')
  const [series, pick] = useState(null)
  return (
    <Modal title="Cast to Stremio" close={close}>
      <p>{row.file}</p>
      <p>Confirm the exact title and episode. Search to change the destination.</p>
      <TitleSearch cast browse={(t) => (t.type === 'series' ? pick(t) : setId('movie/' + t.id))} />
      {series && (
        <EpisodePicker
          series={series}
          action="Use episode"
          close={() => pick(null)}
          choose={(t) => {
            setId('series/' + t.id + ':' + t.season + ':' + t.episode)
            pick(null)
          }}
        />
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit(id.trim())
        }}
      >
        <label>
          Stremio video ID
          <input value={id} onChange={(e) => setId(e.target.value)} placeholder="movie/tt1234567" required />
        </label>
        <p>
          Use movie/tt1234567 or series/tt0903747:1:1. This replaces any previous cast for the same video.
        </p>
        <button className="primary" disabled={!id.trim()}>
          <Cast />
          Cast file
        </button>
      </form>
    </Modal>
  )
}
