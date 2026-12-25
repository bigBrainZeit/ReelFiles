import React, { useEffect, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Modal, CopyButton, lang } from './common.jsx'
import { DownloadButton } from './Downloads.jsx'
import { readPositions, savePosition } from './Saved.jsx'

export function ExternalPlayers({ row, act }) {
  return ['vlc', 'mpv'].map((name) => (
    <button key={name} onClick={() => act(name, row)}>
      <ExternalLink />
      {name === 'vlc' ? 'VLC' : name}
    </button>
  ))
}

export function Watch({ item, close, act, desktop, remember }) {
  const ref = useRef()
  const [failed, setFailed] = useState(false)
  const [loaded, ready] = useState(false)
  const [audio, setAudio] = useState([])
  const [subs, setSubs] = useState([])
  const [subtitle, select] = useState(-1)
  const [sound, choose] = useState(0)
  useEffect(() => {
    const video = ref.current
    const embedded = new Map()
    const seen = new Set()
    const key = remember && item.positionKey
    let last = 0
    function position() {
      if (!key || !video.duration) return
      const seconds = Math.floor(video.currentTime)
      if (seconds > 0) savePosition(key, video.ended || seconds >= video.duration - 3 ? 0 : seconds)
    }
    function resume() {
      const value = key && readPositions()[key]
      if (value > 0 && value < video.duration - 3) video.currentTime = value
      ready(true)
      tracks()
    }
    function tracks() {
      const audio = Array.from(video.audioTracks || [])
      const subtitles = Array.from(video.textTracks)
      setAudio(audio)
      setSubs(subtitles)
      choose(
        Math.max(
          0,
          audio.findIndex((t) => t.enabled),
        ),
      )
      select(subtitles.findIndex((t) => t.mode === 'showing'))
    }
    for (const list of [video.audioTracks, video.textTracks]) {
      list?.addEventListener('addtrack', tracks)
      list?.addEventListener('change', tracks)
    }
    video.onloadedmetadata = resume
    video.ontimeupdate = () => {
      if (Math.abs(video.currentTime - last) > 5) {
        last = video.currentTime
        position()
      }
    }
    video.onended = position
    // Each viewing needs its own range stream to deliver embedded cues, even on a quick reopen.
    const session = '?playback=' + crypto.randomUUID()
    const start = () => {
      if (!video.hasAttribute('src')) video.src = item.url + session
    }
    let events
    if (/\.(mkv|webm)$/i.test(item.file) || /matroska|webm/i.test(item.container)) {
      events = new EventSource(item.url + '/captions' + session)
      events.onopen = start
      events.onerror = () => {
        events.close()
        start()
      }
      events.onmessage = (e) => {
        const msg = JSON.parse(e.data)
        if (msg.tracks) {
          for (const t of msg.tracks) {
            if (embedded.has(t.number)) continue
            const track = video.addTextTrack('subtitles', t.name || lang(t.language), t.language)
            track.mode = 'hidden'
            embedded.set(t.number, track)
          }
          tracks()
        } else {
          const track = embedded.get(msg.number)
          if (!track || seen.has(e.data) || seen.size >= 50000) return
          seen.add(e.data)
          track.addCue(new VTTCue(msg.time / 1000, (msg.time + msg.duration) / 1000, msg.text))
        }
      }
    } else start()
    return () => {
      events?.close()
      position()
      for (const list of [video.audioTracks, video.textTracks]) {
        list?.removeEventListener('addtrack', tracks)
        list?.removeEventListener('change', tracks)
      }
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [item, remember])
  const label = (track, i) => track.label || track.language || 'Track ' + (i + 1)
  return (
    <Modal title="Watch" close={close} wide>
      <video ref={ref} autoPlay controls onError={() => setFailed(true)} />
      <p className="break">{item.file}</p>
      <div className="line wrap">
        <label>
          Subtitles
          <select
            aria-label="Subtitles"
            value={subtitle}
            onChange={(e) => {
              const index = Number(e.target.value)
              subs.forEach((t, i) => {
                t.mode = i === index ? 'showing' : 'hidden'
              })
              select(index)
            }}
          >
            <option value="-1">Off</option>
            {subs.map((t, i) => (
              <option key={i} value={i}>
                {label(t, i)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Audio
          <select
            aria-label="Audio"
            value={sound}
            disabled={audio.length < 2}
            onChange={(e) => {
              const index = Number(e.target.value)
              audio.forEach((t, i) => {
                t.enabled = i === index
              })
              choose(index)
            }}
          >
            {!audio.length && <option value="0">Player default</option>}
            {audio.map((t, i) => (
              <option key={i} value={i}>
                {label(t, i)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {(failed || (loaded && (subs.length < item.subs.length || audio.length < item.audio.length))) && (
        <p className="notice">
          {failed ? 'This stream could not play.' : 'Some tracks are unavailable in this player.'} Try VLC or
          mpv for additional codecs and tracks.
        </p>
      )}
      <div className="line wrap">
        {desktop && <ExternalPlayers row={item} act={act} />}
        <CopyButton text={location.origin + item.url} />
        <DownloadButton rows={[item]} />
      </div>
    </Modal>
  )
}
