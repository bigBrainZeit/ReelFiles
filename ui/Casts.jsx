import React, { useState } from 'react'
import { Cast, ArrowRight } from 'lucide-react'
import { api, ErrorNote, Modal, Spin } from './common.jsx'
import { Search as TitleSearch, EpisodePicker } from './Search.jsx'

function DmmLinks() {
  return (
    <div className="line wrap">
      <a href="https://debridmediamanager.com/stremio" target="_blank" rel="noreferrer">
        Set up DMM Cast
      </a>
      <a href="https://debridmediamanager.com/stremio/manage" target="_blank" rel="noreferrer">
        Manage casts
      </a>
    </div>
  )
}

export function Casts({ connected, setup, back }) {
  return (
    <div className="page">
      <h1>Cast to Stremio</h1>
      <div className="card">
        <h3>
          <Cast /> DMM Cast
        </h3>
        <p>
          Sign in to Debrid Media Manager with the same Real-Debrid account you use here. Install DMM Cast in
          Stremio once.
        </p>
        <DmmLinks />
        <p>
          Choose one video in a Real-Debrid torrent, select Cast and confirm the movie or episode. Then open
          that title in Stremio and choose the DMM Cast stream marked “Yours”.
        </p>
        <p>
          DMM saves your casts, so you can quit ReelFiles. Remove casts in DMM separately. Direct links
          without a matching torrent can still be watched or downloaded here.
        </p>
      </div>
      {connected ? (
        <button className="primary" onClick={back}>
          Browse files <ArrowRight />
        </button>
      ) : (
        <button className="primary" onClick={setup}>
          Connect Real-Debrid
        </button>
      )}
    </div>
  )
}

export function CastForm({ row, close }) {
  const [id, setId] = useState(row.video || '')
  const [series, pick] = useState(null)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState('')
  const [error, fail] = useState('')
  async function submit() {
    if (sending || sent) return
    setSending(true)
    fail('')
    try {
      const result = await api('cast', { id: row.id, video: id.trim(), confirm: true })
      setSent(result.video)
    } catch (e) {
      fail(e.message)
    } finally {
      setSending(false)
    }
  }
  if (sent)
    return (
      <Modal title="Sent to DMM Cast" close={close}>
        <p className="break">{row.file}</p>
        <code>{sent}</code>
        <p>
          Open the same movie or episode in Stremio and choose the DMM Cast stream marked “Yours”. You can
          close ReelFiles.
        </p>
        <DmmLinks />
        <button className="primary" onClick={close}>
          Done
        </button>
      </Modal>
    )
  return (
    <Modal title="Cast to Stremio" close={close} locked={sending}>
      <p className="break">{row.file}</p>
      {sending ? (
        <p role="status">
          <Spin /> Sending to DMM…
        </p>
      ) : (
        <>
          <p>Confirm the exact title. DMM reads season and episode numbers from the filename.</p>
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

          <label>
            Stremio video ID
            <input
              value={id}
              onChange={(e) => setId(e.target.value)}
              placeholder="movie/tt1234567 or series/tt0903747:1:1"
              required
            />
          </label>
          <p>
            Confirming sends your Real-Debrid token, torrent hash, file ID and title details to
            debridmediamanager.com. DMM stores the cast and may create a temporary transfer and a download
            history entry.
          </p>
          <DmmLinks />
          <ErrorNote message={error} />
          <button className="primary" onClick={submit} disabled={!id.trim()}>
            <Cast />
            Cast via DMM
          </button>
        </>
      )}
    </Modal>
  )
}
