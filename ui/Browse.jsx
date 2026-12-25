import React from 'react'
import {
  ArrowLeft,
  ListVideo,
  Bookmark,
  Compass,
  LayoutGrid,
  LibraryBig,
  Cast,
  Layers3,
  Cloud,
  ArrowRight,
  Star,
  Files as FilesIcon,
  Check,
  Plus,
} from 'lucide-react'
import { Updates } from './Updates.jsx'
import { StarButton, bookmark } from './Saved.jsx'
import { TitleDetails } from './TitleDetails.jsx'

export function Header({ page, go, search, state, nav }) {
  return (
    <header className="top">
      <div className="contain nav">
        <div className="travel">
          <button
            className="icon"
            title="Back"
            aria-label="Back"
            disabled={!nav.back}
            onClick={() => history.back()}
          >
            <ArrowLeft />
          </button>
          <button
            className="icon"
            title="Forward"
            aria-label="Forward"
            disabled={!nav.forward}
            onClick={() => history.forward()}
          >
            <ArrowRight />
          </button>
        </div>
        <button className="brand" title="Home" onClick={() => go('Home')}>
          <svg viewBox="0 0 34 34" width="36" height="36" aria-hidden="true">
            <path fill="currentColor" d="M4 5q0-4 4-2l22 12q4 2 0 4L8 31q-4 2-4-2v-8l7-4-7-4z" />
            <path fill="#0b1014" d="M12 10l13 7-13 7 6-7z" />
          </svg>
          ReelFiles
        </button>
        <nav>
          {[
            ['Browse', Compass],
            ['Catalogs', LayoutGrid],
            ['Library', LibraryBig],
            ['Casts', Cast],
            ['Sources', Layers3],
          ].map(([label, Icon]) => (
            <button key={label} aria-current={page === label ? 'page' : undefined} onClick={() => go(label)}>
              <Icon />
              {label}
            </button>
          ))}
        </nav>
        {search}
        <button
          className={'rd ' + (state.connected ? 'online' : '')}
          onClick={() => go('Sources')}
          title={state.connected ? 'Real-Debrid connected' : 'Connect Real-Debrid'}
        >
          <Cloud />
          <span>Real-Debrid</span>
          {state.connected ? <Check /> : <Plus />}
        </button>
        {window.reelUpdates && <Updates />}
      </div>
    </header>
  )
}

export function Home({ search, go, savedList, connected }) {
  return (
    <div className="home contain">
      <FilesIcon className="large" />
      <h1>Find files</h1>
      <p>
        {connected
          ? 'Search for a movie or series to compare files from your sources.'
          : 'Connect an indexer to compare files, or explore a catalog first.'}
      </p>
      {search}
      <div className="wrap">
        <button className={connected ? '' : 'primary'} onClick={() => go('Sources')}>
          <Layers3 />
          {connected ? 'Manage sources' : 'Add source'}
        </button>
        <button onClick={() => go('Catalogs')}>
          <LayoutGrid />
          Browse catalogs
        </button>
        <button onClick={savedList}>
          <Bookmark />
          Favorites &amp; history
        </button>
      </div>
    </div>
  )
}

export function Hero({ changeEpisode, title, setup, states, saved, savedList }) {
  const general = title.type === 'general'
  const split = title.name.indexOf(': ')
  return (
    <div className={'hero ' + (general ? 'general' : '')}>
      {!general && (
        <img
          className="backdrop"
          key={title.background || title.id}
          src={title.background || 'https://images.metahub.space/background/medium/' + title.id + '/img'}
          alt=""
          onError={(e) => (e.target.hidden = true)}
        />
      )}
      <div className="contain feature">
        {general ? (
          <FilesIcon className="large" />
        ) : (
          <img
            className="poster"
            key={title.poster || title.id + 'poster'}
            src={title.poster || 'https://images.metahub.space/poster/small/' + title.id + '/img'}
            alt=""
            onError={(e) => (e.target.hidden = true)}
          />
        )}
        <div>
          <div className="overline">
            {general
              ? 'Prowlarr · All files'
              : title.type === 'series'
                ? 'Series · S' +
                  String(title.season).padStart(2, '0') +
                  ' E' +
                  String(title.episode).padStart(2, '0')
                : 'Movie'}
            {!general && (
              <>
                <i />
                {title.year}
              </>
            )}
          </div>
          <h1>
            {split > 0 && title.name.length > 37 ? (
              <>
                {title.name.slice(0, split + 1)}
                <br />
                {title.name.slice(split + 2)}
              </>
            ) : (
              title.name
            )}
          </h1>
          <div className="meta">
            {title.rating && (
              <span title={title.ratingSource}>
                <Star />
                {title.rating}
              </span>
            )}
            {title.runtime && <span>{title.runtime}</span>}
            {title.genres?.slice(0, 3).map((g) => (
              <span key={g}>{g}</span>
            ))}
            {title.id && (
              <a target="_blank" rel="noreferrer" href={'https://www.imdb.com/title/' + title.id + '/'}>
                {title.id}
              </a>
            )}
          </div>
          <div className="save-tools wrap">
            {!general && <TitleDetails title={title} />}
            {title.type === 'series' && (
              <button onClick={changeEpisode}>
                <ListVideo />
                Change episode
              </button>
            )}
            <StarButton saved={saved} item={bookmark(title)} />
            <button onClick={savedList}>
              <Bookmark />
              Favorites &amp; history
            </button>
          </div>
          <div className="source-counts">
            {Object.values(states).map((s) => (
              <span key={s.id}>
                {s.label} · {s.loading ? '…' : s.error ? 'Failed' : s.count}
              </span>
            ))}
            <button className="text" onClick={setup}>
              <Plus />
              Add source
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
