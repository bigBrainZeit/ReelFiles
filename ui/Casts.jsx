import React, { useState } from 'react'
import { Cast, ArrowRight, Monitor, RefreshCw } from 'lucide-react'
import { ErrorNote, CopyButton, Modal } from './common.jsx'
import { Search as TitleSearch, EpisodePicker } from './Search.jsx'

export function Casts({ state, busy, change, back, saving, error }) {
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
