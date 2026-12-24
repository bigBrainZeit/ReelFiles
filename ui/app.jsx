import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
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
  X,
} from 'lucide-react'
import '@fontsource-variable/inter'
import './style.css'
import { api, Modal, Spin, ErrorNote } from './common.jsx'
import { comparison, useNavigation } from './navigation.js'
import { Downloads } from './Downloads.jsx'
import { Watch } from './Watch.jsx'
import { Updates } from './Updates.jsx'
import { useInspection } from './Inspection.jsx'
import { useAvailability } from './Availability.jsx'
import { useSaved, Saved, StarButton, bookmark } from './Saved.jsx'
import { Search, EpisodePicker } from './Search.jsx'
import { TitleDetails } from './TitleDetails.jsx'
import { Catalogs } from './Catalogs.jsx'
import { Files } from './Files.jsx'
import { Connections, CastForm } from './Connections.jsx'
import { Details, Library, Torrent } from './Details.jsx'

function Header({ page, go, search, state, nav }) {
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

function Home({ search, go, savedList, connected }) {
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

function Hero({ changeEpisode, title, setup, states, saved, savedList }) {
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

function App() {
  const [libraryVisited, visitLibrary] = useState(false)
  const [sourceGroup, setSourceGroup] = useState('All')
  const [seriesChoice, setSeriesChoice] = useState(null)
  function chooseTitle(t) {
    if (t.type === 'series') setSeriesChoice(t)
    else browse(t)
  }
  const [state, setState] = useState()
  const [chosen, detail] = useState(null),
    [watch, player] = useState(),
    [cast, send] = useState(),
    [torrent, setTorrent] = useState()
  function open(id, target, request) {
    setTorrent(id ? { id, target, request } : null)
  }
  const [working, busy] = useState(null),
    [notice, notify] = useState(),
    [error, fail] = useState('')
  const saved = useSaved(fail)
  const [savedOpen, showSaved] = useState(false)
  const [revision, revise] = useState(0)
  function leave() {
    setSeriesChoice(null)
    showSaved(false)
    detail(null)
    open(null)
    send(null)
    player(null)
    fail('')
  }
  function dismissPlayback() {
    if (!watch) return false
    player(null)
    return true
  }
  const nav = useNavigation(leave, () => status.testing, dismissPlayback)
  const { route, latest, push, redraw } = nav
  const { page, view } = route
  const { title, rows, states, version } = view
  const providerKey = JSON.stringify(
    state?.sources.filter((s) => s.kind !== 'catalog').map((s) => [s.id, s.enabled]),
  )
  const serial = useRef(0)
  const [measured, setMeasured] = useState({})
  const status = useAvailability(
    state,
    version,
    rows,
    Object.values(states).some((s) => s.loading),
    title,
  )
  const selection = chosen || route.selected
  const selected =
    selection &&
    (status.results.find((item) => item.id === selection.id) || measured[selection.id] || selection)
  const inspection = useInspection(
    status.results,
    version,
    page === 'Browse',
    working || status.testing,
    replace,
    fail,
  )
  function go(p, group = 'All') {
    if (p === 'Home') {
      push({ page: 'Browse', view: comparison(), search: {} })
      return
    }
    if (p === 'Library') visitLibrary(true)
    if (p === 'Sources') setSourceGroup(group)
    if (p === page && !route.selected) {
      window.scrollTo(0, 0)
      return
    }
    push({ page: p, scroll: nav.scrollFor(p) })
  }
  useEffect(() => {
    if (page === 'Browse' && title && state && view.providers !== providerKey) browse(title, null, true)
  }, [page, view, providerKey])
  const metadataVersion = state?.metadata?.revision
  useEffect(() => {
    if (
      page !== 'Browse' ||
      !title?.id ||
      title.type === 'general' ||
      view.metadataVersion === metadataVersion
    )
      return
    let active = true
    const { type, id, season, episode } = title
    view.title = { ...title, loadingMetadata: true, metadataWarning: '' }
    redraw()
    api('title', { type, id, season, episode })
      .then((details) => {
        if (!active) return
        const aliases = [...new Set([...(details.aliases || []), title.name])].filter(
          (name) => name !== details.name && name !== id,
        )
        view.title = { ...details, season, episode, aliases }
        view.metadataVersion = metadataVersion
        redraw()
      })
      .catch(() => {
        if (!active) return
        view.title = {
          ...title,
          loadingMetadata: false,
          metadataWarning: 'More details are unavailable. You can still compare files.',
        }
        redraw()
      })
    return () => {
      active = false
    }
  }, [page, view, metadataVersion])
  function reopen({ search, file }) {
    showSaved(false)
    if (file?.transferId) {
      if (!state.connected) return fail('Connect Real-Debrid under Sources to reopen this transfer.')
      open(file.transferId, file)
    } else browse(search, file)
  }
  function browse(t, favorite, refresh = false) {
    const next = comparison(t, ++serial.current, refresh ? { ...view.preferences } : {})
    next.providers = providerKey
    if (!refresh) {
      saved.record(t)
      push({ page: 'Browse', view: next })
    } else {
      delete route.selected
      route.view = next
      redraw()
    }
    const providers = state.sources.filter(
      (s) =>
        s.enabled &&
        (s.kind === 'prowlarr' ||
          (t.id && s.kind === 'addon' && (!s.streamTypes || s.streamTypes.includes(t.type)))),
    )
    const started = latest.current
    Promise.all(providers.map((s) => loadSource(next, s))).then(() => {
      if (!favorite || latest.current !== started || latest.current.view !== next) return
      const matches = next.rows.filter(
        (r) =>
          r.file === favorite.file &&
          (favorite.sourceRef ? r.sourceRef === favorite.sourceRef : r.source === favorite.source) &&
          (!favorite.hash || r.hash === favorite.hash) &&
          (favorite.fileIdx == null || r.fileIdx === favorite.fileIdx),
      )
      if (
        matches.length === 1 &&
        !Object.values(next.states).some((s) => s.error && s.label === favorite.source)
      )
        detail(matches[0])
      else
        fail(
          matches.length > 1
            ? 'Several files match this favorite. Choose the exact file from the results.'
            : 'Could not verify this saved file. Other results are shown.',
        )
    })
  }
  async function loadSource(target, source) {
    const { id, label } = source
    const t = target.title
    const series = t.type === 'series'
    const video = t.id ? t.type + '/' + t.id + (series ? ':' + t.season + ':' + t.episode : '') : ''
    const query =
      t.name +
      (series ? ' S' + String(t.season).padStart(2, '0') + 'E' + String(t.episode).padStart(2, '0') : '')
    target.states = { ...target.states, [id]: { id, label, loading: true } }
    redraw()
    try {
      const files = await api('search', { id, query, video })
      target.rows = [...target.rows, ...files]
      target.states = { ...target.states, [id]: { id, label, count: files.length } }
    } catch (e) {
      target.states = { ...target.states, [id]: { id, label, error: e.message } }
    }
    if (latest.current.view === target) redraw()
  }
  function replace(data) {
    view.rows = view.rows.map((x) => (x.id === data.id ? data : x))
    if (data.transferId) setMeasured((prev) => ({ ...prev, [data.id]: data }))
    detail((prev) => (prev?.id === data.id ? data : prev))
    redraw()
  }
  useEffect(() => {
    api('state')
      .then(setState)
      .catch((e) => fail(e.message))
  }, [])
  useEffect(() => {
    if (!state || !window.reelUpdates) return
    const id = setTimeout(() => window.reelUpdates.ready(), 1800)
    return () => clearTimeout(id)
  }, [!!state])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => notify(null), 4500)
    return () => clearTimeout(t)
  }, [notice])
  function setup() {
    go('Sources')
  }
  async function act(action, row, video, { magnet, request } = {}) {
    if (working != null)
      return fail('Another file action is still running. Wait for it to finish and try again.')
    if (action === 'cast' && video === undefined) {
      send(row)
      return
    }
    if (
      action === 'add' &&
      !request &&
      !confirm(
        (row.pack
          ? 'Add the full torrent to Real-Debrid?'
          : 'Add this torrent to your Real-Debrid account?') +
          ' You can choose files once metadata is ready.',
      )
    )
      return
    busy(row.id)
    fail('')
    try {
      const external = action === 'vlc' || action === 'mpv'
      const endpoint = external ? 'player' : action === 'watch' ? 'play' : action
      const data = await api(endpoint, {
        id: row.id,
        video,
        ...(external && { player: action }),
        ...(magnet && { magnet, confirm: true }),
      })
      if (latest.current !== route && action !== 'inspect') {
        if (action === 'add') {
          revise((n) => n + 1)
          notify('Transfer added · Open Library to select files')
        }
        if (action === 'cast') setState(data)
        return
      }
      if (external) {
        player(null)
        notify('Opened in ' + (action === 'vlc' ? 'VLC' : 'mpv') + ' · Keep ReelFiles running')
      }
      if (action === 'inspect') {
        replace(data)
        notify('Tracks inspected · ' + data.subs.length + ' subtitle tracks found')
      }
      if (action === 'watch') {
        player({ ...row, ...data })
      }
      if (action === 'add') {
        detail(null)
        revise((n) => n + 1)
        open(data.id, magnet ? undefined : row, request)
        status.check()
      }
      if (action === 'cast') {
        setState(data)
        go('Casts')
      }
    } catch (e) {
      fail(e.message)
    } finally {
      busy(null)
    }
  }
  if (!state) return <div className="wait">{error ? <ErrorNote message={error} /> : <Spin />}</div>
  const home = page === 'Browse' && !title
  const search = <Search key={route.index} browse={chooseTitle} snapshot={route.search} />
  const notification = notice && (
    <div role="status" className="toast">
      <Check />
      {notice}
      <button className="icon" aria-label="Dismiss" onClick={() => notify(null)}>
        <X />
      </button>
    </div>
  )
  return (
    <Downloads notification={notification}>
      <Header {...{ page, go, state, nav }} search={!home && search} />
      <main>
        {state.settingsWarning && (
          <p className="notice contain" role="alert">
            {state.settingsWarning}
          </p>
        )}
        {home && (
          <Home
            search={search}
            go={go}
            savedList={() => showSaved(true)}
            connected={state.sources.some((s) => s.enabled && s.kind !== 'catalog')}
          />
        )}
        {page === 'Browse' && title && (
          <>
            <Hero
              {...{ title, states, setup, saved }}
              changeEpisode={() => setSeriesChoice(title)}
              savedList={() => showSaved(true)}
            />
            <div className="contain">
              <Files
                key={version}
                preferences={view.preferences}
                retry={(s) => loadSource(view, s)}
                rows={status.results}
                status={status}
                general={title.type === 'general'}
                series={title.type === 'series'}
                reload={() => browse(title, null, true)}
                actions={{
                  open,
                  detail: (row, folder = false) => push({ selected: row, folder, scroll: window.scrollY }),
                  act,
                  inspection,
                  working,
                  replace,
                }}
                {...{ setup, states }}
              />
            </div>
          </>
        )}
        {page === 'Catalogs' && (
          <Catalogs
            sources={state.sources}
            choose={chooseTitle}
            setup={() => go('Sources', 'Catalogs')}
            selection={route.catalog}
            setSelection={(catalog) => {
              route.catalog = catalog
              redraw()
            }}
          />
        )}
        {(page === 'Library' || libraryVisited) && state.connected && (
          <div hidden={page !== 'Library'}>
            <Library
              active={page === 'Library'}
              scroll={route.scroll}
              connected={state.connected}
              setup={setup}
              open={open}
              revision={revision}
              savedList={() => showSaved(true)}
            />
          </div>
        )}
        {page === 'Library' && !state.connected && (
          <Library connected={false} setup={setup} savedList={() => showSaved(true)} />
        )}
        {(page === 'Sources' || page === 'Casts') && (
          <Connections
            key={page}
            state={state}
            initialGroup={sourceGroup}
            openCatalog={(id) => push({ page: 'Catalogs', catalog: { id, index: 0 } })}
            casts={page === 'Casts'}
            setState={(data) => {
              if (!data.connected) setMeasured({})
              setState(data)
            }}
            back={() => go('Browse')}
          />
        )}
      </main>
      {seriesChoice && (
        <EpisodePicker
          series={seriesChoice}
          close={() => setSeriesChoice(null)}
          choose={(title) => {
            setSeriesChoice(null)
            browse(title)
          }}
        />
      )}
      {savedOpen && <Saved saved={saved} close={() => showSaved(false)} reopen={reopen} />}
      {torrent && (
        <Torrent
          key={torrent.id}
          id={torrent.id}
          target={torrent.target}
          request={torrent.request}
          act={act}
          working={working}
          measured={measured}
          additional={(id, target) => {
            revise((n) => n + 1)
            status.check()
            open(id, target)
          }}
          detail={detail}
          close={() => open(null)}
          changed={(data) => {
            revise((x) => x + 1)
            status.check()
            if (data) {
              setState(data)
              open(null)
              notify('Removed transfer from Real-Debrid')
            }
          }}
        />
      )}

      {selected && (chosen || !torrent) && (
        <Details
          key={selected.id}
          row={selected}
          folder={route.folder && !chosen}
          star={<StarButton saved={saved} item={bookmark(title, selected)} />}
          desktop={state.desktop}
          inspecting={inspection.active}
          preview={{
            status,
            replace,
            open: (id) => {
              detail(null)
              open(id, selected)
            },
          }}
          close={() => (chosen ? detail(null) : history.back())}
          connected={state.connected}
          {...{ act, working, setup }}
        />
      )}
      {watch && (
        <Watch
          item={watch}
          act={act}
          desktop={state.desktop}
          remember={saved.recording}
          close={() => player(null)}
        />
      )}
      {cast && (
        <CastForm
          row={cast}
          close={() => send(null)}
          submit={(video) => {
            send(null)
            act('cast', cast, video)
          }}
        />
      )}
      {error && (
        <Modal title="Couldn’t complete the action" close={() => fail('')}>
          <ErrorNote message={error} />
        </Modal>
      )}
    </Downloads>
  )
}
createRoot(document.querySelector('#root')).render(<App />)
