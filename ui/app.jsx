import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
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
  Download,
  Check,
  Plus,
  X,
} from 'lucide-react'
import '@fontsource-variable/inter'
import './style.css'
import { api, example, samples, Modal, Spin, ErrorNote, CopyButton } from './common.jsx'
import { Updates } from './Updates.jsx'
import { useInspection } from './Inspection.jsx'
import { useAvailability } from './Availability.jsx'
import { useSaved, Saved, StarButton, bookmark } from './Saved.jsx'
import { Search, EpisodePicker } from './Search.jsx'
import { Catalogs } from './Catalogs.jsx'
import { Files } from './Files.jsx'
import { Connections, CastForm } from './Connections.jsx'
import { Details, Library, Torrent } from './Details.jsx'

function Header({ page, go, browse, state }) {
  return (
    <header className="top">
      <div className="contain nav">
        <button className="brand" onClick={() => go('Browse')}>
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
        <Search browse={browse} />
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

function Hero({ title, preview, setup, states, liveSearch, saved, savedList }) {
  const general = title.type === 'general'
  const split = title.name.indexOf(': ')
  return (
    <div className={'hero ' + (general ? 'general' : '')}>
      {!general && (
        <img
          className="backdrop"
          key={title.id}
          src={'https://images.metahub.space/background/medium/' + title.id + '/img'}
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
            key={title.id + 'poster'}
            src={'https://images.metahub.space/poster/small/' + title.id + '/img'}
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
              <span>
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
            {!preview && <StarButton saved={saved} item={bookmark(title)} />}
            <button onClick={savedList}>
              <Bookmark />
              Favorites &amp; history
            </button>
          </div>
          {preview ? (
            <div className="preview">
              Sample results <i />
              <button className="text" onClick={liveSearch || setup}>
                {liveSearch ? 'Search connected sources' : 'Connect sources'} <ArrowRight />
              </button>
            </div>
          ) : (
            <div className="preview">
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
          )}
        </div>
      </div>
    </div>
  )
}

function Watch({ item, close }) {
  const [failed, setFailed] = useState(false)
  return (
    <Modal title="Watch" close={close} wide>
      <video src={item.url} autoPlay controls onError={() => setFailed(true)} />
      <p>{item.file}</p>
      {failed && (
        <p className="notice">
          ReelFiles could not play this stream. Open the link in VLC on this computer or download the file.
        </p>
      )}
      <div className="line">
        <CopyButton text={location.origin + item.url} />
        <a className="button" href={item.url + '/download'} download>
          <Download />
          Download
        </a>
      </div>
    </Modal>
  )
}

function App() {
  const [catalogSelection, setCatalogSelection] = useState({})
  const [sourceGroup, setSourceGroup] = useState('All')
  const [seriesChoice, setSeriesChoice] = useState(null)
  function chooseTitle(t) {
    if (t.type === 'series') setSeriesChoice(t)
    else browse(t)
  }
  const [state, setState] = useState(),
    [page, setPage] = useState('Browse')
  const [title, setTitle] = useState(example),
    [rows, setRows] = useState([]),
    [states, setStates] = useState({})
  const [preview, setPreview] = useState(true),
    [version, update] = useState(0)
  const [selected, detail] = useState(null),
    [watch, player] = useState(),
    [cast, send] = useState(),
    [torrent, setTorrent] = useState()
  function open(id, target) {
    setTorrent(id ? { id, target } : null)
  }
  const [working, busy] = useState(null),
    [notice, notify] = useState(),
    [error, fail] = useState('')
  const saved = useSaved(fail)
  const [savedOpen, showSaved] = useState(false)
  const [revision, revise] = useState(0)
  const status = useAvailability(
    state,
    version,
    rows,
    Object.values(states).some((s) => s.loading),
  )
  const inspection = useInspection(
    status.results,
    version,
    page === 'Browse',
    working || status.testing,
    replace,
    fail,
  )
  const serial = useRef(0),
    dirty = useRef(false)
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
  function go(p, group = 'All') {
    detail(null)
    open(null)
    send(null)
    player(null)
    if (p === 'Sources') setSourceGroup(group)
    setPage(p)
    fail('')
    if (p === 'Browse' && dirty.current) {
      dirty.current = false
      if (!preview) browse(title)
    }
    window.scrollTo(0, 0)
  }
  function reopen({ search, file }) {
    showSaved(false)
    if (file?.transferId) {
      if (!state.connected) return fail('Connect Real-Debrid under Sources to reopen this transfer.')
      open(file.transferId, file)
    } else browse(search, file)
  }
  function browse(t, favorite) {
    const number = ++serial.current
    dirty.current = false
    fail('')
    saved.record(t)
    setTitle(t)
    setPage('Browse')
    setRows([])
    setPreview(false)
    update(number)
    window.scrollTo(0, 0)
    const series = t.type === 'series'
    const video = t.id ? t.type + '/' + t.id + (series ? ':' + t.season + ':' + t.episode : '') : ''
    const query =
      t.name +
      (series ? ' S' + String(t.season).padStart(2, '0') + 'E' + String(t.episode).padStart(2, '0') : '')
    const providers = state.sources.filter(
      (s) =>
        s.enabled &&
        (s.kind === 'prowlarr' ||
          (video && s.kind === 'addon' && (!s.streamTypes || s.streamTypes.includes(t.type)))),
    )
    setStates(Object.fromEntries(providers.map((s) => [s.id, { ...s, loading: true }])))
    let found = false
    Promise.all(
      providers.map((s) =>
        api('search', { id: s.id, query, video })
          .then((files) => {
            if (serial.current !== number) return
            setRows((prev) => [...prev, ...files])
            if (favorite && !found) {
              const match = files.find(
                (r) =>
                  r.file === favorite.file &&
                  r.source === favorite.source &&
                  (!favorite.hash || (r.canGrab && !r.hash) || r.hash === favorite.hash),
              )
              if (match) {
                found = true
                detail(match)
              }
            }
            setStates((prev) => ({ ...prev, [s.id]: { ...s, count: files.length } }))
          })
          .catch((e) => {
            if (serial.current === number)
              setStates((prev) => ({ ...prev, [s.id]: { ...s, error: e.message } }))
          }),
      ),
    ).then(() => {
      if (favorite && !found && number === serial.current)
        fail('That saved file was not returned this time. Other results are shown.')
    })
  }
  function replace(data) {
    setRows((list) => list.map((x) => (x.id === data.id ? data : x)))
    detail((prev) => (prev?.id === data.id ? data : prev))
  }
  function setup() {
    go('Sources')
  }
  async function act(action, row, video) {
    if (working != null) return
    if (action === 'cast' && video === undefined) {
      send(row)
      return
    }
    if (
      action === 'add' &&
      !confirm('Add this torrent to your Real-Debrid account? You can choose files once metadata is ready.')
    )
      return
    busy(row.id)
    fail('')
    try {
      const external = action === 'vlc' || action === 'mpv'
      const route = external ? 'player' : action === 'watch' || action === 'download' ? 'play' : action
      const data = await api(route, { id: row.id, video, ...(external && { player: action }) })
      if (external) {
        detail(null)
        notify('Opened in ' + (action === 'vlc' ? 'VLC' : 'mpv') + ' · Keep ReelFiles running')
      }
      if (action === 'inspect') {
        replace(data)
        notify('Tracks inspected · ' + data.subs.length + ' subtitle tracks found')
      }
      if (action === 'watch') {
        detail(null)
        player({ ...row, ...data })
      }
      if (action === 'download') {
        const a = document.createElement('a')
        a.href = data.url + '/download'
        a.download = ''
        a.click()
      }
      if (action === 'add') {
        detail(null)
        open(data.id, row)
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
  return (
    <>
      <Header {...{ page, go, state }} browse={chooseTitle} />
      <main>
        {state.settingsWarning && (
          <p className="notice contain" role="alert">
            {state.settingsWarning}
          </p>
        )}
        {page === 'Browse' && (
          <>
            <Hero
              {...{ title, preview, states, setup, saved }}
              savedList={() => showSaved(true)}
              liveSearch={
                state.sources.some((s) => s.enabled && s.kind !== 'catalog') ? () => browse(title) : null
              }
            />
            <div className="contain">
              <Files
                key={version}
                rows={preview ? samples : status.results}
                status={status}
                general={title.type === 'general'}
                reload={() => browse(title)}
                actions={{
                  detail: (row) => detail(rows.find((item) => item.id === row.id) || row),
                  act,
                  inspection,
                  working,
                  replace,
                }}
                {...{ preview, setup, states }}
              />
            </div>
          </>
        )}
        {page === 'Catalogs' && (
          <Catalogs
            sources={state.sources}
            choose={chooseTitle}
            setup={() => go('Sources', 'Catalogs')}
            selection={catalogSelection}
            setSelection={setCatalogSelection}
          />
        )}
        {page === 'Library' && (
          <Library
            connected={state.connected}
            setup={setup}
            open={open}
            revision={revision}
            savedList={() => showSaved(true)}
          />
        )}
        {(page === 'Sources' || page === 'Casts') && (
          <Connections
            key={page}
            state={state}
            initialGroup={sourceGroup}
            openCatalog={(id) => {
              setCatalogSelection({ id, index: 0 })
              go('Catalogs')
            }}
            casts={page === 'Casts'}
            setState={(data) => {
              if (JSON.stringify(data.sources) !== JSON.stringify(state.sources)) dirty.current = true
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

      {selected && (
        <Details
          key={selected.id}
          row={status.results.find((item) => item.id === selected.id) || selected}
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
          close={() => detail(null)}
          connected={state.connected}
          {...{ act, working, setup }}
        />
      )}
      {watch && <Watch item={watch} close={() => player(null)} />}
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
      {notice && (
        <div role="status" className="toast">
          <Check />
          {notice}
          <button className="icon" aria-label="Dismiss" onClick={() => notify(null)}>
            <X />
          </button>
        </div>
      )}
    </>
  )
}
createRoot(document.querySelector('#root')).render(<App />)
