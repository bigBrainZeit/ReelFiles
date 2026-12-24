import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Info, Play } from 'lucide-react'
import { Modal, Spin } from './common.jsx'
import './titles.css'

export function Artwork({ src }) {
  if (
    !/^https:\/\/(?:(?:images|episodes|live)\.metahub\.space|image\.tmdb\.org|artworks\.thetvdb\.com)\//.test(
      src,
    )
  )
    return null
  return (
    <img
      key={src}
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={(e) => {
        e.currentTarget.hidden = true
      }}
    />
  )
}

function facts(item) {
  return [
    item.released || item.year,
    item.runtime || (item.runtimeMinutes && item.runtimeMinutes + ' min'),
    item.rating && '★ ' + item.rating + '/10' + (item.ratingSource ? ' ' + item.ratingSource : ''),
    item.provider,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function EpisodeSummary({ episode, selected = false }) {
  const label = selected ? 'S' + episode.season + ' E' + episode.episode + ' · ' : episode.episode + '. '
  const info = facts(episode)
  return (
    <span className="episode-summary">
      <Artwork src={episode.thumbnail} />
      <span>
        <b>
          {label}
          {episode.name || 'Episode ' + episode.episode}
        </b>
        {info && <small>{info}</small>}
        {episode.description && <span className="episode-description">{episode.description}</span>}
      </span>
    </span>
  )
}

function TitleLinks({ title }) {
  const { id, tmdbId, tvdbId, type, trailer } = title
  const numeric = /^[1-9]\d{0,11}$/
  return (
    <div className="wrap">
      {/^[\w-]{11}$/.test(trailer) && (
        <a
          className="button"
          href={'https://www.youtube.com/watch?v=' + trailer}
          target="_blank"
          rel="noreferrer"
        >
          <Play /> Watch trailer
        </a>
      )}
      {/^tt\d{5,12}$/.test(id) && (
        <a href={'https://www.imdb.com/title/' + id + '/'} target="_blank" rel="noreferrer">
          IMDb {id}
        </a>
      )}
      {numeric.test(tmdbId) && (
        <a
          href={'https://www.themoviedb.org/' + (type === 'series' ? 'tv/' : 'movie/') + tmdbId}
          target="_blank"
          rel="noreferrer"
        >
          TMDB {tmdbId}
        </a>
      )}
      {numeric.test(tvdbId) && (
        <a
          href={'https://thetvdb.com/dereferrer/' + (type === 'series' ? 'series/' : 'movie/') + tvdbId}
          target="_blank"
          rel="noreferrer"
        >
          TVDB {tvdbId}
        </a>
      )}
    </div>
  )
}

export function TitleDetails({ title }) {
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [title.id, title.season, title.episode])
  const aliases = title.aliases?.filter((name) => name !== title.name && name !== title.originalName)
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Info /> Title details
      </button>
      {open &&
        createPortal(
          <Modal title="Title details" close={() => setOpen(false)}>
            <div className="title-details">
              <div>
                <h3>{title.name}</h3>
                <small>{facts(title)}</small>
              </div>
              {title.loadingMetadata && (
                <div className="hint" role="status">
                  <Spin /> Loading title details…
                </div>
              )}
              {title.metadataWarning && (
                <p className="notice" role="status">
                  {title.metadataWarning}
                </p>
              )}
              {title.episodeInfo && <EpisodeSummary episode={title.episodeInfo} selected />}
              {title.description && <p>{title.description}</p>}
              {title.director && (
                <div>
                  <h4>Director</h4>
                  {title.director}
                </div>
              )}
              {!!title.cast?.length && (
                <div>
                  <h4>Cast</h4>
                  {title.cast.join(', ')}
                </div>
              )}
              {title.originalName && title.originalName !== title.name && (
                <div>
                  <h4>Original title</h4>
                  {title.originalName}
                </div>
              )}
              {!!aliases?.length && (
                <details>
                  <summary>Other titles ({aliases.length})</summary>
                  <p>{aliases.join(' · ')}</p>
                </details>
              )}
              <TitleLinks title={title} />
            </div>
          </Modal>,
          document.body,
        )}
    </>
  )
}
